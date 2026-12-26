"""Opt-in GitHub Pages access, separate from ordinary same-origin requests."""
import json
import os
import re
import secrets
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlsplit

PAGE = (Path(__file__).resolve().parents[1] / "scripts/pair.html").read_text(encoding="utf-8")
FEATURES = {"markets", "news", "cache", "ai", "search", "fetch", "oauth"}
ROUTES = {"__search": "search", "__fetch": "fetch", "__ohlcv": "cache",
          "__ohlcv/clear": "cache", "__status": "status", "__disconnect": "disconnect"}


def capability(path, query):
    if path.startswith(("__chatgpt/", "__llm/chatgpt/")):
        return "oauth"
    if path.startswith("__llm/"):
        return "ai"
    if path == "__preview":
        target = urlsplit(parse_qs(query, max_num_fields=12).get("url", [""])[0])
        news = (target.hostname in {"www.moex.com", "www.finam.ru", "www.finmarket.ru", "cointelegraph.com"}
                or target.path == "/iss/sitenews.json" or target.path.startswith("/api/news/"))
        return "news" if news else "markets"
    return ROUTES.get(path)


class Pages:
    def __init__(self):
        self.origin = os.getenv("QT_PAGES_ORIGIN", "https://alex-shur.github.io")
        self.grants = {}
        self.lock = Lock()

    def handle(self, request, path, query, local):
        if not re.fullmatch(r"https://[a-z0-9-]+\.github\.io", self.origin):
            return False
        headers = request.headers

        def end(status, data=None):
            request.reply(status, json.dumps(data).encode() if data else b"", "application/json")
            return True

        if path == "__pair":
            if request.command == "GET":
                nonce = secrets.token_hex(32)
                html = PAGE.replace("{{origin}}", self.origin).replace("{{nonce}}", nonce)
                request.reply(200, html.encode(), "text/html; charset=utf-8", {
                    "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{nonce}'; "
                    "style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
                })
                return True
            if (request.command != "POST" or headers.get("Origin") != local or headers.get("X-QT") != "1"
                    or headers.get("Sec-Fetch-Site") != "same-origin"):
                return end(403)
            raw = parse_qs(query, max_num_fields=4).get("features", [""])[0]
            scopes = [f for f in raw.split(",") if f in FEATURES]
            if not scopes:
                return end(400)
            token = secrets.token_hex(32)
            with self.lock:
                if len(self.grants) >= 64:
                    del self.grants[next(iter(self.grants))]
                self.grants[token] = scopes
            return end(200, {"token": token})

        if headers.get_all("Origin") != [self.origin]:
            return False
        feature = capability(path, query)
        if not feature:
            return end(403)
        request.cors = {
            "Access-Control-Allow-Origin": self.origin, "Vary": "Origin",
            "Access-Control-Expose-Headers": "X-QT-Cache, X-QT-Content-Type, X-Preview-TLS, Retry-After",
        }
        if request.command == "OPTIONS":
            request.cors.update({
                "Access-Control-Allow-Methods": "GET, POST",
                "Access-Control-Allow-Headers": "X-QT, X-QT-Token, X-QT-Model-Origin, X-QT-Model-Base, "
                                                "Authorization, Content-Type, X-API-Key, Anthropic-Version",
                "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600",
            })
            return end(204)
        with self.lock:
            scopes = self.grants.get(headers.get("X-QT-Token"))
        if not scopes:
            return end(403, {"error": "Proxy access expired. Reconnect under Data sources and proxy."})
        # Cached Pages builds combined X-QT and x-qt for OAuth and SQLite.
        legacy = feature in ("oauth", "cache") and headers.get("X-QT") == "1, 1"
        if headers.get("X-QT") != "1" and not legacy:
            return end(403, {"error": "Invalid X-QT header. Reload the terminal."})
        if feature == "disconnect" and request.command == "POST":
            with self.lock:
                self.grants.pop(headers.get("X-QT-Token"), None)
            return end(204)
        if feature == "status":
            return end(200, {"runtime": "Python", "markets": request.server.markets,
                             "cache": bool(request.server.candles), "scopes": scopes})
        if feature not in scopes:
            return end(403, {"error": "Enable " + feature + " under Data sources and proxy."})
        request.pages_scopes = scopes
        return False
