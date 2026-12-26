"""Read-only Quant Terminal Browser checkout and loopback HTTP checks."""
import argparse
from html.parser import HTMLParser
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import re
import shutil
import sys


class Shell(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.tabs = self.app = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            self.meta[attrs.get("name")] = attrs.get("content")
        if attrs.get("id") == "instrumentTabs":
            self.tabs = True
        if tag == "script" and attrs.get("src") in ("./js/app.js", "js/app.js"):
            self.app = True


def fetch(port, path, javascript=False):
    conn = HTTPConnection("127.0.0.1", port, timeout=4)
    try:
        conn.request("GET", path)
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f"{path} returned HTTP {response.status}")
        mime = response.headers.get_content_type()
        if javascript and mime not in ("text/javascript", "application/javascript"):
            raise ValueError(f"Unexpected script MIME type {mime}")
        data = response.read(1024 if javascript else 262144)
        if not data.strip():
            raise ValueError(f"Empty response at {path}")
        return data
    finally:
        conn.close()


def probe(port, path):
    shell = Shell()
    shell.feed(fetch(port, path).decode("utf-8"))
    if not shell.tabs or not shell.app:
        raise ValueError("This page does not match the Quant Terminal Browser shell")
    fetch(port, path + "js/app.js", javascript=True)
    meta = shell.meta
    runtime = "python" if meta.get("qt-proxy-runtime") == "Python" else (
        "node" if "qt-local-model" in meta else "static")
    return dict(runtime=runtime, markets=meta.get("qt-local-preview") == "moex",
                sqlite=meta.get("qt-ohlcv-cache") == "1", ai="qt-local-model" in meta)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, help="Checkout root, defaults to current directory unless only probing HTTP")
    parser.add_argument("--port", type=int, help="Also check the terminal on 127.0.0.1")
    parser.add_argument("--path", default="/", help="Local site directory, e.g. /quant-terminal-browser/")
    parser.add_argument("--expect", choices=["python", "node", "static"], help="Require this checkout type or running server")
    parser.add_argument("--markets", action="store_true", help="Require market support, and check its HTML marker when probing")
    args = parser.parse_args()
    if args.port is not None and not 1 <= args.port <= 65535:
        parser.error("Use a port between 1 and 65535")
    if not re.fullmatch(r"/(?:[A-Za-z0-9_-]+/)*", args.path):
        parser.error("Use / or a local directory path with a trailing slash")
    if args.markets and args.expect == "static":
        parser.error("Static hosting has no built-in market proxy")
    errors = []
    result = {"errors": errors}
    if args.root is not None or args.port is None:
        root = args.root or Path.cwd()
        files = ["public/index.html", "public/js/app.js", "public/js/boot.js", "public/css/app.css"]
        if args.expect == "python":
            files += ["proxy/" + name for name in ("proxy.py", "manage.py", "chatgpt_oauth.py",
                      "ohlcv_cache.py", "pyproject.toml", "uv.lock")]
            files += ["proxyctl.sh", "proxyctl.bat", "start-proxy.sh", "start-proxy.bat"]
        if args.expect == "node":
            files += ["scripts/preview.js"]
        if args.markets:
            files += ["certs/moex-root.pem", "certs/moex-sub-2024.pem", "ohlcv-cache.sql"]
        result["missing"] = [name for name in files if not (root / name).is_file()]
        if result["missing"]:
            errors.append("Missing project files")
        try:
            package = json.loads((root / "package.json").read_text(encoding="utf-8"))
            if not isinstance(package, dict) or package.get("name") != "quant-terminal-browser":
                errors.append("Unexpected package name")
        except (OSError, ValueError):
            errors.append("Missing or invalid package.json at the project root")
        result["on_path"] = {name: bool(shutil.which(name)) for name in ("uv", "node", "npm")}
    if args.port is not None:
        result["url"] = f"http://127.0.0.1:{args.port}{args.path}"
        try:
            site = result["site"] = probe(args.port, args.path)
            if args.expect and args.expect != site["runtime"]:
                errors.append("Unexpected runtime")
            if args.markets and not site["markets"]:
                errors.append("Market proxy disabled")
        except (OSError, ValueError, HTTPException) as exc:
            errors.append(str(exc) if isinstance(exc, ValueError) else type(exc).__name__)
    print(json.dumps(result, indent=2))
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
