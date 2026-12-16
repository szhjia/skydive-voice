"""Exercise release recovery with local fixtures and fake external commands."""
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import shutil
import tempfile
import unittest
from unittest.mock import patch

from voice_test_support import ROOT

SCRIPT = ROOT / '.agents/skills/release-skydive-voice/scripts/release.py'
spec = importlib.util.spec_from_file_location('release', SCRIPT)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
JOB = '00000000-0000-4000-8000-000000000001'


class ReleaseFlowTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for mock in (patch.object(release, 'ROOT', self.root),
                     patch.object(release, 'print', create=True),
                     patch.object(release, 'version', return_value='1.2.3'),
                     patch.object(release, 'read', return_value='abc'),
                     patch.object(release.Release, 'clean'),
                     patch.dict(os.environ, NOTARY_KEYCHAIN_PROFILE='mock-profile',
                                SKYDIVE_TEAM_ID='EXAMPLE123')):
            mock.start()
            self.addCleanup(mock.stop)
        self.flow = release.Release()
        self.flow.input.parent.mkdir(parents=True)
        self.flow.input.write_bytes(b'signed archive')

    def test_unknown_upload_outcome_blocks_resubmission(self):
        with patch.object(release, 'extract'), patch.object(release, 'inspect_app', return_value='cd'), \
                patch.object(release, 'notary', side_effect=TimeoutError) as apple:
            with self.assertRaises(TimeoutError):
                self.flow.submit()
            self.assertNotIn('id', json.loads(self.flow.receipt.read_text()))
            with self.assertRaises(ValueError):
                self.flow.submit()
            with self.assertRaises(ValueError):
                self.flow.finish()
            apple.assert_called_once()

    def test_resume_waits_for_same_job_and_checks_original_bytes(self):
        with patch.object(release, 'extract'), patch.object(release, 'inspect_app', return_value='cd'), \
                patch.object(release, 'notary', return_value={'id': JOB}) as apple:
            self.flow.submit()
            apple.side_effect = TimeoutError
            with self.assertRaises(TimeoutError):
                self.flow.finish()
            apple.side_effect = None
            apple.return_value = {'id': JOB, 'status': 'Accepted'}
            log = dict(jobId=JOB, sha256=release.digest(self.flow.input), status='Accepted',
                       ticketContents=[dict(cdhash='cd', arch='arm64')])
            release.read.return_value = json.dumps(log)
            def pack(app, path):
                path.write_bytes(b'stapled archive')
            with patch.object(release, 'pack', side_effect=pack), patch.object(release, 'run'):
                self.flow.finish()
                release.check_pair(self.flow.output)
                self.assertNotEqual(release.digest(self.flow.input), release.digest(self.flow.output))
                self.flow.input.write_bytes(b'different')
                with self.assertRaises(ValueError):
                    self.flow.finish()
            self.assertEqual([call.args[:2] for call in apple.call_args_list],
                             [('submit', self.flow.input), ('wait', JOB), ('wait', JOB)])

    def test_wrong_public_digest_stops_install_before_extraction(self):
        name = self.flow.public.name
        url = f'https://github.com/{release.REPO}/releases/download/v1.2.3/{name}'
        data = dict(tag_name='v1.2.3', draft=False, prerelease=False,
                    assets=[dict(name=name, browser_download_url=url, state='uploaded', digest='sha256:bad')])
        release.read.side_effect = ['abc\trefs/tags/v1.2.3^{}', json.dumps(data)]
        def fake_download(*args):
            self.assertEqual(args[0], 'curl')
            args[-1].write_bytes(b'downloaded')
        with patch.object(release, 'run', side_effect=fake_download), patch.object(release, 'extract') as extract:
            with self.assertRaisesRegex(ValueError, 'digest mismatch'):
                self.flow.install()
            extract.assert_not_called()

    def test_failed_post_install_validation_restores_previous_app(self):
        app = self.root / release.APP
        source = self.root / 'new'
        (app / 'Contents').mkdir(parents=True)
        (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleShortVersionString':'1.2.2'}))
        source.mkdir()
        (source / 'marker').write_text('new')
        def fake_run(command, *args):
            if command == 'ditto':
                shutil.copytree(*args)
            elif command == 'diff':
                self.assertTrue((args[-1] / 'marker').is_file())
            else:
                self.assertEqual(command, 'codesign')
        def fake_exchange(left, right):
            tmp = self.root / 'swap'
            left.rename(tmp)
            right.rename(left)
            tmp.rename(right)
        with patch.object(release, 'run', side_effect=fake_run), \
                patch.object(release, 'exchange', side_effect=fake_exchange), \
                patch.object(release, 'inspect_app', side_effect=['ok', ValueError('bad install')]):
            with self.assertRaisesRegex(ValueError, 'bad install'):
                release.install_bundle(source, app, self.flow.ver)
        self.assertTrue((app / 'Contents/Info.plist').is_file())
        self.assertFalse((app / 'marker').exists())
