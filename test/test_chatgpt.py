"""Local OAuth flow with an ephemeral issuer and no account/network access."""
import base64
import hashlib
import http.client
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from unittest.mock import patch

from proxy.chatgpt_oauth import ChatGPT, AuthError, PLAN
from proxy.proxy import create_server

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding, rsa
except ImportError:
    rsa = None


def b64(value):
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


@unittest.skipUnless(rsa, "Install cryptography to test Python OAuth")
class ChatGPTTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.server = create_server(0)
        self.auth = self.server.chatgpt = ChatGPT(Path(directory.name), self.remote)
        self.client = "oaiapp_fixture"
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.calls = []
        self.claims = dict(iss="https://auth.openai.com", exp=time.time()+180, aud=self.client,
                           sub="user", email="test@example.org")
        self.scope = PLAN
        thread = threading.Thread(target=self.server.serve_forever, args=(.03,), daemon=True)
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def remote(self, endpoint, data=None):
        self.calls.append((endpoint, data))
        if endpoint.endswith("/jwks.json"):
            n = self.key.public_key().public_numbers().n
            return {"keys": [dict(kid="test", kty="RSA", n=b64(n.to_bytes(256, "big")), e="AQAB")]}
        if endpoint.endswith("/revoke"):
            return {}
        response = dict(scope=self.scope, token_type="Bearer", expires_in=30, access_token="access-test",
                        refresh_token="refresh-test")
        if data["grant_type"] == "refresh_token":
            self.assertEqual(data["refresh_token"], "refresh-test")
            return dict(response, expires_in=3600, access_token="rotated", refresh_token="replacement")
        value = b64(b'{"kid":"test","alg":"RS256"}') + "." + b64(json.dumps(self.claims).encode())
        sig = self.key.sign(value.encode(), padding.PKCS1v15(), hashes.SHA256())
        return dict(response, id_token=value + "." + b64(sig))

    def request(self, route, method="GET", status=200, body=None, **headers):
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        self.addCleanup(conn.close)
        conn.request(method, "/" + route, body=body, headers={"X-QT": "1", **headers})
        res = conn.getresponse()
        self.assertEqual(res.status, status)
        self.assertEqual(res.getheader("Cache-Control"), "no-store")
        return res.read().decode()

    def start(self):
        result = json.loads(self.request("__chatgpt/start", "POST"))
        query = parse_qs(urlsplit(result["url"]).query)
        self.claims["nonce"] = query["nonce"][0]
        self.callback = "auth/callback?" + urlencode(dict(code="test", state=query["state"][0], client_id=self.client))
        return query

    def test_oauth_chat_route(self):
        self.start()
        self.assertIn("Signed in", self.request(self.callback))
        body = json.dumps(dict(model="oauth-fixture", stream=True, store=False,
                               input=[dict(role="user", content="Hello")])).encode()
        with patch("proxy.proxy.http.HTTPSConnection") as https:
            response = https.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.headers.get_content_type.return_value = "text/event-stream"
            response.read1.side_effect = [b'data: {"type":"response.completed"}\n\n', b""]
            stream = self.request("__llm/chatgpt/responses", "POST", body=body,
                                  **{"Content-Type": "application/json"})
            self.assertIn("response.completed", stream)
            self.assertEqual(https.call_args.args[0], "api.openai.com")
            call = https.return_value.request.call_args.args
            self.assertEqual(call[:3], ("POST", "/v1/responses", body))
            self.assertEqual(call[3]["Authorization"], "Bearer rotated")

    def test_login(self):
        self.request("__chatgpt/start", "POST", 403, Origin="https://example.org")
        self.request("__llm/chatgpt/models", status=401)
        start = self.start()
        self.assertEqual(start["redirect_uri"][0], f"http://127.0.0.1:{self.server.server_port}/auth/callback")
        self.assertIn("failed", self.request("auth/callback?state=bad"))
        self.assertFalse(self.calls)
        self.assertIn("Signed in", self.request(self.callback))
        self.assertIn("failed", self.request(self.callback))
        verifier = self.calls[0][1]["code_verifier"]
        self.assertEqual(b64(hashlib.sha256(verifier.encode()).digest()), start["code_challenge"][0])
        status = self.request("__chatgpt/status")
        self.assertIn("test@example.org", status)
        self.assertNotIn("access-test", status)
        if os.name == "posix":
            self.assertEqual(self.auth.file.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.auth.access(), "rotated")
        self.assertEqual(ChatGPT(self.auth.dir).access(), "rotated")
        with patch("proxy.proxy.http.HTTPSConnection") as https:
            response = https.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.read1.return_value = b""
            self.request("__llm/chatgpt/models")
            self.assertEqual(https.call_args.args[0], "api.openai.com")
            call = https.return_value.request.call_args.args
            self.assertEqual(call[1], "/v1/models")
            self.assertEqual(call[3]["Authorization"], "Bearer rotated")
        self.request("__chatgpt/logout", "POST")
        self.assertEqual(self.calls[-1][1]["token"], "replacement")
        self.assertNotIn("tokens", self.auth.read())
        again = self.start()
        self.assertEqual(again["client_id"][0], self.client)
        self.assertEqual(again["ext_agent_host_id"], start["ext_agent_host_id"])

    def test_reject_mismatch_and_cancel(self):
        self.start()
        self.claims["nonce"] = "wrong"
        self.assertIn("failed", self.request(self.callback))
        self.start()
        self.scope = "openid"
        self.assertIn("failed", self.request(self.callback))
        self.start()
        self.request("__chatgpt/cancel", "POST")
        self.assertIn("failed", self.request(self.callback))
        with self.assertRaises(AuthError):
            self.auth.access()

    def test_accounts_stay_separate(self):
        self.start()
        self.request(self.callback)
        self.auth.logout()
        params = parse_qs(urlsplit(self.auth.start("http://127.0.0.1:4173/auth/callback", True)["url"]).query)
        self.claims.update(nonce=params["nonce"][0], aud="other", sub="second")
        self.auth.callback(dict(state=params["state"][0], client_id="other", code="ok"))
        self.assertEqual(self.auth.status()["active"], 1)
        self.auth.logout()
        result = json.loads(self.request("__chatgpt/start?account=0", "POST"))
        query = parse_qs(urlsplit(result["url"]).query)
        self.assertEqual(query["client_id"][0], self.client)
        self.claims.update(nonce=query["nonce"][0], aud=self.client)
        with self.assertRaises(AuthError):
            self.auth.callback(dict(state=query["state"][0], code="test"))
