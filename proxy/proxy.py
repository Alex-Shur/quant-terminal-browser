#!/usr/bin/env python3
"""Local Quant Terminal server. Python 3.10+, cryptography only for ChatGPT OAuth."""
import argparse
import gzip
import sqlite3
import http.client as http
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import socket
import ssl
import webbrowser
from contextlib import closing, suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit

if __package__:
    from .pages import Pages
    from .chatgpt_oauth import ChatGPT, AuthError
    from . import ohlcv_cache as candles
else:
    from pages import Pages
    from chatgpt_oauth import ChatGPT, AuthError
    import ohlcv_cache as candles

ROOT = Path(__file__).resolve().parents[1] / "public"
MOEX_CERTS = ROOT.parent / "certs"
MIB = 1024 * 1024
MIME = {".js": "text/javascript", ".md": "text/markdown; charset=utf-8",
        ".wasm": "application/wasm", ".webmanifest": "application/manifest+json"}
MARKETS = {
    "iss.moex.com": r"/iss/(history/engines/stock/markets/bonds/(?:securities|boards/[A-Za-z0-9_-]+/securities/[A-Za-z0-9_-]+)|statistics/engines/stock/markets/bonds/bondization/[A-Za-z0-9_-]+|sitenews|(securities|engines|index)(/[A-Za-z0-9._-]+)*)\.json",
    "www.moex.com": r"/export/news\.aspx",
    "www.finam.ru": r"/analysis/conews/rsspoint/",
    "www.finmarket.ru": r"/rss/mainnews\.asp",
    "query1.finance.yahoo.com": r"/v[178]/finance/(chart/[^/]+|spark|search)",
    "api.nasdaq.com": r"/api/(calendar|news|company|quote|screener|autocomplete|analyst)/.*",
    "nfs.faireconomy.media": r"/ff_calendar_thisweek\.json",
    "cointelegraph.com": r"/rss",
}
MODEL_METHODS = {"models": "GET", "chat/completions": "POST", "messages": "POST"}
# Keep in sync with public/js/ai/model-url.js. Never take the key destination from a request.
PROVIDERS = {
    "openrouter": "https://openrouter.ai/api/v1",
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "groq": "https://api.groq.com/openai/v1",
    "mistral": "https://api.mistral.ai/v1",
}
LOCAL_NETS = tuple(map(ipaddress.ip_network, (
    "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7",
)))
SEARCH = {
    "q": r"[\s\S]{1,300}", "domains": r"[a-z0-9.,-]{1,504}", "lang": r"[a-z]{2}",
    "kl": r"[a-z]{2}-[a-z]{2}", "kp": r"1|-1|-2", "df": r"[dwmy]",
    "s": r"[0-9]{1,4}", "dc": r"[0-9]{1,4}", "vqd": r"[a-zA-Z0-9_.-]{1,256}",
}
TEXT_TYPES = {"text/plain", "text/markdown", "text/csv", "application/json",
              "text/xml", "application/xml", "text/html", "application/xhtml+xml"}


class Rejected(Exception):
    def __init__(self, status, message="Request rejected"):
        self.status, self.message = status, message


def model_origin(raw):
    target = urlsplit(raw)
    host = target.hostname
    if (target.scheme not in ("http", "https") or not host or target.port == 0
            or raw != f"{target.scheme}://{target.netloc}" or "@" in raw or "%" in raw):
        raise Rejected(400, "Expected a local or private LAN model origin")
    ip = ipaddress.ip_address("127.0.0.1" if host == "localhost" else host)
    if not any(ip in net for net in LOCAL_NETS):
        raise Rejected(400, "Expected a local or private LAN model origin")
    return target


def domain(host):
    return (re.fullmatch(r"[a-z0-9.-]+\.[a-z][a-z0-9-]*", host)
            and all(part and len(part) <= 63 and not part.startswith("-") and not part.endswith("-")
                    for part in host.split(".")))


def cloud_target(provider, route, headers):
    base = PROVIDERS.get(provider)
    if provider == "custom":
        base = os.getenv("QT_CUSTOM_BASE_URL", "").rstrip("/")
        url = urlsplit(base)
        if (not base or base != headers.get("X-QT-Model-Base") or url.scheme != "https"
                or not domain(url.hostname or "") or url.port == 0 or "@" in url.netloc
                or not re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?", base)
                or any(part in (".", "..") for part in url.path.split("/"))):
            raise Rejected(400, "Check QT_CUSTOM_BASE_URL")
    elif not base or "X-QT-Model-Base" in headers:
        raise Rejected(400, "Invalid provider")
    anthropic = provider == "anthropic" or (provider == "custom" and
        (route == "messages" or (route == "models" and "anthropic-version" in headers)))
    if ("X-QT-Model-Origin" in headers or route not in MODEL_METHODS or
            (route != "models" and (route == "messages") != anthropic)):
        raise Rejected(400, "Invalid provider API")
    return urlsplit(base + "/" + route), anthropic, os.getenv("QT_" + provider.upper() + "_API_KEY")


def search_target(params):
    if not params.get("q", "").strip() or any(
        k not in SEARCH or not re.fullmatch(SEARCH[k], v) for k, v in params.items()
    ):
        raise Rejected(400)
    query = params.copy()
    language = query.pop("lang", None)
    if "domains" in query:
        sites = list(dict.fromkeys(query.pop("domains").split(",")))
        if len(sites) > 5 or any(len(d) > 100 or not domain(d) for d in sites):
            raise Rejected(400)
        clause = " OR ".join("site:" + d for d in sites)
        query["q"] += " " + (f"({clause})" if len(sites) > 1 else clause)
    return urlsplit("https://html.duckduckgo.com/html/?" + urlencode(query)), language


def https_target(params, market=False):
    if set(params) != {"url"}:
        raise Rejected(400)
    raw = params["url"]
    url = urlsplit(raw)
    host = url.hostname or ""
    if (len(raw) > (8192 if market else 2048) or url.scheme != "https"
            or url.port not in (443, None) or "@" in url.netloc or not domain(host)
            or re.search(r"[\s\\\x00-\x1f]", raw)):
        raise Rejected(403 if market else 400)
    if market:
        if host == "www.moex.com" and not re.fullmatch(r"cat=(100|101|102|104|122|300)", url.query):
            raise Rejected(403)
        if host in ("www.finam.ru", "www.finmarket.ru") and url.query:
            raise Rejected(403)
        if (host not in MARKETS or not re.fullmatch(MARKETS[host], url.path)
                or url.fragment or ".." in unquote(url.path).split("/")):
            raise Rejected(403)
    elif host.split(".")[-1] in {"localhost", "local", "internal", "home", "lan", "onion", "arpa", "invalid", "test"}:
        raise Rejected(400)
    return url


def request_path(target):
    return (target.path or "/") + ("?" + target.query if target.query else "")


def public_ip(address):
    ip = ipaddress.IPv4Address(address)
    return (ip.is_global and not ip.is_multicast and not ip.is_reserved
            and address != "168.63.129.16" and not address.startswith(("192.0.0.", "192.88.99.")))


class PublicHTTPS(http.HTTPSConnection):
    def connect(self):
        # Connect to the checked address without a second DNS lookup. Keep the host for TLS.
        records = socket.getaddrinfo(self.host, self.port, socket.AF_INET, socket.SOCK_STREAM)
        if not records or not all(public_ip(record[4][0]) for record in records):
            raise Rejected(403)
        raw = socket.create_connection(records[0][4], self.timeout)
        self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


class Handler(BaseHTTPRequestHandler):
    timeout = 30

    def log_request(self, *args):
        pass  # URLs may include search terms and other private data.

    def start(self, status, mime, headers=None):
        self.sent = True
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in self.cors.items():
            self.send_header(key, value)
        for key, value in (headers or {}).items():
            self.send_header(key, str(value))
        self.end_headers()

    def reply(self, status, data=b"", mime="text/plain; charset=utf-8", headers=None):
        self.start(status, mime, {**(headers or {}), "Content-Length": len(data)})
        if self.command != "HEAD":
            self.wfile.write(data)

    def pipe(self, upstream, mime, headers=None):
        # read1 forwards each SSE chunk immediately, even for long-lived requests.
        self.start(upstream.status, mime, headers)
        while chunk := upstream.read1(65536):
            self.wfile.write(chunk)

    def static(self, path, isolated=False):
        file = (ROOT / (path or "index.html")).resolve()
        if not file.is_relative_to(ROOT) or not file.is_file():
            raise Rejected(404)
        data = file.read_bytes()
        headers = {}
        if file == ROOT / "index.html":
            meta = b'<meta name="qt-local-model" content="__llm/"><meta name="qt-proxy-runtime" content="Python">'
            if self.server.candles:
                meta += b'<meta name="qt-ohlcv-cache" content="1">'
            if self.server.markets:
                meta += b'<meta name="qt-local-preview" content="moex">'
            data = data.replace(b"<head>", b"<head>" + meta, 1)
        # Sandboxed frames have an opaque origin in Firefox. Only these static
        # bootstrap documents need CORP opt-in, never API or user data.
        sandbox = path in ("js/ai/artifact-frame.html", "js/ai/sandbox-frame.html",
                           "js/ai/python-frame.html", "js/strategy-frame.html")
        if (sandbox or path in ("gemma.html", "gemma/worker.js", "js/ai/minicpm-worker.js")
                or (isolated and file == ROOT / "index.html")):
            headers = {"Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp"}
        if sandbox:
            headers["Cross-Origin-Resource-Policy"] = "cross-origin"
        mime = MIME.get(file.suffix) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self.reply(200, data, mime, headers)

    def model(self, route):
        origin = self.headers.get("X-QT-Model-Origin")
        oauth = route in ("chatgpt/models", "chatgpt/responses")
        cloud = re.fullmatch(r"cloud/([a-z]+)/(.+)", route)
        if oauth:
            if origin or self.headers.get("Authorization") or self.headers.get("X-QT-Model-Base"):
                raise Rejected(400)
            route = route.split("/")[1]
            target = urlsplit("https://api.openai.com/v1/" + route)
            anthropic = False
        elif cloud:
            provider, route = cloud.groups()
            target, anthropic, key = cloud_target(provider, route, self.headers)
        elif route.startswith("v1/"):
            route = route[3:]
            if not origin:
                raise Rejected(400, "Missing model origin")
        elif origin is not None:
            raise Rejected(400)
        if ("POST" if oauth and route == "responses" else MODEL_METHODS.get(route)) != self.command:
            raise Rejected(403)
        if not cloud and not oauth:
            target = model_origin(origin or "http://127.0.0.1:8080")
            anthropic, key = route == "messages", None
        headers = {"Accept": "application/json"}
        body = None
        if self.command == "POST":
            if self.headers.get_content_type() != "application/json":
                raise Rejected(415, "Expected JSON")
            size = int(self.headers.get("Content-Length", "-1"))
            if size > 16 * MIB:
                raise Rejected(413, "Request too large")
            if size < 0:
                raise Rejected(411)
            body = self.rfile.read(size)
            data = json.loads(body)
            if oauth:
                if (not isinstance(data, dict) or not isinstance(data.get("input"), list)
                        or data.get("stream") is not True or data.get("store") is not False):
                    raise Rejected(400, "Expected a stateless streaming Responses request")
            elif (not isinstance(data, dict) or not isinstance(data.get("messages"), list)
                    or not isinstance(data.get("stream", False), bool)):
                raise Rejected(400, "Expected messages and an optional boolean stream")
            headers["Content-Type"] = "application/json"
            if data.get("stream"):
                headers["Accept"] = "text/event-stream, application/json"
        if oauth:
            headers["Authorization"] = "Bearer " + self.server.chatgpt.access()
        elif anthropic:
            headers["anthropic-version"] = "2023-06-01"
            if self.headers.get("x-api-key") or key:
                headers["x-api-key"] = self.headers.get("x-api-key") or key
        elif self.headers.get("Authorization", "").startswith("Bearer "):
            headers["Authorization"] = self.headers["Authorization"]
        elif key:
            headers["Authorization"] = "Bearer " + key
        transport = http.HTTPSConnection if target.scheme == "https" else http.HTTPConnection
        with closing(transport(target.hostname, target.port, timeout=3600)) as conn:
            conn.request(self.command, target.path if cloud or oauth else "/v1/" + route, body, headers)
            with conn.getresponse() as response:
                stream = response.headers.get_content_type() == "text/event-stream"
                self.pipe(response, "text/event-stream; charset=utf-8" if stream else "application/json")

    def archive(self, path, query):
        cache = self.server.candles
        if not cache:
            raise Rejected(404)
        if path == "__ohlcv/clear" and self.command == "POST" and not query:
            cache.clear()
            return self.reply(204)
        if not re.fullmatch("key=[0-9a-f]{64}", query) or path != "__ohlcv":
            raise Rejected(400)
        key = ("series:" + query[4:], candles.HISTORY_TTL_MS)
        if self.command == "GET":
            hit = cache.get(key)
            if not hit:
                return self.reply(204, headers={"X-QT-Cache": "MISS"})
            return self.reply(200, hit[0], "application/json", {"Content-Encoding": "gzip", "X-QT-Cache": "HIT"})
        if self.command != "POST" or self.headers.get_content_type() != "application/json":
            raise Rejected(400)
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 24 * MIB:
            raise Rejected(413)
        body = self.rfile.read(size)
        if len(body) != size or not candles.valid_archive(json.loads(body)):
            raise Rejected(400)
        cache.store(key, gzip.compress(body, compresslevel=1), True)
        return self.reply(204, headers={"X-QT-Cache": "STORED"})

    def market(self, target):
        cache = self.server.candles
        self.candle_key = (not self.pages_scopes or "cache" in self.pages_scopes) and cache and candles.cache_key(target, cache.live)
        if self.candle_key:
            hit = cache.get(self.candle_key)
            if hit:
                headers = {"X-QT-Cache": "HIT"}
                if hit[1]:
                    headers["Content-Encoding"] = "gzip"
                return self.reply(200, hit[0], "application/json", headers)
        moex = target.hostname in ("iss.moex.com", "www.moex.com")
        try:
            return self.forward_market(target, self.server.moex_context if moex else None)
        except ssl.SSLCertVerificationError as error:
            # Retry a missing issuer or expired certificate only for these public MOEX feeds.
            if not moex or self.server.verify_moex or self.sent or error.verify_code not in (10, 18, 19, 20, 21):
                raise
            context = ssl.create_default_context()
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
            return self.forward_market(target, context, relaxed=True)

    def forward_market(self, target, context, relaxed=False):
        rss = target.hostname in ("www.moex.com", "www.finam.ru", "www.finmarket.ru")
        with closing(http.HTTPSConnection(target.hostname, timeout=11, context=context)) as conn:
            conn.request("GET", request_path(target), headers={
                "Accept": "application/json, application/rss+xml, */*",
                "Accept-Encoding": "identity" if rss else "gzip", "User-Agent": "Mozilla/5.0",
            })
            with conn.getresponse() as response:
                headers = {"X-Preview-TLS": "unverified"} if relaxed else {}
                if response.getheader("Content-Encoding") == "gzip":
                    headers["Content-Encoding"] = "gzip"
                mime = "application/xml" if target.path == "/rss" else "application/json"
                if not self.candle_key or relaxed or response.status != 200 or response.getheader("Content-Encoding") not in (None, "gzip"):
                    return self.pipe(response, "application/rss+xml" if rss else mime, headers)
                headers["X-QT-Cache"] = "MISS"
                body = response.read(candles.MAX_BODY + 1)
                if len(body) <= candles.MAX_BODY:
                    if response.length in (0, None):
                        self.server.candles.put(self.candle_key, body, "Content-Encoding" in headers)
                    return self.reply(200, body, mime, headers)
                self.start(200, mime, headers)
                self.wfile.write(body)
                while chunk := response.read1(65536):
                    self.wfile.write(chunk)

    def web(self, params, search):
        headers = {"Accept": "text/html" if search else "*/*", "User-Agent": "QuantTerminal/1.0"}
        if search:
            target, language = search_target(params)
            if language:
                headers["Accept-Language"] = language
        else:
            target = https_target(params)
        limit = (1 if search else 2) * MIB
        with closing(PublicHTTPS(target.hostname, timeout=12 if search else 15)) as conn:
            conn.request("GET", request_path(target), headers=headers)
            with conn.getresponse() as response:
                status = response.status
                if status != 200:
                    if status == 202 and search:
                        status = 429
                    elif 300 <= status < 400 and not search:
                        status = 409
                    retry = response.getheader("Retry-After", "")
                    retry_headers = {"Retry-After": retry} if re.fullmatch(r"[ -~]{1,128}", retry) else {}
                    return self.reply(status if status >= 400 else 502, headers=retry_headers)
                mime = response.headers.get_content_type()
                if not search and (not response.getheader("Content-Type") or
                                   (mime not in TEXT_TYPES and not mime.endswith("+json"))):
                    raise Rejected(415)
                if response.getheader("Content-Encoding", "identity") != "identity":
                    raise Rejected(415)
                raw = response.read(limit + 1)
                if len(raw) > limit:
                    raise Rejected(413)
                try:
                    data = raw.decode(response.headers.get_content_charset() or "utf-8", "replace").encode()
                except (LookupError, UnicodeError):
                    raise Rejected(415)
                if len(data) > limit:
                    raise Rejected(413)
                self.reply(200, data, headers={
                    "X-QT-Content-Type": "text/html" if mime in ("text/html", "application/xhtml+xml") else "text/plain",
                    "Content-Security-Policy": "default-src 'none'; sandbox",
                })

    def dispatch(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if self.headers.get_all("Host") != [host] or not self.path.startswith("/"):
            raise Rejected(403)
        if "Transfer-Encoding" in self.headers or len(self.headers.get_all("Content-Length", [])) > 1:
            raise Rejected(400)
        url = urlsplit(self.path)
        path = unquote(url.path[1:])
        if path == "auth/callback" and self.command == "GET":
            try:
                pairs = parse_qsl(url.query, keep_blank_values=True, max_num_fields=16)
                if len(dict(pairs)) != len(pairs):
                    raise ValueError()
                self.server.chatgpt.callback(dict(pairs))
                message = "Signed in. Вход выполнен."
            except Exception:
                message = "Sign-in failed. Вход не выполнен."
            nonce = secrets.token_urlsafe(24)
            html = ("<title>Quant Terminal</title><p>Quant Terminal · " + message +
                    "</p><p>Return to the terminal. Вернитесь в терминал.</p>" +
                    f'<script nonce="{nonce}">history.replaceState(null,"",location.pathname);window.close()</script>')
            return self.reply(200, html.encode(), "text/html; charset=utf-8", {
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": f"default-src 'none'; frame-ancestors 'none'; script-src 'nonce-{nonce}'",
            })
        if not path.startswith("__"):
            if self.command not in ("GET", "HEAD"):
                raise Rejected(403)
            return self.static(path, ("webgpu", "1") in parse_qsl(url.query))
        if self.server.pages.handle(self, path, url.query, "http://" + host):
            return
        if not self.pages_scopes and (self.headers.get("Origin", "http://" + host) != "http://" + host
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
                or (path != "__preview" and self.headers.get("X-QT") != "1")):
            raise Rejected(403)
        if path in ("__ohlcv", "__ohlcv/clear"):
            return self.archive(path, url.query)
        if path.startswith("__chatgpt/"):
            auth = self.server.chatgpt
            if self.command == "GET" and path == "__chatgpt/status":
                result = auth.status()
            elif self.command == "POST" and path == "__chatgpt/cancel":
                with auth.guard:
                    auth.pending = None
                result = {}
            elif self.command == "POST" and path == "__chatgpt/start":
                index = dict(parse_qsl(url.query, max_num_fields=1)).get("account")
                result = auth.start("http://" + host + "/auth/callback", url.query == "new=1", index)
            elif self.command == "POST" and path == "__chatgpt/logout":
                result = auth.logout()
            else:
                raise Rejected(404)
            return self.reply(200, json.dumps(result).encode(), "application/json")
        if path.startswith("__llm/"):
            return self.model(path.removeprefix("__llm/"))
        if self.command != "GET":
            raise Rejected(403)
        pairs = parse_qsl(url.query, keep_blank_values=True, max_num_fields=12)
        params = dict(pairs)
        if len(params) != len(pairs):
            raise Rejected(400)
        if path == "__preview" and self.server.markets:
            return self.market(https_target(params, True))
        if path in ("__search", "__fetch"):
            return self.web(params, path == "__search")
        raise Rejected(404)

    def do_GET(self):
        self.sent = False
        self.cors = {}
        self.pages_scopes = None
        try:
            return self.dispatch()
        except Rejected as error:
            status, message = error.status, error.message
        except AuthError as error:
            status, message = 401, str(error)
        except ssl.SSLCertVerificationError:
            status, message = 526, "Certificate verification failed"
        except (ValueError, RecursionError, OverflowError):
            status, message = 400, "Invalid request"
        except TimeoutError:
            status, message = 504, "Upstream timed out"
        except (OSError, http.HTTPException, sqlite3.Error):
            status, message = 502, "Upstream unavailable"
        if not self.sent:
            with suppress(BrokenPipeError, ConnectionResetError):
                self.reply(status, json.dumps({"error": {"message": message}}).encode(), "application/json")

    do_OPTIONS = do_HEAD = do_POST = do_GET


def create_server(port, markets=False, verify_moex=False, cache_file=candles.DEFAULT_FILE, live=True):
    if markets:
        moex_context = ssl.create_default_context()
        for name in ("moex-root.pem", "moex-sub-2024.pem"):
            moex_context.load_verify_locations(cafile=MOEX_CERTS / name)
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.pages = Pages()
    server.chatgpt = ChatGPT()
    server.moex_context = moex_context if markets else None
    server.candles = None
    if markets and cache_file:
        try:
            server.candles = candles.CandleCache(cache_file, live)
        except (sqlite3.Error, OSError) as exc:
            print(f"OHLCV cache disabled: {exc}", flush=True)
    server.markets = markets
    server.verify_moex = verify_moex
    return server


if __name__ == "__main__":
    from manage import serve

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=os.getenv("PORT", "4173"))
    parser.add_argument("--open", action="store_true", help="Open the browser")
    parser.add_argument("--moex-proxy", action="store_true", help="Enable public market proxy with bundled MOEX CA")
    parser.add_argument("--verify-moex", action="store_true",
                        help="Disable the unverified fallback for public MOEX ISS and RSS")
    parser.add_argument("--no-ohlcv-cache", action="store_true", help="Disable SQLite candle caching")
    parser.add_argument("--fresh-ohlcv", action="store_true", help="Never reuse live candle responses")
    args = parser.parse_args()
    try:
        server = create_server(args.port, args.moex_proxy, args.verify_moex,
                               None if args.no_ohlcv_cache else candles.DEFAULT_FILE, not args.fresh_ohlcv)
    except (OSError, OverflowError) as error:
        parser.error(f"{error}. Try another --port.")
    with server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"Quant Terminal Browser · {address} · Ctrl+C to stop", flush=True)
        if server.candles:
            print(f"SQLite OHLCV cache: {server.candles.path}", flush=True)
        if server.markets and not server.verify_moex:
            print("MOEX ISS/RSS: using bundled CA. Unverified fallback enabled for certificate errors (--verify-moex to disable).", flush=True)
        if args.open:
            webbrowser.open(address)
        try:
            serve(server)
        except KeyboardInterrupt:
            pass
