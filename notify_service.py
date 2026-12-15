"""Restricted local notification API. Unix permissions are the authentication boundary."""
import fcntl
import json
import os
import pwd
import socket
import socketserver
import stat
import struct
import subprocess
import threading
from collections import deque
from pathlib import Path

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
            return {'ok': True, 'mode': 'mock' if self.mock else 'manual',
                    'clips': ['complete'] if self.has_clip() else []}
        if op == 'show' and set(request) == {'op', 'text'}:
            text = request['text']
            if (not isinstance(text, str) or not text.strip() or len(text) > 2000
                    or any(ord(c) < 32 and c not in '\n\t' for c in text)):
                raise ValueError('Expected 1-2000 text characters without control codes')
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
        raise ValueError('Only status, list, show text, and play complete are allowed')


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
    raw = json.dumps(request).encode() + b'\n'
    if len(raw) > MAX_MESSAGE:
        raise ValueError('Notification too large')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(40)
        client.connect(str(target))
        client.sendall(raw)
        with client.makefile('rb') as response:
            result = response.readline(MAX_MESSAGE+1)
    if len(result) > MAX_MESSAGE or not result.endswith(b'\n'):
        raise ValueError('Invalid local reply')
    return json.loads(result)
