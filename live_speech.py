"""One in-flight speech command, handed off to the connected desktop WebView."""
import secrets
import threading
import time

VOICES = ("marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse")


class LiveSpeech:
    def __init__(self):
        self.changed = threading.Condition()
        self.session = None
        self.until = 0
        self.job = None

    def _enabled(self):
        return bool(self.session and time.monotonic() < self.until)

    def status(self):
        with self.changed:
            return 'busy' if self.job else 'enabled' if self._enabled() else 'off'

    def _cancel(self):
        self.session = None
        if self.job and not self.job['result']:
            self.job['result'] = 'disconnected'
        self.changed.notify_all()

    def close(self):
        with self.changed:
            self._cancel()

    def speak(self, text, pickup=5, completion=100):
        with self.changed:
            if not self._enabled():
                return {'ok': False, 'code': 'disconnected'}
            if self.job:
                return {'ok': False, 'code': 'busy'}
            job = self.job = {'id': secrets.token_hex(12), 'text': text, 'taken': False, 'result': None}
            self.changed.notify_all()
            try:
                self.changed.wait_for(lambda: job['taken'] or job['result'], pickup)
                if job['taken']:
                    self.changed.wait_for(lambda: job['result'], completion)
                if job['result'] == 'played':
                    return {'ok': True, 'status': 'played', 'source': 'mock' if job['mock'] else 'realtime'}
                if not job['result']:
                    self._cancel()
                    return {'ok': False, 'code': 'timeout'}
                return {'ok': False, 'code': job['result']}
            finally:
                self.job = None

    def exchange(self, data, mock, wait=15):
        """Authenticated WebView only. A missed reply must never replay a job."""
        if not isinstance(data, dict):
            raise ValueError()
        with self.changed:
            if data == {'op': 'enable'}:
                self._cancel()
                self.session = secrets.token_hex(16)
                self.until = time.monotonic() + 25
                return {'session': self.session}
            if not self.session or data.get('session') != self.session:
                return {'closed': True}
            op = data.get('op')
            if op == 'disable' and set(data) == {'op', 'session'}:
                self._cancel()
                return {'closed': True}
            if op == 'next' and set(data) == {'op', 'session'}:
                if not self._enabled():
                    return {'closed': True}
                self.until = time.monotonic() + 25
                self.changed.wait_for(lambda: data['session'] != self.session or
                                      (self.job and not self.job['taken'] and not self.job['result']), wait)
                if data['session'] != self.session or not self._enabled():
                    return {'closed': True}
                if not self.job or self.job['taken'] or self.job['result']:
                    return {}
                self.job.update(taken=True, mock=mock)
                self.until = time.monotonic() + 105
                self.changed.notify_all()
                # A sleeping WebView must not start a stale, potentially billable turn.
                return {'id': self.job['id'], 'text': self.job.pop('text'),
                        'expires': int(time.time() * 1000) + 95000}
            if (op == 'finish' and set(data) == {'op', 'session', 'id', 'result'} and
                    data['result'] in ('played', 'busy', 'failed') and self.job and
                    self.job['taken'] and not self.job['result'] and data['id'] == self.job['id']):
                self.job['result'] = data['result']
                self.until = time.monotonic() + 25
                self.changed.notify_all()
                return {}
            raise ValueError()
