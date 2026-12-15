import http.client
import json
from pathlib import Path
import socket
import stat
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
from notify_service import (Notifications, NotificationServer, send)
import server
from voice_test_support import ROOT, wav


class SocketTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='ov-',dir='/private/tmp')
        self.root=Path(self.temp.name)
        self.plays=[]
        self.state=Notifications(self.root,mock=True,player=lambda:self.plays.append('cached'))

    def tearDown(self):
        self.temp.cleanup()

    def test_real_unix_socket_cli_same_user_permissions_and_instance_lock(self):
        running=NotificationServer(self.state)
        try:
            self.assertEqual(stat.S_IMODE(running.path.stat().st_mode),0o600)
            with self.assertRaises(ValueError):NotificationServer(self.state)
            self.assertTrue(send({'op':'show','text':'offline notification'},self.root)['ok'])
            self.state.save(wav())
            with patch('server.http.client.HTTPSConnection',side_effect=AssertionError('External network forbidden')):
                self.assertEqual(send({'op':'play','clip':'complete'},self.root)['source'],'cache')
            result=subprocess.run(['/usr/bin/python3','-B',ROOT / 'src/cli/voice-notify.py','--runtime-dir',str(self.root),'show','--text','CLI offline'],capture_output=True,text=True,check=True)
            self.assertEqual(json.loads(result.stdout)['status'],'queued')
            self.assertNotIn('CLI offline',result.stdout)
            with socket.socket(socket.AF_UNIX) as client:
                client.connect(str(running.path));client.sendall(b'{"op":"exec","command":"no"}\n')
                self.assertFalse(json.loads(client.recv(1000))['ok'])
        finally:running.close()
        self.assertFalse(running.path.exists())

    def test_non_socket_runtime_file_not_overwritten(self):
        path=self.root/'notify.sock';path.write_text('preserve')
        with self.assertRaises(ValueError):NotificationServer(self.state)
        self.assertEqual(path.read_text(),'preserve')


class HTTPBridgeTests(unittest.TestCase):
    def test_authenticated_save_and_inbox_cannot_create_synthesis(self):
        with tempfile.TemporaryDirectory(prefix='ov-',dir='/private/tmp') as root:
            httpd=server.make_server(0,mock=True,upstream=lambda *a:self.fail('No synthesis allowed'))
            httpd.notifications=Notifications(root,mock=True,player=lambda:None)
            thread=threading.Thread(target=httpd.serve_forever,daemon=True);thread.start()
            host='127.0.0.1:'+str(httpd.server_port)
            def request(method,path,data=None,auth=True):
                connection=http.client.HTTPConnection('127.0.0.1',httpd.server_port,timeout=2)
                headers={'Host':host,'Origin':'http://'+host,'Content-Type':'audio/wav'}
                if auth:headers['X-Local-Token']=httpd.local_token
                connection.request(method,path,data,headers);response=connection.getresponse()
                result=response.status,json.loads(response.read());connection.close();return result
            try:
                self.assertEqual(request('POST','/api/clip',wav(),False)[0],403)
                self.assertEqual(request('POST','/api/clip',b'bad')[0],400)
                self.assertEqual(request('POST','/api/clip',wav())[0],200)
                httpd.notifications.dispatch({'op':'show','text':'<script>literal only</script>'})
                self.assertEqual(request('GET','/api/notifications',auth=False)[0],403)
                self.assertEqual(request('GET','/api/notifications')[1]['items'][0]['text'],'<script>literal only</script>')
                self.assertEqual(request('GET','/api/notifications')[1]['items'],[])
                self.assertEqual(request('POST','/api/call',b'{}')[0],409)
            finally:httpd.shutdown();httpd.server_close();thread.join()


if __name__=='__main__':unittest.main()
