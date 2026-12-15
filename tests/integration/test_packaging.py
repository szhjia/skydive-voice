import json
import runpy
import shlex
import subprocess
import tempfile
import unittest
from pathlib import Path
from voice_test_support import ROOT, PUBLIC_ASSETS

builder=runpy.run_path(str(ROOT / 'scripts/build-desktop.py'))
seal_bundle=builder['seal_bundle']
stage_resources = runpy.run_path(str(ROOT / 'scripts/prepare-desktop.py'))['stage_resources']


class PackagingTests(unittest.TestCase):
    def test_only_runtime_files_are_staged(self):
        expected = {'server.py', 'live_speech.py', 'notify_service.py', 'skydive-voice',
                    'voice-notify.py', *PUBLIC_ASSETS}
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'voice'
            stage_resources(target)
            self.assertEqual({p.name for p in target.iterdir()}, expected)
            self.assertEqual((target / 'skydive-voice').stat().st_mode & 0o777, 0o755)

    def test_unexpected_resources_are_preserved_and_block_packaging(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'voice'
            target.mkdir()
            extra = target / 'unexpected.txt'
            extra.write_text('preserve')
            with self.assertRaises(SystemExit):
                stage_resources(target)
            self.assertEqual(extra.read_text(), 'preserve')
            self.assertFalse((target / 'server.py').exists())

    def test_tauri_uses_the_shell_and_staged_resources(self):
        project = builder['DESKTOP']
        self.assertEqual(project, ROOT / 'src/desktop')
        config = json.loads((project / 'tauri.conf.json').read_text())
        shell = project / config['build']['frontendDist']
        self.assertEqual(shell, project / 'shell')
        self.assertTrue((shell / 'index.html').is_file())
        resources = config['bundle']['resources']
        self.assertEqual({(project / src).resolve(): dest for src, dest in resources.items()},
                         {ROOT / 'desktop-resources/voice': 'voice/'})

    def test_staging_does_not_write_through_a_symlink(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'voice'
            target.mkdir()
            original = Path(folder) / 'original'
            original.write_text('preserve')
            (target / 'server.py').symlink_to(original)
            with self.assertRaises(SystemExit):
                stage_resources(target)
            self.assertEqual(original.read_text(), 'preserve')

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
        command = shlex.split(json.loads((ROOT / 'package.json').read_text())['scripts']['tauri'])
        for action in ('dev', 'build'):
            result = subprocess.run(command + [action, '--help'], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('--tauri', result.stdout)
        invalid = subprocess.run(command + ['dev', '--sign', '-'], cwd=ROOT, capture_output=True, text=True)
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
