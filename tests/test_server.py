"""All credentials fake. No external connections; upstream fully replaced."""
import contextlib
import http.client
import io
import json
import threading
import unittest
from email import policy
from email.parser import BytesParser
from unittest.mock import patch
import server

KEY = "offline-test-only"
OFFER = "v=0\r\nFAKE-OFFLINE-SDP\r\n"


class FakeResponse:
    def __init__(self, status=200, body=b"v=0\r\nFAKE-ANSWER"):
        self.status, self.body = status, body

    def read(self, limit):
        return self.body[:limit]


class FakeHTTPS:
    def __init__(self, response=None):
        self.response = response or FakeResponse()
        self.request_args = None
        self.closed = False

    def request(self, method, path, body=None, headers=None):
        self.request_args = method, path, body, headers

    def getresponse(self):
        return self.response

    def close(self):
        self.closed = True


class ContractTests(unittest.TestCase):
    def test_verification_only_reads_the_configured_model(self):
        model = json.dumps({'object': 'model', 'id': server.MODEL}).encode()
        for status, body, expected in [
                (200, model, 200), (200, b'{}', 502), (200, b'bad', 502),
                (200, b'{"id":"other","object":"model"}', 502),
                (200, model + b' ' * 16384, 502), (302, model, 502),
                (401, KEY.encode(), 401), (403, model, 403), (404, model, 404),
                (429, model, 429), (500, model, 502)]:
            with self.subTest(status=status, expected=expected):
                conn = FakeHTTPS(FakeResponse(status, body))
                with patch('server.http.client.HTTPSConnection', return_value=conn) as factory:
                    self.assertEqual(server.verify_key(KEY), expected)
                factory.assert_called_once()
                self.assertEqual(factory.call_args.args, ('api.openai.com',))
                self.assertEqual(factory.call_args.kwargs['timeout'], 10)
                method, path, data, headers = conn.request_args
                self.assertEqual((method, path, data), ('GET', '/v1/models/' + server.MODEL, None))
                self.assertEqual(headers['Authorization'], 'Bearer ' + KEY)
                self.assertTrue(conn.closed)
        with patch('server.http.client.HTTPSConnection', side_effect=TimeoutError(KEY)):
            self.assertEqual(server.verify_key(KEY), 502)

    def test_official_fixed_call_multipart_and_session(self):
        conn = FakeHTTPS()
        def factory(host, **kwargs):
            self.assertEqual(host, "api.openai.com")
            self.assertEqual(kwargs["timeout"], 25)
            return conn
        status, result = server.create_call(KEY, OFFER, "marin", factory)
        self.assertEqual(status, 200)
        method, path, body, headers = conn.request_args
        self.assertEqual((method, path), ("POST", "/v1/realtime/calls"))
        self.assertEqual(headers["Authorization"], "Bearer " + KEY)
        self.assertNotIn(KEY.encode(), body)
        message = BytesParser(policy=policy.default).parsebytes(
            ("Content-Type: " + headers["Content-Type"] + "\r\nMIME-Version: 1.0\r\n\r\n").encode() + body)
        fields = {p.get_param("name", header="content-disposition"): p.get_payload(decode=True) for p in message.iter_parts()}
        self.assertEqual(fields["sdp"].decode(), OFFER)
        config = json.loads(fields["session"])
        self.assertEqual(config["model"], "gpt-realtime-2.1-mini")
        self.assertEqual(config["audio"]["output"]["voice"], "marin")
        self.assertIsNone(config["audio"]["input"]["turn_detection"])
        self.assertEqual(config["output_modalities"], ["audio"])
        self.assertEqual(config["tools"], [])
        self.assertTrue(conn.closed)
        self.assertNotIn(KEY, json.dumps(result))

    def test_upstream_error_redaction_and_no_redirects_or_retries(self):
        for status in [301, 400, 401, 403, 404, 429, 500]:
            with self.subTest(status=status):
                conn = FakeHTTPS(FakeResponse(status, json.dumps({"error": {"message": KEY}}).encode()))
                calls = []
                result = server.create_call(KEY, OFFER, "cedar", lambda *a, **k: (calls.append(a) or conn))
                self.assertEqual(len(calls), 1)
                self.assertNotIn(KEY, json.dumps(result))
                self.assertEqual(result[0], status if status >= 400 else 502)

    def test_quota_and_invalid_sdp_and_network(self):
        conn = FakeHTTPS(FakeResponse(429, b'{"error":{"code":"insufficient_quota"}}'))
        self.assertEqual(server.create_call(KEY, OFFER, "marin", lambda *a, **k: conn)[1]["code"], "insufficient_quota")
        conn = FakeHTTPS(FakeResponse(200, b"wrong"))
        self.assertEqual(server.create_call(KEY, OFFER, "marin", lambda *a, **k: conn)[0], 502)
        def fail(*args, **kwargs):
            raise OSError(KEY)
        self.assertEqual(server.create_call(KEY, OFFER, "marin", fail)[1]["code"], "connection_failed")

    def test_invalid_inputs(self):
        valid = {"apiKey": KEY, "sdp": OFFER, "voice": "marin"}
        for change in [{"apiKey": ""}, {"apiKey": "fake\r\nheader"}, {"sdp": "bad"}, {"voice": "nova"}, {"extra": 1}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                server.validate_offer(dict(valid, **change))


class LoopbackTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        def upstream(*args):
            self.calls.append(args)
            return 200, {"sdp": "v=0\r\nFAKE-ANSWER"}
        self.checks = []
        def verify(key):
            self.checks.append(key)
            return 200
        self.httpd = server.make_server(0, mock=False, upstream=upstream, key_check=verify)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.httpd.server_port
        self.host = "127.0.0.1:" + str(self.port)

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join()

    def request(self, method="GET", path="/", data=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=2)
        base = {"Host": self.host}
        if data is not None:
            base.update({"Origin": "http://" + self.host, "X-Local-Token": self.httpd.local_token, "Content-Type": "application/json"})
            data = json.dumps(data)
        base.update(headers or {})
        conn.request(method, path, body=data, headers=base)
        r = conn.getresponse()
        result = r.status, dict(r.getheaders()), r.read()
        conn.close()
        return result

    def test_static_whitelist_headers_and_no_network_on_load(self):
        status, headers, body = self.request()
        self.assertEqual(status, 200)
        self.assertIn(b'Skydive Voice', body)
        self.assertNotIn(b'<textarea', body)
        self.assertNotIn(b'<label', body)
        self.assertIn(b'placeholder="OpenAI API key"', body)
        self.assertIn(b'aria-label="Voice"', body)
        for control in (b'speak', b'connect', b'sample', b'notification-text', b'toast', b'toast-message',
                        b'codex-setup', b'codex-dialog', b'codex-copy', b'codex-title', b'prompt-panel'):
            self.assertIn(b'id="' + control + b'"', body)
        live = body.split(b'id="live"', 1)[1].split(b'</div>', 1)[0]
        self.assertLess(live.index(b'id="codex-setup"'), live.index(b'id="connect"'))
        self.assertNotIn(b'<footer', body)
        self.assertNotIn(b'id="connection"', live)
        titlebar = body.split(b'<main>', 1)[0]
        self.assertIn(b'id="connection" role="status"', titlebar)
        self.assertIn(b'id="connection-label"', titlebar)
        self.assertIn(b'id="status"', live)
        for state in (b'off', b'on', b'opening', b'standby'):
            self.assertIn(b'<path class="' + state + b'"', titlebar)
        self.assertNotIn(b'role="tab', body)
        self.assertNotIn(b'id="hook-', body)
        self.assertEqual(body.count(b'id="prompt-panel"'), 1)
        self.assertEqual(body.count(b'id="codex-copy"'), 1)
        self.assertNotIn(b'id="copy-prompt"', body)
        self.assertNotIn(b'id="codex-help"', body)
        self.assertNotIn(b'id="codex-switch"', body)
        self.assertEqual(body.count(b'id="sample"'), 1)
        greeting = body.split(b'</header>', 1)[1].split(b'<section>', 1)[0]
        self.assertIn(b'class="sample"', greeting)
        self.assertIn(b'<svg', greeting)
        self.assertIn(b'id="sample"', greeting)
        self.assertLess(body.index(b'id="sample"'), body.index(b'id="api-key"'))
        for control in (b'intro', b'alert-row', b'test-alert', b'save-clip', b'error'):
            self.assertNotIn(b'id="' + control + b'"', body)
        self.assertEqual(self.request(path='/i18n.mjs')[0], 200)
        self.assertIn(b'codexSetup', self.request(path='/i18n.mjs')[2])
        self.assertIn(b'bindCodexSetup', self.request(path='/app.js')[2])
        self.assertEqual(self.request(path="/pickers.mjs")[0], 200)
        logo_status, logo_headers, logo = self.request(path='/sv.svg')
        self.assertEqual(logo_status, 200)
        self.assertEqual(logo_headers["Content-Type"], "image/svg+xml")
        self.assertIn(b'<path', logo)
        self.assertIn("img-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(self.request(path='/src-tauri/icons/tray.rgba')[0], 404)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertIn("connect-src 'self'", headers["Content-Security-Policy"])
        self.assertIn("microphone=()", headers["Permissions-Policy"])
        for path in ["/server.py", "/README.md", "/.env", "/tests/test_server.py", "/../server.py", "/?key=fake"]:
            self.assertEqual(self.request(path=path)[0], 404)
        self.assertEqual(self.calls, [])

    def test_fake_request_reaches_only_injected_upstream(self):
        with patch("server.http.client.HTTPSConnection", side_effect=AssertionError("Real network forbidden")):
            status, _, body = self.request("POST", "/api/call", {"apiKey": KEY, "sdp": OFFER, "voice": "marin"})
        self.assertEqual(status, 200)
        self.assertEqual(self.calls, [(KEY, OFFER, "marin")])
        self.assertNotIn(KEY.encode(), body)

    def test_host_origin_token_and_query_protection(self):
        data = {"apiKey": KEY, "sdp": OFFER, "voice": "marin"}
        for headers in [{"Host": "evil.example"}, {"Origin": "http://evil.example"}, {"X-Local-Token": "wrong"}, {"X-Local-Token": "é"}, {"Origin": "null"}]:
            self.assertEqual(self.request("POST", "/api/call", data, headers)[0], 403)
        self.assertEqual(self.request("POST", "/api/call?key=fake", data)[0], 404)
        self.assertEqual(self.calls, [])

    def test_mock_is_hard_offline_even_for_direct_posts(self):
        self.httpd.mock = True
        with patch("server.http.client.HTTPSConnection", side_effect=AssertionError("Real network forbidden")):
            self.assertEqual(self.request("POST", "/api/call", {"apiKey": KEY, "sdp": OFFER, "voice": "marin"})[0], 409)
        self.assertEqual(self.calls, [])
        self.assertTrue(json.loads(self.request(path="/mode.json")[2])["mock"])
        self.assertEqual(self.request('POST', '/api/verify', {'apiKey': KEY})[0], 409)
        self.assertEqual(self.checks, [])

    def test_memory_only_verification_is_explicit_and_does_not_create_a_call(self):
        for headers in [{'Origin': 'null'}, {'X-Local-Token': 'wrong'}]:
            self.assertEqual(self.request('POST', '/api/verify', {'apiKey': KEY}, headers)[0], 403)
        for data in [{'clear': True}, {'apiKey': 'bad key'}, {'apiKey': KEY, 'extra': True}]:
            self.assertEqual(self.request('POST', '/api/verify', data)[0], 400)
        self.assertEqual(self.checks, [])
        self.assertEqual(self.request('POST', '/api/verify', {'apiKey': KEY})[2], b'{"verified": true}')
        self.assertEqual(self.checks, [KEY])
        self.assertEqual(self.calls, [])

    def test_rejected_save_never_overwrites_a_key(self):
        from unittest.mock import Mock
        vault = self.httpd.keychain = Mock()
        self.assertEqual(self.request('POST', '/api/verify', {'apiKey': KEY})[0], 409)
        for expected in (401, 403, 404, 429, 502):
            self.httpd.key_check = Mock(return_value=expected)
            status, _, body = self.request('POST', '/api/key', {'apiKey': KEY})
            self.assertEqual(status, expected)
            self.assertEqual(json.loads(body), {'code': 'verification_failed'})
            self.httpd.key_check.assert_called_once_with(KEY)
        vault.request.assert_not_called()
        self.assertEqual(self.calls, [])

    def test_private_parent_keychain_and_mock_isolation(self):
        from unittest.mock import Mock
        vault = Mock()
        vault.request.side_effect = [False, True, True, KEY, True, OSError(KEY)]
        self.httpd.keychain = vault
        headers = {'X-Local-Token': self.httpd.local_token}
        self.assertEqual(self.request(path='/mode.json')[0], 403)
        self.assertFalse(json.loads(self.request(path='/mode.json', headers=headers)[2])['saved'])
        for payload in [{'apiKey':'bad key'}, {'op':'use'}, {'apiKey':KEY,'clear':True}]:
            self.assertEqual(self.request('POST','/api/key',payload)[0],400)
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY},{'Origin':'null'})[0],403)
        self.assertEqual(self.request('GET','/api/key',headers=headers)[0],404)
        self.assertEqual(self.checks, [])
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY})[2],b'{"saved": true}')
        self.assertTrue(json.loads(self.request(path='/mode.json',headers=headers)[2])['saved'])
        self.assertEqual(self.calls, [])
        offer = {'sdp':OFFER, 'voice':'cedar'}
        self.assertEqual(self.request('POST','/api/call',dict(offer,apiKey=KEY))[0],400)
        self.assertEqual(self.request('POST','/api/call',dict(offer,voice='unknown'))[0],400)
        status, _, body = self.request('POST','/api/call',offer)
        self.assertEqual(status,200)
        self.assertNotIn(KEY.encode(), body)
        self.assertEqual(self.calls, [(KEY,OFFER,'cedar')])
        self.assertEqual(self.request('POST','/api/key',{'clear':True})[2],b'{"saved": false}')
        status, _, body = self.request('POST','/api/call',offer)
        self.assertEqual(status,503)
        self.assertNotIn(KEY.encode(), body)
        self.httpd.mock = True
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY})[0],409)
        self.assertEqual(self.request('POST','/api/call',offer)[0],409)
        self.assertEqual([c.args[0] for c in vault.request.call_args_list],
                         ['status','save','status','use','clear','use'])
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.checks, [KEY])

    def test_web_without_a_vault_rejects_key_storage(self):
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY})[0],409)
        self.assertEqual(self.calls, [])

    def test_development_key_is_isolated_by_profile_and_never_returned(self):
        from unittest.mock import Mock
        items = {}
        def operate(profile, op, value):
            if op == 'status':
                return profile in items
            if op == 'use':
                if profile not in items:
                    raise OSError()
                return items[profile]
            if op == 'save':
                items[profile] = value
            elif op == 'clear':
                items.pop(profile, None)
            return True
        vault = self.httpd.web_keychain = Mock()
        vault.request.side_effect = operate
        first = {'X-Voice-Profile': 'a' * 64}
        second = {'X-Voice-Profile': 'b' * 64}
        offer = {'sdp': OFFER, 'voice': 'marin'}
        def mode(headers):
            status, _, body = self.request(path='/mode.json', headers=headers)
            self.assertEqual(status, 200)
            self.assertNotIn(KEY.encode(), body)
            return json.loads(body)
        self.assertFalse(mode({})['saved'])
        self.assertTrue(mode({})['webKeychain'])
        for headers in [{}, {'X-Voice-Profile':'bad'}, dict(first, Origin='null'),
                        dict(first, **{'X-Local-Token':'wrong'})]:
            self.assertNotEqual(self.request('POST','/api/key',{'apiKey':KEY},headers)[0],200)
        vault.request.assert_not_called()
        self.assertEqual(self.checks, [])
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY},first)[2],b'{"saved": true}')
        self.assertEqual(self.checks, [KEY])
        with patch.object(self.httpd, 'key_check', return_value=401):
            self.assertEqual(self.request('POST','/api/key',{'apiKey':'rejected'},first)[0],401)
        self.assertTrue(mode(first)['saved'])
        self.assertFalse(mode(second)['saved'])
        self.assertEqual(self.request('POST','/api/call',offer,second)[0],503)
        self.assertEqual(self.request('POST','/api/call',dict(offer,apiKey=KEY),first)[0],400)
        self.assertEqual(self.calls, [])
        self.assertEqual(self.request('POST','/api/call',offer,first)[0],200)
        self.assertEqual(self.calls, [(KEY,OFFER,'marin')])
        self.assertEqual(self.request('POST','/api/key',{'clear':True},first)[2],b'{"saved": false}')
        self.assertFalse(mode(first)['saved'])
        vault.reset_mock()
        self.httpd.mock = True
        self.assertNotIn('keychain',mode(first))
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY},first)[0],409)
        vault.request.assert_not_called()

    def test_private_pipe_fails_closed_on_malformed_reply(self):
        output = io.BytesIO()
        pipe = server.KeychainPipe(output)
        pipe.responses.put(b'true\n')
        self.assertTrue(pipe.request('status'))
        pipe.responses.put(b'invalid')
        with self.assertRaises(OSError):
            pipe.request('save', KEY)
        pipe.responses.put(b'true')
        with self.assertRaises(OSError):
            pipe.request('use')
        self.assertEqual(len(output.getvalue().splitlines()), 2)

    def test_invalid_payload_methods_and_no_logs(self):
        output = io.StringIO()
        with contextlib.redirect_stderr(output), contextlib.redirect_stdout(output):
            self.assertEqual(self.request("POST", "/api/call", {"apiKey": KEY})[0], 400)
            self.assertEqual(self.request("PUT", "/api/call")[0], 405)
        self.assertEqual(output.getvalue(), "")
        self.assertEqual(self.calls, [])


if __name__ == "__main__":
    unittest.main()
