import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  marketURL,
  marketFetch,
  validateProxy,
  sources,
  previewSources,
  passportAccess,
  checkPassport,
} from "../public/browser/sources.js";
import { permitted } from "../scripts/preview.js";
import { api } from "../public/js/api.js";
import { parseBars } from "../public/browser/imports.js";

test("static application uses local files under the repository path", () => {
  const root = new URL("../public/", import.meta.url);
  const html = fs.readFileSync(new URL("index.html", root), "utf8");
  assert.doesNotMatch(html, /(src|href)="\//);
  const worker = fs.readFileSync(new URL("sw.js", root), "utf8");
  // EasyPrivacy blocks this filename on any host, including GitHub Pages.
  assert.doesNotMatch(worker, /\/quant\.js/i);
  for (const dir of [
    "browser",
    "lib",
    "js",
    "js/components",
    "js/panels",
    "css",
    "fonts",
    "icons",
    "vendor",
  ]) {
    for (const name of fs.readdirSync(new URL(dir + "/", root))) {
      if (!/\.(js|css|svg|woff2)$/.test(name)) continue;
      const asset = dir + "/" + name;
      assert.ok(worker.includes('"' + asset + '"'), asset);
      if (name.endsWith(".js") && dir !== "vendor") {
        const source = fs.readFileSync(new URL(asset, root), "utf8");
        assert.doesNotMatch(source, /from ["']node:|process\.env|fetch\(["'`]\/api\//, asset);
      }
    }
  }
});

test("proxy is opt-in, per-source and receives a single encoded URL", () => {
  const target = "https://iss.moex.com/iss/securities.json?q=%D0%90&start=0";
  const proxy = { selected: ["moex"], address: "https://proxy.example/route?to={url}" };
  assert.equal(marketURL(target), target);
  const forwarded = new URL(marketURL(target, proxy));
  assert.equal(forwarded.searchParams.get("to"), target);
  assert.equal(forwarded.searchParams.size, 1);
  assert.equal(
    new URL(marketURL(target, { ...proxy, address: "https://proxy.example/route" })).searchParams.get(
      "url",
    ),
    target,
  );
  for (const other of [
    "https://iss.moex.com.example.org/test",
    "https://api.kraken.com/",
    "https://api.telegram.org/",
    "wss://iss.moex.com/",
  ])
    assert.equal(marketURL(other, proxy), other);
  for (const invalid of [
    "http://proxy.example",
    "https://name:pw@relay.example",
    "javascript:bad",
    "https://proxy.example/?a={url}&b={url}",
  ])
    assert.throws(() => validateProxy(invalid));
});

test("temporary read-only proxy restricts the host and path", () => {
  assert.equal(permitted(new URL("https://iss.moex.com/iss/securities/SBER.json?iss.meta=off")), true);
  for (const url of [
    "https://localhost/",
    "https://iss.moex.com.example.org/iss/index.json",
    "https://iss.moex.com:444/iss/index.json",
    "http://iss.moex.com/iss/index.json",
    "https://iss.moex.com/iss/unknown.json",
    "https://example.org@iss.moex.com/iss/index.json",
  ])
    assert.equal(permitted(new URL(url)), false);
});

test("Passport includes browser credentials only on direct HTTPS requests to ISS", async () => {
  const original = globalThis.fetch;
  const config = {
    moexPassport: true,
    address: "https://proxy.example/route",
    selected: ["moex", "yahoo"],
  };
  const target = "https://iss.moex.com/iss/securities/SBER.json";
  globalThis.fetch = async (url, options) => ({ url, ...options });
  try {
    const direct = await marketFetch(target, { credentials: "omit" }, config);
    assert.equal(direct.url, target);
    assert.equal(direct.credentials, "include");
    assert.equal(direct.cache, "no-store");
    assert.equal(direct.redirect, "error");
    assert.equal(direct.referrerPolicy, "no-referrer");
    const anonymous = await marketFetch(target, {}, { ...config, moexPassport: false });
    assert.equal(new URL(anonymous.url).hostname, "proxy.example");
    assert.equal(anonymous.credentials, "omit");
    for (const other of [
      "https://iss.moex.com.example.org/iss/securities.json",
      "https://iss.moex.com:444/iss/securities.json",
      "http://iss.moex.com/iss/securities.json",
      "https://iss.moex.com/other",
      "https://query1.finance.yahoo.com/v8/finance/chart/AAPL",
      "https://api.kraken.com/0/public/Ticker",
    ]) {
      assert.equal((await marketFetch(other, { credentials: "include" }, config)).credentials, "omit");
    }
    // The destination of a proxy must never make another source eligible for Passport.
    const other = await marketFetch(
      "https://query1.finance.yahoo.com/v8/finance/chart/AAPL",
      {},
      {
        ...config,
        address: "https://iss.moex.com/iss/other",
      },
    );
    assert.equal(other.credentials, "omit");
  } finally {
    globalThis.fetch = original;
  }
});

test("only an explicit Passport marker on a successful ISS response confirms access", async () => {
  const result = (status, marker) =>
    passportAccess(
      new Response(null, {
        status,
        headers: marker ? { "X-MicexPassport-Marker": marker } : {},
      }),
    );
  assert.equal(result(200, "granted"), "granted");
  assert.equal(result(200, "denied"), "delayed");
  assert.equal(result(200), "unknown");
  assert.equal(result(200, "other"), "unknown");
  assert.equal(result(403, "denied"), "forbidden");
  assert.equal(result(401), "forbidden");
  assert.equal(result(502, "granted"), "unavailable");
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      Response.json({}, { headers: { "X-MicexPassport-Marker": "granted" } });
    assert.equal(await checkPassport(), "unknown");
    globalThis.fetch = async () => {
      throw new TypeError("blocked");
    };
    assert.equal(await checkPassport(), "unavailable");
  } finally {
    globalThis.fetch = original;
  }
});

test("in-browser MOEX pagination, progress and resampling need no server routes", async () => {
  const original = globalThis.fetch;
  const progress = [];
  const data = Array.from({ length: 20 }, (_, i) => ({
    begin: "2026-10-12 10:" + String(i).padStart(2, "0") + ":00",
    open: 20 + i,
    close: 21 + i,
    high: 22 + i,
    low: 20 + i,
    volume: 2,
  }));
  globalThis.fetch = async (raw, options) => {
    const u = new URL(raw);
    assert.equal(u.origin, "https://iss.moex.com");
    assert.equal(options.credentials, "omit");
    assert.ok(!options.headers["x-qt"]);
    const offset = Number(u.searchParams.get("start"));
    const block = u.pathname.endsWith("/SBER.json")
      ? {
          boards: [
            { secid: "SBER", engine: "stock", market: "shares", boardid: "TQBR", has_candles: 1 },
          ],
        }
      : u.pathname.endsWith("candleborders.json")
        ? { borders: [{ interval: 1, begin: data[0].begin, end: data.at(-1).begin }] }
        : { candles: data.slice(offset, offset + 5) };
    return Response.json([{}, block]);
  };
  try {
    const c = await api.candles("MOEX:SBER", "5m", 10, { onProgress: (p) => progress.push(p) });
    assert.equal(c.candles.length, 4);
    assert.equal(c.candles[0].volume, 10);
    assert.equal(progress.at(-1).received, 20);
    assert.ok(progress.some((p) => p.received === 5));
  } finally {
    globalThis.fetch = original;
  }
});

test("CSV parsing works without a filesystem", () => {
  const csv = Array.from({ length: 12 }, (_, i) =>
    [1704067200 + i * 60, 10, 12, 8, 11, 100].join(","),
  ).join("\n");
  assert.equal(parseBars("time,open,high,low,close,volume\n" + csv).baseSeconds, 60);
});

test("MOEX search ranks exact tickers and company names above fixings", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json([
      {},
      {
        securities: [
          { secid: "FIXSBER", shortname: "Фиксинг МосБиржи SBER", is_traded: 1 },
          {
            secid: "SBERP",
            shortname: "Сбербанк-п",
            is_traded: 1,
            group: "stock_shares",
            type: "preferred_share",
          },
          {
            secid: "SBER",
            shortname: "Сбербанк",
            is_traded: 1,
            group: "stock_shares",
            type: "common_share",
          },
        ],
      },
    ]);
  try {
    assert.equal((await api.search("Сбербанк"))[0].symbol, "MOEX:SBER");
    assert.equal((await api.search("Сбер"))[0].symbol, "MOEX:SBER");
    assert.equal((await api.search("MOEX:FIXSBER"))[0].symbol, "MOEX:FIXSBER");
    assert.equal((await api.search("MOEX:SBERP@TQBR"))[0].symbol, "MOEX:SBERP@TQBR");
  } finally {
    globalThis.fetch = original;
  }
});

test("local proxy checkboxes match the limited server routes", () => {
  const paths = {
    moex: "/iss/securities.json",
    yahoo: "/v8/finance/chart/AAPL",
    nasdaq: "/api/quote/AAPL/historical",
    calendar: "/ff_calendar_thisweek.json",
    cointelegraph: "/rss",
  };
  assert.deepEqual(new Set(Object.keys(paths)), previewSources);
  for (const [id, , hosts] of sources)
    for (const host of hosts)
      assert.equal(
        permitted(new URL("https://" + host + (paths[id] || "/iss/securities.json"))),
        previewSources.has(id),
      );
});

test("inaccessible news and calendars show errors instead of empty feeds", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 502 });
  try {
    await assert.rejects(api.info.news("US:AAPL"), /proxy settings/);
    await assert.rejects(api.info.dividends(1), /proxy settings/);
    await assert.rejects(api.info.earnings(1), /proxy settings/);
  } finally {
    globalThis.fetch = original;
  }
});

test("crypto news requests only Cointelegraph and recovers after a failed request", async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    if (requests.length === 1) return new Response(null, { status: 502 });
    return new Response("<rss><channel><item><title>Bitcoin update</title></item></channel></rss>");
  };
  try {
    await assert.rejects(api.info.news("BINANCE:BTCUSDT"), /proxy settings/);
    const { items } = await api.info.news("BINANCE:BTCUSDT");
    assert.deepEqual(requests, ["https://cointelegraph.com/rss", "https://cointelegraph.com/rss"]);
    assert.equal(items.length, 1);
    assert.equal(items[0].source, "Cointelegraph");
  } finally {
    globalThis.fetch = original;
  }
});
