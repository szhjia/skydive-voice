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

    def request(self, method, path, body, headers):
        self.request_args = method, path, body, headers

    def getresponse(self):
        return self.response

    def close(self):
        self.closed = True


class ContractTests(unittest.TestCase):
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
        self.httpd = server.make_server(0, mock=False, upstream=upstream)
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
        self.assertEqual(self.request(path='/i18n.mjs')[0], 200)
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

    def test_web_has_no_key_storage_route(self):
        self.assertEqual(self.request('POST','/api/key',{'apiKey':KEY})[0],409)
        self.assertEqual(self.calls, [])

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
