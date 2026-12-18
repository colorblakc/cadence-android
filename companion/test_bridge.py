"""Run with python3 companion/test_bridge.py. No real dashboard files or network."""
import datetime as dt
import hashlib
import io
import json
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT), str(ROOT.parent)]
import bridge
from dashboard import server


class CompanionTests(unittest.TestCase):
    def setUp(self):
        self.data = server.empty()
        self.now = 1800000000000

    def heartbeat(self, start=0, **fields):
        self.now += 5000
        request = Mock(path='/api/live')
        request.read_body.return_value = dict(presence=dict(start=start, **fields))
        with patch.object(server, 'read_data', return_value=self.data), \
             patch.object(server, 'write_data') as save, \
             patch.object(server.time, 'time', return_value=self.now / 1000):
            server.Handler.do_POST(request)
            save.assert_called_once()
            self.data = save.call_args[0][0]
        return bridge.snapshot(self.data, self.now)

    def test_finish_once_only_when_portal_clears(self):
        self.assertFalse(self.heartbeat(portalIdle=True)['finished'])
        start = self.now
        self.heartbeat(start, ended=False)
        finishing = self.heartbeat(start, ended=True, left=5, low=90, high=120)
        self.assertEqual(finishing['start'], start)
        self.assertEqual(finishing['left'], 5)
        self.assertFalse(finishing['finished'])
        self.assertFalse(self.heartbeat(portalIdle=False)['finished'])
        first = self.heartbeat(portalIdle=True)
        self.assertEqual(first['finished'], self.now)
        later = self.heartbeat(portalIdle=True)
        self.assertEqual(first['finished'], later['finished'])
        self.assertEqual(first['idle'], later['idle'])

    def test_leave_command_is_idempotent_and_does_not_replace(self):
        command = {'id': '47d20df5-11b2-4e76-9440-445c3cb28811', 'day': '2026-12-20', 'type': 'paid_leave', 'note': 'Holiday'}
        request = Mock(path='/api/leave-command')
        request.read_body.return_value = command
        with patch.object(server, 'read_data', return_value=self.data), patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            self.assertEqual(self.data['ledger']['days'][command['day']]['label'], 'Holiday')
            server.Handler.do_POST(request)
            self.assertEqual(save.call_count, 1)
            request.read_body.return_value = dict(command, id='47d20df5-11b2-4e76-9440-445c3cb28812', note='Replacement')
            server.Handler.do_POST(request)
            self.assertEqual(self.data['ledger']['days'][command['day']]['label'], 'Holiday')
            self.assertEqual(self.data['commandResults'][-1]['status'], 'exists')

    def test_eta_endpoint_and_snapshot(self):
        request = Mock(path='/api/eta')
        request.read_body.return_value = {'duration': '2–3 hours', 'name': 'My sunshine 💗', 'message': 'Nearly there 🫶'}
        with patch.object(server, 'read_data', return_value=self.data), \
             patch.object(server, 'write_data') as save, \
             patch.object(server.time, 'time', return_value=self.now / 1000):
            server.Handler.do_POST(request)
            save.assert_called_once()
        self.assertEqual(bridge.snapshot(self.data, self.now)['eta'],
                         {'at': self.now, 'label': '2–3 hours', 'name': 'My sunshine 💗', 'message': 'Nearly there 🫶'})
        request.read_body.return_value = {'duration': '2–3 hours', 'name': '<script>'}
        with patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            save.assert_not_called()
        request.read_body.return_value = {'duration': 'untrusted'}
        with patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            save.assert_not_called()

    def test_partner_replies_survive_offline_and_are_bounded(self):
        self.data['macReplies'] = [{'id': str(i), 'text': 'Miss you 🫶', 'at': self.now+i} for i in range(210)]
        state = bridge.snapshot(self.data, self.now)
        self.assertFalse(state['online'])
        self.assertEqual(len(state['macReplies']), 200)
        self.assertEqual(state['macReplies'][-1]['text'], 'Miss you 🫶')
        self.assertEqual(state['macReplies'][0]['id'], '10')

    def test_mac_reply_roundtrip_and_limit(self):
        request = Mock(path='/api/mac-reply')
        request.read_body.return_value = {'text': 'Miss you 🫶', 'avatar': 'booth_worried'}
        with patch.object(server, 'read_data', return_value=self.data), patch.object(server, 'write_data') as save, patch.object(server.time, 'time', return_value=self.now / 1000):
            server.Handler.do_POST(request)
            save.assert_called_once()
        self.assertEqual(bridge.snapshot(self.data, self.now)['macReplies'][0]['text'], 'Miss you 🫶')
        self.assertEqual(bridge.snapshot(self.data, self.now)['macReplies'][0]['avatar'], 'booth_worried')
        request.read_body.return_value = {'text':'Hi', 'avatar':'../bad'}
        with patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            save.assert_not_called()
        request.read_body.return_value = {'text': 'x' * 161}
        with patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            save.assert_not_called()

    def test_receipt_is_monotonic_and_typing_expires(self):
        cid = '47d20df5-11b2-4e76-9440-445c3cb28811'
        self.data['replyIds'] = [cid]
        request = Mock(path='/api/reply-receipt')
        with patch.object(server, 'read_data', return_value=self.data), patch.object(server, 'write_data'), patch.object(server.time, 'time', return_value=self.now/1000):
            for state in ('delivered', 'seen', 'delivered', 'typing'):
                request.read_body.return_value = {'id': cid, 'state': state}
                server.Handler.do_POST(request)
        snapshot = bridge.snapshot(self.data, self.now)
        self.assertEqual(snapshot['replyReceipts'][0]['status'], 'seen')
        self.assertGreater(snapshot['vaduTypingUntil'], self.now)
        self.assertNotIn('vaduTypingUntil', bridge.snapshot(self.data, self.now+9000))

    def test_call_information_only_on_fresh_heartbeat(self):
        state = self.heartbeat(callName='Example call', longEvent=True)
        self.assertEqual(state['callName'], 'Example call')
        self.assertTrue(state['longEvent'])
        stale = bridge.snapshot(self.data, self.now + 60000)
        self.assertNotIn('callName', stale)
        self.assertNotIn('longEvent', stale)

    def test_reconnect_is_not_a_finish(self):
        self.heartbeat(self.now)
        self.now += 60000
        self.assertFalse(self.heartbeat(portalIdle=True)['finished'])

    def test_leave_snapshot_shares_requested_notes(self):
        self.data['ledger']['profile']['contractStart'] = '2026-01-01'
        today = bridge.local(self.now).date()
        future = (today + dt.timedelta(days=2)).isoformat()
        self.data['ledger']['days'][future] = dict(type='paid_leave', label='private note')
        result = self.heartbeat(portalIdle=True)['leave']
        self.assertEqual(result['upcoming'], [dict(day=future, type='paid_leave')])
        self.assertEqual(result['entries'][0]['note'], 'private note')

    def test_lost_heartbeat_is_offline(self):
        self.heartbeat(self.now, next=self.now + 120000)
        state = bridge.snapshot(self.data, self.now + 60000)
        self.assertFalse(state['online'])
        self.assertFalse(state['finished'])
        self.assertNotIn('start', state)
        self.assertNotIn('next', state)

    def test_group_sets_at_five_am_ist_without_private_fields(self):
        boundary = int(dt.datetime(2026, 12, 18, 5, tzinfo=bridge.IST).timestamp()*1000)
        self.data['history'] = [dict(ws='private-workspace', company='Example Company', audioSec=5,
                                     start=boundary+i, end=boundary+i+5000)
                                for i in (-20000, -10000, 0)]
        state = self.heartbeat(portalIdle=True, notes='secret')
        self.assertNotIn('private-workspace', json.dumps(state))
        self.assertNotIn('notes', json.dumps(state))
        self.assertEqual(state['calls'], [(boundary, boundary+5000, 'Example Company'),
                                          (boundary-20000, boundary-5000, 'Example Company')])

    def test_leave_credit_on_first_not_contract_day(self):
        ledger = dict(profile=dict(contractStart='2026-09-20', annualPaidLeave=18),
                      days={'2026-10-13':dict(type='paid_leave'),
                            '2026-12-05':dict(type='paid_leave')})
        self.assertEqual(bridge.leave(ledger, '2026-11-30')['accrued'], 4.5)
        result = bridge.leave(ledger, '2026-12-01')
        self.assertEqual(result['accrued'], 6)
        self.assertEqual(result['used'], 1)
        self.assertEqual(bridge.leave(ledger, '2027-09-01')['accrued'], 18)

    def test_snapshot_includes_shift_timings(self):
        state = bridge.snapshot(self.data, self.now)
        self.assertEqual(state['shiftStart'], '18:30')
        self.assertEqual(state['shiftEnd'], '04:00')
        self.data['ledger']['shift'] = {'start': '19:30', 'end': '05:00'}
        updated = bridge.snapshot(self.data, self.now)
        self.assertEqual(updated['shiftStart'], '19:30')
        self.assertEqual(updated['shiftEnd'], '05:00')

    def test_mac_reply_clears_typing_and_deduplicates_by_id(self):
        cid = str(uuid.uuid4())
        self.data['vaduTypingUntil'] = self.now + 8000
        request = Mock(path='/api/mac-reply')
        request.read_body.return_value = {'id': cid, 'text': 'On my way\nwith tea', 'avatar': 'booth_soft'}
        with patch.object(server, 'read_data', return_value=self.data), \
             patch.object(server, 'write_data') as save, \
             patch.object(server.time, 'time', return_value=self.now / 1000):
            server.Handler.do_POST(request)
            self.assertEqual(save.call_count, 1)
            self.assertEqual(self.data['vaduTypingUntil'], 0)
            self.assertEqual(len(self.data['macReplies']), 1)
            self.assertEqual(self.data['macReplies'][0]['id'], cid)
            self.assertEqual(self.data['macReplies'][0]['text'], 'On my way\nwith tea')
            # Retry with the same UUID must be idempotent.
            server.Handler.do_POST(request)
            self.assertEqual(save.call_count, 1)
            self.assertEqual(len(self.data['macReplies']), 1)
        request.read_body.return_value = {'id': 'not-a-uuid', 'text': 'Hi', 'avatar': 'booth_heart'}
        with patch.object(server, 'write_data') as save:
            server.Handler.do_POST(request)
            save.assert_not_called()

    def test_snapshot_ignores_boolean_receipt_at_and_typing(self):
        self.data['replyReceipts'] = [{'id': '1', 'status': 'seen', 'at': True}]
        self.data['vaduTypingUntil'] = True
        state = bridge.snapshot(self.data, self.now)
        self.assertEqual(state['replyReceipts'], [])
        self.assertNotIn('vaduTypingUntil', state)

    def dispatch_http(self, method, path, body=None):
        h = object.__new__(server.Handler)
        h.command = method
        h.path = path
        h.request_version = 'HTTP/1.1'
        raw = json.dumps(body).encode('utf-8') if body is not None else b''
        h.rfile = io.BytesIO(raw)
        h.wfile = io.BytesIO()
        h.headers = {'Host': f'127.0.0.1:{server.PORT}', 'Content-Length': str(len(raw)), 'X-RT': '1'}
        h._headers_buffer = []
        status_holder = []
        h.send_response = lambda code, msg=None: status_holder.append(code)
        h.send_header = lambda k, v: None
        h.end_headers = lambda: None
        if method == 'GET':
            server.Handler.do_GET(h)
        elif method == 'POST':
            server.Handler.do_POST(h)
        return status_holder[0], json.loads(h.wfile.getvalue().decode('utf-8'))

    def test_three_notes_distinct_avatars_and_receipt_flow(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            data_file = data_dir / 'rt-data.json'
            with patch.object(server, 'DATA_DIR', str(data_dir)), \
                 patch.object(server, 'DATA_FILE', str(data_file)):
                notes = [
                    {'id': str(uuid.uuid4()), 'text': 'First note', 'avatar': 'booth_heart', 'at': int(time.time() * 1000)},
                    {'id': str(uuid.uuid4()), 'text': 'Second\nmultiline note', 'avatar': 'booth_surprised', 'at': int(time.time() * 1000) + 1},
                    {'id': str(uuid.uuid4()), 'text': 'Third note', 'avatar': 'tilt', 'at': int(time.time() * 1000) + 2},
                ]
                for note in notes:
                    status, resp = self.dispatch_http('POST', '/api/reply', note)
                    self.assertEqual(status, 200)
                    self.assertTrue(resp['ok'])
                status, fetched = self.dispatch_http('GET', '/api/reply')
                self.assertEqual(status, 200)
                self.assertEqual([(r['id'], r['text'], r['avatar']) for r in fetched['replies']],
                                 [(n['id'], n['text'], n['avatar']) for n in notes])
                for state in ('delivered', 'seen', 'typing'):
                    status, resp = self.dispatch_http('POST', '/api/reply-receipt', {'id': notes[-1]['id'], 'state': state})
                    self.assertEqual(status, 200)
                    self.assertTrue(resp['ok'])
                snap = bridge.snapshot(server.read_data(), int(time.time() * 1000))
                self.assertEqual(snap['replyReceipts'][-1]['id'], notes[-1]['id'])
                self.assertEqual(snap['replyReceipts'][-1]['status'], 'seen')
                self.assertIn('vaduTypingUntil', snap)
                mac_id = str(uuid.uuid4())
                status, resp = self.dispatch_http('POST', '/api/mac-reply', {'id': mac_id, 'text': 'Got all three!', 'avatar': 'booth_soft'})
                self.assertEqual(status, 200)
                snap2 = bridge.snapshot(server.read_data(), int(time.time() * 1000))
                self.assertNotIn('vaduTypingUntil', snap2)
                self.assertEqual(snap2['macReplies'][-1]['id'], mac_id)
                self.assertEqual(snap2['macReplies'][-1]['avatar'], 'booth_soft')

    def test_mac_reply_receipt_monotonic_filter_and_get_reply(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            data_file = data_dir / 'rt-data.json'
            with patch.object(server, 'DATA_DIR', str(data_dir)), \
                 patch.object(server, 'DATA_FILE', str(data_file)):
                id1 = str(uuid.uuid4())
                id2 = str(uuid.uuid4())
                unknown_id = str(uuid.uuid4())
                self.assertEqual(self.dispatch_http('POST', '/api/mac-reply', {'id': id1, 'text': 'One', 'avatar': 'booth_heart'})[0], 200)
                self.assertEqual(self.dispatch_http('POST', '/api/mac-reply', {'id': id2, 'text': 'Two', 'avatar': 'booth_soft'})[0], 200)

                # Reject malformed payloads
                for bad in (
                    {'state': 'typing', 'ids': [id1]},
                    {'state': 'delivered', 'ids': []},
                    {'state': 'delivered', 'ids': [str(uuid.uuid4()) for _ in range(51)]},
                    {'state': 'delivered', 'ids': ['not-a-uuid']},
                    {'state': 'seen', 'id': '1234'},
                    'not-a-dict',
                ):
                    status, _ = self.dispatch_http('POST', '/api/mac-reply-receipt', bad)
                    self.assertEqual(status, 400)

                # Delivered updates known IDs and ignores unknown IDs
                status, resp = self.dispatch_http('POST', '/api/mac-reply-receipt', {'state': 'delivered', 'ids': [id1, unknown_id]})
                self.assertEqual(status, 200)
                self.assertTrue(resp['ok'])

                # Seen updates id1 (delivered -> seen) and accepts single id for id2
                status, _ = self.dispatch_http('POST', '/api/mac-reply-receipt', {'state': 'seen', 'ids': [id1]})
                self.assertEqual(status, 200)
                status, _ = self.dispatch_http('POST', '/api/mac-reply-receipt', {'state': 'delivered', 'id': id2})
                self.assertEqual(status, 200)

                # Delivered must never downgrade seen -> delivered
                status, _ = self.dispatch_http('POST', '/api/mac-reply-receipt', {'state': 'delivered', 'ids': [id1]})
                self.assertEqual(status, 200)

                status, fetched = self.dispatch_http('GET', '/api/reply')
                self.assertEqual(status, 200)
                self.assertIn('replies', fetched)
                self.assertEqual([m['id'] for m in fetched['macReplies']], [id1, id2])
                receipts = {r['id']: r['status'] for r in fetched['macReplyReceipts']}
                self.assertEqual(receipts, {id1: 'seen', id2: 'delivered'})

    def test_chat_history_wipes_at_five_am_ist(self):
        boundary = int(dt.datetime(2026, 12, 18, 5, 0, tzinfo=bridge.IST).timestamp() * 1000)
        before_reset = boundary - 1000
        after_reset = boundary
        cid_old = str(uuid.uuid4())
        cid_new = str(uuid.uuid4())
        self.data['chatDay'] = '2026-12-17'
        self.data['replies'] = [{'id': cid_old, 'text': 'Night shift', 'avatar': 'booth_heart', 'at': before_reset}]
        self.data['replyIds'] = [cid_old]
        self.data['macReplies'] = [{'id': cid_old, 'text': 'Still up', 'avatar': 'booth_soft', 'at': before_reset}]
        self.data['macReplyIds'] = [cid_old]
        self.data['replyReceipts'] = [{'id': cid_old, 'status': 'seen', 'at': before_reset}]
        self.data['macReplyReceipts'] = [{'id': cid_old, 'status': 'delivered', 'at': before_reset}]

        # Before 5:00 AM IST: messages from late night are still in the same shift day.
        snap_before = bridge.snapshot(self.data, before_reset)
        self.assertEqual(len(snap_before['replies']), 1)
        self.assertEqual(len(snap_before['macReplies']), 1)

        # At/after 5:00 AM IST: snapshot excludes yesterday's chat and server prune wipes it.
        snap_after = bridge.snapshot(self.data, after_reset)
        self.assertEqual(snap_after['replies'], [])
        self.assertEqual(snap_after['macReplies'], [])
        self.assertEqual(snap_after['replyReceipts'], [])

        self.assertTrue(server.prune_chat(self.data, after_reset))
        self.assertEqual(self.data['replies'], [])
        self.assertEqual(self.data['macReplies'], [])
        self.assertEqual(self.data['replyIds'], [])
        self.assertEqual(self.data['macReplyIds'], [])
        self.assertEqual(self.data['replyReceipts'], [])
        self.assertEqual(self.data['macReplyReceipts'], [])
        self.assertEqual(self.data['chatDay'], '2026-12-18')

        self.data['replies'] = [{'id': cid_new, 'text': 'New day', 'avatar': 'booth_heart', 'at': after_reset}]
        self.data['replyIds'] = [cid_new]
        self.assertFalse(server.prune_chat(self.data, after_reset + 60000))
        self.assertEqual(len(self.data['replies']), 1)

    def test_snapshot_dashboard_sanitization_and_privacy(self):
        self.data['ledger'] = {
            'seasonConfig': {'start': '2026-10-19', 'end': '2026-11-20', 'next': '2027-01-20', 'timeZone': 'IST'},
            'profile': {'contractStart': '2026-04-16', 'annualPaidLeave': 12},
            'days': {'2026-11-16': {'type': 'paid_leave', 'label': 'Trip'}},
            'shift': {'start': '19:00', 'end': '04:30'},
        }
        self.data['history'] = [
            {
                'id': 'rec-2',
                'ws': 'private-ws-2',
                'notes': 'secret-note-2',
                'ticker': 'AAPL',
                'company': 'Apple Inc',
                'event': 'Q4 Call',
                'callDate': '2026-12-18',
                'start': 2000,
                'end': 3000,
                'audioSec': 120,
                'workSec': 300,
                'callSec': 120,
                'callFiles': 10,
                'files': [1, 2],
                'durs': [60, 60],
                'live': False,
                'extraPrivate': 'drop-me',
            },
            {
                'id': 'rec-1',
                'ticker': 'MSFT',
                'company': 'Microsoft',
                'start': 1000,
                'audioSec': 60,
                'notes': 'secret-note-1',
                'extra': None,
            },
        ]
        self.data['live'] = {
            'ws': 'private-live-ws',
            'notes': 'live-secret',
            'ticker': 'NVDA',
            'company': 'NVIDIA',
            'event': 'Earnings',
            'callDate': '2026-12-18',
            'start': 4000,
            'at': 4500,
            'audioSec': 90,
            'workSec': 100,
            'callSec': 90,
            'callFiles': 5,
            'files': [3],
            'durs': [90],
            'ignored': 'should-not-appear',
        }
        state = bridge.snapshot(self.data, self.now)
        serialized = json.dumps(state)
        self.assertNotIn('private-ws-2', serialized)
        self.assertNotIn('private-live-ws', serialized)
        self.assertNotIn('secret-note', serialized)
        self.assertNotIn('live-secret', serialized)
        self.assertNotIn('drop-me', serialized)
        self.assertNotIn('should-not-appear', serialized)

        dash = state['dashboard']
        self.assertEqual(dash['shiftStart'], '19:00')
        self.assertEqual(dash['shiftEnd'], '04:30')
        self.assertEqual(dash['ledger'], self.data['ledger'])
        self.assertEqual([h['id'] for h in dash['history']], ['rec-1', 'rec-2'])
        self.assertEqual(dash['history'][0]['callKey'], 'MSFT')
        self.assertNotIn('extra', dash['history'][0])
        expected_ws2_key = hashlib.sha256(b'private-ws-2').hexdigest()[:12]
        self.assertEqual(dash['history'][1]['callKey'], expected_ws2_key)
        self.assertEqual(dash['history'][1]['files'], [1, 2])
        self.assertEqual(dash['history'][1]['durs'], [60, 60])
        self.assertFalse(dash['history'][1]['live'])

        expected_live_key = hashlib.sha256(b'private-live-ws').hexdigest()[:12]
        self.assertEqual(dash['live']['callKey'], expected_live_key)
        self.assertEqual(dash['live']['ticker'], 'NVDA')
        self.assertNotIn('ws', dash['live'])
        self.assertNotIn('notes', dash['live'])
        self.assertNotIn('ignored', dash['live'])

        self.data['live'] = None
        self.assertIsNone(bridge.snapshot(self.data, self.now)['dashboard']['live'])

    def test_snapshot_size_guard_trims_oldest_history(self):
        base = self.now - 10_000_000
        self.data['history'] = [
            {
                'id': f'rec-{i:04d}',
                'ws': f'ws-{i}',
                'ticker': 'T',
                'company': 'C' * 400,
                'event': 'E' * 400,
                'start': base + i * 1000,
                'end': base + i * 1000 + 500,
                'audioSec': 300,
                'workSec': 500,
            }
            for i in range(600)
        ]
        state = bridge.snapshot(self.data, self.now)
        encoded = json.dumps(state, separators=(',', ':')).encode('utf-8')
        self.assertLess(len(encoded), 380000)
        kept = state['dashboard']['history']
        self.assertGreater(len(kept), 0)
        self.assertLess(len(kept), 600)
        # Newest record must be retained when oldest records are trimmed.
        self.assertEqual(kept[-1]['id'], 'rec-0599')
        self.assertGreater(kept[0]['start'], base)

    def test_generalized_leave_commands_and_idempotency(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            data_file = data_dir / 'rt-data.json'
            with patch.object(server, 'DATA_DIR', str(data_dir)), \
                 patch.object(server, 'DATA_FILE', str(data_file)):
                # Legacy command rejects public_holiday when action is omitted
                status, _ = self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'day': '2026-12-25', 'type': 'public_holiday', 'note': 'Xmas',
                })
                self.assertEqual(status, 400)

                # Explicit add_leave supports all 4 types
                for day, kind, note in [
                    ('2026-12-21', 'paid_leave', 'Paid'),
                    ('2026-12-22', 'personal_leave', 'Personal'),
                    ('2026-12-25', 'public_holiday', 'Christmas'),
                    ('2026-12-26', 'overtime', 'Weekend shift'),
                ]:
                    cid = str(uuid.uuid4())
                    status, resp = self.dispatch_http('POST', '/api/leave-command', {
                        'id': cid, 'action': 'add_leave', 'day': day, 'type': kind, 'note': note,
                    })
                    self.assertEqual(status, 200)
                    self.assertEqual(resp['status'], 'added')
                    # Duplicate UUID returns same status idempotently
                    status2, resp2 = self.dispatch_http('POST', '/api/leave-command', {
                        'id': cid, 'action': 'add_leave', 'day': day, 'type': kind, 'note': 'Ignored',
                    })
                    self.assertEqual(status2, 200)
                    self.assertEqual(resp2['status'], 'added')

                # Existing day without replace returns exists; with replace=True overwrites
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'action': 'add_leave', 'day': '2026-12-25', 'type': 'overtime', 'note': 'New',
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'exists')
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'action': 'add_leave', 'day': '2026-12-25', 'type': 'overtime', 'note': 'Replaced', 'replace': True,
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'added')
                self.assertEqual(server.read_data()['ledger']['days']['2026-12-25'], {'type': 'overtime', 'label': 'Replaced'})

                # delete_leave
                del_id = str(uuid.uuid4())
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': del_id, 'action': 'delete_leave', 'day': '2026-12-25',
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'deleted')
                # Same UUID is idempotent
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': del_id, 'action': 'delete_leave', 'day': '2026-12-25',
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'deleted')
                # Deleting missing day returns missing
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'action': 'delete_leave', 'day': '2026-12-25',
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'missing')

                # save_season (valid + invalid)
                self.assertEqual(self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'action': 'save_season',
                    'season': {'start': '2026-11-10', 'end': '2026-11-01'},
                })[0], 400)
                self.assertEqual(self.dispatch_http('POST', '/api/leave-command', {
                    'id': str(uuid.uuid4()), 'action': 'save_season',
                    'season': {'start': '2026-10-01', 'end': '2026-11-20', 'target': 'x' * 41},
                })[0], 400)
                season_id = str(uuid.uuid4())
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': season_id, 'action': 'save_season',
                    'season': {'start': '2026-10-01', 'end': '2026-11-20', 'target': 'Q4 Season'},
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'saved')

                # save_shift (valid + invalid)
                for bad_shift in ({'start': '24:00', 'end': '04:00'}, {'start': '9:30', 'end': '04:00'}, {'start': '18:30', 'end': '04:60'}):
                    self.assertEqual(self.dispatch_http('POST', '/api/leave-command', {
                        'id': str(uuid.uuid4()), 'action': 'save_shift', 'shift': bad_shift,
                    })[0], 400)
                shift_id = str(uuid.uuid4())
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': shift_id, 'action': 'save_shift', 'shift': {'start': '19:30', 'end': '04:30'},
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'saved')

                # save_contract (valid + invalid)
                for bad_prof in (
                    {'contractStart': '2026-02-30', 'annualPaidLeave': 12},
                    {'contractStart': '2026-04-16', 'annualPaidLeave': True},
                    {'contractStart': '2026-04-16', 'annualPaidLeave': -1},
                    {'contractStart': '2026-04-16', 'annualPaidLeave': 61},
                ):
                    self.assertEqual(self.dispatch_http('POST', '/api/leave-command', {
                        'id': str(uuid.uuid4()), 'action': 'save_contract', 'profile': bad_prof,
                    })[0], 400)
                contract_id = str(uuid.uuid4())
                status, resp = self.dispatch_http('POST', '/api/leave-command', {
                    'id': contract_id, 'action': 'save_contract',
                    'profile': {'contractStart': '2026-05-01', 'annualPaidLeave': 18},
                })
                self.assertEqual(status, 200)
                self.assertEqual(resp['status'], 'saved')

                stored = server.read_data()
                self.assertEqual(stored['ledger']['seasonConfig']['start'], '2026-10-01')
                self.assertEqual(stored['ledger']['seasonConfig']['end'], '2026-11-20')
                self.assertEqual(stored['ledger']['seasonConfig']['target'], 'Q4 Season')
                self.assertEqual(stored['ledger']['shift'], {'start': '19:30', 'end': '04:30'})
                self.assertEqual(stored['ledger']['profile'], {'contractStart': '2026-05-01', 'annualPaidLeave': 18})

                snap = bridge.snapshot(stored, int(time.time() * 1000))
                by_id = {r['id']: r for r in snap['commandResults']}
                self.assertEqual(by_id[del_id]['status'], 'deleted')
                self.assertEqual(by_id[season_id]['status'], 'saved')
                self.assertEqual(by_id[shift_id]['status'], 'saved')
                self.assertEqual(by_id[contract_id]['status'], 'saved')


if __name__ == '__main__':
    unittest.main()
