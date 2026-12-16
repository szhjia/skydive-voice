import http.client
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

from voice_test_support import ROOT
from notify_service import Notifications, NotificationServer, send
import server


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

    def test_question_reminders_are_thread_scoped_and_option_reading_is_explicit(self):
        cli = [ROOT / 'skydive-voice', '--mock', '--runtime-dir', str(self.root)]
        first = {'PATH':'/usr/bin:/bin', 'CODEX_THREAD_ID':'fixture-first'}
        second = dict(first, CODEX_THREAD_ID='fixture-second')
        unknown = {'PATH':first['PATH']}
        question = '请选择布局。'
        def call(env, *args):
            result = subprocess.run(cli + list(args), env=env, capture_output=True, text=True, timeout=4)
            self.assertEqual(result.stderr, '')
            data = json.loads(result.stdout)
            self.assertEqual(result.returncode, 0 if data['ok'] else 1)
            return data

        self.assertFalse(call(unknown, 'status')['question_dedup'])
        self.assertEqual(call(unknown, 'speak', '--question', question)['code'], 'missing_thread')
        self.assertEqual(call(first, 'speak', '--question', question)['code'], 'disconnected')
        _, session = self.post({'op':'enable'})
        self.assertTrue(call(first, 'status')['question_dedup'])
        progress = 'Checking whether the build succeeded? Still running.'
        self.assertFalse(call(first, 'show', '--text', progress)['synthesis'])
        self.assertEqual([item['text'] for item in self.state.drain()], [progress])
        self.assertEqual(self.state.live.exchange(dict(session, op='next'), True, wait=0), {})

        def deliver(env, text, flag, result='played'):
            with subprocess.Popen(cli + ['speak', flag, text], env=env, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True) as child:
                try:
                    code, job = self.post(dict(session, op='next'))
                    self.assertEqual(code, 200)
                    self.assertEqual(set(job), {'id','text','expires'})
                    self.assertEqual(job['text'], text)
                    self.assertEqual(call(env, 'status')['speech'], 'busy')
                    self.assertEqual(self.post(dict(session, op='finish', id=job['id'], result=result))[0], 200)
                    out, err = child.communicate(timeout=4)
                    self.assertEqual(json.loads(out)['ok'], result == 'played')
                    for private in (text, 'fixture-', 'question_id'):
                        self.assertNotIn(private, out + err)
                finally:
                    if child.poll() is None:
                        child.kill()

        deliver(first, question, '--question')
        duplicate = call(first, 'speak', '--question', '  ' + question + '\n')
        self.assertEqual(duplicate, {'ok':False, 'code':'duplicate_question'})
        deliver(second, question, '--question', 'failed')
        self.assertEqual(call(second, 'speak', '--question', question), duplicate)
        deliver(first, '请选择颜色。', '--question')
        deliver(first, 'A. 简版。B. 详版。C. 保留 $5 和 $(literal)。', '--')
        deliver(first, '任务已完成。', '--')
        self.assertEqual(self.state.live.exchange(dict(session, op='next'), True, wait=0), {})
        self.assertEqual(self.state.drain(), [])
        self.assertEqual(self.post(dict(session, op='disable'))[0], 200)

    def test_task_summaries_are_literal_single_arguments_in_the_mock_session(self):
        cli = [ROOT / 'skydive-voice', '--mock', '--runtime-dir', str(self.root)]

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
            with subprocess.Popen([ROOT / 'skydive-voice','--mock','--runtime-dir',str(self.root),'speak','动态通知'],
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
