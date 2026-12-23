import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { gzipSync } from "node:zlib";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";

process.env.QT_OFFLINE = "0";
process.env.QT_MOEX_URL = "http://iss.moex.com/iss";
process.env.QT_MOEX_INSECURE_TLS = "0";
process.env.QT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "qt-moex-"));

const P = await import("../lib/providers.js");
const M = await import("../lib/moex.js");
const { start } = await import("../server.js");
const realFetch = globalThis.fetch;
const requests = [];

const instruments = [
  { secid: "SBER", shortname: "Сбербанк", type: "common_share", boardid: "TQBR", engine: "stock", market: "shares" },
  { secid: "GAZP", shortname: "Газпром", type: "common_share", boardid: "TQBR", engine: "stock", market: "shares" },
  { secid: "SU26238RMFS4", shortname: "ОФЗ 26238", type: "bond", boardid: "TQOB", engine: "stock", market: "bonds" },
  { secid: "SiZ6", shortname: "Si Dec 2026", type: "futures", boardid: "RFUD", engine: "futures", market: "forts" },
  { secid: "IMOEX", shortname: "Индекс МосБиржи", type: "index", boardid: "SNDX", engine: "stock", market: "index" },
  { secid: "CNYRUB_TOM", shortname: "Юань", type: "currency", boardid: "CETS", engine: "currency", market: "selt" },
];

const date = (d) => new Date(Date.UTC(2026, 8, 1 + d)).toISOString().slice(0, 10);
const row = (begin, n) => ({ begin, open: 100 + n, high: 102 + n, low: 99 + n, close: 101 + n, volume: 10 });
// Sparse daily bars exercise widening the date range. Minute and hourly bars exercise resampling.
const daily = Array.from({ length: 30 }, (_, i) => row(`${date(i * 5)} 00:00:00`, i));
const minute = Array.from({ length: 30 }, (_, i) => row(`2026-12-01 10:${String(i).padStart(2, "0")}:00`, i));
const hourly = Array.from({ length: 8 }, (_, i) => row(`2026-12-01 ${10 + i}:00:00`, i));
const bars = { 24: daily, 1: minute, 60: hourly };

function standard(rows) {
  const columns = Object.keys(rows[0] || {});
  return { columns, data: rows.map((r) => columns.map((k) => r[k])) };
}
const extended = (tables) => Response.json([{}, tables]);

globalThis.fetch = async (raw, options) => {
  const u = new URL(raw);
  if (u.hostname === "127.0.0.1") return realFetch(raw, options);
  if (u.hostname === "api.binance.com") return Response.json({ symbols: [] });
  if (u.hostname === "api.nasdaq.com") return Response.json({ data: { rows: [] } });
  if (u.hostname !== "iss.moex.com") return new Response("not mocked", { status: 404 });
  requests.push(u);
  assert.equal(u.protocol, "http:");
  assert.equal(u.searchParams.get("iss.json"), "extended");
  const route = u.pathname.replace(/^\/iss\//, "").replace(/\.json$/, "");
  if (route === "index") return extended({ engines: [{ name: "stock" }] });
  if (route === "securities") {
    const q = u.searchParams.get("q").toUpperCase();
    const matches = instruments.filter((r) => `${r.secid} ${r.shortname}`.toUpperCase().includes(q));
    return Response.json({ securities: standard(matches.map((r) => ({ ...r, is_traded: 1, primary_boardid: r.boardid }))) });
  }
  if (route.startsWith("securities/")) {
    const secid = route.split("/")[1];
    const found = instruments.find((r) => r.secid === secid);
    const rows = found ? [{ ...found, is_primary: 1, is_traded: 1, has_candles: 1, currencyid: "SUR" }] : [];
    if (secid === "SBER") rows.unshift({ ...rows[0], boardid: "TQTF", is_primary: 0 });
    return extended({ boards: rows, description: [] });
  }
  if (route.endsWith("/candleborders")) {
    return extended({ borders: Object.entries(bars).map(([interval, rows]) => ({ interval: Number(interval), begin: rows[0].begin, end: rows.at(-1).begin })) });
  }
  if (route.endsWith("/candles")) {
    const interval = Number(u.searchParams.get("interval"));
    const from = u.searchParams.get("from"), till = u.searchParams.get("till");
    const start = Number(u.searchParams.get("start"));
    assert.ok(from && till && from <= till);
    const rows = bars[interval].filter((r) => r.begin.slice(0, 10) >= from && r.begin.slice(0, 10) <= till);
    const pageSize = interval === 60 && route.endsWith("/GAZP/candles") ? 500 : 3;
    const page = rows.slice(start, start + pageSize);
    // Both cursor-based and cursor-less pagination formats occur in the local Python client.
    return interval === 24
      ? extended({ candles: page, "history.cursor": [{ INDEX: start, TOTAL: rows.length, PAGESIZE: 3 }] })
      : Response.json({ candles: standard(page) });
  }
  if (route.endsWith("/securities")) {
    const market = route.split("/")[3];
    const board = /\/boards\/([^/]+)/.exec(route)?.[1];
    const matches = instruments.filter((r) => r.market === market && (!board || r.boardid === board));
    const securities = matches.map((r) => ({ SECID: r.secid, BOARDID: r.boardid, SHORTNAME: r.shortname, PREVPRICE: 100, LOTSIZE: 10, MINSTEP: 0.01, CURRENCYID: "SUR" }));
    if (board === "TQBR") securities.push({ SECID: "NEW", BOARDID: "TQBR", SHORTNAME: "New listing" });
    const marketdata = matches.map((r) => r.market === "index"
      ? { SECID: r.secid, BOARDID: r.boardid, CURRENTVALUE: 3000, LASTVALUE: 2970, LASTCHANGEPPRC: 1.01, VALTODAY: 10000 }
      : { SECID: r.secid, BOARDID: r.boardid, LAST: r.secid === "GAZP" ? null : 105, LASTTOPREVPRICE: r.secid === "GAZP" ? null : 5, VOLTODAY: 400, VALTODAY: 42000, BID: 104.9, OFFER: 105.1, ISSUECAPITALIZATION: 1230000 });
    return Response.json({ securities: standard(securities), marketdata: standard(marketdata) });
  }
  return new Response("not mocked", { status: 404 });
};

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(process.env.QT_DATA_DIR, { recursive: true, force: true });
});

test("MOEX symbols, explicit boards and Russian names resolve through ISS", async () => {
  assert.equal((await P.resolve("moex:sber")).id, "MOEX:SBER");
  assert.equal((await P.resolve("SBER")).id, "MOEX:SBER");
  assert.equal((await P.resolve("AAPL")).id, "US:AAPL");
  assert.equal((await P.resolve("MOEX:SBER@TQTF")).id, "MOEX:SBER@TQTF");
  assert.equal((await P.search("Сбербанк"))[0].symbol, "MOEX:SBER");
  assert.equal((await P.search("MOEX:SBER@TQTF"))[0].symbol, "MOEX:SBER@TQTF");
  await assert.rejects(() => P.resolve("MOEX:SBER@???"), /MOEX ticker/);
});

test("MOEX daily candles paginate, widen the range for sparse history and keep the latest limit", async () => {
  const r = await P.getCandles("MOEX:SBER", "1D", 12);
  assert.equal(r.provider, "MOEX ISS");
  assert.equal(r.candles.length, 12);
  assert.equal(r.candles[0].close, daily.at(-12).close);
  assert.equal(r.candles.at(-1).time, Date.parse(`${daily.at(-1).begin.slice(0, 10)}T00:00:00Z`) / 1000);
  const calls = requests.filter((u) => u.pathname.endsWith("TQBR/securities/SBER/candles.json"));
  assert.ok(calls.some((u) => Number(u.searchParams.get("start")) > 0));
  assert.ok(new Set(calls.map((u) => u.searchParams.get("from"))).size > 1);
});

test("MOEX intraday times are UTC, resampling uses Moscow time and missing bars stay missing", async () => {
  assert.equal(M.candleTime("2012-01-10 10:00:00", "1m"), Date.UTC(2012, 0, 10, 6) / 1000);
  const r = await P.getCandles("MOEX:SBER", "5m", 30);
  assert.equal(r.candles.length, 6);
  assert.deepEqual(r.candles[0], { time: Date.UTC(2026, 11, 1, 7) / 1000, open: 100, high: 106, low: 99, close: 105, volume: 50 });
  const twoHour = await P.getCandles("MOEX:SBER", "2h", 10);
  assert.equal(twoHour.candles.length, 4);
  assert.equal(twoHour.candles[0].time, Date.UTC(2026, 11, 1, 7) / 1000);
  await assert.rejects(() => P.getCandles("MOEX:SBER", "1s", 10), (e) => e.status === 422);
});

test("MOEX requests a bounded hourly history and refreshes the latest date on reopen", async () => {
  const history = Array.from({ length: 650 * 15 }, (_, i) =>
    row(`${date(Math.floor(i / 15))} ${String(8 + i % 15).padStart(2, "0")}:00:00`, i));
  const calls = () => requests.filter((u) => u.pathname.endsWith("/GAZP/candles.json"));
  bars[60] = history;
  try {
    const cold = [], warm = [];
    const first = await M.candles("GAZP", "1h", 3000, (event) => cold.push(event));
    assert.deepEqual(cold.filter((s) => s.stage === "history").slice(1, 4).map((s) => s.received), [500, 1000, 1500]);
    assert.equal(cold.at(-1).fromCache, 0);
    assert.deepEqual(first.map((b) => b.close), history.slice(-3000).map((b) => b.close));
    const count = calls().length;
    assert.ok(count <= 10, `downloaded ${count} pages`);
    history.at(-1).close += 0.5;
    const second = await M.candles("GAZP", "1h", 3000, (event) => warm.push(event));
    assert.equal(warm.at(-1).received, 15);
    assert.equal(warm.at(-1).fromCache, cold.at(-1).received - 15);
    assert.deepEqual(second.slice(0, -1), first.slice(0, -1));
    assert.equal(second.at(-1).close, history.at(-1).close);
    const refreshed = calls().slice(count);
    assert.ok(refreshed.length > 0);
    assert.ok(refreshed.every((u) => u.searchParams.get("from") === date(649)));
  } finally {
    bars[60] = hourly;
  }
});

test("two charts share MOEX pages and receive counts in the native interval", async () => {
  const left = [], right = [];
  const symbol = "MOEX:SBER";
  const load = (events) => P.getCandles(symbol, "5m", 13, (update) => events.push(update));
  const before = requests.length;
  const [a, b] = await Promise.all([load(left), load(right)]);
  assert.deepEqual(a, b);
  assert.equal(a.candles.length, 6);
  for (const events of [left, right]) {
    assert.equal(events.at(-1).base, "1m");
    assert.equal(events.at(-1).received, 30);
    assert.ok(events.some((e) => e.stage === "history" && e.received === 15));
  }
  assert.equal(requests.slice(before).filter((u) => u.pathname.endsWith("/candles.json")).length, 11);
});

test("MOEX stream reports partial counts before completion and propagates errors", async () => {
  const { server, port } = await start(39700 + Math.floor(Math.random() * 200));
  const base = `http://127.0.0.1:${port}/api/candles?symbol=MOEX:SBER&limit=17&tf=`;
  const headers = { Accept: "application/x-ndjson" };
  const original = globalThis.fetch;
  let release, retried = false;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (raw, options) => {
    const u = new URL(raw);
    if (u.pathname.endsWith("/candles.json") && u.searchParams.get("start") === "3") {
      if (!retried) {
        retried = true;
        throw new DOMException("timeout", "TimeoutError");
      }
      await gate;
    }
    return original(raw, options);
  };
  try {
    const response = await fetch(base + "1h", { headers, signal: AbortSignal.timeout(5000) });
    assert.match(response.headers.get("content-type"), /application\/x-ndjson/);
    let text = "";
    for await (const chunk of response.body) {
      text += Buffer.from(chunk).toString();
      if (text.includes('"stage":"retry"')) release();
    }
    const records = text.trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(records.find((r) => r.progress?.stage === "retry").progress.received, 3);
    assert.equal(records.at(-1).result.candles.length, 8);
    const bad = await fetch(base + "1s", { headers });
    const failure = JSON.parse((await bad.text()).trim().split("\n").at(-1));
    assert.match(failure.error, /no 1s candles/);
  } finally {
    release();
    globalThis.fetch = original;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("MOEX retries a transient timeout once with a fresh signal", async () => {
  const original = globalThis.fetch;
  const signals = [];
  globalThis.fetch = async (url, opts) => {
    signals.push(opts.signal);
    if (signals.length === 1) throw new DOMException("timeout", "TimeoutError");
    return original(url, opts);
  };
  try {
    assert.equal((await M.probe())[0].name, "stock");
    assert.equal(signals.length, 2);
    assert.notEqual(signals[0], signals[1]);
  } finally {
    globalThis.fetch = original;
  }
});

test("MOEX backs off for only five seconds after two connection resets", async () => {
  const original = globalThis.fetch;
  const now = Date.now;
  const start = now();
  let attempts = 0;
  try {
    Date.now = () => start;
    globalThis.fetch = async (url, opts) => {
      if (++attempts <= 2) throw Object.assign(new Error("reset"), { code: "ECONNRESET" });
      return original(url, opts);
    };
    await assert.rejects(() => M.probe(), /ECONNRESET/);
    await assert.rejects(() => M.probe(), /retry in 5s/);
    assert.equal(attempts, 2);
    Date.now = () => start + 5000;
    assert.equal((await M.probe())[0].name, "stock");
    assert.equal(attempts, 3);
  } finally {
    Date.now = now;
    globalThis.fetch = original;
  }
});

test("MOEX boards and engines select the right routes for bonds, indices and futures", async () => {
  for (const [symbol, suffix] of [
    ["MOEX:SBER@TQTF", "stock/markets/shares/boards/TQTF/securities/SBER/candles.json"],
    ["MOEX:SU26238RMFS4", "stock/markets/bonds/boards/TQOB/securities/SU26238RMFS4/candles.json"],
    ["MOEX:IMOEX", "stock/markets/index/boards/SNDX/securities/IMOEX/candles.json"],
    ["MOEX:SIZ6", "futures/markets/forts/boards/RFUD/securities/SiZ6/candles.json"],
    ["MOEX:CNYRUB_TOM", "currency/markets/selt/boards/CETS/securities/CNYRUB_TOM/candles.json"],
  ]) {
    const r = await P.getCandles(symbol, "1D", 10);
    assert.equal(r.candles.length, 10);
    assert.ok(requests.some((u) => u.pathname.endsWith(suffix)), symbol);
  }
  await assert.rejects(() => P.getCandles("MOEX:SBER@BADBOARD", "1D", 10), (e) => e.status === 404);
});

test("MOEX watchlist quotes and screener share the board snapshot and expose instrument units", async () => {
  const quotes = await P.getQuotes(["MOEX:SBER", "MOEX:GAZP"]);
  assert.equal(quotes["MOEX:SBER"].price, 105);
  assert.equal(quotes["MOEX:SBER"].changePct, 5);
  assert.equal(quotes["MOEX:SBER"].lotSize, 10);
  assert.equal(quotes["MOEX:SBER"].minStep, 0.01);
  assert.equal(quotes["MOEX:GAZP"].price, 100);
  assert.equal(quotes["MOEX:GAZP"].changePct, 0);
  const screener = await P.moexScreener("moex");
  assert.deepEqual(screener.map((r) => r.symbol), ["MOEX:SBER", "MOEX:GAZP"]);
  assert.equal(screener[0].turnover, 42000);
  assert.equal(requests.filter((u) => u.pathname.endsWith("boards/TQBR/securities.json")).length, 1);
  assert.equal((await P.moexScreener("moex-bonds"))[0].symbol, "MOEX:SU26238RMFS4@TQOB");
  assert.equal((await P.moexScreener("moex-indices"))[0].price, 3000);
  assert.equal((await P.getQuotes(["MOEX:IMOEX"]))["MOEX:IMOEX"].changePct, 1.01);
  assert.equal((await P.getSpread("MOEX:SBER")).bid, 104.9);
});

test("MOEX routes work through the actual HTTP API including the strategy tester", async () => {
  const { server, port } = await start(39700 + Math.floor(Math.random() * 200));
  const base = `http://127.0.0.1:${port}`;
  try {
    const stocks = await (await fetch(`${base}/api/symbols?group=moex`)).json();
    assert.deepEqual(stocks, [
      { symbol: "MOEX:GAZP", name: "Газпром" },
      { symbol: "MOEX:NEW", name: "New listing" }, // Selectable even before the first price.
      { symbol: "MOEX:SBER", name: "Сбербанк" },
    ]);
    const bonds = await (await fetch(`${base}/api/symbols?group=moex-bonds`)).json();
    assert.equal(bonds[0].symbol, "MOEX:SU26238RMFS4@TQOB");
    const res = await fetch(`${base}/api/screener?universe=moex`);
    assert.equal(res.status, 200);
    assert.equal((await res.json())[0].symbol, "MOEX:SBER");
    const c = await (await fetch(`${base}/api/candles?symbol=MOEX:SBER&tf=1D&limit=12`)).json();
    assert.equal(c.candles.length, 12);
    const b = await fetch(`${base}/api/backtest`, {
      method: "POST", headers: { "x-qt": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: "MOEX:SBER", tf: "1D", limit: 12, strategy: { entryLong: [{ left: "close", op: ">", right: 0 }], exitLong: [{ left: "close", op: "<", right: 0 }] } }),
    });
    assert.equal(b.status, 200);
    const result = await b.json();
    assert.equal(result.symbol, "MOEX:SBER");
    assert.equal(result.stats.totalTrades, 1);
    const scan = await fetch(`${base}/api/scan`, {
      method: "POST", headers: { "x-qt": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: ["MOEX:SBER"], tf: "1D", rules: [{ left: "close", op: ">", right: 0 }] }),
    });
    assert.equal((await scan.json())[0].pass, true);
    assert.equal((await (await fetch(`${base}/api/health`)).json()).providers.moex.ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("MOEX's opt-in HTTPS mode disables certificate checks for its own requests", async () => {
  const originalGet = https.get;
  const originalUrl = process.env.QT_MOEX_URL;
  const originalTls = process.env.QT_MOEX_INSECURE_TLS;
  let calls = 0;
  https.get = (url, opts, callback) => {
    calls++;
    assert.equal(new URL(url).origin, "https://iss.moex.com");
    assert.equal(opts.rejectUnauthorized, false);
    const stream = Readable.from([Buffer.from(JSON.stringify([{}, { engines: [{ name: "stock" }] }]))]);
    stream.statusCode = 200;
    queueMicrotask(() => callback(stream));
    return new EventEmitter();
  };
  try {
    delete process.env.QT_MOEX_URL;
    process.env.QT_MOEX_INSECURE_TLS = "1";
    const insecure = await import("../lib/moex.js?insecure-test");
    assert.equal((await insecure.probe())[0].name, "stock");
    // The usual public-data transport is still used for other hosts.
    await P.getJson("https://api.binance.com/api/v3/ping");
    assert.equal(calls, 1);
  } finally {
    https.get = originalGet;
    process.env.QT_MOEX_URL = originalUrl;
    process.env.QT_MOEX_INSECURE_TLS = originalTls;
  }
});

test("MOEX's default HTTPS mode falls back only on a certificate error", async () => {
  const originalGet = https.get;
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.QT_MOEX_URL;
  const originalTls = process.env.QT_MOEX_INSECURE_TLS;
  let verifiedCalls = 0, fallbackCalls = 0;
  globalThis.fetch = async (url, opts) => {
    if (new URL(url).origin !== "https://iss.moex.com") return originalFetch(url, opts);
    verifiedCalls++;
    throw new TypeError("fetch failed", { cause: { code: "SELF_SIGNED_CERT_IN_CHAIN" } });
  };
  https.get = (url, opts, callback) => {
    fallbackCalls++;
    assert.equal(opts.rejectUnauthorized, false);
    assert.equal(opts.headers["Accept-Encoding"], "gzip");
    const stream = Readable.from([gzipSync(JSON.stringify([{}, { engines: [{ name: "stock" }] }]))]);
    stream.headers = { "content-encoding": "gzip" };
    stream.statusCode = 200;
    queueMicrotask(() => callback(stream));
    return new EventEmitter();
  };
  try {
    delete process.env.QT_MOEX_URL;
    delete process.env.QT_MOEX_INSECURE_TLS;
    const automatic = await import("../lib/moex.js?automatic-test");
    assert.equal((await automatic.probe())[0].name, "stock");
    assert.equal((await automatic.probe())[0].name, "stock");
    assert.equal(verifiedCalls, 1);
    assert.equal(fallbackCalls, 2);
    assert.match(automatic.tlsNote(), /certificate verification was bypassed/);
  } finally {
    https.get = originalGet;
    globalThis.fetch = originalFetch;
    process.env.QT_MOEX_URL = originalUrl;
    process.env.QT_MOEX_INSECURE_TLS = originalTls;
  }
});
