"""All credentials fake. No external connections; upstream fully replaced."""
import json
import unittest
from email import policy
from email.parser import BytesParser
from unittest.mock import patch
import server

from voice_test_support import KEY, OFFER, PUBLIC_ASSETS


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
    def test_only_frontend_assets_are_public(self):
        self.assertEqual(set(server.STATIC), {'/'} | {'/' + name for name in PUBLIC_ASSETS})
        self.assertEqual(server.STATIC['/'], server.STATIC['/index.html'])
        for name in PUBLIC_ASSETS:
            self.assertEqual(server.STATIC['/' + name][0], name)
            self.assertTrue((server.STATIC_DIR / name).is_file(), name)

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
