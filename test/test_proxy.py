"""Run from the browser project root with uv run --project proxy --locked python -B -m unittest discover -s test -p 'test_*.py'."""
import http.client
import gzip
import tempfile
import time
import json
import threading
import ssl
import unittest
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from urllib.parse import parse_qs, urlencode

from proxy import proxy


@contextmanager
def serve(server):
    with server:
        thread = threading.Thread(target=server.serve_forever, args=(.03,))
        thread.start()
        try:
            yield server.server_port
        finally:
            server.shutdown()
            thread.join()


class Backend(BaseHTTPRequestHandler):
    def log_request(self, *args):
        pass

    def do_GET(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.server.last = (self.path, self.headers, body)
        self.send_response(200)
        if b'"stream": true' in body:
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b'data: first\n\n')
            self.server.resume.wait(3)
            self.wfile.write(b'data: [DONE]\n\n')
        else:
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"data":[]}')

    do_POST = do_GET


class ProxyTest(unittest.TestCase):
    def setUp(self):
        self.port = self.enter_server(proxy.create_server(0))
        self.base = f"http://127.0.0.1:{self.port}"

    def enter_server(self, server):
        manager = serve(server)
        port = manager.__enter__()
        self.addCleanup(manager.__exit__, None, None, None)
        return port

    def request(self, path, body=None, headers=None, method=None, port=None):
        client = http.client.HTTPConnection("127.0.0.1", port or self.port, timeout=2)
        self.addCleanup(client.close)
        client.request(method or ("POST" if body else "GET"), "/" + path, body, headers or {})
        response = client.getresponse()
        self.addCleanup(response.close)
        return response

    def test_ohlcv_archive(self):
        headers = {"X-QT": "1", "Content-Type": "application/json"}
        path = "__ohlcv?key=" + "a" * 64
        self.assertEqual(self.request(path, headers=headers).status, 404)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        server = proxy.create_server(0, True, cache_file=tmp.name + "/candles.db")
        port = self.enter_server(server)
        self.assertIn(b"qt-ohlcv-cache", self.request("", port=port).read())
        self.assertEqual(self.request(path, port=port).status, 403)
        self.assertEqual(self.request(path, headers={**headers, "Origin":"https://other.example"}, port=port).status, 403)
        self.assertEqual(self.request(path, headers=headers, port=port).status, 204)
        bar = dict(time=1, open=1, high=2, low=1, close=2, volume=10)
        data = dict(since=int(time.time()*1000), bars=[bar])
        bad = json.dumps({**data, "bars": [bar, bar]})
        self.assertEqual(self.request(path, bad, headers, port=port).status, 400)
        self.assertEqual(self.request(path, json.dumps(data), headers, port=port).status, 204)
        result = self.request(path, headers=headers, port=port)
        self.assertEqual(result.getheader("X-QT-Cache"), "HIT")
        self.assertEqual(json.loads(gzip.decompress(result.read())), data)
        now = time.time_ns()
        for days, status in [(6, 200), (7, 204)]:
            with patch("proxy.ohlcv_cache.time.time_ns", return_value=now + days * 86400 * 10**9):
                self.assertEqual(self.request(path, headers=headers, port=port).status, status)
        self.assertEqual(self.request("__ohlcv/clear", headers=headers, method="POST", port=port).status, 204)
        self.assertEqual(self.request(path, headers=headers, port=port).status, 204)

    def test_ohlcv_pages(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        server = proxy.create_server(0, True, cache_file=tmp.name + "/candles.db")
        port = self.enter_server(server)
        url = "https://iss.moex.com/iss/engines/stock/markets/shares/securities/SBER/candles.json?interval=1&till=2020-01-01"
        path = "__preview?" + urlencode({"url":url})
        data = gzip.compress(b'[{},{"candles":[{"begin":"2020-01-01","open":1,"high":2,"low":0,"close":1,"volume":2}]}]')
        with patch("proxy.proxy.http.HTTPSConnection") as https:
            response = https.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.length = 0
            response.getheader.return_value = "gzip"
            response.read.side_effect = [b"invalid", data, data]
            for state in ("MISS", "MISS", "HIT"):
                result = self.request(path, port=port)
                self.assertEqual(result.getheader("X-QT-Cache"), state)
                if state == "HIT":
                    self.assertEqual(result.read(), data)
                    self.assertEqual(result.getheader("Content-Encoding"), "gzip")
            self.assertEqual(https.call_count, 2)
            now = time.time_ns()
            with patch("proxy.ohlcv_cache.time.time_ns", return_value=now + 6 * 86400 * 10**9):
                self.assertEqual(self.request(path, port=port).getheader("X-QT-Cache"), "HIT")
            with patch("proxy.ohlcv_cache.time.time_ns", return_value=now + 7 * 86400 * 10**9):
                self.assertEqual(self.request(path, port=port).getheader("X-QT-Cache"), "MISS")
        for live_url in (url.split("&")[0], "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=3mo"):
            target = proxy.urlsplit(live_url)
            self.assertEqual(proxy.candles.cache_key(target)[1], 5000)
            self.assertIsNone(proxy.candles.cache_key(target, False))
        self.assertIsNone(proxy.candles.cache_key(proxy.urlsplit(url + "&token=x")))

    def test_bond_cache(self):
        def key(path, live=True):
            return proxy.candles.cache_key(proxy.urlsplit("https://iss.moex.com/iss/" + path), live)
        issuer = key("securities.json?market=bonds&start=0")
        self.assertEqual(issuer[1], 86400000)
        self.assertNotEqual(issuer, key("securities.json?market=bonds&start=100"))
        self.assertIsNone(key("securities.json?market=bonds&token=x"))
        quotes = "engines/stock/markets/bonds/securities.json"
        self.assertEqual(key(quotes)[1], 5000)
        self.assertIsNone(key(quotes, False))
        self.assertEqual(key("statistics/engines/stock/markets/bonds/bondization/TEST.json")[1], 86400000)
        with tempfile.TemporaryDirectory() as folder:
            cache = proxy.candles.CandleCache(folder + "/prices.sqlite3")
            cache.put(issuer, b'{"securities":{"error":"invalid"}}', False)
            self.assertIsNone(cache.get(issuer))
            data = gzip.compress(b'{"securities":{"columns":["secid"],"data":[["TEST"]]}}')
            cache.put(issuer, data, True)
            cache = proxy.candles.CandleCache(cache.path)
            self.assertEqual(cache.get(issuer)[0], data)
            with patch("proxy.ohlcv_cache.time.time_ns", return_value=time.time_ns() + 86401 * 10**9):
                self.assertIsNone(cache.get(issuer))

    def test_bond_liquidity_history(self):
        path = "https://iss.moex.com/iss/history/engines/stock/markets/bonds/"
        def key(suffix):
            return proxy.candles.cache_key(proxy.urlsplit(path + suffix))
        self.assertIsNone(key("securities.json"))
        self.assertIsNone(key("securities.json?date=2099-12-01"))
        self.assertIsNone(key("securities.json?date=2020-12-01&token=x"))
        history = key("securities.json?date=2020-12-01")
        self.assertEqual(history[1], 7*86400000)
        self.assertEqual(key("boards/TQOB/securities/TEST.json?from=2020-11-20&till=2020-12-01")[1], history[1])
        self.assertNotEqual(history,key("securities.json?date=2020-12-01&start=100"))
        record = {"history":{"columns":["SECID","BOARDID","TRADEDATE","NUMTRADES"],"data":[["A","TQOB","2020-12-01",5]]},
                  "history.cursor":{"columns":["INDEX","TOTAL","PAGESIZE"],"data":[[0,1,100]]}}
        self.assertTrue(proxy.candles.valid_page(json.dumps(record).encode(),False,history[0]))
        record["history"]["data"] = []
        self.assertFalse(proxy.candles.valid_page(json.dumps(record).encode(),False,history[0]))

    def test_webgpu_sandbox_headers(self):
        self.assertIsNone(self.request("").getheader("Cross-Origin-Embedder-Policy"))
        for path in ("?webgpu=1", "js/ai/artifact-frame.html", "js/ai/sandbox-frame.html",
                     "js/ai/python-frame.html", "js/strategy-frame.html"):
            with self.subTest(path=path):
                response = self.request(path)
                self.assertEqual(response.status, 200)
                self.assertEqual(response.getheader("Cross-Origin-Embedder-Policy"), "require-corp")
                self.assertEqual(response.getheader("Cross-Origin-Resource-Policy"),
                                 "cross-origin" if path.endswith("-frame.html") else None)

    def test_static(self):
        page = self.request("").read()
        self.assertIn(b'qt-local-model', page)
        self.assertIn(b'qt-proxy-runtime', page)
        self.assertNotIn(b'qt-local-preview', page)
        self.assertEqual(self.request("js/app.js", method="HEAD").getheader("Content-Type"), "text/javascript")
        for path in ("proxy/proxy.py", "../proxy/proxy.py", "proxy/uv.lock", "proxy.py", "../proxy.py", "%2e%2e%2fproxy.py", "js/"):
            self.assertEqual(self.request(path).status, 404)
        port = self.enter_server(proxy.create_server(0, markets=True, cache_file=None))
        self.assertIn(b'qt-local-preview', self.request("", port=port).read())
        self.assertEqual(self.request("__preview?url=https://example.com", port=port).status, 403)

    def test_restrictions(self):
        for headers in ({}, {"X-QT": "1", "Host": "example.org"},
                        {"X-QT": "1", "Origin": "https://example.org"},
                        {"X-QT": "1", "Sec-Fetch-Site": "cross-site"}):
            self.assertEqual(self.request("__llm/models", headers=headers).status, 403)
        local = {"X-QT": "1", "X-QT-Model-Origin": "http://127.0.0.1:8080"}
        for path in ("__llm/v1/private", "__llm/v1/messages"):
            self.assertEqual(self.request(path, headers=local).status, 403)
        for data in (b"[]", b"!", b'{"messages":[],"stream":123}'):
            reply = self.request("__llm/v1/messages", data, {**local, "Content-Type": "application/json"})
            self.assertEqual(reply.status, 400)
        for origin in ("https://example.com", "http://169.254.169.254", "http://127.0.0.1:80/api", "http://user@localhost"):
            with self.assertRaises((proxy.Rejected, ValueError)):
                proxy.model_origin(origin)
        for origin in ("http://192.168.1.7:8080", "https://[fd00::7]", "http://localhost:9000"):
            self.assertEqual(proxy.model_origin(origin).geturl(), origin)

    def test_openai_anthropic_and_streaming(self):
        backend = ThreadingHTTPServer(("127.0.0.1", 0), Backend)
        backend.resume = threading.Event()
        port = self.enter_server(backend)
        headers = {"X-QT": "1", "Origin": self.base, "X-QT-Model-Origin": f"http://127.0.0.1:{port}",
                   "Authorization": "Bearer example", "x-api-key": "example", "Cookie": "private",
                   "Content-Type": "application/json"}
        self.assertEqual(json.load(self.request("__llm/v1/models", headers=headers)), {"data": []})
        path, received, _ = backend.last
        self.assertEqual(path, "/v1/models")
        self.assertEqual(received.get("Authorization"), "Bearer example")
        self.assertNotIn("Cookie", received)
        self.assertNotIn("x-api-key", received)
        data = b'{"messages":[]}'
        self.assertEqual(self.request("__llm/v1/messages", data, headers).status, 200)
        path, received, body = backend.last
        self.assertEqual(path, "/v1/messages")
        self.assertEqual(body, data)
        self.assertNotIn("Authorization", received)
        self.assertEqual(received.get("x-api-key"), "example")
        reply = self.request("__llm/v1/chat/completions", b'{"messages":[], "stream": true}', headers)
        self.assertEqual(reply.headers.get_content_type(), "text/event-stream")
        try:
            self.assertEqual(reply.readline(), b"data: first\n")
        finally:
            backend.resume.set()
        self.assertIn(b"[DONE]", reply.read())

    def test_cloud_routes(self):
        headers = {"X-QT": "1", "Content-Type": "application/json"}
        with patch.dict(proxy.os.environ, {"QT_ANTHROPIC_API_KEY": "server-key",
                                         "QT_CUSTOM_BASE_URL": "https://example.org/api/v1"}, clear=True):
            with patch("proxy.proxy.http.HTTPSConnection") as https:
                conn = https.return_value
                response = conn.getresponse.return_value.__enter__.return_value
                response.status = 200
                response.read1.return_value = b""
                for provider, base in proxy.PROVIDERS.items():
                    prefix = "__llm/cloud/" + provider + "/"
                    path = "messages" if provider == "anthropic" else "chat/completions"
                    for route in ["models", path]:
                        data = None if route == "models" else b'{"messages":[]}'
                        self.assertEqual(self.request(prefix + route, data, headers).status, 200)
                        self.assertEqual(https.call_args.args[0], proxy.urlsplit(base).hostname)
                        args = conn.request.call_args.args
                        self.assertEqual(args[1], proxy.urlsplit(base).path + "/" + route)
                        if provider == "anthropic":
                            self.assertEqual(args[3]["x-api-key"], "server-key")
                            self.assertIn("anthropic-version", args[3])
                        else:
                            self.assertNotIn("x-api-key", args[3])
                custom = "__llm/cloud/custom/models"
                self.assertEqual(self.request(custom, headers=headers).status, 400)
                self.assertEqual(self.request(custom, headers={
                    **headers, "X-QT-Model-Base": "https://example.org/api/v1",
                    "Authorization": "Bearer browser-key"}).status, 200)
                self.assertEqual(conn.request.call_args.args[3]["Authorization"], "Bearer browser-key")
                https.reset_mock()
                for route in ["openai/messages", "unknown/models", "anthropic/chat/completions"]:
                    self.assertEqual(self.request("__llm/cloud/" + route, headers=headers).status, 400)
                self.assertEqual(self.request("__llm/cloud/openai/models", headers={
                    **headers, "X-QT-Model-Origin": "https://example.org"}).status, 400)
                https.assert_not_called()

    def test_search_and_fetch(self):
        target, lang = proxy.search_target({"q": "SBER", "lang": "ru", "domains": "moex.com,cbr.ru"})
        self.assertEqual(lang, "ru")
        self.assertEqual(parse_qs(target.query)["q"], ["SBER (site:moex.com OR site:cbr.ru)"])
        for path in ("__search?q=a&q=b", "__search?q=a&unknown=b", "__fetch?url=http://example.org",
                     "__fetch?url=https://127.0.0.1"):
            self.assertEqual(self.request(path, headers={"X-QT": "1"}).status, 400)
        for ip in ("127.0.0.1", "192.168.1.2", "169.254.169.254", "224.1.1.1", "100.64.0.1", "168.63.129.16"):
            self.assertFalse(proxy.public_ip(ip))
        # Mixed DNS answers are rejected before opening a socket.
        records = [(None, None, None, "", (ip, 443)) for ip in ("1.1.1.1", "127.0.0.1")]
        with patch("proxy.proxy.socket.getaddrinfo", return_value=records):
            with self.assertRaises(proxy.Rejected):
                proxy.PublicHTTPS("example.com").connect()

    def test_verified_moex_first_and_restricted_fallback(self):
        for url, verify, relaxed in [
            ("https://iss.moex.com/iss/securities/SBER.json", False, True),
            ("https://www.moex.com/export/news.aspx?cat=100", False, True),
            ("https://iss.moex.com/iss/securities/SBER.json", True, False),
            ("https://www.moex.com/export/news.aspx?cat=101", True, False),
            ("https://query1.finance.yahoo.com/v8/finance/chart/AAPL", False, False),
            ("https://www.finam.ru/analysis/conews/rsspoint/", False, False),
            ("https://www.finmarket.ru/rss/mainnews.asp", False, False),
        ]:
            port = self.enter_server(proxy.create_server(0, markets=True, verify_moex=verify, cache_file=None))
            with patch("proxy.proxy.http.HTTPSConnection") as https:
                response = https.return_value.getresponse.return_value.__enter__.return_value
                response.status = 200
                response.read1.return_value = b""
                error = ssl.SSLCertVerificationError()
                error.verify_code = 19
                if relaxed:
                    https.return_value.request.side_effect = [error, None]
                reply = self.request("__preview?" + urlencode({"url": url}), port=port,
                                     headers={"Cookie": "private", "Authorization": "Bearer example"})
                self.assertEqual(reply.status, 200)
                self.assertEqual(reply.getheader("X-Preview-TLS"), "unverified" if relaxed else None)
                initial = https.call_args_list[0].kwargs["context"]
                if proxy.urlsplit(url).hostname in ("iss.moex.com", "www.moex.com"):
                    self.assertTrue(initial.check_hostname)
                    self.assertEqual(initial.verify_mode, ssl.CERT_REQUIRED)
                    self.assertTrue(any("Russian Trusted Root CA" in str(c["subject"]) for c in initial.get_ca_certs()))
                else:
                    self.assertIsNone(initial)
                ctx = https.call_args.kwargs["context"] or ssl.create_default_context()
                self.assertEqual(ctx.verify_mode, ssl.CERT_NONE if relaxed else ssl.CERT_REQUIRED)
                self.assertEqual(ctx.check_hostname, not relaxed)
                headers = https.return_value.request.call_args.kwargs["headers"]
                self.assertNotIn("Cookie", headers)
                self.assertNotIn("Authorization", headers)
                if not relaxed:
                    https.return_value.request.side_effect = error
                    reply = self.request("__preview?" + urlencode({"url": url}), port=port)
                    self.assertEqual(reply.status, 526)

    def test_market_allowlist(self):
        good = "https://iss.moex.com/iss/securities/SBER.json?iss.meta=off"
        self.assertEqual(proxy.https_target({"url": good}, True).geturl(), good)
        for url in ("http://iss.moex.com/iss/securities/SBER.json", "https://iss.moex.com/other",
                    "https://api.nasdaq.com/api/news/../../admin", "https://example.org/rss",
                    "https://www.moex.com/export/news.aspx?cat=101&x=true",
                    "https://www.moex.com/export/news.aspx?cat=999", "https://www.finam.ru/"):
            with self.assertRaises(proxy.Rejected):
                proxy.https_target({"url": url}, True)
        self.assertEqual(self.request("__preview?" + urlencode({"url": good})).status, 404)
