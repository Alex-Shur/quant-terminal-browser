"""Public candle response cache shared with scripts/ohlcv-cache.js."""
from contextlib import closing
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import io
import gzip
import math
import zlib
import json
from pathlib import Path
import re
import sqlite3
import time
from urllib.parse import parse_qsl, urlencode

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_FILE = ROOT / "data" / "ohlcv.sqlite3"
HISTORY_TTL_MS = 7 * 86400000
MAX_BODY = 2 * 1024 * 1024
MSK = timezone(timedelta(hours=3))


def cache_key(target, live=True):
    try:
        pairs = parse_qsl(target.query, keep_blank_values=True, max_num_fields=16)
    except ValueError:
        return None
    params = dict(pairs)
    if len(params) != len(pairs):
        return None
    ttl = 5000 if live else 0
    prefix = ""
    if target.hostname == "iss.moex.com" and re.fullmatch(
            r"/iss/history/engines/stock/markets/bonds/(?:securities|boards/[A-Za-z0-9_-]+/securities/[A-Za-z0-9_-]+)\.json", target.path):
        if params.keys() - {"iss.meta", "iss.only", "history.columns", "start", "limit", "date", "from", "till"}:
            return None
        end = params.get("date" if target.path.endswith("bonds/securities.json") else "till", "")
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", end) or end >= datetime.now(MSK).date().isoformat():
            return None
        prefix, ttl = "bond:history:", HISTORY_TTL_MS
    elif target.hostname == "iss.moex.com" and target.path == "/iss/securities.json" and params.get("market") == "bonds":
        if params.keys() - {"iss.meta", "engine", "market", "is_trading", "q", "start", "limit", "securities.columns"}:
            return None
        prefix, ttl = "bond:issuer:", 86400000
    elif target.hostname == "iss.moex.com" and re.fullmatch(
            r"/iss/statistics/engines/stock/markets/bonds/bondization/[A-Za-z0-9_-]+\.json", target.path):
        if params.keys() - {"iss.meta", "start", "limit", "iss.only", "from", "coupons.columns"}:
            return None
        prefix = "bond:months:" if params.get("iss.only") == "coupons,coupons.cursor" else "bond:payments:"
        ttl = 86400000
    elif target.hostname == "iss.moex.com" and re.fullmatch(
            r"/iss/engines/stock/markets/bonds(?:/(?:boards|boardgroups)/[A-Za-z0-9_-]+)?/securities(?:/[A-Za-z0-9_-]+)?\.json", target.path):
        if params.keys() - {"iss.meta", "iss.only", "securities.columns", "marketdata.columns", "start", "limit", "iss.dp"}:
            return None
        prefix = "bond:quotes:"
    elif target.hostname == "iss.moex.com" and target.path.endswith("/candles.json"):
        if (params.keys() - {"from", "till", "interval", "start", "iss.meta", "iss.json",
                             "iss.only", "candles.columns"} or not params.get("interval")):
            return None
        till = params.get("till", "")
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", till) and till < datetime.now(MSK).date().isoformat():
            ttl = HISTORY_TTL_MS
    elif (target.hostname != "query1.finance.yahoo.com" or not target.path.startswith("/v8/finance/chart/")
          or params.keys() - {"interval", "range", "includePrePost"} or not params.get("range")
          or not params.get("interval")):
        return None
    if not ttl:
        return None
    key = target.hostname + target.path + "?" + urlencode(sorted(pairs))
    return prefix + sha256(key.encode()).hexdigest(), ttl


def valid_page(body, compressed, key=""):
    if compressed:
        with gzip.GzipFile(fileobj=io.BytesIO(body)) as stream:
            body = stream.read(4 * MAX_BODY + 1)
    if len(body) > 4 * MAX_BODY:
        return False
    data = json.loads(body)
    obj = data[1] if isinstance(data, list) else data
    if not isinstance(obj, dict) or obj.get("error"):
        return False
    if key.startswith("bond:"):
        if key.startswith(("bond:history:", "bond:months:")):
            field = "history" if key.startswith("bond:history:") else "coupons"
            cursor = obj[field + ".cursor"]
            values = [cursor["data"][0][cursor["columns"].index(k)] for k in ("INDEX", "TOTAL", "PAGESIZE")]
            start, total, size = values
            if (not all(type(v) is int for v in values) or start < 0 or total < 0 or size <= 0 or
                    len(obj[field]["data"]) != max(0, min(size, total - start))):
                return False
            if field == "coupons" and not {"secid", "coupondate"}.issubset(obj[field]["columns"]):
                return False
        blocks = {"months": ["coupons", "coupons.cursor"], "history": ["history", "history.cursor"], "issuer": ["securities"], "quotes": ["securities", "marketdata"],
                  "payments": ["coupons", "coupons.cursor", "amortizations", "amortizations.cursor"]}[key.split(":")[1]]
        for name in blocks:
            block = obj[name]
            cols, rows = block["columns"], block["data"]
            if name == "history" and not {"SECID", "BOARDID", "TRADEDATE", "NUMTRADES"}.issubset(cols):
                return False
            if (block.get("error") or not isinstance(cols, list) or not cols or not isinstance(rows, list) or
                    (not rows and (name.endswith(".cursor") or name == "marketdata")) or
                    not all(isinstance(row, list) and len(row) == len(cols) for row in rows)):
                return False
        return True
    if "chart" in obj:
        chart = obj["chart"]
        if chart.get("error"):
            return False
        result = chart["result"][0]
        quote = result["indicators"]["quote"][0]
        return bool(result["timestamp"]) and all(isinstance(quote.get(k), list) and
            len(quote[k]) == len(result["timestamp"]) for k in ("open", "high", "low", "close", "volume"))
    candles = obj["candles"]
    if isinstance(candles, dict):
        cols = candles["columns"]
        return bool(candles["data"]) and all(k in cols for k in ("begin", "open", "high", "low", "close")) and all(
            isinstance(row, list) and len(row) == len(cols) for row in candles["data"])
    return isinstance(candles, list) and bool(candles) and all(
        isinstance(row, dict) and all(row.get(k) is not None for k in ("begin", "open", "high", "low", "close"))
        for row in candles)


class CandleCache:
    def __init__(self, path=DEFAULT_FILE, live=True):
        self.path = Path(path)
        self.live = live
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db:
            db.executescript((ROOT / "ohlcv-cache.sql").read_text())

    def connect(self):
        return sqlite3.connect(self.path, timeout=0.15, isolation_level=None)

    def get(self, key):
        now = time.time_ns() // 1000000
        try:
            with closing(self.connect()) as db:
                return db.execute("SELECT body,gzip FROM ohlcv_pages WHERE cache_key=? AND stored<=? AND expires>?",
                                  (key[0], now, now)).fetchone()
        except sqlite3.Error:
            return None

    def put(self, key, body, compressed):
        try:
            if len(body) > MAX_BODY or not valid_page(body, compressed, key[0]):
                return
            self.store(key, body, compressed)
        except (sqlite3.Error, OSError, EOFError, zlib.error, ValueError, IndexError, KeyError, TypeError, AttributeError, RecursionError):
            pass  # A cache failure must not change the response.

    def store(self, key, body, compressed):
        now = time.time_ns() // 1000000
        with closing(self.connect()) as db:
            db.execute("INSERT OR REPLACE INTO ohlcv_pages VALUES (?,?,?,?,?)",
                       (key[0], now, now + key[1], int(compressed), body))

    def clear(self):
        with closing(self.connect()) as db:
            db.execute("DELETE FROM ohlcv_pages")


def valid_archive(record):
    if not isinstance(record, dict) or set(record) not in ({"since", "bars"}, {"since", "bars", "from", "until"}):
        return False
    if type(record["since"]) is not int or not 0 <= time.time_ns() // 1000000 - record["since"] < 2592000000:
        return False
    if "from" in record and not (type(record["from"]) is type(record["until"]) is int and
                                 record["from"] < record["until"] and not record["from"] % 86400 and not record["until"] % 86400):
        return False
    bars = record["bars"]
    if not isinstance(bars, list) or not 0 < len(bars) <= 120000:
        return False
    last = -8000000000000
    fields = {"time", "open", "high", "low", "close", "volume"}
    for bar in bars:
        if (not isinstance(bar, dict) or bar.keys() != fields or type(bar["time"]) is not int
                or not last < bar["time"] < 8000000000000
                or not all(type(v) in (float, int) and math.isfinite(v) for v in bar.values())):
            return False
        last = bar["time"]
    return True
