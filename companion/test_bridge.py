"""Run with python3 companion/test_bridge.py. No real dashboard files or network."""
import datetime as dt
import json
import sys
import unittest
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
        self.data['macReplies'] = [{'id': str(i), 'text': 'Miss you 🫶', 'at': self.now+i} for i in range(60)]
        state = bridge.snapshot(self.data, self.now)
        self.assertFalse(state['online'])
        self.assertEqual(len(state['macReplies']), 50)
        self.assertEqual(state['macReplies'][-1]['text'], 'Miss you 🫶')
        self.assertEqual(state['macReplies'][0]['id'], '10')

    def test_mac_reply_roundtrip_and_limit(self):
        request = Mock(path='/api/mac-reply')
        request.read_body.return_value = {'text': 'Miss you 🫶', 'avatar': 'booth_worried'}
        with patch.object(server, 'read_data', return_value=self.data), patch.object(server, 'write_data') as save:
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


if __name__ == '__main__':
    unittest.main()
