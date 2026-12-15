import runpy
import subprocess
import unittest
from pathlib import Path

seal_bundle=runpy.run_path('scripts/build-desktop.py')['seal_bundle']


class PackagingTests(unittest.TestCase):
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
