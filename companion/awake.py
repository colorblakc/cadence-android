"""Keep the Mac from falling asleep during a working shift, so the phones don't lose it."""
import datetime as dt
import os
import re
import subprocess

from bridge import local

EARLY = dt.timedelta(minutes=30)
OFF = ('paid_leave', 'personal_leave', 'public_holiday')


def _clock(value, default):
    if not isinstance(value, str) or not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', value):
        value = default
    return dt.time.fromisoformat(value)


def working(ledger, day, unreadable=()):
    if day.isoformat() in unreadable:
        return True  # it may have been overtime, and sleeping through a shift is the worse mistake
    kind = ((ledger.get('days') or {}).get(day.isoformat()) or {}).get('type')
    return kind == 'overtime' or (kind not in OFF and day.weekday() < 5)


def needed(ledger, now, unreadable=()):
    """Is it between half an hour before a working shift and its end? A day whose entry can't be read counts as working."""
    shift = ledger.get('shift') or {}
    start, end = _clock(shift.get('start'), '18:30'), _clock(shift.get('end'), '04:00')
    moment = local(now).replace(tzinfo=None)
    for day in (moment.date() - dt.timedelta(days=1), moment.date()):
        begins = dt.datetime.combine(day, start)
        ends = dt.datetime.combine(day if end > start else day + dt.timedelta(days=1), end)
        if begins - EARLY <= moment < ends and working(ledger, day, unreadable):
            return True
    return False


class Keeper:
    """Runs caffeinate while it is needed. It ends with this process, so it can never be left behind."""

    def __init__(self):
        self.process = None

    def update(self, wanted):
        running = self.process is not None and self.process.poll() is None
        if wanted and not running:
            self.process = subprocess.Popen(['/usr/bin/caffeinate', '-i', '-w', str(os.getpid())])
        elif not wanted and running:
            self.process.terminate()
            self.process.wait(timeout=5)
            self.process = None
