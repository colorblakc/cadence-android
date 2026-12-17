"""Read-only companion. Serve this loopback port through Tailscale Serve."""
import datetime as dt
import hmac
import json
import os
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'dashboard/data/rt-data.json'
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def local(ms):
    return dt.datetime.fromtimestamp(ms / 1000, IST)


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
    return dict(accrued=min(12, months)*annual/12, used=used, annual=annual, cycle=cycle)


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
        a, b = calls.get(key, (start, end))
        calls[key] = min(a, start), max(b, end)
    result = dict(seen=seen, finished=data.get("finished", 0), online=online, calls=sorted(calls.values(), reverse=True),
                  leave=leave(data.get('ledger', {}), local(now).date().isoformat()))
    if online:
        for key in ('start', 'idle', 'next', 'left', 'mine', 'ended', 'low', 'high'):
            value = p.get(key)
            if isinstance(value, (int, float)):
                result[key] = value
    return result


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != '/status' or not hmac.compare_digest(
                self.headers.get('Authorization', '').encode(), self.server.auth):
            return self.send_error(403)
        try:
            body = json.dumps(snapshot(json.loads(DATA.read_text()), int(time.time()*1000))).encode()
        except (OSError, ValueError, TypeError, AttributeError):
            return self.send_error(503)
        self.send_response(200)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    key = Path.home() / 'Library/Application Support/Cadence/phone.key'
    key.parent.mkdir(parents=True, exist_ok=True)
    if not key.exists():
        with os.fdopen(os.open(key, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'w') as f:
            f.write(secrets.token_urlsafe(32))
    token = key.read_text().strip()
    assert len(token) >= 40
    server = ThreadingHTTPServer(('127.0.0.1', 17833), Handler)
    server.auth = ('Bearer ' + token).encode()
    server.serve_forever()
