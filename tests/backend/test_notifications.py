import json
import os
from pathlib import Path
import stat
import struct
import tempfile
import unittest
from unittest.mock import patch

from notify_service import Notifications, validate_wav, private_dir, default_runtime
from voice_test_support import wav


class NotificationTests(unittest.TestCase):
    def test_mock_data_directory_is_separate_from_real_data(self):
        self.assertNotEqual(default_runtime(),default_runtime(True))
        self.assertEqual(default_runtime(True).name,'SkydiveVoiceMock')
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='ov-',dir='/private/tmp')
        self.root=Path(self.temp.name)
        self.plays=[]
        self.state=Notifications(self.root,mock=True,player=lambda:self.plays.append('cached'))

    def tearDown(self):
        self.temp.cleanup()

    def test_fixed_cache_validation_permissions_and_no_paths(self):
        raw=wav();validate_wav(raw);self.state.save(raw)
        self.assertEqual(self.state.read_clip(),raw)
        self.assertEqual(stat.S_IMODE(self.state.clip.stat().st_mode),0o600)
        for bad in [b'bad',raw[:-1],raw+b'extra',raw[:24]+struct.pack('<I',48000)+raw[28:]]:
            with self.assertRaises(ValueError):validate_wav(bad)
        self.assertEqual(self.state.dispatch({'op':'play','clip':'complete'})['source'],'cache')
        self.assertEqual(self.plays,['cached'])

    def test_restricted_protocol_rejects_execution_key_paths_and_unknown_fields(self):
        for request in [{'op':'exec','command':'echo forbidden'},{'op':'synthesize','text':'hello'},
                        {'op':'show','text':'hello','apiKey':'offline-test-only'},
                        {'op':'play','clip':'../../elsewhere'},{'op':'show','text':''},
                        {'op':'show','text':'a'*2001},{'op':'show','text':'escape\x1b'}]:
            with self.subTest(request=request),self.assertRaises(ValueError):self.state.dispatch(request)
        self.assertEqual(self.state.drain(),[])

    def test_queue_bounded_and_show_never_plays_or_synthesizes(self):
        for i in range(10):
            result=self.state.dispatch({'op':'show','text':'通知'+str(i)})
            self.assertFalse(result['synthesis']);self.assertNotIn('通知',json.dumps(result))
        self.assertEqual(self.state.dispatch({'op':'show','text':'overflow'})['code'],'queue_full')
        self.assertEqual(len(self.state.drain()),10);self.assertEqual(self.state.drain(),[]);self.assertEqual(self.plays,[])

    def test_symlinks_and_public_permissions_rejected_without_overwrite(self):
        actual=self.root/'actual';actual.mkdir(mode=0o700)
        alias=self.root/'alias';alias.symlink_to(actual)
        with self.assertRaises(ValueError):private_dir(alias)
        actual.chmod(0o755)
        with self.assertRaises(ValueError):private_dir(actual)
        audio=self.root/'other.wav';audio.write_bytes(wav());self.state.clip.symlink_to(audio)
        self.assertFalse(self.state.has_clip())

    def test_player_is_fixed_binary_no_shell_and_preserves_volume(self):
        self.state.save(wav())
        def check_cursor(*args, **kwargs):
            self.assertEqual(os.lseek(kwargs['pass_fds'][0],0,os.SEEK_CUR),0)
        with patch('notify_service.subprocess.run',side_effect=check_cursor) as run:
            self.state.play_system()
        args,kwargs=run.call_args
        self.assertEqual(args[0][0],'/usr/bin/afplay');self.assertTrue(args[0][1].startswith('/dev/fd/'))
        self.assertFalse(kwargs.get('shell',False));self.assertEqual(len(args[0]),2)
        self.assertEqual(kwargs['timeout'],35)

    def test_missing_cache_and_concurrent_playback(self):
        self.assertFalse(self.state.dispatch({'op':'play','clip':'complete'})['ok'])
        self.state.save(wav());self.state.play_lock.acquire()
        try:self.assertEqual(self.state.dispatch({'op':'play','clip':'complete'})['code'],'busy')
        finally:self.state.play_lock.release()
