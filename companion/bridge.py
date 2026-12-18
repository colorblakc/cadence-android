"""Limit the encrypted snapshot to availability, intervals and leave totals."""
import datetime as dt
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'dashboard/data/rt-data.json'
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
AVATARS = {'corner','side','bottom','top','tilt','closeup','half','booth_heart','booth_surprised','booth_worried','booth_question','booth_thought','booth_soft'}


def local(ms):
    return dt.datetime.fromtimestamp(ms / 1000, IST)


def shift_day(ms):
    return (local(ms) - dt.timedelta(hours=5)).date()


def leave(ledger, today):
    profile = ledger.get('profile', {})
    annual = float(profile.get('annualPaidLeave') or 12)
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


def snapshot(data, now):
    seen = data.get('hudSeen', 0)
    p = data.get('presence')
    online = bool(p and 0 <= now-seen < 45000)
    calls = {}
    for r in data.get('history', []):
        start = r.get('start')
        if not start or not r.get('audioSec'):
            continue
        day = (local(start)-dt.timedelta(hours=5)).date()
        key = (day, r.get('ws') or r.get('ticker') or start)
        end = int(r.get('end') or start + 1000*r.get('workSec', 0))
        name = ' · '.join(str(r.get(k) or '').strip() for k in ('ticker', 'company', 'event') if r.get(k))[:240]
        a, b, old_name = calls.get(key, (start, end, name))
        calls[key] = min(a, start), max(b, end), old_name or name
    shift = data.get('ledger', {}).get('shift') or {}
    result = dict(seen=seen, finished=data.get("finished", 0), online=online, calls=sorted(calls.values(), reverse=True),
                  leave=leave(data.get('ledger', {}), local(now).date().isoformat()),
                  shiftStart=shift.get('start') or '18:30',
                  shiftEnd=shift.get('end') or '04:00')
    today = shift_day(now)
    result['commandResults'] = [dict(id=x.get('id'), status=x.get('status')) for x in data.get('commandResults', [])[-50:]
                                if isinstance(x, dict) and x.get('status') in ('added', 'exists')]
    result['macReplies'] = [dict(id=x['id'], text=x['text'], at=x['at'], avatar=x.get('avatar', 'booth_heart') if x.get('avatar', 'booth_heart') in AVATARS else 'booth_heart') for x in data.get('macReplies', [])[-200:]
                            if isinstance(x, dict) and isinstance(x.get('id'), str) and isinstance(x.get('text'), str)
                            and isinstance(x.get('at'), int) and not isinstance(x.get('at'), bool) and 0 < len(x['text']) <= 160 and shift_day(x['at']) == today]
    result['replies'] = [dict(id=x['id'], text=x['text'], at=x['at'], avatar=x.get('avatar', 'booth_heart') if x.get('avatar', 'booth_heart') in AVATARS else 'booth_heart') for x in data.get('replies', [])[-200:]
                         if isinstance(x, dict) and isinstance(x.get('id'), str) and isinstance(x.get('text'), str)
                         and isinstance(x.get('at'), int) and not isinstance(x.get('at'), bool) and 0 < len(x['text']) <= 160 and shift_day(x['at']) == today]
    result['replyReceipts'] = [dict(id=x['id'], status=x['status'], at=x['at']) for x in data.get('replyReceipts', [])[-200:]
                               if isinstance(x, dict) and isinstance(x.get('id'), str) and x.get('status') in ('delivered', 'seen') and isinstance(x.get('at'), int) and not isinstance(x.get('at'), bool) and shift_day(x['at']) == today]
    typing = data.get('vaduTypingUntil', 0)
    if isinstance(typing, int) and not isinstance(typing, bool) and now < typing <= now + 10000: result['vaduTypingUntil'] = typing
    eta = data.get('eta')
    if isinstance(eta, dict) and isinstance(eta.get('at'), (int, float)) and isinstance(eta.get('label'), str):
        result['eta'] = {'at': eta['at'], 'label': eta['label'][:50], 'name': str(eta.get('name', 'baby mashooka'))[:60], 'message': str(eta.get('message', ''))[:160]}
    if online:
        if isinstance(p.get('callName'), str): result['callName'] = p['callName'][:240]
        if isinstance(p.get('longEvent'), bool): result['longEvent'] = p['longEvent']
        for key in ('start', 'idle', 'next', 'left', 'mine', 'ended', 'low', 'high'):
            value = p.get(key)
            if isinstance(value, (int, float)):
                result[key] = value
    return result
