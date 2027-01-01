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
import { permitted, preview } from "../scripts/preview.js";
import { gguf, ggufFiles, ggufQuantization, savedGGUF, wAsset, wModule, wVersion } from "../public/gemma/models.js";
import { runWllama } from "../public/gemma/wllama.js";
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
      if (!/\.(js|css|svg|png|woff2)$/.test(name)) continue;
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
    moexrss: "/export/news.aspx?cat=100",
    finam: "/analysis/conews/rsspoint/",
    finmarket: "/rss/mainnews.asp",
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

test("MOEX news routes are restricted to ISS and the selected RSS feeds", () => {
  for (const id of [100, 101, 102, 104, 122, 300])
    assert.ok(permitted(new URL("https://www.moex.com/export/news.aspx?cat=" + id)));
  assert.ok(permitted(new URL("https://iss.moex.com/iss/sitenews.json?iss.meta=off")));
  for (const url of ["https://www.moex.com/export/news.aspx?cat=99",
    "https://www.moex.com/export/news.aspx?cat=100&url=x", "https://www.moex.com/n1",
    "https://www.finam.ru/analysis/", "https://www.finmarket.ru/rss/mainnews.asp?other=1"])
    assert.equal(permitted(new URL(url)), false);
});

test("MOEX combines ISS and Windows-1251 RSS, with partial failures, caching and market-wide refresh", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const seen = [];
  globalThis.fetch = async (url, opts) => {
    seen.push(url);
    assert.equal(opts.credentials, "omit");
    if (url.includes("sitenews")) return Response.json({sitenews: {
      columns: ["title", "published_at", "id"], data: [["Новость", "2026-03-20 12:00:00", 123]],
    }}, {headers: {"X-Preview-TLS": "unverified"}});
    if (url.includes("finmarket")) return new Response(Buffer.concat([
      Buffer.from('<?xml version="1.0" encoding="windows-1251"?><rss><channel><item><title>'),
      Buffer.from([0xd1, 0xe1, 0xe5, 0xf0]),
      Buffer.from('</title><link>https://www.finmarket.ru/main/article/11</link>' +
        '<pubDate>Fri, 20 Mar 2026 12:01:00 +0300</pubDate></item></channel></rss>'),
    ]));
    if (url.includes("cat=102")) return new Response("<rss><channel></channel></rss>");
    return new Response("denied", {status: 403});
  };
  const first = await api.info.news("MOEX:SBER@TQBR");
  assert.deepEqual(first.items.map(n => n.title), ["Сбер", "Новость"]);
  assert.equal(first.items[1].time, Date.UTC(2026, 2, 20, 9));
  assert.equal(first.items[1].url, "https://www.moex.com/n123");
  assert.deepEqual(first.unverified, ["iss"]);
  assert.deepEqual(first.failed, ["finam"]);
  assert.equal(seen.length, 3);
  await api.info.news("MOEX:GAZP", {feed: "iss"});
  assert.equal(seen.length, 3);
  await api.info.news("MOEX:GAZP", {feed: "iss", refresh: true});
  assert.equal(seen.length, 4);
  await api.info.news("MOEX:SBER", {feed: "iss"});
  assert.equal(seen.length, 4);
  const empty = await api.info.news("MOEX:SBER", {feed:"102"});
  assert.deepEqual(empty.failed, []);
  assert.deepEqual(empty.items, []);
});

test("MOEX falls back to public RSS, strips markup, ignores unsafe links and stops after 50 items", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    if (!url.endsWith("?cat=100")) return new Response("blocked", {status: 403});
    const items = Array.from({length: 55}, (_, i) =>
      "<item><title><![CDATA[<b>MOEX</b>]]></title><link>" +
      (i === 0 ? "https://other.invalid/n10" : "/n" + i) + "</link></item>");
    return new Response("<rss><channel>" + items.join("") + "</channel></rss>");
  };
  const r = await api.info.news("MOEX:SBER", { refresh: true });
  assert.equal(r.items.length, 49);
  assert.equal(r.items[0].title, "MOEX");
  assert.equal(r.items[0].url, "https://www.moex.com/n1");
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

test("model lab and workers use isolation, terminal pages opt in with webgpu=1", async (t) => {
  const { server, url } = await preview({ mount: "/quant-terminal-browser/" });
  t.after(() => server.close());
  for (const path of ["gemma.html", "gemma/worker.js", "js/ai/minicpm-worker.js",
    "js/ai/artifact-frame.html", "js/ai/sandbox-frame.html", "js/ai/python-frame.html", "js/strategy-frame.html",
    "index.html", "?webgpu=1", "index.html?webgpu=1", "index.html?webgpu=0"]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200);
    const isolated = path !== "index.html" && path !== "index.html?webgpu=0";
    assert.equal(response.headers.get("cross-origin-opener-policy"), isolated ? "same-origin" : null);
    assert.equal(response.headers.get("cross-origin-embedder-policy"), isolated ? "require-corp" : null);
    assert.equal(response.headers.get("cross-origin-resource-policy"), path.endsWith("-frame.html") ? "cross-origin" : null);
    await response.text();
  }
});

test("wllama matches complete, versioned GGUF weights and keeps vision optional", async () => {
  assert.equal(ggufFiles("E4B", true).length, 2);
  assert.equal(ggufFiles("LFM2", true).length, 1);
  const [file] = ggufFiles("E2B", false);
  const cache = {
    getNameFromURL: (url) => url,
    getMetadata: () => ({ originalURL: file.url, originalSize: file.size }),
    getSize: () => file.size,
  };
  assert(await savedGGUF(cache, file));
  assert.equal(await savedGGUF(cache, ggufFiles("E4B")[0]), false);
  cache.getSize = () => file.size - 1;
  assert.equal(await savedGGUF(cache, file), false);
});

test("local GGUF comparisons distinguish quantizations without storing file names", () => {
  assert.equal(ggufQuantization("LFM2.5-8B-A1B-UD-Q4_K_S.gguf"), "UD-Q4_K_S");
  assert.equal(ggufQuantization("LFM2.5-8B-A1B-Q4_K_M.gguf"), "Q4_K_M");
  assert.equal(ggufQuantization("MiniCPM5-15B-A2.5B-MIX-Q4_K_M.gguf"), "MIX-Q4_K_M");
  assert.equal(ggufQuantization("custom.gguf"), null);
});

test("LFM2.5 has separate text weights, fixed thinking and its own sampling settings", async () => {
  const files = ggufFiles("LFM2.5", true);
  assert.equal(files.length, 1);
  assert.equal(files[0].size, 5155564768);
  assert.match(
    files[0].url,
    /LiquidAI\/LFM2\.5-8B-A1B-GGUF\/resolve\/[a-f0-9]{40}\/LFM2\.5-8B-A1B-Q4_K_M\.gguf$/,
  );
  assert.notEqual(files[0].url, ggufFiles("LFM2")[0].url);
  assert.equal(gguf["LFM2.5"].fixedThinking, true);
  assert.equal(gguf["LFM2.5"].defaultOutput, 2048);
  assert.equal(gguf.LFM2.fixedThinking, false);
  const options = [];
  const runtime = {
    async createChatCompletion(params) {
      options.push(params);
      return { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] };
    },
  };
  for (const model of ["LFM2.5", "LFM2", "E2B"]) {
    await runWllama(
      runtime,
      { model, text: "TEST", thinking: false, output: 256 },
      new AbortController().signal,
      () => {},
      "test",
      {},
    );
  }
  assert.equal(options[0].temperature, 0.2);
  assert.equal(options[0].top_k, 80);
  assert.equal(options[0].repeat_penalty, 1.05);
  assert.equal(options[0].chat_template_kwargs, undefined);
  assert.equal(options[1].temperature, undefined);
  assert.deepEqual(options[2].chat_template_kwargs, { enable_thinking: false });
});

test("wllama assembles tool calls and emits just the final text and timings", async () => {
  const events = [];
  const runtime = {
    async *createChatCompletion({ messages }) {
      if (messages.length === 2) {
        for (const args of ['{"symbol":', '"TEST"}']) {
          const name = args[0] === "{" ? "quote" : "";
          const call = { index: 0, function: { name, arguments: args } };
          yield { choices: [{ delta: { tool_calls: [call] } }] };
        }
      } else {
        assert.equal(messages.at(-1).role, "tool");
        assert.deepEqual(JSON.parse(messages.at(-1).content), { price: 206 });
        yield { choices: [{ delta: { content: "206" }, finish_reason: "stop" }] };
        yield { usage: { prompt_tokens: 40, completion_tokens: 5 }, timings: { predicted_per_second: 32 } };
      }
    },
  };
  await runWllama(
    runtime,
    { text: "TEST", stream: true, output: 256, tools: true },
    new AbortController().signal,
    (type, data) => events.push({ type, ...data }),
    "test",
    { name: "quote", execute: ({ symbol }) => ({ price: symbol === "TEST" ? 206 : 0 }) },
  );
  assert.equal(events[0].part, "206");
  assert.equal(events[1].stats.output, 5);
  assert.equal(events[1].stats.speed, 32);
});

test("WebGPU worker and the paired wllama build load under a GitHub Pages subpath", async (t) => {
  const { server, url } = await preview({ mount: "/quant-terminal-browser/" });
  t.after(() => server.close());
  const { Wllama, CacheManager } = await wModule();
  assert.equal(typeof Wllama.prototype.createChatCompletion, "function");
  assert.equal(typeof CacheManager, "function");
  const sw = await (await fetch(url + "sw.js")).text();
  assert.ok(sw.includes("?v=" + wVersion));
  const asset = file => "vendor/wllama/" + file + "?v=" + wVersion;
  for (const file of ["index.js", "wllama.wasm"]) assert.ok(wAsset(file).endsWith(asset(file)));
  for (const path of ["js/ai/minicpm-worker.js", asset("index.js")]) {
    const script = await fetch(url + path);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type"), /javascript/);
    await script.text();
  }
  const wasm = await fetch(url + asset("wllama.wasm"));
  assert.equal(wasm.headers.get("content-type"), "application/wasm");
  assert.deepEqual([...new Uint8Array(await wasm.arrayBuffer(), 0, 4)], [0, 97, 115, 109]);
});

test("SQLite proxy archives only validated public candles, across restarts", async t => {
  const { openCandleCache, pageKey } = await import("../scripts/ohlcv-cache.js");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const folder = fs.mkdtempSync(join(tmpdir(), "qt-candles-"));
  const file = join(folder, "test.sqlite3");
  const iss = "https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities/SBER/candles.json";
  const page = pageKey(new URL(iss + "?till=2020-05-01&interval=1&start=0"));
  assert.equal(page.ttl, 7 * 86400000);
  assert.deepEqual(page, pageKey(new URL(iss + "?interval=1&start=0&till=2020-05-01")));
  assert.notEqual(page.key, pageKey(new URL(iss + "?interval=1&start=500&till=2020-05-01")).key);
  assert.equal(pageKey(new URL(iss + "?interval=1")).ttl, 5000);
  const yahoo = new URL("https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=3mo");
  assert.equal(pageKey(yahoo).ttl, 5000);
  assert.equal(pageKey(yahoo, false), undefined);
  assert.equal(pageKey(new URL(iss + "?interval=1"), false), undefined);
  assert.equal(pageKey(new URL(iss + "?interval=1&token=secret")), undefined);
  assert.equal(pageKey(new URL("https://iss.moex.com/iss/sitenews.json")), undefined);
  const headers = { "X-QT": "1", "Content-Type": "application/json" };
  const path = "__ohlcv?key=" + "a".repeat(64);
  const record = { since: Date.now(), bars: [{time: 1, open: 100, close: 99, low: 98, high: 101, volume: 0}] };
  let local;
  const close = async () => {
    local.server.closeAllConnections();
    await new Promise(resolve => local.server.close(resolve));
  };
  t.after(async () => {
    if (local?.server.listening) await close();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  local = await preview({ proxy: true, cacheFile: null });
  assert.doesNotMatch(await (await fetch(local.url)).text(), /qt-ohlcv-cache/);
  assert.equal((await fetch(local.url + path, {headers})).status, 404);
  await close();
  if (!process.getBuiltinModule?.("node:sqlite")) return;
  const db = await openCandleCache(file);
  assert.ok(db);
  const endpoint = "https://iss.moex.com/iss/";
  const historyURL = endpoint+"history/engines/stock/markets/bonds/securities.json?date=2020-12-01";
  const historyKey = pageKey(new URL(historyURL));
  assert.ok(permitted(new URL(historyURL)));
  assert.equal(historyKey.ttl,7*86400000);
  assert.equal(pageKey(new URL(historyURL+"&token=x")),undefined);
  assert.notEqual(pageKey(new URL(historyURL+"&start=100")).key,historyKey.key);
  const recent = {history:{columns:["SECID","BOARDID","TRADEDATE","NUMTRADES"],data:[]},
    "history.cursor":{columns:["INDEX","TOTAL","PAGESIZE"],data:[[0,1,100]]}};
  db.putPage(historyKey,Buffer.from(JSON.stringify(recent)),false);
  assert.equal(db.get(historyKey.key),undefined);
  recent.history.data.push(["A","TQOB","2020-12-01",5]);
  db.putPage(historyKey,Buffer.from(JSON.stringify(recent)),false);
  assert.ok(db.get(historyKey.key));
  const issuer = pageKey(new URL(endpoint+"securities.json?market=bonds&start=0"));
  assert.equal(issuer.ttl,86400000);
  assert.notEqual(issuer.key,pageKey(new URL(endpoint+"securities.json?market=bonds&start=100")).key);
  assert.equal(pageKey(new URL(endpoint+"securities.json?market=bonds&token=x")),undefined);
  const quotes = new URL(endpoint+"engines/stock/markets/bonds/securities.json");
  assert.equal(pageKey(quotes).ttl,5000);
  assert.equal(pageKey(quotes,false),undefined);
  assert.equal(pageKey(new URL(endpoint+"statistics/engines/stock/markets/bonds/bondization/TEST.json")).ttl,86400000);
  db.putPage(issuer,Buffer.from('{"securities":{"error":"invalid"}}'),false);
  assert.equal(db.get(issuer.key),undefined);
  const directory=Buffer.from('{"securities":{"columns":["secid"],"data":[["TEST"]]}}');
  db.putPage(issuer,directory,false);
  assert.deepEqual(Buffer.from(db.get(issuer.key).body),directory);
  db.putPage(page, Buffer.from('{"error":"unavailable"}'), false);
  assert.equal(db.get(page.key), undefined);
  const candles = {candles: [{...record.bars[0], begin: "2020-05-01"}]};
  db.putPage(page, Buffer.from(JSON.stringify(candles)), false);
  db.close();
  local = await preview({ proxy: true, cacheFile: file });
  const result = await fetch(local.url + "__preview?url=" + encodeURIComponent(iss + "?till=2020-05-01&interval=1&start=0"));
  assert.equal(result.headers.get("X-QT-Cache"), "HIT");
  assert.deepEqual(await result.json(), candles);
  assert.equal((await fetch(local.url + path)).status, 403);
  const send = body => fetch(local.url + path, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await send({...record, bars: [...record.bars,...record.bars]})).status, 400);
  assert.equal((await send(record)).headers.get("X-QT-Cache"), "STORED");
  await close();
  local = await preview({ proxy: true, cacheFile: file });
  assert.deepEqual(await (await fetch(local.url + path, {headers})).json(), record);
  assert.equal((await fetch(local.url + "__ohlcv/clear", {method:"POST", headers})).status, 204);
  assert.equal((await fetch(local.url + path, {headers})).status, 204);
});

test("Pages distributes the same community terms, prior MIT grants and component notices", () => {
  const root = new URL("../", import.meta.url);
  const read = name => fs.readFileSync(new URL(name, root), "utf8");
  for (const name of ["LICENSE", "LICENSE.ru.md", "LICENSE-MIT", "NOTICE"]) {
    const expected = name === "NOTICE" ? read(name).replaceAll("public/", "") : read(name);
    assert.equal(read("public/" + name), expected);
    assert.ok(read("public/sw.js").includes('"' + name + '"'));
  }
  assert.match(read("LICENSE"), /^Quant Terminal Community License 1\.0/);
  assert.match(read("LICENSE-MIT"), /Copyright \(c\) 2026 Lewis Jackson/);
  assert.equal(JSON.parse(read("package.json")).license, "SEE LICENSE IN LICENSE");
});

test("CETS identifies the pre-open bucket by Moscow trading date and native interval", async () => {
  const { candleTime, isOpeningAuction, openingSchedules } = await import("../public/browser/moex.js");
  const check = (stamp, tf, high = 77) => isOpeningAuction({
    time: candleTime(stamp + ":00", tf), open: 77, low: 77, high, close: 77,
  }, tf, openingSchedules["currency/selt/CETS"]);
  assert.ok(check("2026-09-11 09:59", "1m"));
  assert.ok(check("2026-09-14 08:59", "1m"));
  assert.ok(check("2026-12-29 08:50", "10m"));
  assert.ok(check("2026-12-29 08:00", "1h"));
  assert.ok(!check("2026-12-29 09:00", "1h"));
  assert.ok(!check("2026-12-29 08:00", "1h", 78));
  assert.ok(!check("2026-02-13 09:00", "1h"));
});

test("CETS filters before resampling and retains older daily history and non-CETS bars", async t => {
  const { candles } = await import("../public/browser/moex.js");
  const bar = (begin, open) => ({ begin, open, high: open, low: open, close: open, volume: 1 });
  const hour = [bar("2026-12-29 08:00:00", 77.575), bar("2026-12-29 09:00:00", 82.7325),
    bar("2026-12-29 10:00:00", 83.19)];
  const day = [bar("2026-02-13 00:00:00", 80), { ...bar("2026-12-29 00:00:00", 77.575), high: 83.19, close: 83.19, volume: 3 }];
  t.mock.method(globalThis, "fetch", async raw => {
    const { pathname, searchParams: q } = new URL(raw);
    const stock = pathname.includes("TESTSTOCK");
    if (pathname.endsWith("candleborders.json")) return Response.json([{}, { borders: [
      {interval: 60, begin: hour[0].begin, end: hour.at(-1).begin},
      {interval: 24, begin: day[0].begin, end: day.at(-1).begin},
    ] }]);
    if (!pathname.endsWith("/candles.json")) return Response.json([{}, { boards: [
      stock ? {engine:"stock",market:"shares",boardid:"TQBR"} : {engine:"currency",market:"selt",boardid:"CETS"},
    ] }]);
    const rows = q.get("interval") === "60" ? hour : day;
    const matches = rows.filter(b => b.begin.slice(0,10) >= q.get("from") && b.begin.slice(0,10) <= q.get("till"));
    return Response.json([{}, { candles: matches.slice(+q.get("start")) }]);
  });
  const load = async (tf, id = "USD000UTSTOM") => (await candles(id, tf, 300)).candles;
  assert.deepEqual((await load("1h")).map(b => b.open), [82.7325, 83.19]);
  for (const tf of ["1D", "1W", "1M"]) {
    const bars = await load(tf);
    assert.deepEqual(bars.map(b => b.open), [80, 82.7325]);
    assert.equal(bars.at(-1).low, 82.7325);
    assert.equal(bars.at(-1).close, 83.19);
    assert.equal(bars.at(-1).volume, 2);
  }
  assert.equal((await load("1h", "TESTSTOCK"))[0].open, 77.575);
});

test("FORTS and TQBR opening schedules preserve trading dates and regular single-price trades", async t => {
  const { candles, openingSchedules, isOpeningAuction, candleTime } = await import("../public/browser/moex.js");
  const check = (stamp, base, key) => isOpeningAuction({
    time: candleTime(stamp + ":00", base), open: 100, close: 100, high: 100, low: 100,
  }, base, openingSchedules[key]);
  const forts = "futures/forts/RFUD", shares = "stock/shares/TQBR";
  assert.ok(check("2026-07-13 08:59", "1m", forts));
  assert.ok(check("2026-07-14 06:59", "1m", forts));
  assert.ok(!check("2026-07-14 08:59", "1m", forts));
  assert.ok(check("2026-12-29 06:50", "10m", shares));
  assert.ok(!check("2026-12-29 09:59", "1m", shares));
  assert.ok(check("2026-12-26 09:59", "1m", shares));
  const bar = (day, hour, price, volume) => ({
    begin: `2026-12-${day} ${hour}:00:00`, open: price, high: price, low: price, close: price, volume,
  });
  const hour = [
    bar(26,"09",82845,114), bar(26,"10",82845,584),
    { ...bar(27,"09",82788,44), high:82820, close:82819 }, bar(27,"10",82817,142),
    bar(28,"06",82819,92), bar(28,"07",82810,10),
    bar(29,"06",83100,150), bar(29,"07",83188,2513),
  ];
  t.mock.method(globalThis, "fetch", async raw => {
    const { pathname, searchParams: q } = new URL(raw);
    const stock = pathname.includes("STOCKTEST");
    const day = stock ? [26,27,28,29].map(d => {
      const rows = hour.filter(x => x.begin.startsWith("2026-12-" + d));
      return { ...bar(d,"00",rows[0].open,rows[0].volume + rows[1].volume), close: rows[1].close };
    }) : [{ ...bar(28,"00",82845,986), close:82810, low:82788 },
      { ...bar(29,"00",83100,2673), high:83188, close:83188 }];
    if (pathname.endsWith("candleborders.json")) return Response.json([{}, { borders: [
      {interval: 60, begin: hour[0].begin, end: hour.at(-1).begin},
      {interval: 24, begin: day[0].begin, end: day.at(-1).begin},
    ] }]);
    if (!pathname.endsWith("/candles.json")) return Response.json([{}, { boards: [
      stock ? {engine:"stock",market:"shares",boardid:"TQBR"} : {engine:"futures",market:"forts",boardid:"RFUD"},
    ] }]);
    const rows = q.get("interval") === "60" ? hour : day;
    const matches = rows.filter(b => b.begin.slice(0,10) >= q.get("from") && b.begin.slice(0,10) <= q.get("till"));
    return Response.json([{}, { candles: matches.slice(+q.get("start")) }]);
  });
  const load = async (tf, id = "SiH7") => (await candles(id, tf, 30)).candles;
  assert.deepEqual((await load("1h")).map(b => b.volume), [584,44,142,10,2513]);
  const days = await load("1D");
  assert.deepEqual(days.map(b => b.volume), [780,2523]);
  assert.equal(days[0].time, Date.UTC(2026,11,28)/1000);
  assert.equal(days[0].close, 82810);
  assert.equal(days[1].open, 83188);
  assert.deepEqual((await load("1W")).map(b => b.volume), [3303]);
  assert.deepEqual((await load("1D","STOCKTEST")).map(b => b.volume), [584,186,10,2513]);
});
