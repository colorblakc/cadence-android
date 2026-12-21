"""Limit the encrypted snapshot to availability, intervals, leave totals, and sanitized dashboard data."""
import datetime as dt
import hashlib
import json
import math
from pathlib import Path
import re

DATA = Path(__file__).resolve().parents[1] / 'dashboard/data/rt-data.json'
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
AVATARS = {'corner','side','bottom','top','tilt','closeup','half','booth_heart','booth_surprised','booth_worried','booth_question','booth_thought','booth_soft'}
# The relay refuses a body over 500,000 bytes, and sealing makes it a third longer: 374,954 is the most that fits.
MAX_SNAPSHOT_BYTES = 360000
DASHBOARD_HISTORY_KEYS = (
    'id', 'ticker', 'company', 'event', 'callDate', 'start', 'end',
    'audioSec', 'workSec', 'callSec', 'callFiles', 'files', 'durs', 'live', 'tat', 'callStart', 'fileSec',
)
DASHBOARD_LIVE_KEYS = (
    'ticker', 'company', 'event', 'callDate', 'start', 'at',
    'audioSec', 'workSec', 'callSec', 'callFiles', 'files', 'durs',
    'paused', 'mineLeft', 'allLeft', 'ended', 'callStart', 'fileSec',
)
HUD_COUNTS = ('total', 'you', 'other', 'empty', 'sets', 'people', 'callFiles')
HUD_SECONDS = ('totalSec', 'allLeftSec')
MOST = 10**7  # far above any real count or number of seconds; also keeps out NaN, infinity and absurdly long numbers

LARGEST = 10**14  # as a time in milliseconds, the year 5138
UNREADABLE = (TypeError, ValueError, KeyError, AttributeError, OverflowError)
_HHMM = re.compile(r'(?:[01]\d|2[0-3]):[0-5]\d')


def _each(items, parse, bad, last=0):
    """Parse the records in a list, newest `last` only if given. parse returns None for one that isn't wanted.

    One that can't be read is left out and noted in `bad`: a single bad value must not keep the rest from the phones."""
    out = []
    for item in items[-last:] if isinstance(items, list) else []:
        try:
            value = parse(item)
        except UNREADABLE:
            bad.append(True)
            continue
        if value is not None:
            out.append(value)
    return out


def _one(value, parse, bad, default=None):
    """The same for a single value; the default if it is missing or unreadable."""
    return next(iter(_each([value], parse, bad)), default) if value is not None else default


def _plain(value):
    """The value itself, if every number in it is one the phones can read: not NaN, infinite or absurdly large."""
    if isinstance(value, (dict, list)):
        for item in value.values() if isinstance(value, dict) else value:
            _plain(item)
    elif isinstance(value, (int, float)) and not -LARGEST <= value <= LARGEST:
        raise ValueError('Unreadable number')
    return value


def _section(value):
    if not isinstance(value, dict):
        raise ValueError('Not a record')
    return dict(_plain(value))


def _when(ms):
    """A stored time in milliseconds, 0 if there is none."""
    if ms is None:
        return 0
    if isinstance(ms, bool) or not isinstance(ms, (int, float)) or not 0 <= ms <= LARGEST:
        raise ValueError('Unreadable time')
    return ms


def _count(value):
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= MOST


def _call_key(record):
    ws = record.get('ws')
    if ws:
        return hashlib.sha256(str(ws).encode('utf-8')).hexdigest()[:12]
    return str(record.get('ticker') or '')


def _sanitize_record(record, keys):
    out = {'callKey': _call_key(record)}
    for key in keys:
        val = record.get(key)
        if val is not None:
            out[key] = val
    # Seconds per file only mean something next to the files they belong to.
    secs, files = out.get('fileSec'), out.get('files')
    if 'fileSec' in out and not (isinstance(secs, list) and isinstance(files, list)
                                 and len(secs) == len(files) and all(_count(x) for x in secs)):
        del out['fileSec']
    return out


def encode(obj, **options):
    """The JSON the publisher seals; the size limit is measured on the same bytes.

    Half an emoji (a lone surrogate) can't be written as UTF-8, so it stays a \\uXXXX escape."""
    return json.dumps(obj, separators=(',', ':'), ensure_ascii=False, **options).encode('utf-8', 'backslashreplace')


def _encoded_size(obj):
    return len(encode(obj))


def _trim(result, count, drop):
    """If the snapshot is too big, drop as few of the `count` oldest entries as make it fit; drop(n) drops n."""
    if not count or _encoded_size(result) <= MAX_SNAPSHOT_BYTES:
        return
    lo, hi = 1, count
    while lo < hi:
        mid = (lo + hi) // 2
        drop(mid)
        if _encoded_size(result) <= MAX_SNAPSHOT_BYTES:
            hi = mid
        else:
            lo = mid + 1
    drop(lo)


def _sanitize_reply_to(rt):
    if not isinstance(rt, dict):
        return None
    rid = rt.get('id')
    sender = rt.get('from')
    text = rt.get('text')
    if (not isinstance(rid, str) or not rid.strip() or len(rid) > 80
            or any(ord(c) < 32 for c in rid)
            or sender not in ('jaanu', 'vadu')
            or not isinstance(text, str) or not text.strip() or len(text) > 160
            or any(ord(c) < 32 for c in text)):
        return None
    return {'id': rid.strip(), 'from': sender, 'text': text.strip()}


def _chat_message(x, today):
    at = _when(x['at'])
    if not (isinstance(x['id'], str) and isinstance(x['text'], str) and isinstance(at, int) and 0 < len(x['text']) <= 160):
        raise ValueError('Not a message')
    if shift_day(at) != today:
        return None
    avatar = x.get('avatar')
    item = dict(id=x['id'], text=x['text'], at=at,
                avatar=avatar if isinstance(avatar, str) and avatar in AVATARS else 'booth_heart')
    reply_to = _sanitize_reply_to(x.get('replyTo'))
    if reply_to is not None:
        item['replyTo'] = reply_to
    return item


def _receipt(x, today):
    at = _when(x['at'])
    if not (isinstance(x['id'], str) and x['status'] in ('delivered', 'seen') and isinstance(at, int)):
        raise ValueError('Not a receipt')
    return dict(id=x['id'], status=x['status'], at=at) if shift_day(at) == today else None


def _command_result(x):
    if x.get('status') not in ('added', 'exists', 'deleted', 'missing', 'saved', 'restored'):
        return None
    return _plain(dict(id=x.get('id'), status=x.get('status'), **({'action': x['action']} if x.get('action') else {})))


def _eta(eta):
    if not isinstance(eta['label'], str):
        raise ValueError('Not an estimate')
    return {'at': _when(eta['at']), 'label': eta['label'][:50], 'name': str(eta.get('name', 'baby mashooka'))[:60],
            'message': str(eta.get('message', ''))[:160]}


def _deletion(x):
    if not isinstance(x['day'], str):
        raise ValueError('Not a deletion')
    return _section(x)


def _set(r):
    """A stored set as its dashboard row, and its key, start, end and name for the older call list (None if it isn't in it)."""
    row = _plain(_sanitize_record(r, DASHBOARD_HISTORY_KEYS))
    start, end = _when(r.get('start')), _when(r.get('end'))
    if not start or not r.get('audioSec'):
        return row, None
    key = (shift_day(start), r.get('ws') or r.get('ticker') or start)
    hash(key)  # a list for a name raises here, not later
    end = int(set_end(r) if end else start + 1000*r.get('workSec', 0))
    name = ' · '.join(str(r.get(k) or '').strip() for k in ('ticker', 'company', 'event') if r.get(k))[:240]
    return row, (key, start, end, name)


def _clock(value):
    if not isinstance(value, str) or not _HHMM.fullmatch(value):
        raise ValueError('Not a clock time')
    return value


def _shift(value, bad):
    if value is None:
        return {}
    if not isinstance(value, dict):
        bad.append(True)
        return {}
    out = {}
    for key in ('start', 'end'):
        clock = _one(value.get(key), _clock, bad)
        if clock is not None:
            out[key] = clock
    return out


def _ledger(source, bad):
    source = source if isinstance(source, dict) else {}
    out = {key: _one(source.get(key), _section, bad, {}) for key in ('seasonConfig', 'profile')}
    out['shift'] = _shift(source.get('shift'), bad)
    days = source.get('days')
    out['days'] = dict(_each(list(days.items()) if isinstance(days, dict) else [], lambda x: (x[0], _section(x[1])), bad))
    if isinstance(source.get('deletionHistory'), list):
        out['deletionHistory'] = _each(source['deletionHistory'], _deletion, bad, 200)
    return out


def _hud_numbers(p, now):
    """The extra numbers the HUD shows during a call. An older HUD sends none of them."""
    out = {key: p[key] for key in HUD_COUNTS if _count(p.get(key))}
    out.update({key: p[key] for key in HUD_SECONDS if isinstance(p.get(key), (int, float))
                and not isinstance(p[key], bool) and 0 <= p[key] <= MOST})
    if _count(p.get('fileLen')) and p['fileLen']:
        out['fileLen'] = p['fileLen']
    if p.get('split') in ('solo', 'watch', 'split'):
        out['split'] = p['split']
    wait = p.get('wait')
    if isinstance(wait, dict) and wait.get('k') == 'wait':
        since = wait.get('t')
        if isinstance(since, int) and not isinstance(since, bool) and 0 < since <= now:
            out['wait'] = {'k': 'wait', 't': since}
    return out


def local(ms):
    return dt.datetime.fromtimestamp(ms / 1000, IST)


def shift_day(ms):
    return (local(ms) - dt.timedelta(hours=5)).date()


def _annual_leave(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return 12
    try:
        n = float(value)
    except UNREADABLE:
        return 12
    return n if math.isfinite(n) and 0 <= n <= 60 else 12


def leave(ledger, today):
    profile = ledger.get('profile', {})
    annual = _annual_leave(profile.get('annualPaidLeave'))
    start = profile.get('contractStart') or ''
    if not start or start > today:
        return None
    year = int(today[:4]) - (today[5:] < start[5:])
    cycle = str(year) + start[4:]
    months = (int(today[:4]) - year)*12 + int(today[5:7]) - int(start[5:7]) + 1
    used = sum(cycle <= day <= today and entry.get('type') == 'paid_leave'
               for day, entry in ledger.get('days', {}).items())
    by_month = {}
    for day, entry in ledger.get('days', {}).items():
        if cycle <= day <= today and entry.get('type') == 'paid_leave':
            by_month[day[:7]] = by_month.get(day[:7], 0) + 1
    upcoming = [dict(day=day, type=entry.get('type')) for day, entry in sorted(ledger.get('days', {}).items())
                if today <= day and entry.get('type') in ('paid_leave', 'personal_leave')][:50]
    entries = [dict(day=day, type=entry.get('type'), note=str(entry.get('label') or '')[:240])
               for day, entry in sorted(ledger.get('days', {}).items(), reverse=True)
               if entry.get('type') in ('paid_leave', 'personal_leave')]
    return dict(accrued=min(12, months)*annual/12, used=used, annual=annual, cycle=cycle, monthly=by_month, today=today, upcoming=upcoming, entries=entries)


def set_end(record):
    """When a set's work really ended. A page left open overnight stamps the next evening instead."""
    start, end, work = (record.get(k) for k in ('start', 'end', 'workSec'))
    if (all(isinstance(v, (int, float)) for v in (start, end, work))
            and end - start - work * 1000 > 3 * 3600 * 1000):
        return int(start + work * 1000)
    return end


def snapshot(data, now, bad=None):
    """What the phones get. `bad`, if given, is a list that gains one item for each stored record left out as unreadable."""
    bad = [] if bad is None else bad
    seen = _one(data.get('hudSeen'), _when, bad, 0)
    p = _one(data.get('presence'), dict, bad)
    online = bool(p and 0 <= now-seen < 45000)
    sets = _each(data.get('history'), _set, bad)
    calls = {}
    for key, start, end, name in (call for _, call in sets if call):
        a, b, old_name = calls.get(key, (start, end, name))
        calls[key] = min(a, start), max(b, end), old_name or name
    ledger = _ledger(data.get('ledger'), bad)
    shift_start = ledger['shift'].get('start') or '18:30'
    shift_end = ledger['shift'].get('end') or '04:00'
    result = dict(seen=seen, finished=_one(data.get('finished'), _when, bad, 0), online=online, calls=sorted(calls.values(), reverse=True),
                  leave=_one(ledger, lambda x: leave(x, local(now).date().isoformat()), bad),
                  shiftStart=shift_start,
                  shiftEnd=shift_end)
    today = shift_day(now)
    result['commandResults'] = _each(data.get('commandResults'), _command_result, bad, 50)
    for key in ('macReplies', 'replies'):
        result[key] = _each(data.get(key), lambda x: _chat_message(x, today), bad, 200)
    active_ids = {x['id'] for x in result['replies']} | {x['id'] for x in result['macReplies']}
    raw_reactions = data.get('chatReactions')
    chat_reactions = {}
    if isinstance(raw_reactions, dict):
        for target_id, entry in raw_reactions.items():
            if target_id not in active_ids or not isinstance(entry, dict):
                continue
            clean_entry = {
                sender: emoji
                for sender, emoji in entry.items()
                if (sender in ('jaanu', 'vadu') and isinstance(emoji, str)
                    and 0 < len(emoji) <= 16 and not any(ord(c) < 32 for c in emoji))
            }
            if clean_entry:
                chat_reactions[target_id] = clean_entry
    result['chatReactions'] = chat_reactions
    for key in ('replyReceipts', 'macReplyReceipts'):
        result[key] = _each(data.get(key), lambda x: _receipt(x, today), bad, 200)
    typing = data.get('vaduTypingUntil', 0)
    if isinstance(typing, int) and not isinstance(typing, bool) and now < typing <= now + 10000: result['vaduTypingUntil'] = typing
    eta = _one(data.get('eta'), _eta, bad)
    if eta:
        result['eta'] = eta
    # Tonight's last known state still goes out when the HUD is quiet, but apart from the live fields:
    # apps that don't know it must not take it for what is happening now.
    state = result if online else {}
    if p:
        if isinstance(p.get('callName'), str): state['callName'] = p['callName'][:240]
        if isinstance(p.get('longEvent'), bool): state['longEvent'] = p['longEvent']
        for key in ('start', 'idle', 'next', 'left', 'mine', 'ended', 'low', 'high'):
            value = _one(p.get(key), _plain, bad)
            if isinstance(value, (int, float)):
                state[key] = value
        state.update(_hud_numbers(p, now))
    if state and not online and seen and shift_day(seen) == today:
        result['last'] = state
    dashboard_history = sorted((row for row, _ in sets), key=lambda row: row.get('start') or 0)
    result['dashboard'] = {
        'history': dashboard_history,
        'live': _one(data.get('live'), lambda x: _plain(_sanitize_record(x, DASHBOARD_LIVE_KEYS)), bad),
        'ledger': ledger,
        'shiftStart': shift_start,
        'shiftEnd': shift_end,
        'historyTotal': len(dashboard_history),
    }

    def keep_from(first):
        """Send the sets from this one on, and say where they begin so the phone can tell older ones were cut."""
        kept = result['dashboard']['history'] = dashboard_history[first:]
        result['dashboard'].pop('historyFrom', None)
        if kept and kept[0].get('start'):
            result['dashboard']['historyFrom'] = kept[0]['start']

    chats = {key: result[key] for key in ('replies', 'macReplies')}
    oldest = sorted((x['at'], key, i) for key, items in chats.items() for i, x in enumerate(items))

    def drop_chat(count):
        gone = {(key, i) for _, key, i in oldest[:count]}
        for key, items in chats.items():
            result[key] = [x for i, x in enumerate(items) if (key, i) not in gone]
        left = {x['id'] for key in chats for x in result[key]}
        result['chatReactions'] = {key: value for key, value in chat_reactions.items() if key in left}

    deletions = result['dashboard']['ledger'].get('deletionHistory', [])

    def drop_deletions(count):
        result['dashboard']['ledger']['deletionHistory'] = deletions[count:]

    keep_from(0)
    _trim(result, len(dashboard_history), keep_from)
    _trim(result, len(oldest), drop_chat)
    _trim(result, len(deletions), drop_deletions)
    return result
