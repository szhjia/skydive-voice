import http.client
import json
from pathlib import Path
import runpy
import select
import subprocess
import tempfile
import unittest
from urllib.parse import urlsplit

from notify_service import send
from voice_test_support import ROOT, PUBLIC_ASSETS


class DesktopLifecycleTests(unittest.TestCase):
    def test_parent_pipe_lifetime_cleans_up_own_service_and_socket(self):
        self.assertEqual((ROOT / 'server.py').resolve(), ROOT / 'src/backend/server.py')
        self.check_runtime(ROOT)

    def test_flat_bundle_runs_without_the_source_tree_on_the_search_path(self):
        stage = runpy.run_path(str(ROOT / 'scripts/prepare-desktop.py'))['stage_resources']
        with tempfile.TemporaryDirectory() as folder:
            resources = Path(folder) / 'App Resources/voice'
            stage(resources)
            self.check_runtime(resources)

    def check_runtime(self, resources):
        with tempfile.TemporaryDirectory(prefix='ov-', dir='/private/tmp') as runtime:
            command = ['/usr/bin/python3', '-B', resources / 'server.py', '--desktop',
                       '--machine', '--mock', '--port', '0', '--runtime-dir', runtime]
            with subprocess.Popen(command, cwd=runtime, stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as child:
                try:
                    self.assertTrue(select.select([child.stdout], [], [], 5)[0], 'Startup timed out')
                    ready = json.loads(child.stdout.readline())
                    self.assertTrue(ready['url'].startswith('http://127.0.0.1:'))
                    self.assertEqual(send({'op': 'status'}, runtime)['mode'], 'mock')
                    cli = subprocess.run([resources / 'skydive-voice', '--runtime-dir', runtime,
                                          'status'], cwd=runtime, capture_output=True, text=True,
                                         check=True, timeout=5)
                    self.assertEqual(json.loads(cli.stdout)['mode'], 'mock')
                    self.check_assets(urlsplit(ready['url']).port)
                    child.stdin.close()
                    child.wait(timeout=5)
                    self.assertEqual(child.returncode, 0)
                    self.assertFalse((Path(runtime) / 'notify.sock').exists())
                    self.assertEqual(child.stderr.read(), '')
                finally:
                    if child.poll() is None:
                        child.kill()

    def check_assets(self, port):
        private = ('server.py', 'web_keychain.py', 'webrtc-loopback.mjs')
        for name in PUBLIC_ASSETS + private:
            with self.subTest(asset=name):
                conn = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
                try:
                    conn.request('GET', '/' + name)
                    response = conn.getresponse()
                    if name in private:
                        self.assertEqual(response.status, 404)
                    else:
                        expected = ROOT / 'src/frontend' / name
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.read(), expected.read_bytes())
                finally:
                    conn.close()

    def test_tauri_has_no_remote_ipc_plugins_or_global_api(self):
        project = ROOT / 'src/desktop'
        config = json.loads((project / 'tauri.conf.json').read_text())
        self.assertEqual(config['app']['security']['capabilities'], [])
        self.assertFalse(config['app']['withGlobalTauri'])
        self.assertEqual(config['app']['windows'], [])
        manifest = (project / 'Cargo.toml').read_text()
        self.assertNotIn('tauri-plugin-shell', manifest)
        self.assertNotIn('tauri-plugin-autostart', manifest)
        self.assertNotIn('tauri-plugin-notification', manifest)


if __name__ == '__main__':
    unittest.main()
