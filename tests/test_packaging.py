import json
import runpy
import shlex
import subprocess
import unittest
from pathlib import Path

builder=runpy.run_path('scripts/build-desktop.py')
seal_bundle=builder['seal_bundle']


class PackagingTests(unittest.TestCase):
    def test_development_runs_offline_without_a_second_static_server(self):
        for no_watch in (False, True):
            command = builder['dev_command'](Path('/local/cargo-tauri'), no_watch)
            self.assertEqual(command[:2], ['/local/cargo-tauri', 'dev'])
            self.assertEqual('--no-watch' in command, no_watch)
            self.assertIn('--no-dev-server', command)
            self.assertEqual(command[-2:], ['--', '--offline'])
            config = json.loads(command[command.index('--config') + 1])
            self.assertEqual(config['identifier'], 'com.szhjia.skydive-voice.dev')
            self.assertEqual(config['productName'], 'Skydive Voice Dev')

    def test_package_tauri_entry_accepts_dev_and_build(self):
        command = shlex.split(json.loads(Path('package.json').read_text())['scripts']['tauri'])
        for action in ('dev', 'build'):
            result = subprocess.run(command + [action, '--help'], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('--tauri', result.stdout)
        invalid = subprocess.run(command + ['dev', '--sign', '-'], capture_output=True, text=True)
        self.assertEqual(invalid.returncode, 2)
        self.assertIn('Development runs', invalid.stderr)

    def test_local_ad_hoc_signature_requires_no_key_and_must_verify(self):
        calls=[]
        seal_bundle(Path('/private/tmp/fake-app.app'),{'PATH':'/usr/bin:/bin'},lambda command,**kwargs:calls.append((command,kwargs)))
        self.assertEqual(len(calls),2)
        signing=calls[0][0]
        self.assertEqual(signing[signing.index('--sign')+1],'-')
        self.assertIn('--timestamp=none',signing)
        self.assertEqual(calls[1][0][1:4],['--verify','--deep','--strict'])
        self.assertTrue(all(kwargs['check'] for _,kwargs in calls))

    def test_failed_verification_blocks_delivery(self):
        def fail_verify(command,**kwargs):
            if '--verify' in command:raise subprocess.CalledProcessError(1,command)
        with self.assertRaises(subprocess.CalledProcessError):
            seal_bundle(Path('/private/tmp/fake-app.app'),{},fail_verify)


if __name__=='__main__':unittest.main()
