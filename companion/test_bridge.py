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

    def at(self, text):
        """Milliseconds for an IST wall-clock time."""
        return int(dt.datetime.fromisoformat(text + '+05:30').timestamp() * 1000)

    def test_idle_survives_a_quiet_hud(self):
        self.now = self.at('2026-12-21T19:10:00')
        self.data['history'] = [{'start': self.at('2026-12-21T18:40:00'), 'end': self.at('2026-12-21T19:05:00'), 'audioSec': 300, 'workSec': 1500}]
        self.assertEqual(self.heartbeat()['idle'], self.at('2026-12-21T19:05:00'))
        self.now += 20 * 60000  # tab throttled or Mac asleep, far past the 45 s limit
        self.assertEqual(self.heartbeat()['idle'], self.at('2026-12-21T19:05:00'))

    def test_idle_counts_from_shift_start_when_nothing_worked_yet(self):
        self.now = self.at('2026-12-21T19:52:00')
        self.data['history'] = [{'start': self.at('2026-12-18T21:40:00'), 'end': self.at('2026-12-18T21:53:00'), 'audioSec': 300, 'workSec': 780}]
        self.data['finished'] = self.at('2026-12-18T21:54:00')
        self.assertEqual(self.heartbeat(next=self.at('2026-12-21T20:30:00'))['idle'], self.at('2026-12-21T18:30:00'))

    def test_live_reply_tells_the_hud_the_idle_start(self):
        self.now = self.at('2026-12-21T19:52:00')
        request = Mock(path='/api/live')
        request.read_body.return_value = {'presence': {'start': 0}}
        with patch.object(server, 'read_data', return_value=self.data), patch.object(server, 'write_data'), \
             patch.object(server.time, 'time', return_value=self.now / 1000):
            server.Handler.do_POST(request)
        request.send_json.assert_called_once_with({'ok': True, 'idle': self.at('2026-12-21T18:30:00')})

    def test_set_left_open_overnight_does_not_make_a_15_hour_call(self):
        start = self.at('2026-12-09T03:46:26')
        data = {'hudSeen': 0, 'ledger': {}, 'history': [
            {'ws': 'x', 'ticker': 'AAA', 'start': start, 'end': self.at('2026-12-09T18:38:47'), 'workSec': 132, 'audioSec': 305}]}
        result = bridge.snapshot(data, self.at('2026-12-10T20:00:00'))
        self.assertEqual(result['calls'][0][:2], (start, start + 132000))
        # The dashboard rows keep the recorded end, so the phone's nights add up like the Mac's.
        self.assertEqual(result['dashboard']['history'][0]['end'], self.at('2026-12-09T18:38:47'))
        self.assertEqual(data['history'][0]['end'], self.at('2026-12-09T18:38:47'))

    def test_quiet_hud_keeps_tonights_last_state(self):
        self.now = self.at('2026-12-21T20:00:00')
        self.data['history'] = []
        fresh = self.heartbeat(next=self.now + 1800000, callName='AAA · Q3')
        self.assertNotIn('last', fresh)
        state = bridge.snapshot(self.data, self.now + 4 * 60000)
        self.assertNotIn('next', state)
        self.assertEqual(state['last']['next'], fresh['next'])
        self.assertEqual(state['last']['idle'], fresh['idle'])
        self.assertEqual(state['last']['callName'], 'AAA · Q3')
        self.assertNotIn('last', bridge.snapshot(self.data, self.at('2026-12-22T19:00:00')))

    def test_live_set_carries_what_the_mac_shows(self):
        self.data['live'] = {'ws': 'x', 'ticker': 'AAA', 'start': 1, 'at': 2, 'audioSec': 3, 'workSec': 4,
                             'paused': True, 'mineLeft': 2, 'allLeft': 7, 'ended': False, 'callStart': 1, 'secret': 'no'}
        self.data['history'] = [{'ws': 'x', 'ticker': 'AAA', 'start': 1, 'end': 2, 'audioSec': 1, 'workSec': 1, 'tat': 1.5, 'callStart': 1}]
        dash = bridge.snapshot(self.data, self.now)['dashboard']
        for key in ('paused', 'mineLeft', 'allLeft', 'ended', 'callStart'):
            self.assertEqual(dash['live'][key], self.data['live'][key])
        self.assertNotIn('secret', dash['live'])
        self.assertEqual((dash['history'][0]['tat'], dash['history'][0]['callStart']), (1.5, 1))

    def test_idle_after_midnight_still_belongs_to_the_evening_shift(self):
        self.now = self.at('2026-12-22T00:30:00')
        self.assertEqual(self.heartbeat()['idle'], self.at('2026-12-21T18:30:00'))

    def test_idle_before_the_shift_keeps_its_first_time(self):
        self.now = self.at('2026-12-21T16:00:00')
        first = self.heartbeat()['idle']
        self.now += 30 * 60000
        self.assertEqual(self.heartbeat()['idle'], first)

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
        self.data['chatReactions'] = {cid_old: {'vadu': '❤️', 'jaanu': '🫶'}}

        # Before 5:00 AM IST: messages from late night are still in the same shift day.
        snap_before = bridge.snapshot(self.data, before_reset)
        self.assertEqual(len(snap_before['replies']), 1)
        self.assertEqual(len(snap_before['macReplies']), 1)
        self.assertEqual(snap_before['chatReactions'], {cid_old: {'vadu': '❤️', 'jaanu': '🫶'}})

        # At/after 5:00 AM IST: snapshot excludes yesterday's chat and server prune wipes it.
        snap_after = bridge.snapshot(self.data, after_reset)
        self.assertEqual(snap_after['replies'], [])
        self.assertEqual(snap_after['macReplies'], [])
        self.assertEqual(snap_after['replyReceipts'], [])
        self.assertEqual(snap_after['chatReactions'], {})

        self.assertTrue(server.prune_chat(self.data, after_reset))
        self.assertEqual(self.data['replies'], [])
        self.assertEqual(self.data['macReplies'], [])
        self.assertEqual(self.data['replyIds'], [])
        self.assertEqual(self.data['macReplyIds'], [])
        self.assertEqual(self.data['replyReceipts'], [])
        self.assertEqual(self.data['macReplyReceipts'], [])
        self.assertEqual(self.data['chatReactions'], {})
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
        self.assertLessEqual(self.size(state), 360000)
        kept = state['dashboard']['history']
        self.assertGreater(len(kept), 0)
        self.assertLess(len(kept), 600)
        # Newest record must be retained when oldest records are trimmed.
        self.assertEqual(kept[-1]['id'], 'rec-0599')
        self.assertGreater(kept[0]['start'], base)
        # The phone can tell that older sets stayed on the Mac.
        self.assertEqual(state['dashboard']['historyTotal'], 600)
        self.assertEqual(state['dashboard']['historyFrom'], kept[0]['start'])
        # Sealed as the publisher does it (published stamp, 16-byte tag, base64), it fits the relay's limit.
        plain = self.size(dict(state, published=self.now))
        self.assertLess((plain + 16) * 4 / 3 + 100, 500000)

    def test_history_range_when_nothing_was_cut(self):
        self.data['history'] = [{'ticker': 'AAA', 'start': 2000, 'end': 3000}, {'ticker': 'AAA', 'start': 1000, 'end': 1500}]
        dash = bridge.snapshot(self.data, self.now)['dashboard']
        self.assertEqual((dash['historyTotal'], dash['historyFrom']), (2, 1000))
        self.data['history'] = []
        dash = bridge.snapshot(self.data, self.now)['dashboard']
        self.assertEqual(dash['historyTotal'], 0)
        self.assertNotIn('historyFrom', dash)

    HUD_NUMBERS = dict(total=40, totalSec=2370.5, allLeftSec=1777.9, you=6, other=4, empty=1, sets=6, people=2, callFiles=38, fileLen=60)

    def test_what_the_hud_shows_reaches_the_phone(self):
        waiting = {'k': 'wait', 't': self.now - 60000}
        state = self.heartbeat(self.now, split='split', wait=waiting, **self.HUD_NUMBERS)
        for key, value in {**self.HUD_NUMBERS, 'split': 'split', 'wait': waiting}.items():
            self.assertEqual(state[key], value, key)
        # Same names inside `last` once the Mac goes quiet, and nowhere else.
        quiet = bridge.snapshot(self.data, self.now + 60000)
        for key, value in {**self.HUD_NUMBERS, 'split': 'split', 'wait': waiting}.items():
            self.assertEqual(quiet['last'][key], value, key)
            self.assertNotIn(key, quiet)

    def test_waiting_does_not_stop_the_idle_clock(self):
        idle = self.heartbeat()['idle']
        state = self.heartbeat(wait={'k': 'wait', 't': self.now - 60000})
        self.assertEqual(state['idle'], idle)
        self.assertEqual(state['start'], 0)

    def test_bad_hud_values_are_left_out(self):
        for value in (None, -1, True, '5', float('nan'), float('inf'), [5], 10**7 + 1, 10**400):
            state = self.heartbeat(self.now, **{key: value for key in self.HUD_NUMBERS})
            for key in self.HUD_NUMBERS:
                self.assertNotIn(key, state, (key, value))
        for key in ('total', 'you', 'other', 'empty', 'sets', 'people', 'callFiles'):
            self.assertNotIn(key, self.heartbeat(self.now, **{key: 2.5}), key)
        for value in (None, 'half', 1, ['solo']):
            self.assertNotIn('split', self.heartbeat(self.now, split=value), value)
        self.assertNotIn('fileLen', self.heartbeat(self.now, fileLen=0))
        later = self.now + 10 * 60000
        for value in (None, 5, [], {}, {'k': 'soon', 't': 1}, {'k': 'wait'}, {'k': 'wait', 't': 0}, {'k': 'wait', 't': True},
                      {'k': 'wait', 't': '1'}, {'k': 'wait', 't': 1.5}, {'k': 'wait', 't': later}, {'k': 'wait', 't': 10**400}):
            self.assertNotIn('wait', self.heartbeat(wait=value), value)
        self.assertEqual(self.heartbeat(wait={'k': 'wait', 't': 5, 'note': 'x'})['wait'], {'k': 'wait', 't': 5})

    def test_a_hud_that_does_not_send_the_new_values(self):
        state = self.heartbeat(self.now, left=5, mine=3, ended=False, low=90, high=120)
        for key in (*self.HUD_NUMBERS, 'split', 'wait', 'last'):
            self.assertNotIn(key, state)
        self.assertEqual((state['left'], state['mine'], state['low'], state['high']), (5, 3, 90, 120))
        self.data['live'] = {'ticker': 'AAA', 'files': [1], 'durs': [60]}
        self.data['history'] = [{'ticker': 'AAA', 'start': 1, 'end': 2, 'files': [1]}]
        dash = bridge.snapshot(self.data, self.now)['dashboard']
        self.assertNotIn('fileSec', dash['live'])
        self.assertNotIn('fileSec', dash['history'][0])

    def test_time_per_file_goes_with_its_files(self):
        row = {'ticker': 'AAA', 'start': 1, 'end': 2, 'files': [11, 12], 'fileSec': [100, 0]}
        self.data['history'], self.data['live'] = [row], dict(row)
        dash = bridge.snapshot(self.data, self.now)['dashboard']
        self.assertEqual(dash['history'][0]['fileSec'], [100, 0])
        self.assertEqual(dash['live']['fileSec'], [100, 0])
        for bad in ([100], [1, 2, 3], [1, None], [1, -1], [1, True], [1, 2.5], [1, '2'], [1, 10**400], 'ab', {'11': 1}, 5):
            self.data['history'], self.data['live'] = [dict(row, fileSec=bad)], dict(row, fileSec=bad)
            dash = bridge.snapshot(self.data, self.now)['dashboard']
            self.assertNotIn('fileSec', dash['history'][0], bad)
            self.assertNotIn('fileSec', dash['live'], bad)
        self.data['live'] = {'ticker': 'AAA', 'fileSec': [1]}
        self.assertNotIn('fileSec', bridge.snapshot(self.data, self.now)['dashboard']['live'])

    def test_time_per_file_from_the_hud_through_the_server(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'DATA_DIR', tmp), \
             patch.object(server, 'DATA_FILE', str(Path(tmp) / 'rt-data.json')):
            row = {'ws': 'x', 'ticker': 'AAA', 'start': 1, 'end': 2, 'files': [11, 12], 'fileSec': [100, 40]}
            self.assertEqual(self.dispatch_http('POST', '/api/history', {'records': [row]})[0], 200)
            self.assertEqual(self.dispatch_http('POST', '/api/live', {'live': row, 'presence': {'start': 1}})[0], 200)
            dash = bridge.snapshot(server.read_data(), self.now)['dashboard']
        self.assertEqual(dash['history'][0]['fileSec'], [100, 40])
        self.assertEqual(dash['live']['fileSec'], [100, 40])

    def full_chat(self, letter, quote):
        """200 + 200 of tonight's messages, each as long as the server accepts, oldest first and alternating."""
        body = {'id': str(uuid.uuid4()), 'text': letter * 160, 'at': self.now, 'avatar': 'booth_surprised'}
        if quote:
            body['replyTo'] = {'id': str(uuid.uuid4()), 'from': 'jaanu', 'text': letter * 160}
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'DATA_DIR', tmp), \
             patch.object(server, 'DATA_FILE', str(Path(tmp) / 'rt-data.json')), \
             patch.object(server.time, 'time', return_value=self.now / 1000):
            for path, key in (('/api/reply', 'replies'), ('/api/mac-reply', 'macReplies')):
                self.assertEqual(self.dispatch_http('POST', path, body)[0], 200)
                kept = server.read_data()[key][0]
                self.assertEqual(kept['text'], letter * 160)
                offset = key == 'macReplies'
                self.data[key] = [dict(kept, id=f'{key}-{i}', at=self.now - 1000 * (400 - 2 * i - offset)) for i in range(200)]

    def size(self, state):
        return len(json.dumps(state, separators=(',', ':'), ensure_ascii=False).encode())

    def test_a_full_chat_in_any_script_fits(self):
        for letter in ('आ', '🥰'):
            for quote in (False, True):
                with self.subTest(letter=letter, quote=quote):
                    self.full_chat(letter, quote)
                    self.data['chatReactions'] = {'replies-0': {'vadu': '❤️'}, 'replies-199': {'vadu': '❤️'}}
                    self.data['history'] = [{'ticker': 'AAA', 'start': 1000, 'end': 2000}]
                    self.data['ledger']['deletionHistory'] = [{'id': 'd', 'day': '2026-12-01'}]
                    state = bridge.snapshot(self.data, self.now)
                    self.assertLessEqual(self.size(state), 360000)
                    left = sorted(state['replies'] + state['macReplies'], key=lambda x: x['at'])
                    everything = sorted(self.data['replies'] + self.data['macReplies'], key=lambda x: x['at'])
                    # Only the oldest messages go, whoever sent them, and only as many as needed.
                    self.assertEqual([x['id'] for x in left], [x['id'] for x in everything[-len(left):]])
                    self.assertEqual(len(left) == 400, not quote)
                    if not quote:
                        self.assertEqual(len(state['dashboard']['history']), 1)
                    if quote:
                        self.assertEqual(state['dashboard']['history'], [])
                        self.assertEqual(list(state['chatReactions']), ['replies-199'])
                        one = self.size(everything[-len(left) - 1])
                        self.assertGreater(self.size(state) + one + 100, 360000)
                    self.assertEqual(len(state['dashboard']['ledger']['deletionHistory']), 1)

    def test_deletions_go_last_and_oldest_first(self):
        self.full_chat('आ', False)
        self.data['ledger']['deletionHistory'] = [{'id': str(i), 'day': '2026-12-01', 'label': '🥰' * 1000} for i in range(200)]
        state = bridge.snapshot(self.data, self.now)
        kept = state['dashboard']['ledger']['deletionHistory']
        self.assertLessEqual(self.size(state), 360000)
        self.assertEqual((state['replies'], state['macReplies']), ([], []))
        self.assertGreater(len(kept), 80)
        self.assertEqual([x['id'] for x in kept], [str(i) for i in range(200 - len(kept), 200)])

    def test_half_an_emoji_does_not_stop_the_snapshot(self):
        self.data['replies'] = [{'id': 'r1', 'text': 'hi \ud83e', 'at': self.now}]
        state = bridge.snapshot(self.data, self.now)
        self.assertEqual(state['replies'][0]['text'], 'hi \ud83e')
        self.assertEqual(json.loads(bridge.encode(state)), state)

    BAD_TIMES = (10**400, float('nan'), float('inf'), -10**400, 10**17, 'soon', [1])

    def good_data(self):
        """One readable record of every kind the snapshot is built from."""
        day = dt.datetime.fromtimestamp(self.now / 1000, bridge.IST).date().isoformat()
        chat = {'id': 'm1', 'text': 'hi', 'at': self.now}
        return {
            'hudSeen': self.now, 'finished': self.now - 5000, 'presence': {'start': self.now - 1000, 'left': 3, 'low': 60, 'high': 90},
            'history': [{'ws': 'w', 'ticker': 'AAA', 'start': 1000, 'end': 2000, 'audioSec': 300, 'workSec': 1}],
            'live': {'ticker': 'AAA', 'start': 1000, 'workSec': 5}, 'eta': {'at': self.now, 'label': 'soon'},
            'replies': [chat], 'macReplies': [dict(chat, id='m2')], 'commandResults': [{'id': 'c1', 'status': 'added'}],
            'replyReceipts': [{'id': 'm2', 'status': 'seen', 'at': self.now}],
            'macReplyReceipts': [{'id': 'm2', 'status': 'seen', 'at': self.now}],
            'ledger': {'profile': {'contractStart': '2026-01-01', 'annualPaidLeave': 12}, 'shift': {'start': '19:30', 'end': '05:00'},
                       'seasonConfig': {'start': '2026-10-19'}, 'days': {day: {'type': 'paid_leave', 'label': 'x'}},
                       'deletionHistory': [{'id': 'd1', 'day': '2026-12-01'}]},
        }

    def test_one_unreadable_record_does_not_cost_the_rest(self):
        good = self.good_data()
        want = bridge.snapshot(good, self.now)
        self.assertEqual(want['calls'], [(1000, 2000, 'AAA')])
        self.assertIsNotNone(want['leave'])
        junk = [None, 'x', 5, [1]]
        cases = {key: junk + [dict(good[key][0], id='bad', at=t) for t in self.BAD_TIMES]
                 for key in ('replies', 'macReplies', 'replyReceipts', 'macReplyReceipts')}
        cases['history'] = junk + [dict(good['history'][0], **{key: t}) for key in ('start', 'end') for t in self.BAD_TIMES]
        cases['history'] += [dict(good['history'][0], ticker='BAD', ws=['x']), dict(good['history'][0], end=None, workSec='5'),
                             dict(good['history'][0], workSec=float('nan')), dict(good['history'][0], tat=10**400)]
        cases['commandResults'] = junk + [{'id': 10**400, 'status': 'added'}]
        for key, records in cases.items():
            for record in records:
                for position in (0, 1):
                    with self.subTest(key=key, record=str(record)[:90], position=position):
                        data = self.good_data()
                        data[key].insert(position, record)
                        bad = []
                        self.assertEqual(bridge.snapshot(data, self.now, bad), want)
                        self.assertEqual(len(bad), 1)

    def test_an_unreadable_leave_entry_or_single_value_is_left_out_alone(self):
        want = bridge.snapshot(self.good_data(), self.now)
        for entry in (None, 'x', 5, {'type': 'paid_leave', 'n': float('nan')}):
            data = self.good_data()
            data['ledger']['days']['2026-05-05'] = entry
            data['ledger']['deletionHistory'].append(entry)
            bad = []
            self.assertEqual(bridge.snapshot(data, self.now, bad), want, entry)
            self.assertEqual(len(bad), 2)
        for time in self.BAD_TIMES:
            for key in ('hudSeen', 'finished', 'live', 'eta', 'presence'):
                with self.subTest(key=key, time=str(time)[:20]):
                    data = self.good_data()
                    data[key] = dict(data[key], at=time, start=time) if key in ('live', 'eta') else time
                    bad = []
                    state = bridge.snapshot(data, self.now, bad)
                    bridge.encode(state, allow_nan=False)
                    self.assertGreaterEqual(len(bad), 0 if key == 'live' and isinstance(time, (str, list)) else 1)
                    self.assertEqual((state['calls'], state['replies'], state['dashboard']['ledger']),
                                     (want['calls'], want['replies'], want['dashboard']['ledger']))
        for start in (10**400, float('nan')):
            state = self.heartbeat(start, left=5, low=float('nan'))
            bridge.encode(state, allow_nan=False)
            self.assertEqual(state['left'], 5)
            self.assertNotIn('low', state)
        for profile in ('x', {'annualPaidLeave': 10**400, 'contractStart': '2026-01-01'}, {'contractStart': 5}):
            data = self.good_data()
            data['ledger']['profile'] = profile
            bad = []
            state = bridge.snapshot(data, self.now, bad)
            self.assertIsNone(state['leave'])
            self.assertEqual((state['calls'], state['shiftStart'], len(bad)), (want['calls'], '19:30', 1))

    def test_ordinary_leftovers_are_not_counted_as_unreadable(self):
        data = self.good_data()
        data['replies'].append({'id': 'old', 'text': 'x', 'at': self.now - 2 * 86400000})
        data['macReplyReceipts'].append({'id': 'old', 'status': 'seen', 'at': self.now - 2 * 86400000})
        data['commandResults'].append({'id': 'c2', 'status': 'other'})
        data['history'].append({'ticker': 'AAA'})
        bad = []
        bridge.snapshot(data, self.now, bad)
        bridge.snapshot(server.empty(), self.now, bad)
        self.assertEqual(bad, [])

    def test_receipts_on_vadus_messages(self):
        good = [{'id': 'm1', 'status': 'delivered', 'at': self.now - 1000}, {'id': 'm2', 'status': 'seen', 'at': self.now}]
        self.data['macReplyReceipts'] = [
            dict(good[0], extra='x'), good[1], 'x', {'id': 5, 'status': 'seen', 'at': self.now}, {'id': 'm3', 'status': 'sent', 'at': self.now},
            {'id': 'm4', 'status': 'seen', 'at': True}, {'id': 'm5', 'status': 'seen'}, {'id': 'm6', 'status': 'seen', 'at': self.now - 86400000}]
        state = bridge.snapshot(self.data, self.now)
        self.assertEqual(state['macReplyReceipts'], good)
        self.assertEqual(state['replyReceipts'], [])
        self.data['macReplyReceipts'] = [{'id': f'm{i}', 'status': 'seen', 'at': self.now} for i in range(250)]
        kept = bridge.snapshot(self.data, self.now)['macReplyReceipts']
        self.assertEqual((len(kept), kept[-1]['id']), (200, 'm249'))
        del self.data['macReplyReceipts']
        self.assertEqual(bridge.snapshot(self.data, self.now)['macReplyReceipts'], [])

    def test_all_the_deletions_the_mac_keeps(self):
        self.data['ledger']['deletionHistory'] = [{'id': str(i), 'day': '2026-12-01'} for i in range(230)]
        kept = bridge.snapshot(self.data, self.now)['dashboard']['ledger']['deletionHistory']
        self.assertEqual((len(kept), kept[0]['id'], kept[-1]['id']), (200, '30', '229'))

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

    def test_reply_to_roundtrip_both_directions_and_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            data_file = data_dir / 'rt-data.json'
            with patch.object(server, 'DATA_DIR', str(data_dir)), \
                 patch.object(server, 'DATA_FILE', str(data_file)):
                now = int(time.time() * 1000)
                mac_id = str(uuid.uuid4())
                reply_id = str(uuid.uuid4())
                mac_quote_id = str(uuid.uuid4())

                self.assertEqual(self.dispatch_http('POST', '/api/mac-reply', {
                    'id': mac_id, 'text': 'Mac initial', 'avatar': 'booth_heart',
                })[0], 200)

                # Jaanu replies quoting Mac message (extra fields stripped)
                status, _ = self.dispatch_http('POST', '/api/reply', {
                    'id': reply_id,
                    'text': 'Replying to you',
                    'avatar': 'booth_soft',
                    'at': now,
                    'replyTo': {'id': mac_id, 'from': 'vadu', 'text': 'Mac initial', 'secret': 'drop-me'},
                })
                self.assertEqual(status, 200)

                # Vadu replies quoting Jaanu message
                status, _ = self.dispatch_http('POST', '/api/mac-reply', {
                    'id': mac_quote_id,
                    'text': 'Got it!',
                    'avatar': 'booth_heart',
                    'replyTo': {'id': reply_id, 'from': 'jaanu', 'text': 'Replying to you', 'extra': 123},
                })
                self.assertEqual(status, 200)

                # Invalid replyTo rejected on both endpoints
                bad_quotes = [
                    'not-a-dict',
                    {'id': '', 'from': 'vadu', 'text': 'Hi'},
                    {'id': 'x' * 81, 'from': 'vadu', 'text': 'Hi'},
                    {'id': mac_id, 'from': 'other', 'text': 'Hi'},
                    {'id': mac_id, 'from': 'vadu', 'text': 'x' * 161},
                    {'id': mac_id, 'from': 'vadu', 'text': 'line1\nline2'},
                ]
                for bad_qt in bad_quotes:
                    self.assertEqual(self.dispatch_http('POST', '/api/reply', {
                        'id': str(uuid.uuid4()), 'text': 'Hi', 'avatar': 'booth_heart', 'at': now + 1, 'replyTo': bad_qt,
                    })[0], 400)
                    self.assertEqual(self.dispatch_http('POST', '/api/mac-reply', {
                        'id': str(uuid.uuid4()), 'text': 'Hi', 'avatar': 'booth_heart', 'replyTo': bad_qt,
                    })[0], 400)

                status, fetched = self.dispatch_http('GET', '/api/reply')
                self.assertEqual(status, 200)
                self.assertEqual(fetched['replies'][0]['replyTo'], {'id': mac_id, 'from': 'vadu', 'text': 'Mac initial'})
                self.assertEqual(fetched['macReplies'][1]['replyTo'], {'id': reply_id, 'from': 'jaanu', 'text': 'Replying to you'})

                snap = bridge.snapshot(server.read_data(), now)
                serialized = json.dumps(snap)
                self.assertNotIn('drop-me', serialized)
                self.assertEqual(snap['replies'][0]['replyTo'], {'id': mac_id, 'from': 'vadu', 'text': 'Mac initial'})
                self.assertEqual(snap['macReplies'][1]['replyTo'], {'id': reply_id, 'from': 'jaanu', 'text': 'Replying to you'})

    def test_chat_react_and_reply_react_endpoints_and_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            data_file = data_dir / 'rt-data.json'
            with patch.object(server, 'DATA_DIR', str(data_dir)), \
                 patch.object(server, 'DATA_FILE', str(data_file)):
                now = int(time.time() * 1000)
                reply_id = str(uuid.uuid4())
                mac_id = str(uuid.uuid4())
                unknown_id = str(uuid.uuid4())

                self.assertEqual(self.dispatch_http('POST', '/api/reply', {
                    'id': reply_id, 'text': 'Hello', 'avatar': 'booth_heart', 'at': now,
                })[0], 200)
                self.assertEqual(self.dispatch_http('POST', '/api/mac-reply', {
                    'id': mac_id, 'text': 'Hey!', 'avatar': 'booth_soft',
                })[0], 200)

                # Unknown target returns 404
                self.assertEqual(self.dispatch_http('POST', '/api/chat-react', {'targetId': unknown_id, 'emoji': '❤️'})[0], 404)
                self.assertEqual(self.dispatch_http('POST', '/api/reply-react', {'targetId': unknown_id, 'emoji': '❤️'})[0], 404)

                # Invalid payloads return 400
                for bad in (
                    'not-a-dict',
                    {'targetId': '', 'emoji': '❤️'},
                    {'targetId': 'x' * 81, 'emoji': '❤️'},
                    {'targetId': reply_id, 'emoji': '🔥'},
                    {'targetId': reply_id, 'emoji': 123},
                ):
                    self.assertEqual(self.dispatch_http('POST', '/api/chat-react', bad)[0], 400)
                    self.assertEqual(self.dispatch_http('POST', '/api/reply-react', bad)[0], 400)

                # Vadu and Jaanu react to the same message
                self.assertEqual(self.dispatch_http('POST', '/api/chat-react', {'targetId': reply_id, 'emoji': '🫶'})[0], 200)
                self.assertEqual(self.dispatch_http('POST', '/api/reply-react', {'targetId': reply_id, 'emoji': '😘'})[0], 200)
                self.assertEqual(self.dispatch_http('POST', '/api/chat-react', {'targetId': mac_id, 'emoji': '😂'})[0], 200)

                status, fetched = self.dispatch_http('GET', '/api/reply')
                self.assertEqual(status, 200)
                self.assertEqual(fetched['chatReactions'], {
                    reply_id: {'vadu': '🫶', 'jaanu': '😘'},
                    mac_id: {'vadu': '😂'},
                })

                # Clear one reaction while keeping the other
                self.assertEqual(self.dispatch_http('POST', '/api/chat-react', {'targetId': reply_id, 'emoji': ''})[0], 200)
                _, fetched2 = self.dispatch_http('GET', '/api/reply')
                self.assertEqual(fetched2['chatReactions'], {
                    reply_id: {'jaanu': '😘'},
                    mac_id: {'vadu': '😂'},
                })

                # Clear remaining reaction removes targetId entry completely
                self.assertEqual(self.dispatch_http('POST', '/api/reply-react', {'targetId': reply_id, 'emoji': ''})[0], 200)
                stored = server.read_data()
                self.assertEqual(stored['chatReactions'], {mac_id: {'vadu': '😂'}})

                # Snapshot filters out stale/invalid reactions and preserves active ones
                stored['chatReactions'][unknown_id] = {'vadu': '❤️'}
                stored['chatReactions'][mac_id]['other'] = '❤️'
                stored['chatReactions'][reply_id] = {'jaanu': 'x' * 17}
                snap = bridge.snapshot(stored, now)
                self.assertEqual(snap['chatReactions'], {mac_id: {'vadu': '😂'}})

    def test_shift_keeps_valid_start_and_end_individually(self):
        want = bridge.snapshot(self.good_data(), self.now)
        for bad_val in (float('nan'), 10**400, '24:00', '9:30', '04:60', '', 1930, True):
            with self.subTest(bad_end=str(bad_val)):
                data = self.good_data()
                data['ledger']['shift'] = {'start': '19:30', 'end': bad_val}
                bad = []
                state = bridge.snapshot(data, self.now, bad)
                bridge.encode(state, allow_nan=False)
                self.assertEqual(state['shiftStart'], '19:30')
                self.assertEqual(state['shiftEnd'], '04:00')
                self.assertEqual(state['dashboard']['ledger']['shift'], {'start': '19:30'})
                self.assertEqual((state['calls'], len(bad)), (want['calls'], 1))
            with self.subTest(bad_start=str(bad_val)):
                data = self.good_data()
                data['ledger']['shift'] = {'start': bad_val, 'end': '05:00'}
                bad = []
                state = bridge.snapshot(data, self.now, bad)
                bridge.encode(state, allow_nan=False)
                self.assertEqual(state['shiftStart'], '18:30')
                self.assertEqual(state['shiftEnd'], '05:00')
                self.assertEqual(state['dashboard']['ledger']['shift'], {'end': '05:00'})
                self.assertEqual((state['calls'], len(bad)), (want['calls'], 1))

        data = self.good_data()
        data['ledger']['shift'] = {'start': '19:30', 'end': '05:00', 'extra': float('nan')}
        state = bridge.snapshot(data, self.now)
        bridge.encode(state, allow_nan=False)
        self.assertEqual((state['shiftStart'], state['shiftEnd']), ('19:30', '05:00'))
        self.assertEqual(state['dashboard']['ledger']['shift'], {'start': '19:30', 'end': '05:00'})

        for bad_shift in ('x', 5, ['19:30']):
            data = self.good_data()
            data['ledger']['shift'] = bad_shift
            bad = []
            state = bridge.snapshot(data, self.now, bad)
            self.assertEqual((state['shiftStart'], state['shiftEnd'], len(bad)), ('18:30', '04:00', 1))
            self.assertEqual(state['dashboard']['ledger']['shift'], {})

    def test_leave_annual_paid_leave_uses_default_unless_finite_0_to_60(self):
        for invalid in ('nan', 'NaN', 'inf', '-inf', 'infinity', float('nan'), float('inf'), float('-inf'), 'many', -1, -0.5, 61, True, False, None, ''):
            with self.subTest(invalid=repr(invalid)):
                ledger = {'profile': {'contractStart': '2026-01-01', 'annualPaidLeave': invalid}, 'days': {}}
                res = bridge.leave(ledger, '2026-06-01')
                self.assertEqual(res['annual'], 12)
                self.assertEqual(res['accrued'], 6)
                data = self.good_data()
                data['ledger']['profile'] = {'contractStart': '2026-01-01', 'annualPaidLeave': invalid}
                state = bridge.snapshot(data, self.now)
                bridge.encode(state, allow_nan=False)

        for valid in (0, 0.5, 12, 18, 60):
            with self.subTest(valid=valid):
                ledger = {'profile': {'contractStart': '2026-01-01', 'annualPaidLeave': valid}, 'days': {}}
                res = bridge.leave(ledger, '2026-06-01')
                self.assertEqual(res['annual'], valid)
                self.assertEqual(res['accrued'], valid / 2)


if __name__ == '__main__':
    unittest.main()
