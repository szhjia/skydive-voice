from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from live_speech import LiveSpeech, QUESTION_WINDOW
from notify_service import Notifications


class LiveSpeechTests(unittest.TestCase):
    def test_question_reservation_survives_timeout_and_reconnect_then_expires(self):
        live = LiveSpeech()
        digest = 'a' * 64
        def ask():
            return live.speak('Which layout?', pickup=0, question_id=digest)['code']
        with patch('live_speech.time.monotonic', return_value=10) as clock:
            self.assertEqual(ask(), 'disconnected')
            live.exchange({'op':'enable'}, True)
            self.assertEqual(ask(), 'timeout')
            clock.return_value = 10 + QUESTION_WINDOW - 1
            live.exchange({'op':'enable'}, True)
            self.assertEqual(ask(), 'duplicate_question')
            self.assertEqual(live.status(), 'enabled')
            self.assertIsNone(live.job)
            clock.return_value += 1
            self.assertEqual(ask(), 'timeout')

    def test_only_speak_accepts_a_valid_digest_and_no_routing_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Notifications(directory, mock=True)
            request = {'op':'speak', 'text':'Which layout?', 'question_id':'a' * 64}
            self.assertEqual(state.dispatch(request)['code'], 'disconnected')
            for value in [None, False, '', 42, 'g' * 64, 'a' * 63, 'a' * 65, 'a' * 64 + '\n']:
                with self.subTest(value=value), self.assertRaises(ValueError):
                    state.dispatch(dict(request, question_id=value))
            for extra in [{'op':'show'}, {'threadId':'other'}, {'answer':'A'}, {'op':'progress'}]:
                with self.subTest(extra=extra), self.assertRaises(ValueError):
                    state.dispatch(dict(request, **extra))
            self.assertEqual(state.drain(), [])

    def test_expired_or_superseded_listener_cannot_claim_speech(self):
        live = LiveSpeech()
        self.assertEqual(live.speak('text')['code'], 'disconnected')
        previous = live.exchange({'op':'enable'}, True)
        active = live.exchange({'op':'enable'}, True)
        self.assertTrue(live.exchange(dict(previous, op='next'), True)['closed'])
        self.assertEqual(live.speak('test', pickup=0)['code'], 'timeout')
        self.assertTrue(live.exchange(dict(active, op='next'), True)['closed'])
        self.assertEqual(live.status(), 'off')

    def test_in_flight_request_cannot_be_taken_twice_and_disconnect_releases_waiter(self):
        live = LiveSpeech()
        session = live.exchange({'op':'enable'}, True)
        results = []
        thread = threading.Thread(target=lambda: results.append(live.speak('message', completion=1)))
        thread.start()
        try:
            job = live.exchange(dict(session, op='next'), True, wait=1)
            self.assertEqual(job['text'], 'message')
            self.assertEqual(live.status(), 'busy')
            self.assertEqual(live.exchange(dict(session, op='next'), True, wait=0), {})
            self.assertEqual(live.speak('overlap')['code'], 'busy')
            with self.assertRaises(ValueError):
                live.exchange(dict(session, op='finish', id='stale', result='played'), True)
            live.exchange(dict(session, op='disable'), True)
        finally:
            thread.join(2)
        self.assertEqual(results, [{'ok':False, 'code':'disconnected'}])

    def test_voice_persists_and_client_payloads_are_strict(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Notifications(directory, mock=True)
            self.assertEqual(state.voice, 'marin')
            state.set_voice('ash')
            self.assertEqual(Notifications(directory, mock=True).voice, 'ash')
            self.assertEqual((Path(directory)/'voice').stat().st_mode & 0o777, 0o600)
            with self.assertRaises(ValueError):
                state.set_voice('unsupported')
            for payload in [{'text':''}, {'text':'x'*2001}, {'text':'a','apiKey':'fake'},
                            {'text':'a','voice':'sage'}, {'text':'\x1b'}, {'text':'\ud800'}]:
                with self.assertRaises(ValueError):
                    state.dispatch(dict(payload, op='speak'))
