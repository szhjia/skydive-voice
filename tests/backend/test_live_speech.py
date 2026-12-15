from pathlib import Path
import tempfile
import threading
import unittest

from live_speech import LiveSpeech
from notify_service import Notifications


class LiveSpeechTests(unittest.TestCase):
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
