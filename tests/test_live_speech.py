import http.client
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

from live_speech import LiveSpeech
from notify_service import Notifications, NotificationServer, send
import server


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


class LiveIntegrationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='sv-', dir='/private/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.state = Notifications(self.root, mock=True)
        self.sock = NotificationServer(self.state)
        self.addCleanup(self.sock.close)
        self.http = server.make_server(0, mock=True, upstream=lambda *args: self.fail('network'))
        self.http.notifications = self.state
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def post(self, data, path='/api/live', auth=True):
        host = '127.0.0.1:' + str(self.http.server_port)
        conn = http.client.HTTPConnection(host, timeout=4)
        headers = {'Content-Type':'application/json','Origin':'http://'+host}
        if auth:
            headers['X-Local-Token'] = self.http.local_token
        conn.request('POST', path, json.dumps(data), headers)
        response = conn.getresponse()
        result = response.status, json.loads(response.read())
        conn.close()
        return result

    def test_task_summaries_are_literal_single_arguments_in_the_mock_session(self):
        cli = ['./skydive-voice', '--mock', '--runtime-dir', str(self.root)]

        def status():
            result = subprocess.run(cli + ['status'], capture_output=True, text=True, check=True, timeout=4)
            return json.loads(result.stdout)['speech']

        self.assertEqual(status(), 'off')
        _, session = self.post({'op':'enable'})
        for summary in ('界面调整完成，三项测试通过。', "One test didn't pass. Check the $5 limit."):
            self.assertEqual(status(), 'enabled')
            with subprocess.Popen(cli + ['speak', summary], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                  text=True) as process:
                try:
                    code, job = self.post(dict(session, op='next'))
                    self.assertEqual(code, 200)
                    self.assertEqual(job['text'], summary)
                    self.assertEqual(status(), 'busy')
                    self.post(dict(session, op='finish', id=job['id'], result='played'))
                    out, err = process.communicate(timeout=4)
                    self.assertEqual(process.returncode, 0)
                    self.assertEqual(json.loads(out)['source'], 'mock')
                    self.assertNotIn(summary, out + err)
                finally:
                    if process.poll() is None:
                        process.kill()
        self.post(dict(session, op='disable'))
        self.assertEqual(status(), 'off')

    @patch('server.http.client.HTTPSConnection', side_effect=AssertionError('real network'))
    def test_cli_to_private_webview_and_back(self, _):
        self.assertEqual(self.post({'op':'enable'}, auth=False)[0],403)
        self.assertEqual(self.post({'voice':'ash'}, '/api/voice', False)[0],403)
        self.assertEqual(self.post({'voice':'ash'}, '/api/voice'), (200, {'voice':'ash'}))
        self.assertEqual(self.post({'voice':'other'}, '/api/voice')[0],400)
        self.assertEqual(send({'op':'speak','text':'off'},self.root)['code'],'disconnected')
        code,session = self.post({'op':'enable'})
        self.assertEqual(code,200)
        for result in ('played','failed'):
            with subprocess.Popen(['./skydive-voice','--mock','--runtime-dir',str(self.root),'speak','动态通知'],
                                  stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True) as process:
                try:
                    code,job = self.post(dict(session,op='next'))
                    self.assertEqual(code,200)
                    self.assertEqual(job['text'],'动态通知')
                    self.assertEqual(send({'op':'status'},self.root)['speech'],'busy')
                    self.assertEqual(send({'op':'play','clip':'complete'},self.root)['code'],'busy')
                    self.assertEqual(self.post(dict(session,op='finish',id=job['id'],result=result))[0],200)
                    out,err = process.communicate(timeout=3)
                    self.assertEqual(process.returncode,0 if result=='played' else 1)
                    self.assertEqual(json.loads(out)['ok'],result=='played')
                    self.assertNotIn('动态通知',out)
                    self.assertEqual(err,'')
                finally:
                    if process.poll() is None:
                        process.kill()
        self.assertEqual(self.post(dict(session,op='disable'))[0],200)
        self.assertEqual(send({'op':'status'},self.root)['speech'],'off')
        self.assertFalse(self.state.clip.exists())
        self.assertEqual(self.state.drain(),[])
