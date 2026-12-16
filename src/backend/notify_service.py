"""Restricted local notification API. Unix permissions are the authentication boundary."""
import fcntl
import json
import os
import pwd
import re
import socket
import socketserver
import stat
import struct
import subprocess
import threading
from collections import deque
from pathlib import Path
from live_speech import LiveSpeech, VOICES

MAX_WAV = 1440044  # 30s, mono PCM16, 24kHz, canonical 44-byte header
MAX_MESSAGE = 16384


def default_runtime(mock=False):
    # No environment or credential discovery.
    return Path(pwd.getpwuid(os.getuid()).pw_dir) / 'Library/Application Support' / ('SkydiveVoiceMock' if mock else 'SkydiveVoice')


def private_dir(path):
    path = Path(path)
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError('Runtime directory must be owned by you, not a symlink, and mode 0700')
    return path


def validate_wav(raw):
    if not 46 <= len(raw) <= MAX_WAV:
        raise ValueError('Invalid audio size')
    if raw[:4] != b'RIFF' or raw[8:16] != b'WAVEfmt ' or raw[36:40] != b'data':
        raise ValueError('Expected canonical WAV')
    size, fmt_size, encoding, channels, rate, byte_rate, align, bits, data_size = (
        struct.unpack_from('<I', raw, 4)[0], *struct.unpack_from('<IHHIIHH', raw, 16),
        struct.unpack_from('<I', raw, 40)[0])
    if (size != len(raw)-8 or fmt_size != 16 or encoding != 1 or channels != 1
            or rate != 24000 or byte_rate != 48000 or align != 2 or bits != 16
            or data_size != len(raw)-44 or data_size % 2):
        raise ValueError('Expected PCM16 mono 24kHz WAV, at most 30 seconds')
    return raw


class Notifications:
    def __init__(self, runtime, mock=False, player=None):
        self.root = private_dir(runtime)
        self.mock = mock
        self.queue = deque()
        self.mutex = threading.Lock()
        self.play_lock = threading.Lock()
        self.player = player or self.play_system
        self.next_id = 0
        self.clip = self.root / 'complete.wav'
        self.live = LiveSpeech()
        self.preference = self.root / 'voice'
        self.voice = VOICES[0]
        try:
            fd = os.open(self.preference, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, 'rb') as source:
                if stat.S_ISREG(os.fstat(fd).st_mode):
                    name = source.read(32).decode('ascii')
                    if name in VOICES:
                        self.voice = name
        except (OSError, UnicodeError):
            pass

    def set_voice(self, voice):
        if voice not in VOICES:
            raise ValueError()
        with self.mutex:
            temporary = self.root / 'voice.pending'
            fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            try:
                with os.fdopen(fd, 'w') as output:
                    output.write(voice)
                os.replace(temporary, self.preference)
                self.voice = voice
            finally:
                temporary.unlink(missing_ok=True)

    def save(self, raw):
        validate_wav(raw)
        # One fixed slot, no user paths, atomic replace; never store text or Key.
        temporary = self.root / 'complete.pending'
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            with os.fdopen(fd, 'wb') as output:
                output.write(raw)
            os.replace(temporary, self.clip)
        finally:
            temporary.unlink(missing_ok=True)

    def read_clip(self):
        fd = os.open(self.clip, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise ValueError('Invalid cache permissions')
            return validate_wav(source.read(MAX_WAV+1))

    def has_clip(self):
        try:
            self.read_clip()
            return True
        except (OSError, ValueError):
            return False

    def drain(self):
        with self.mutex:
            result = list(self.queue)
            self.queue.clear()
            return result

    def play_system(self):
        # Pin the verified file descriptor. No shell, user-supplied path or volume changes.
        fd = os.open(self.clip, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            with os.fdopen(os.dup(fd), 'rb') as source:
                validate_wav(source.read(MAX_WAV+1))
            os.lseek(fd, 0, os.SEEK_SET)  # dup() shares its file offset with afplay's pinned fd.
            subprocess.run(['/usr/bin/afplay', '/dev/fd/' + str(fd)], pass_fds=(fd,),
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=35, check=True)
        finally:
            os.close(fd)

    def dispatch(self, request):
        if not isinstance(request, dict):
            raise ValueError('Expected JSON object')
        op = request.get('op')
        if op in ('status', 'list') and set(request) == {'op'}:
            result = {'ok': True, 'mode': 'mock' if self.mock else 'manual',
                      'speech': self.live.status(), 'voice': self.voice,
                      'clips': ['complete'] if self.has_clip() else []}
            if op == 'status':
                result['question_dedup'] = True
            return result
        if op in ('show', 'speak'):
            question_id = None
            if op == 'speak' and set(request) == {'op', 'text', 'question_id'}:
                question_id = request['question_id']
                if not isinstance(question_id, str) or not re.fullmatch('[0-9a-f]{64}', question_id):
                    raise ValueError('Invalid question digest')
            elif set(request) != {'op', 'text'}:
                raise ValueError('Invalid notification fields')
            text = request['text']
            if (not isinstance(text, str) or not text.strip() or len(text) > 2000
                    or any(0xd800 <= ord(c) <= 0xdfff for c in text)
                    or any(ord(c) < 32 and c not in '\n\t' for c in text)):
                raise ValueError('Expected 1-2000 text characters without control codes')
            if op == 'speak':
                if not self.play_lock.acquire(blocking=False):
                    return {'ok': False, 'code': 'busy'}
                try:
                    return self.live.speak(text, question_id=question_id)
                finally:
                    self.play_lock.release()
            with self.mutex:
                if len(self.queue) >= 10:
                    return {'ok': False, 'code': 'queue_full'}
                self.next_id += 1
                self.queue.append({'id': self.next_id, 'text': text})
                return {'ok': True, 'status': 'queued', 'id': self.next_id,
                        'synthesis': False}
        if op == 'play' and request == {'op': 'play', 'clip': 'complete'}:
            if not self.play_lock.acquire(blocking=False):
                return {'ok': False, 'code': 'busy'}
            try:
                self.read_clip()
                self.player()
                return {'ok': True, 'status': 'played', 'source': 'cache', 'synthesis': False}
            except (OSError, ValueError, subprocess.SubprocessError):
                return {'ok': False, 'code': 'cache_or_playback_unavailable'}
            finally:
                self.play_lock.release()
        raise ValueError('Unsupported notification')


class UnixServer(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True

    def handle_error(self, *args):
        pass


class SocketHandler(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(3)
        try:
            raw = self.rfile.readline(MAX_MESSAGE+1)
            if len(raw) > MAX_MESSAGE or not raw.endswith(b'\n'):
                raise ValueError('Invalid frame')
            result = self.server.notifications.dispatch(json.loads(raw))
        except (ValueError, TypeError, OSError):
            result = {'ok': False, 'code': 'invalid_request'}
        try:
            self.wfile.write(json.dumps(result).encode() + b'\n')
        except OSError:
            pass


class NotificationServer:
    def __init__(self, notifications):
        self.state = notifications
        self.path = notifications.root / 'notify.sock'
        if len(bytes(self.path)) >= 104:
            raise ValueError('Runtime path is too long for macOS Unix socket')
        fd = os.open(notifications.root / 'instance.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        self.lock = os.fdopen(fd, 'r+b')
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.lock.close()
            raise ValueError('Another Skydive Voice instance owns this runtime directory')
        try:
            if self.path.exists() or self.path.is_symlink():
                info = self.path.lstat()
                if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
                    raise ValueError('Refusing to replace a non-socket runtime file')
                self.path.unlink()
            previous = os.umask(0o177)
            try:
                self.server = UnixServer(str(self.path), SocketHandler)
            finally:
                os.umask(previous)
            self.server.notifications = notifications
            self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
            self.thread.start()
        except BaseException:
            self.lock.close()
            raise

    def close(self):
        self.state.live.close()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.path.unlink(missing_ok=True)
        self.lock.close()


def send(request, runtime=None):
    root = private_dir(runtime or default_runtime())
    target = root / 'notify.sock'
    info = target.lstat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError('Unsafe notification socket')
    raw = json.dumps(request, ensure_ascii=False).encode() + b'\n'
    if len(raw) > MAX_MESSAGE:
        raise ValueError('Notification too large')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(110 if request.get('op') == 'speak' else 40)
        client.connect(str(target))
        client.sendall(raw)
        with client.makefile('rb') as response:
            result = response.readline(MAX_MESSAGE+1)
    if len(result) > MAX_MESSAGE or not result.endswith(b'\n'):
        raise ValueError('Invalid local reply')
    return json.loads(result)
