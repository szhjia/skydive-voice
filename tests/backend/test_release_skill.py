"""Release guardrails. No Keychain, network or release mutations."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from voice_test_support import ROOT

SCRIPT = ROOT / '.agents/skills/release-skydive-voice/scripts/release.py'
spec = importlib.util.spec_from_file_location('release', SCRIPT)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class ReleaseGuardTests(unittest.TestCase):
    def test_dirty_checkout_or_different_push_destination_blocks_release(self):
        with patch.object(release, 'read', return_value='abc'):
            flow = release.Release()
        origin = 'git@github.com:' + release.REPO + '.git'
        for answers in ([str(ROOT), ' M README.md'],
                        [str(ROOT), '', flow.commit, origin, 'git@github.com:other/project.git']):
            with patch.object(release, 'read', side_effect=answers), self.assertRaises(ValueError):
                flow.clean()
        with patch.object(release, 'read', side_effect=[str(ROOT), '', flow.commit, origin, origin]):
            flow.clean()

    def test_manifest_versions_match(self):
        self.assertEqual(release.ROOT, ROOT)
        self.assertEqual(release.version(), json.loads((ROOT / 'package.json').read_text())['version'])

    def test_identity_must_be_unique_and_from_the_release_team(self):
        identity = 'A' * 40
        team = 'EXAMPLE123'
        entry = f'1) {identity} "Developer ID Application: Example ({team})"'
        with patch.dict(os.environ, SKYDIVE_TEAM_ID=team, clear=True), patch.object(release, 'read') as read:
            read.return_value = entry
            self.assertEqual(release.signing_identity(), identity)
            for output in (entry.replace(team, 'OTHER'), entry + '\n' + entry):
                read.return_value = output
                with self.assertRaises(ValueError):
                    release.signing_identity()

    def test_private_settings_are_optional_for_inspection_and_required_for_signing(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, 'ROOT', Path(tmp)), \
                patch.dict(os.environ, clear=True), patch.object(release, 'read') as read:
            with self.assertRaises(ValueError):
                release.signing_identity()
            read.assert_not_called()
            settings = Path(tmp) / '.env.skydive-release'
            settings.write_text('NOTARY_KEYCHAIN_PROFILE=mock-profile\nSKYDIVE_TEAM_ID=EXAMPLE123\n')
            self.assertEqual(release.profile(), 'mock-profile')
            self.assertEqual(release.team_id(), 'EXAMPLE123')
            with patch.dict(os.environ, SKYDIVE_TEAM_ID='EXAMPLE456'):
                self.assertEqual(release.team_id(), 'EXAMPLE456')
            for invalid in ('SKYDIVE_TEAM_ID=bad', 'SKYDIVE_TEAM_ID=EXAMPLE123\nUNEXPECTED=value',
                            'SKYDIVE_TEAM_ID=EXAMPLE123\nSKYDIVE_TEAM_ID=EXAMPLE456'):
                settings.write_text(invalid)
                with self.assertRaises(ValueError):
                    release.team_id()

    def test_only_matching_accepted_apple_receipt_is_valid(self):
        log = dict(jobId='job', status='Accepted', sha256='source',
                   ticketContents=[dict(cdhash='code', arch='arm64')])
        release.validate_log(log, 'job', 'source', 'code')
        for change in (dict(status='Invalid'), dict(jobId='other'), dict(sha256='final'),
                       dict(ticketContents=[]), dict(ticketContents=[dict(cdhash='other', arch='arm64')])):
            with self.subTest(change=change), self.assertRaises(ValueError):
                release.validate_log(dict(log, **change), 'job', 'source', 'code')

    def test_checksum_binds_the_name_and_contents(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / 'test.zip'
            archive.write_bytes(b'notarized')
            checksum = archive.with_suffix('.zip.sha256')
            checksum.write_text(release.digest(archive) + '  test.zip\n')
            release.check_pair(archive)
            archive.write_bytes(b'changed')
            with self.assertRaises(ValueError):
                release.check_pair(archive)
            checksum.write_text(release.digest(archive) + '  ../../other.zip\n')
            with self.assertRaises(ValueError):
                release.check_pair(archive)
