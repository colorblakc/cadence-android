#!/usr/bin/env python3
"""Local server for the Cadence dashboard.

Serves the dashboard on http://127.0.0.1:17832 and stores everything in
data/rt-data.json next to this file. Only this machine can reach it.

  python3 dashboard/server.py
"""
import datetime
import json
import re
import os
import sys
import threading
import time
import uuid
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HOST, PORT = "127.0.0.1", 17832
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
DATA_FILE = os.path.join(DATA_DIR, "rt-data.json")
SCRIPTS = ("cadence-hud.user.js", "tempo.user.js")
ELITE_URL = "http://127.0.0.1:17831/data"
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
LOCK = threading.Lock()
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
REPLY_AVATARS = {"corner", "side", "bottom", "top", "tilt", "closeup", "half", "booth_heart", "booth_surprised", "booth_worried", "booth_question", "booth_thought", "booth_soft"}
CHAT_REACTIONS = {"❤️", "🫶", "🥺", "😘", "😂", "🫂", ""}
UUID4_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def shift_day(ms):
    return (datetime.datetime.fromtimestamp(ms / 1000, IST) - datetime.timedelta(hours=5)).date()


def idle_since(data, previous, now_ms):
    """When the current idle stretch began.

    Worked out from what was actually recorded, so a quiet HUD (Mac asleep, tab throttled,
    page reloaded) never restarts it: the last work of this shift day, else tonight's shift
    start, else (before the shift) the first time the HUD was seen idle today.
    """
    today = shift_day(now_ms)

    def this_shift(ms):
        return isinstance(ms, (int, float)) and 0 < ms <= now_ms and shift_day(ms) == today

    ended = [r.get("end") for r in data.get("history", []) if isinstance(r, dict)] + [data.get("finished")]
    ended = [ms for ms in ended if this_shift(ms)]
    if ended:
        return int(max(ended))
    ledger = data.get("ledger")
    shift = ledger.get("shift") if isinstance(ledger, dict) else None
    start = str((shift or {}).get("start") or "")
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", start):
        start = "18:30"
    shift_start = int(datetime.datetime.combine(today, datetime.time.fromisoformat(start), IST).timestamp() * 1000)
    if now_ms >= shift_start:
        return shift_start
    seen = previous.get("idle") if isinstance(previous, dict) else None
    return int(seen) if this_shift(seen) else now_ms


def prune_chat(data, now_ms):
    today = shift_day(now_ms)
    today_key = today.isoformat()
    changed = False

    def same_day(item):
        at = item.get("at") if isinstance(item, dict) else None
        return isinstance(at, int) and not isinstance(at, bool) and at > 0 and shift_day(at) == today

    rolled = isinstance(data.get("chatDay"), str) and data.get("chatDay") != today_key
    for key in ("replies", "macReplies"):
        items = data.get(key)
        if isinstance(items, list):
            kept = [x for x in items if same_day(x)]
            if len(kept) != len(items):
                data[key] = kept
                changed = True

    if isinstance(data.get("reply"), dict) and not same_day(data["reply"]):
        data.pop("reply", None)
        changed = True

    for receipt_key in ("replyReceipts", "macReplyReceipts"):
        receipts = data.get(receipt_key)
        if isinstance(receipts, list):
            kept_r = [r for r in receipts if same_day(r)]
            if len(kept_r) != len(receipts):
                data[receipt_key] = kept_r
                changed = True

    if rolled or changed:
        if isinstance(data.get("replyIds"), list):
            keep_r = {x.get("id") for x in data.get("replies", []) if isinstance(x, dict)}
            new_r_ids = [cid for cid in data["replyIds"] if cid in keep_r]
            if len(new_r_ids) != len(data["replyIds"]):
                data["replyIds"] = new_r_ids
                changed = True
        if isinstance(data.get("macReplyIds"), list):
            keep_m = {x.get("id") for x in data.get("macReplies", []) if isinstance(x, dict)}
            new_m_ids = [cid for cid in data["macReplyIds"] if cid in keep_m]
            if len(new_m_ids) != len(data["macReplyIds"]):
                data["macReplyIds"] = new_m_ids
                changed = True
        if rolled and data.get("vaduTypingUntil"):
            data["vaduTypingUntil"] = 0
            changed = True

    if isinstance(data.get("chatReactions"), dict):
        live_ids = {x.get("id") for x in data.get("replies", []) if isinstance(x, dict) and x.get("id")}
        live_ids |= {x.get("id") for x in data.get("macReplies", []) if isinstance(x, dict) and x.get("id")}
        if isinstance(data.get("reply"), dict) and data["reply"].get("id"):
            live_ids.add(data["reply"]["id"])
        old_rx = data["chatReactions"]
        kept_rx = {k: v for k, v in old_rx.items() if k in live_ids and isinstance(v, dict) and v}
        if len(kept_rx) != len(old_rx):
            data["chatReactions"] = kept_rx
            changed = True

    if data.get("chatDay") != today_key:
        data["chatDay"] = today_key
        changed = True
    return changed


def empty():
    return {
        "version": 1,
        "updatedAt": 0,
        "history": [],
        "live": None,
        "ledger": {
            "seasonConfig": {"start": "", "end": "", "next": "", "timeZone": "IST"},
            "profile": {"contractStart": "", "annualPaidLeave": 12},
            "days": {},
            "shift": {"start": "18:30", "end": "04:00"},
        },
    }


def read_data():
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        data = empty()
    base = empty()
    for k, v in base.items():
        data.setdefault(k, v)
    return data


def write_data(data):
    os.makedirs(DATA_DIR, exist_ok=True)
    data["updatedAt"] = int(time.time() * 1000)
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DATA_FILE)


def record_id(r):
    return str(r.get("id") or f"{r.get('ws', '')}|{r.get('start', '')}")


TIME_HHMM_RE = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d")
DATE_ISO_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
LEAVE_TYPES_LEGACY = ("paid_leave", "personal_leave")
LEAVE_TYPES_ALL = ("paid_leave", "personal_leave", "public_holiday", "overtime")


def _valid_iso_date(val):
    if not isinstance(val, str) or not DATE_ISO_RE.fullmatch(val):
        return False
    try:
        datetime.date.fromisoformat(val)
        return True
    except ValueError:
        return False


def _valid_clean_str(val, max_len):
    return isinstance(val, str) and len(val) <= max_len and not any(ord(c) < 32 for c in val)


def _sanitize_reply_to(val):
    if val is None:
        return None
    if not isinstance(val, dict):
        raise ValueError("invalid replyTo")
    rid = val.get("id")
    sender = val.get("from")
    text = val.get("text")
    if (not _valid_clean_str(rid, 80) or not rid.strip()
            or sender not in ("jaanu", "vadu")
            or not _valid_clean_str(text, 160) or not text.strip()):
        raise ValueError("invalid replyTo")
    return {"id": rid.strip(), "from": sender, "text": text.strip()}


def _prepare_command(command):
    if not isinstance(command, dict):
        raise ValueError("invalid command")
    cid = command.get("id")
    if not isinstance(cid, str) or not UUID4_RE.fullmatch(cid):
        raise ValueError("invalid command id")
    has_action = "action" in command and command.get("action") is not None
    action = command.get("action") if has_action else "add_leave"
    legacy = not has_action

    if action == "add_leave":
        day = command.get("day")
        kind = command.get("type")
        note = command.get("note") if (legacy or "note" in command) else ""
        replace = command.get("replace")
        allowed_types = LEAVE_TYPES_LEGACY if legacy else LEAVE_TYPES_ALL
        if (not _valid_iso_date(day) or kind not in allowed_types
                or not _valid_clean_str(note, 240)
                or (replace is not None and not isinstance(replace, bool))):
            raise ValueError("invalid leave entry")
        clean_note = note.strip()
        do_replace = bool(replace) and not legacy

        def apply_fn(ledger):
            days = ledger.setdefault("days", {})
            if day in days and not do_replace:
                return "exists"
            days[day] = {"type": kind, "label": clean_note}
            return "added"

        return cid, action, apply_fn

    if action == "delete_leave":
        day = command.get("day")
        if not _valid_iso_date(day):
            raise ValueError("invalid date")

        def apply_fn(ledger):
            days = ledger.setdefault("days", {})
            if day in days:
                entry = days.pop(day)
                history = ledger.setdefault("deletionHistory", [])
                if not isinstance(history, list):
                    history = []
                    ledger["deletionHistory"] = history
                history.append({
                    "id": cid,
                    "day": day,
                    "type": entry.get("type", "paid_leave") if isinstance(entry, dict) else "paid_leave",
                    "label": str(entry.get("label") or "")[:240] if isinstance(entry, dict) else "",
                    "deletedAt": int(time.time() * 1000),
                    "source": "phone",
                })
                ledger["deletionHistory"] = history[-200:]
                return "deleted"
            return "missing"

        return cid, action, apply_fn

    if action == "restore_leave":
        day = command.get("day")
        history_id = command.get("historyId")
        if not _valid_iso_date(day):
            raise ValueError("invalid date")
        if history_id is not None and (not isinstance(history_id, str) or len(history_id) > 80):
            raise ValueError("invalid historyId")

        def apply_fn(ledger):
            days = ledger.setdefault("days", {})
            history = ledger.get("deletionHistory")
            if not isinstance(history, list):
                return "missing"
            idx = None
            for i in range(len(history) - 1, -1, -1):
                item = history[i]
                if not isinstance(item, dict):
                    continue
                if history_id and item.get("id") == history_id:
                    idx = i
                    break
                if not history_id and item.get("day") == day:
                    idx = i
                    break
            if idx is None:
                return "missing"
            item = history[idx]
            target_day = item.get("day") or day
            if not _valid_iso_date(target_day):
                return "missing"
            if target_day in days:
                return "exists"
            history.pop(idx)
            days[target_day] = {
                "type": item.get("type") if item.get("type") in LEAVE_TYPES_ALL else "paid_leave",
                "label": str(item.get("label") or "")[:240],
            }
            return "restored"

        return cid, action, apply_fn

    if action == "save_season":
        season = command.get("season")
        if not isinstance(season, dict):
            raise ValueError("invalid season")
        start = season.get("start")
        end = season.get("end")
        if not ((start == "" or _valid_iso_date(start)) and (end == "" or _valid_iso_date(end))):
            raise ValueError("invalid season dates")
        if start and end and end < start:
            raise ValueError("invalid season range")
        has_target = "target" in season and season.get("target") is not None
        if has_target and not _valid_clean_str(season["target"], 40):
            raise ValueError("invalid season target")
        has_next = "next" in season and season.get("next") is not None
        nxt = season.get("next") if has_next else None
        if has_next and not (nxt == "" or _valid_iso_date(nxt)):
            raise ValueError("invalid next season date")
        if has_next and nxt and end and nxt <= end:
            raise ValueError("invalid next season range")
        has_tz = "timeZone" in season and season.get("timeZone") is not None
        tz = season.get("timeZone") if has_tz else None
        if has_tz and tz not in ("IST", "ET"):
            raise ValueError("invalid season timeZone")

        def apply_fn(ledger):
            cfg = dict(ledger.get("seasonConfig") or {})
            cfg["start"] = start
            cfg["end"] = end
            if has_next:
                cfg["next"] = nxt
            if has_tz:
                cfg["timeZone"] = tz
            if has_target:
                cfg["target"] = season["target"].strip()
            ledger["seasonConfig"] = cfg
            return "saved"

        return cid, action, apply_fn

    if action == "save_shift":
        shift = command.get("shift")
        if not isinstance(shift, dict):
            raise ValueError("invalid shift")
        start = shift.get("start")
        end = shift.get("end")
        if not (isinstance(start, str) and TIME_HHMM_RE.fullmatch(start)
                and isinstance(end, str) and TIME_HHMM_RE.fullmatch(end)):
            raise ValueError("invalid shift times")

        def apply_fn(ledger):
            ledger["shift"] = {"start": start, "end": end}
            return "saved"

        return cid, action, apply_fn

    if action == "save_contract":
        profile = command.get("profile")
        if not isinstance(profile, dict):
            raise ValueError("invalid profile")
        cs = profile.get("contractStart")
        annual = profile.get("annualPaidLeave")
        if (not _valid_iso_date(cs)
                or not isinstance(annual, int) or isinstance(annual, bool)
                or not (0 <= annual <= 60)):
            raise ValueError("invalid contract profile")

        def apply_fn(ledger):
            ledger["profile"] = {"contractStart": cs, "annualPaidLeave": annual}
            return "saved"

        return cid, action, apply_fn

    raise ValueError("unsupported command action")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or "") and not self.path.startswith("/api/data"):
            sys.stderr.write("%s %s\n" % (self.command, self.path))

    def end_headers(self):
        if not (self.path or "").startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # --- guards -------------------------------------------------------
    def host_ok(self):
        return self.headers.get("Host", "") in ALLOWED_HOSTS

    def write_ok(self):
        # A custom header can't be sent cross-site without a CORS preflight,
        # which this server never approves. The HUD sends it via
        # GM_xmlhttpRequest; the dashboard sends it same-origin.
        return self.host_ok() and self.headers.get("X-RT") == "1"

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 20_000_000:
            return None
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    # --- routes -------------------------------------------------------
    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if not self.host_ok():
            return self.send_json({"error": "bad host"}, 403)
        if self.path == "/api/reply":
            with LOCK:
                data = read_data()
                if prune_chat(data, int(time.time() * 1000)):
                    write_data(data)
                return self.send_json({
                    "replies": data.get("replies", [data["reply"]] if data.get("reply") else []),
                    "macReplies": data.get("macReplies", []),
                    "macReplyReceipts": data.get("macReplyReceipts", []),
                    "chatReactions": data.get("chatReactions") if isinstance(data.get("chatReactions"), dict) else {},
                })
        if self.path.startswith("/api/data"):
            with LOCK:
                data = read_data()
                if prune_chat(data, int(time.time() * 1000)):
                    write_data(data)
                return self.send_json(data)
        if self.path.startswith("/api/health"):
            return self.send_json({"ok": True})
        if self.path.startswith("/api/elite"):
            try:
                with urllib.request.urlopen(ELITE_URL, timeout=4) as r:
                    return self.send_json(json.loads(r.read().decode("utf-8")))
            except Exception as e:  # noqa: BLE001
                return self.send_json({"error": f"Elite HUD ledger not reachable at {ELITE_URL} ({e.__class__.__name__})"}, 502)
        if self.path.startswith("/data/"):
            return self.send_json({"error": "not found"}, 404)
        # Install / update links for the userscripts, straight from the project folder.
        name = self.path.split("?")[0].lstrip("/")
        if name in SCRIPTS:
            body = open(os.path.join(os.path.dirname(ROOT), name), "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path in ("/", ""):
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        if not self.write_ok():
            return self.send_json({"error": "forbidden"}, 403)
        body = self.read_body()
        if body is None:
            return self.send_json({"error": "bad json"}, 400)
        if self.path == "/api/reply":
            avatar = body.get("avatar", "booth_heart") if isinstance(body, dict) else None
            cid, text, at = (body.get(k) for k in ("id", "text", "at")) if isinstance(body, dict) else (None, None, None)
            try:
                reply_to = _sanitize_reply_to(body.get("replyTo")) if isinstance(body, dict) else None
            except ValueError:
                return self.send_json({"error": "invalid reply"}, 400)
            if (not isinstance(cid, str) or not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", cid)
                    or not isinstance(avatar, str) or avatar not in REPLY_AVATARS
                    or not isinstance(text, str) or not text.strip() or len(text) > 160
                    or any(ord(c) < 32 and c not in "\n\t" for c in text)
                    or not isinstance(at, int) or isinstance(at, bool) or at <= 0):
                return self.send_json({"error": "invalid reply"}, 400)
            with LOCK:
                data = read_data()
                now_ms = int(time.time() * 1000)
                pruned = prune_chat(data, now_ms)
                ids = data.setdefault("replyIds", [])
                if cid not in ids:
                    entry = {"id": cid, "text": text.strip(), "at": at, "avatar": avatar}
                    if reply_to is not None:
                        entry["replyTo"] = reply_to
                    data["reply"] = entry
                    data["replies"] = (data.get("replies", []) + [entry])[-200:]
                    data["replyIds"] = (ids + [cid])[-200:]
                    prune_chat(data, now_ms)
                    write_data(data)
                elif pruned:
                    write_data(data)
            return self.send_json({"ok": True})
        if self.path == "/api/reply-receipt":
            cid = body.get("id") if isinstance(body, dict) else None
            state = body.get("state") if isinstance(body, dict) else None
            if not isinstance(cid, str) or not re.fullmatch(r"[0-9a-f-]{36}", cid) or state not in ("delivered", "seen", "typing", "stopped"):
                return self.send_json({"error": "invalid receipt"}, 400)
            with LOCK:
                data = read_data()
                if cid not in data.get("replyIds", []):
                    return self.send_json({"error": "unknown reply"}, 404)
                now = int(time.time()*1000)
                receipts = data.setdefault("replyReceipts", [])
                existing = next((x for x in receipts if x.get("id") == cid), None)
                if state in ("delivered", "seen"):
                    if existing is None:
                        receipts.append({"id": cid, "status": state, "at": now})
                    elif state == "seen" and existing.get("status") != "seen":
                        existing.update(status="seen", at=now)
                    data["replyReceipts"] = receipts[-200:]
                elif state == "typing":
                    data["vaduTypingUntil"] = now + 8000
                else:
                    data["vaduTypingUntil"] = 0
                write_data(data)
            return self.send_json({"ok": True})
        if self.path == "/api/leave-command":
            try:
                cid, action, apply_fn = _prepare_command(body)
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 400)
            with LOCK:
                data = read_data()
                results = data.setdefault("commandResults", [])
                existing = next((r for r in results if isinstance(r, dict) and r.get("id") == cid), None)
                if existing is None:
                    ledger = data.setdefault("ledger", {})
                    status = apply_fn(ledger)
                    existing = {"id": cid, "status": status, "action": action, "at": int(time.time() * 1000)}
                    results.append(existing)
                    data["commandResults"] = results[-200:]
                    write_data(data)
            return self.send_json({"ok": True, "status": existing["status"], "action": existing.get("action", action)})
        if self.path == "/api/mac-reply":
            if not isinstance(body, dict):
                return self.send_json({"error": "invalid message"}, 400)
            cid = body.get("id")
            if cid is not None and (not isinstance(cid, str) or not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", cid)):
                return self.send_json({"error": "invalid message id"}, 400)
            try:
                reply_to = _sanitize_reply_to(body.get("replyTo"))
            except ValueError:
                return self.send_json({"error": "invalid replyTo"}, 400)
            text = body.get("text")
            avatar = body.get("avatar", "booth_heart")
            if avatar is None:
                avatar = "booth_heart"
            if not isinstance(avatar, str) or avatar not in REPLY_AVATARS or not isinstance(text, str) or not text.strip() or len(text) > 160 or any(ord(c) < 32 and c not in "\n\t" for c in text):
                return self.send_json({"error": "invalid message"}, 400)
            msg_id = cid or str(uuid.uuid4())
            with LOCK:
                data = read_data()
                now_ms = int(time.time() * 1000)
                pruned = prune_chat(data, now_ms)
                mac_ids = data.setdefault("macReplyIds", [])
                existing_replies = data.get("macReplies", [])
                if msg_id not in mac_ids and not any(isinstance(m, dict) and m.get("id") == msg_id for m in existing_replies):
                    message = {"id": msg_id, "text": text.strip(), "at": now_ms, "avatar": avatar}
                    if reply_to is not None:
                        message["replyTo"] = reply_to
                    data["macReplies"] = (existing_replies + [message])[-200:]
                    data["macReplyIds"] = (mac_ids + [msg_id])[-200:]
                    data["vaduTypingUntil"] = 0
                    write_data(data)
                elif pruned:
                    write_data(data)
            return self.send_json({"ok": True})
        if self.path in ("/api/chat-react", "/api/reply-react"):
            sender = "vadu" if self.path == "/api/chat-react" else "jaanu"
            return self._handle_chat_react(body, sender)
        if self.path == "/api/mac-reply-receipt":
            if not isinstance(body, dict):
                return self.send_json({"error": "invalid receipt"}, 400)
            state = body.get("state")
            if "ids" in body:
                raw_ids = body.get("ids")
            elif "id" in body:
                raw_ids = [body.get("id")]
            else:
                raw_ids = None
            if (state not in ("delivered", "seen")
                    or not isinstance(raw_ids, list)
                    or not (1 <= len(raw_ids) <= 50)
                    or not all(isinstance(x, str) and UUID4_RE.fullmatch(x) for x in raw_ids)):
                return self.send_json({"error": "invalid receipt"}, 400)
            with LOCK:
                data = read_data()
                known_ids = set(data.get("macReplyIds", [])) | {
                    m.get("id") for m in data.get("macReplies", [])
                    if isinstance(m, dict) and isinstance(m.get("id"), str)
                }
                matched_ids = []
                seen_ids = set()
                for cid in raw_ids:
                    if cid in known_ids and cid not in seen_ids:
                        seen_ids.add(cid)
                        matched_ids.append(cid)
                now = int(time.time() * 1000)
                receipts = data.setdefault("macReplyReceipts", [])
                by_id = {x.get("id"): x for x in receipts if isinstance(x, dict) and isinstance(x.get("id"), str)}
                changed = False
                for cid in matched_ids:
                    existing = by_id.get(cid)
                    if existing is None:
                        entry = {"id": cid, "status": state, "at": now}
                        receipts.append(entry)
                        by_id[cid] = entry
                        changed = True
                    elif state == "seen" and existing.get("status") != "seen":
                        existing.update(status="seen", at=now)
                        changed = True
                if changed:
                    data["macReplyReceipts"] = receipts[-200:]
                    write_data(data)
            return self.send_json({"ok": True})
        if self.path == "/api/eta":
            duration = body.get("duration") if isinstance(body, dict) else None
            if duration not in ("<1 hour", "1–2 hours", "2–3 hours", "3–4 hours", "4+ hours"):
                return self.send_json({"error": "invalid duration"}, 400)
            name = body.get("name", "baby mashooka")
            message = body.get("message", "")
            if (not isinstance(name, str) or not name.strip() or len(name) > 60
                    or not isinstance(message, str) or len(message) > 160
                    or any(ord(ch) < 32 or ch in "<>" for ch in name + message)):
                return self.send_json({"error": "invalid message"}, 400)
            with LOCK:
                data = read_data()
                data["eta"] = {"label": duration, "name": name.strip(), "message": message.strip(), "at": int(time.time() * 1000)}
                write_data(data)
            return self.send_json({"ok": True})
        if self.path.startswith("/api/history"):
            recs = body.get("records") if isinstance(body, dict) else None
            if not isinstance(recs, list):
                return self.send_json({"error": "records must be a list"}, 400)
            with LOCK:
                data = read_data()
                seen = {record_id(r): i for i, r in enumerate(data["history"])}
                added = 0
                for r in recs:
                    if not isinstance(r, dict) or not r.get("start"):
                        continue
                    rid = record_id(r)
                    r["id"] = rid
                    if rid in seen:
                        data["history"][seen[rid]] = r
                    else:
                        seen[rid] = len(data["history"])
                        data["history"].append(r)
                        added += 1
                data["history"].sort(key=lambda r: r.get("start", 0))
                write_data(data)
            return self.send_json({"ok": True, "added": added, "total": len(data["history"])})
        if self.path.startswith("/api/live"):
            with LOCK:
                data = read_data()
                data["live"] = body.get("live") if isinstance(body, dict) else None
                now = int(time.time() * 1000)
                prune_chat(data, now)
                state = body.get("presence") if isinstance(body, dict) else None
                previous = data.get("presence") or {}
                last_presence, idle = previous, None
                if now - data.get("hudSeen", 0) >= 45000 or not isinstance(state, dict):
                    data.pop("activeSince", None)
                    previous = {}
                if isinstance(state, dict):
                    if state.get("start"):
                        data["activeSince"] = state["start"]
                    elif state.get("portalIdle") and data.pop("activeSince", None):
                        data["finished"] = now
                    if not state.get("start"):
                        idle = state["idle"] = idle_since(data, last_presence, now)
                    data["presence"] = state
                else:
                    data.pop("presence", None)
                # The HUD pings every few seconds even between sets; remember when, so the
                # dashboard can tell "running and idle" from "not running".
                data["hudSeen"] = int(time.time() * 1000)
                if data["live"]:
                    data["live"]["at"] = int(time.time() * 1000)
                write_data(data)
            return self.send_json({"ok": True, "idle": idle} if idle else {"ok": True})
        return self.send_json({"error": "not found"}, 404)

    def _handle_chat_react(self, body, sender):
        if not isinstance(body, dict):
            return self.send_json({"error": "invalid reaction"}, 400)
        target_id = body.get("targetId")
        emoji = body.get("emoji")
        if (not _valid_clean_str(target_id, 80) or not target_id.strip()
                or not isinstance(emoji, str) or emoji not in CHAT_REACTIONS):
            return self.send_json({"error": "invalid reaction"}, 400)
        target_id = target_id.strip()
        with LOCK:
            data = read_data()
            pruned = prune_chat(data, int(time.time() * 1000))
            known_ids = {x for x in data.get("replyIds", []) if isinstance(x, str)}
            known_ids |= {x for x in data.get("macReplyIds", []) if isinstance(x, str)}
            known_ids |= {m.get("id") for m in data.get("replies", []) if isinstance(m, dict) and isinstance(m.get("id"), str)}
            known_ids |= {m.get("id") for m in data.get("macReplies", []) if isinstance(m, dict) and isinstance(m.get("id"), str)}
            if isinstance(data.get("reply"), dict) and isinstance(data["reply"].get("id"), str):
                known_ids.add(data["reply"]["id"])
            if target_id not in known_ids:
                if pruned:
                    write_data(data)
                return self.send_json({"error": "unknown target message"}, 404)
            reactions = data.setdefault("chatReactions", {})
            if not isinstance(reactions, dict):
                reactions = {}
                data["chatReactions"] = reactions
            entry = reactions.get(target_id)
            if not isinstance(entry, dict):
                entry = {}
            if emoji == "":
                entry.pop(sender, None)
                if not entry:
                    reactions.pop(target_id, None)
                else:
                    reactions[target_id] = entry
            else:
                entry[sender] = emoji
                reactions[target_id] = entry
            write_data(data)
        return self.send_json({"ok": True})

    def do_PUT(self):
        if not self.write_ok():
            return self.send_json({"error": "forbidden"}, 403)
        body = self.read_body()
        if not self.path.startswith("/api/ledger") or not isinstance(body, dict):
            return self.send_json({"error": "bad request"}, 400)
        with LOCK:
            data = read_data()
            led = data["ledger"]
            for key in ("seasonConfig", "profile", "days", "shift"):
                if isinstance(body.get(key), dict):
                    led[key] = body[key]
            if isinstance(body.get("deletionHistory"), list):
                led["deletionHistory"] = [
                    x for x in body["deletionHistory"][-200:]
                    if isinstance(x, dict) and _valid_iso_date(x.get("day"))
                ]
            write_data(data)
        return self.send_json({"ok": True, "ledger": led})


def main():
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Cadence → http://{HOST}:{PORT}  (data: {DATA_FILE})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
