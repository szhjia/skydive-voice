import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from notify_service import send


class DesktopLifecycleTests(unittest.TestCase):
    def test_parent_pipe_lifetime_cleans_up_own_service_and_socket(self):
        with tempfile.TemporaryDirectory(prefix='ov-',dir='/private/tmp') as runtime:
            child=subprocess.Popen(['/usr/bin/python3','-B','server.py','--desktop','--machine','--mock','--port','0','--runtime-dir',runtime],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
            try:
                ready=json.loads(child.stdout.readline())
                self.assertTrue(ready['url'].startswith('http://127.0.0.1:'))
                self.assertEqual(send({'op':'status'},runtime)['mode'],'mock')
                child.stdin.close();child.wait(timeout=5)
                self.assertEqual(child.returncode,0);self.assertFalse((Path(runtime)/'notify.sock').exists())
                self.assertEqual(child.stderr.read(),'')
            finally:
                if child.poll() is None:child.kill();child.wait()
                child.stdout.close();child.stderr.close()

    def test_tauri_has_no_remote_ipc_plugins_or_global_api(self):
        config=json.loads(Path('src-tauri/tauri.conf.json').read_text())
        self.assertEqual(config['app']['security']['capabilities'],[])
        self.assertFalse(config['app']['withGlobalTauri'])
        self.assertEqual(config['app']['windows'],[])
        manifest=Path('src-tauri/Cargo.toml').read_text()
        self.assertNotIn('tauri-plugin-shell',manifest)
        self.assertNotIn('tauri-plugin-autostart',manifest)
        self.assertNotIn('tauri-plugin-notification',manifest)


if __name__=='__main__':unittest.main()
