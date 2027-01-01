import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { sandboxInput, trustedHosts } from "../public/js/ai/sandbox.js";
import { pythonPackages, pythonInput } from "../public/js/ai/python.js";
import { chatTranscript } from "../public/js/ai/chat-export.js";
import { guardSettings, textDetector, LoopError } from "../public/js/ai/guard.js";
import { readModelStream, timedGeneration } from "../public/js/ai/stream.js";
import { BY_ID, INDICATORS, compute, registerIndicator } from "../public/lib/indicators.js";
import { terminalTools } from "../public/js/ai/tools.js";
import { modes, registry, registerWebMCP } from "../public/js/ai/registry.js";
import { inspectDraft } from "../public/js/ai/drafts.js";
import { runAgent, modelBase, applyTokenLimit } from "../public/js/ai/agent.js";
import { defaultRolePrompt, rolePromptLimit, rolePrompts } from "../public/js/ai/prompts.js";
import { collectionEdits, readCollection, visibleGroups } from "../public/js/ai/prompt-collection.js";
import { localBase, localModel, modelRoute, recentHistory, request } from "../public/js/ai/agent.js";
import { localModel as relay, cloudTarget } from "../scripts/local-model.js";
import { providers, providerProtocol } from "../public/js/ai/model-url.js";
import { searchRelay } from "../scripts/web-search.js";
import { fetchRelay, publicAddress } from "../scripts/web-fetch.js";
import { pageLimit, pageURL, webFetch, sandboxPage } from "../public/js/ai/web-fetch.js";
import { Readable } from "node:stream";
import { resultURL, searchTarget, readPage } from "../public/js/ai/search.js";
import { createWebClient } from "../public/js/ai/web-client.js";
import { domainList, searchParams } from "../public/js/ai/search.js";
import { readWebSettings } from "../public/js/ai/web-settings.js";
import {
  compactDefaults,
  newConversation,
  resumeInterrupted,
  restoreConversation,
  conversationBefore,
  compactCount,
  contextStats,
  shouldCompact,
  compactConversation,
} from "../public/js/ai/compact.js";
globalThis.crypto ??= webcrypto;

test("chat export keeps early messages, snapshots pending calls in order and embeds charts", () => {
  const log = chatTranscript();
  const date = new Date("2026-01-02T03:04:05Z");
  log.message("user", "**First**");
  log.message("thinking", "internal notes");
  for (let i = 0; i < 120; i++) log.message("reply", "Message " + i);
  const finish = log.tool({ name: "run_python", origin: "AI", args: { code: 'print("```")' } });
  log.tool({ name: "other", origin: "WebMCP", args: {} })({ error: "Denied" }, true);
  const partial = log.markdown(date, "Still writing");
  assert.match(partial, /\*\*First\*\*[\s\S]*Message 119[\s\S]*run_python[\s\S]*In progress[\s\S]*Denied[\s\S]*Still writing/);
  finish({ content: "output", image: "data:image/png;base64,AAAA" });
  const md = log.markdown(date);
  assert.ok(md.includes('````python\nprint("```")\n````'));
  assert.match(md, /output[\s\S]*!\[Chart\]\[qt-plot-1\][\s\S]*\*\*Error\*\*[\s\S]*Denied/);
  assert.ok(md.includes("[qt-plot-1]: data:image/png;base64,AAAA"));
  assert.doesNotMatch(md, /In progress|Still writing|internal notes/);
  const late = log.tool({ name: "late", origin: "WebMCP", args: {} });
  log.clear();
  late({ content: "stale" });
  assert.doesNotMatch(log.markdown(date), /First|late|stale|qt-plot/);
});

function fixture(approve = () => true) {
  const bars = Array.from({ length: 500 }, (_, i) => ({
    time: i * 60,
    open: 100 + Math.cos(i / 4),
    high: 102,
    low: 98,
    close: 100 + Math.sin(i / 4),
    volume: 100,
  }));
  const p = {
    cfg: { symbol: "MOEX:SBER", tf: "1m", type: "candles", indicators: [] },
    shown: bars,
    bars,
    chart: { timeScale: () => ({ getVisibleLogicalRange: () => ({ from: 2.2, to: 5.7 }) }) },
    render() {},
    indicatorParams: (i) => i.params,
    drawings: { items: [], update() {} },
    indResults: {},
  };
  const app = {
    active: p,
    persist() {},
    saveDrawings() {},
    state: { activeWatchlist: "A", watchlists: { A: ["MOEX:SBER"] } },
  };
  const api = {
    alerts: {
      list: async () => [{ symbol: "MOEX:SBER", active: true, webhook: "secret", message: "secret" }],
    },
    quotes: async () => ({ "MOEX:SBER": { changePct: 1 } }),
    custom: { list: async () => [{ file: "existing.js" }], source: async () => "existing" },
  };
  const tools = terminalTools(app, api, approve);
  return { tools, p, app, exec: (n, args = {}, mode = "analyst") => tools.execute(n, args, { mode }) };
}

test("Python is opt-in, respects replay and scopes permission to the caller", async () => {
  const { p, app } = fixture();
  const approvals = [];
  const tools = terminalTools(app, {}, event => {
    approvals.push(event.origin);
    return event.origin === "AI" ? "session" : false;
  }, undefined, undefined, undefined, undefined, input => input);
  const run = (args = {}, origin = "AI") => tools.execute("run_python",
    {code: "df.tail()", ...args}, {mode: "analyst", origin});
  assert.deepEqual(pythonPackages(["untrusted"]), ["numpy", "pandas", "matplotlib"]);
  assert.equal(tools.list("developer").some(t => t.name === "run_python"), false);
  await assert.rejects(run(), /disabled/);
  tools.setEnabled("run_python", true);
  tools.setCandleLimit(50);
  await assert.rejects(run({barCount: 51}), /Invalid/);
  assert.deepEqual(approvals, []);
  p.shown = p.bars.slice(0, 11);
  p.shown[10].secret = "private";
  p.replay = true;
  const input = await run({barCount: 2});
  assert.equal(input.data.symbol, "MOEX:SBER");
  assert.equal(input.data.tf, "1m");
  assert.deepEqual(input.data.frames["1m"].map(b => b.time), [540, 600]);
  assert.ok(!JSON.stringify(input).includes("private"));
  assert.deepEqual((await run()).data.frames, {});
  await assert.rejects(run({barCount: 1, tf: "1h"}), /replay/);
  await assert.rejects(run({}, "WebMCP"), /denied/);
  assert.deepEqual(approvals, ["AI", "WebMCP"]);
  assert.equal(tools.hasSession("run_javascript", "AI"), false);
  tools.setEnabled("run_python", false);
  assert.equal(tools.hasSession("run_python", "AI"), false);
  assert.throws(() => pythonInput({code: " ", barCount: 0}, null, 50), /Python/);
});

test("JavaScript needs approval and receives a bounded OHLCV copy up to the replay cursor", async () => {
  const { p, exec } = fixture(() => false);
  const code = "return bars.length";
  await assert.rejects(exec("run_javascript", { code }, "chat"), /mode/);
  await assert.rejects(exec("run_javascript", { code }), /denied/);
  await assert.rejects(exec("run_javascript", { code, barCount: 5001 }), /Invalid/);
  await assert.rejects(exec("run_javascript", { code, timeout_ms: 30001 }), /Invalid/);
  assert.throws(() => sandboxInput({ code: " " }, p), /Expected/);
  assert.deepEqual(sandboxInput({ code }, p), { code, timeout_ms: 10000, bars: [] });
  p.shown = p.bars.slice(0, 11);
  p.shown[10].secret = "not shared";
  const { bars } = sandboxInput({ code, barCount: 3 }, p);
  assert.deepEqual(
    bars.map((b) => b.time),
    [480, 540, 600],
  );
  assert.deepEqual(Object.keys(bars[2]), ["time", "open", "high", "low", "close", "volume"]);
  bars[2].close = -1;
  assert.notEqual(p.bars[10].close, -1);
  p.loading = true;
  assert.throws(() => sandboxInput({ code, barCount: 1 }, p), /loading/);
});

test("JS grants apply only to the approved caller and survive neither revocation nor stale approvals", async () => {
  const { app, p } = fixture();
  const prompts = [];
  let stale = true;
  const tools = registry(app, ({ name, origin }) => {
    prompts.push([name, origin]);
    if (stale) p.cfg.tf = "1h";
    return name === "run_javascript" ? "session" : false;
  });
  tools.add(
    "run_javascript",
    "test",
    { code: { type: "string", maxLength: 100 } },
    ["code"],
    (a) => a.code,
    { privateData: true },
  );
  tools.add("other", "test", {}, [], () => true, { privateData: true });
  const run = (origin = "AI", code = "one", mode = "analyst") =>
    tools.execute("run_javascript", { code }, { mode, origin });
  await assert.rejects(run(), /changed/);
  assert.equal(tools.hasSession("run_javascript", "AI"), false);
  stale = false;
  assert.equal(await run(), "one");
  assert.equal(await run("AI", "two"), "two");
  assert.equal(prompts.length, 2);
  await assert.rejects(run("AI", "", "analyst"), /Invalid/);
  await assert.rejects(run("AI", "other", "chat"), /mode/);
  await assert.rejects(tools.execute("other", {}, { mode: "analyst" }), /denied/);
  assert.equal(tools.hasSession("run_javascript", "WebMCP"), false);
  await run("WebMCP");
  assert.equal(prompts.length, 4);
  tools.revokeSession("run_javascript", "AI");
  assert.equal(tools.hasSession("run_javascript", "WebMCP"), true);
  await run();
  assert.equal(prompts.length, 5);
});

test("drawing tools share validated styles and resolve presets before saving", async () => {
  const { exec, p } = fixture();
  const level = opts => exec("draw_horizontal_line", { price: 99, ...opts }, "agent");
  for (const opts of [{ width: 0 }, { width: 6 }, { width: 2.5 }, { color: "red" }, { color: "#12345g" },
    { kind: "other" }, { style: "other" }, { opacity: -1 }, { opacity: 101 }, { label: "a\nb" },
    { label: "a".repeat(81) }]) await assert.rejects(level(opts), /Invalid/);
  assert.equal(p.drawings.items.length, 0);
  assert.equal((await level({})).color, "#f59e0b");
  assert.equal((await level({ kind: "support" })).color, "#22c55e");
  assert.equal((await level({ kind: "resistance" })).color, "#ef4444");
  const bounds = { from: 60, to: 120, price1: 98, price2: 102 };
  assert.equal((await exec("draw_line", bounds, "agent")).color, "#2962ff");
  const style = { color: "#AB12cd", width: 5, opacity: 0, style: "dotted", label: "Зона" };
  for (const name of ["draw_horizontal_line", "draw_line", "draw_trendline", "draw_zone"]) {
    const args = name === "draw_horizontal_line" ? { price: 99 } : bounds;
    await exec(name, { ...args, kind: "support", ...style }, "agent");
    for (const [k, v] of Object.entries(style)) assert.equal(p.drawings.items.at(-1)[k], v);
  }
});

test("drawing grants cover only drawings, per caller, until revoked or disabled", async () => {
  const { app, p } = fixture();
  let reply = true;
  let prompts = 0;
  const tools = terminalTools(app, {}, () => { prompts++; return reply; });
  const bounds = { from: 60, to: 120, price1: 98, price2: 102 };
  const level = (origin = "AI") =>
    tools.execute("draw_horizontal_line", { price: 100 }, { mode: "agent", origin });
  await level();
  assert.equal(tools.hasSession("drawings", "AI"), false);
  reply = "session";
  await level();
  reply = false;
  await level();
  for (const name of ["draw_line", "draw_trendline", "draw_zone"])
    await tools.execute(name, bounds, { mode: "agent" });
  assert.equal(prompts, 2);
  assert.equal(p.drawings.items.length, 6);
  await assert.rejects(level("WebMCP"), /denied/);
  await assert.rejects(tools.execute("add_indicator", { id: "ema" }, { mode: "agent" }), /denied/);
  await assert.rejects(tools.execute("draw_zone", bounds, { mode: "analyst" }), /mode/);
  tools.revokeSession("drawings", "AI");
  await assert.rejects(level(), /denied/);
  reply = "session";
  await level("WebMCP");
  assert.equal(tools.hasSession("draw_zone", "WebMCP"), true);
  assert.equal(tools.hasSession("draw_zone", "AI"), false);
  tools.setEnabled("draw_line", false);
  assert.equal(tools.hasSession("drawings", "WebMCP"), false);
  await assert.rejects(tools.execute("draw_trendline", bounds, { mode: "agent" }), /disabled/);
});

test("timeframe approval is scoped to the caller, tool and current terminal session", async () => {
  const { app, p } = fixture();
  const prompts = [];
  const changes = [];
  app.setTf = (tf) => {
    changes.push(tf);
    p.cfg.tf = tf;
  };
  let reply = true;
  const tools = terminalTools(app, {}, ({ name, origin }) => {
    prompts.push([name, origin]);
    return reply;
  });
  const switchTf = (tf, origin = "AI", mode = "agent") =>
    tools.execute("set_timeframe", { tf }, { mode, origin });
  await switchTf("5m");
  assert.equal(tools.hasSession("set_timeframe", "AI"), false);
  reply = "session";
  await switchTf("1h");
  await switchTf("1D", "AI", "developer");
  assert.equal(prompts.length, 2);
  assert.deepEqual(changes, ["5m", "1h", "1D"]);
  await assert.rejects(switchTf("0m"), /Invalid/);
  await assert.rejects(switchTf("2h", "AI", "analyst"), /mode/);
  reply = false;
  await assert.rejects(switchTf("15m", "WebMCP"), /denied/);
  await assert.rejects(tools.execute("open_tab", { symbol: "MOEX:SBER" }, { mode: "agent" }), /denied/);
  await assert.rejects(tools.execute("run_javascript", { code: "return 1" }, { mode: "agent" }), /denied/);
  await assert.rejects(tools.execute("capture_chart", {}, { mode: "agent" }), /denied/);
  assert.equal(p.cfg.tf, "1D");
  reply = "session";
  await switchTf("30m", "WebMCP");
  tools.revokeSession("set_timeframe", "AI");
  reply = false;
  await assert.rejects(switchTf("1m"), /denied/);
  await switchTf("5m", "WebMCP");
  assert.equal(p.cfg.tf, "5m");
  const fresh = terminalTools(app, {}, () => false);
  assert.equal(fresh.hasSession("set_timeframe", "WebMCP"), false);
});

test("stale or cancelled timeframe approvals never grant access", async () => {
  const { app, p } = fixture();
  const ctrl = new AbortController();
  const tools = terminalTools(app, {}, ({ origin }) => {
    if (origin === "AI") p.loadToken = 123;
    else ctrl.abort();
    return "session";
  });
  const call = (origin) =>
    tools.execute("set_timeframe", { tf: "1D" }, { mode: "agent", origin, signal: ctrl.signal });
  await assert.rejects(call("AI"), /changed/);
  await assert.rejects(call("WebMCP"), /abort/i);
  assert.equal(tools.hasSession("set_timeframe", "AI"), false);
  assert.equal(tools.hasSession("set_timeframe", "WebMCP"), false);
  assert.equal(p.cfg.tf, "1m");
});

test("local HowTo indexes each language once, searches API and examples and pages without chart access", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let loads = 0;
  globalThis.fetch = async url => {
    assert.match(url.pathname, /\/public\/HowTo(\.en)?\.md$/);
    loads++;
    return new Response(await readFile(url));
  };
  const tools = terminalTools({ get active() { throw Error("Unexpected chart access"); } }, {});
  const run = (name, args) => tools.execute(name, args, { mode: "chat" });
  const names = ["get_help_contents", "search_help", "read_help_section"];
  assert.deepEqual(tools.list("chat").map(t => t.name), names);
  assert.equal(loads, 0);
  await assert.rejects(run("get_active_chart", {}), /unavailable/);
  for (const language of ["ru", "en"]) {
    const [toc, hits] = await Promise.all([
      run("get_help_contents", { language }), run("search_help", { language, query: "ta.ema" }),
    ]);
    assert.ok(toc.sections.length > 20);
    const chapter = toc.sections.find(s => s.title === hits[0].parent);
    const children = await run("get_help_contents", { section: chapter.id });
    assert.ok(children.sections.some(s => s.id === hits[0].id));
    const section = await run("read_help_section", { section: hits[0].id, page: hits[0].page });
    assert.match(section.markdown, /ta\.ema\(s, n\)/);
    assert.equal(section.link, "#howto-" + hits[0].id);
    const first = await run("read_help_section", { section: chapter.id, include_subsections: true });
    assert.equal(first.next_page, 2);
    const second = await run("read_help_section", { section: chapter.id, include_subsections: true, page: 2 });
    assert.notEqual(first.markdown, second.markdown);
    assert.ok(second.markdown.length <= 4800);
  }
  const hits = await run("search_help", { language: "ru", query: "индикатор с заливкой между линиями" });
  assert.ok(hits.some(h => h.title.includes("Облако")));
  assert.equal(loads, 2);
  await assert.rejects(run("read_help_section", { section: "../foo" }), /Invalid/);
  await assert.rejects(run("search_help", { language: "xx", query: "test" }), /Invalid/);
  for (const name of names) {
    tools.setEnabled(name, false);
    await assert.rejects(run(name, {}), /disabled/);
    assert.ok(tools.list("developer").every(tool => tool.name !== name));
  }
  assert.equal(tools.list("chat").length, 0);
});

test("single registry, chart replay and visible range boundaries", async () => {
  const { p, tools, exec } = fixture();
  assert.equal(tools.list("chat").length, 3);
  assert.equal(tools.list("developer").length, 64);
  p.replay = { index: 10 };
  p.shown = p.bars.slice(0, 11);
  assert.equal((await exec("get_active_chart")).last.time, 600);
  assert.equal((await exec("get_candles")).candles.length, 11);
  assert.deepEqual(
    (await exec("get_visible_candles")).candles.map((b) => b.time),
    [180, 240, 300],
  );
  assert.equal(
    (await exec("calculate_indicator", { id: "ema", params: { length: 2 } })).at(-1).time,
    600,
  );
  await assert.rejects(exec("get_candles", { tf: "1h" }), /replay/);
  await assert.rejects(exec("get_quotes", { symbols: ["MOEX:SBER"] }), /replay/);
  await assert.rejects(exec("web_search", { query: "SBER" }), /replay/);
  await assert.rejects(exec("extract_tables", { url: "https://example.com/" }), /replay/);
  await assert.rejects(exec("web_fetch", { url: "https://example.org/" }), /replay/);
  await assert.rejects(exec("get_candles", { limit: 3001 }), /Invalid/);
  await assert.rejects(exec("get_active_chart", { token: "secret" }), /Unknown/);
  p.loading = true;
  await assert.rejects(exec("get_candles"), /loading/);
});
test("candle limit applies to the active chart, viewport and other timeframes per terminal", async () => {
  const { p, app } = fixture();
  p.shown = Array.from({ length: 4200 }, (_, i) => ({ ...p.bars[0], time: i * 60 }));
  p.chart.timeScale = () => ({ getVisibleLogicalRange: () => ({ from: 0, to: 4199 }) });
  const api = {
    candles: async (symbol, tf, limit) => {
      assert.deepEqual([symbol, tf, limit], ["MOEX:SBER", "1h", 4000]);
      return { candles: p.shown };
    },
  };
  const tools = terminalTools(app, api);
  const read = (name, args = {}) => tools.execute(name, args, { mode: "analyst" });
  for (const name of ["get_candles", "get_visible_candles"]) {
    const { candles } = await read(name);
    assert.equal(candles.length, 3000);
    assert.equal(candles[0].time, 1200 * 60);
    assert.equal(candles.at(-1).time, 4199 * 60);
    await assert.rejects(read(name, { limit: 3001 }), /Invalid/);
  }
  tools.setCandleLimit(4000);
  assert.equal((await read("get_candles", { tf: "1h" })).candles.length, 4000);
  assert.equal((await read("get_visible_candles", { limit: 3500 })).candles.length, 3500);
  assert.equal(p.cfg.tf, "1m");
  tools.setCandleLimit(5);
  assert.equal((await read("get_candles")).candles.length, 5);
  await assert.rejects(read("get_visible_candles", { limit: 6 }), /Invalid/);
  assert.equal((await fixture().exec("get_candles")).candles.length, 500);
  assert.equal(tools.setCandleLimit(10000), 10000);
  for (const invalid of [0, 10001, 1.5, "invalid"]) assert.equal(tools.setCandleLimit(invalid), 3000);
});
function stochasticChart() {
  const { p, app } = fixture();
  p.cfg.tf = "5m";
  p.cfg.indicators = [
    { id: "ehlersstochastic", uid: "e", params: { length: 17, shortPeriod: 7, source: "hl2" } },
    { id: "adaptivestochastic", uid: "a", tf: "1h", shift: 1, params: { smoothing: 5 } },
    { id: "ema", uid: "hidden", hidden: true, params: { length: 88 } },
  ];
  const data = (seconds) => p.bars.map((bar, i) => {
    const price = 100 + Math.sin(i / 7) + Math.cos(i * seconds / 12345);
    return { ...bar, time: i * seconds, high: price + 2, low: price - 2, close: price + 0.1 };
  });
  p.shown = data(300);
  p.indResults.e = compute("ehlersstochastic", p.shown, p.cfg.indicators[0].params);
  // A higher indicator already projected by the chart must be read as displayed.
  p.indResults.a = { value: p.shown.map(() => 0.654321) };
  const api = { candles: async (_, tf, n) => ({ candles: data(tf === "1h" ? 3600 : 86400).slice(-n) }) };
  const tools = terminalTools(app, api);
  return { p, tools, run: (name, args = {}) => tools.execute(name, args, { mode: "analyst" }) };
}

test("chart context distinguishes the displayed indicators from recalculation on each timeframe", async () => {
  const { p, run } = stochasticChart();
  const chart = await run("get_chart_context", { limit: 3 });
  assert.equal(chart.tf, "5m");
  assert.deepEqual(chart.indicators.map((i) => i.name), ["Ehlers Stochastic", "Adaptive Stochastic"]);
  const [e, a] = chart.indicators;
  assert.equal(e.params.source, "hl2");
  assert.equal(e.params.length, 17);
  assert.equal(e.params.longPeriod, 48);
  assert.deepEqual(e.levels, [0.2, 0.8]);
  assert.equal(a.tf, "1h");
  assert.equal(a.values.length, 3);
  assert.equal(a.values.at(-1).value, 0.654321);
  const timeframes = ["5m", "1h", "1D"];
  const { series } = await run("get_multi_timeframe", { timeframes, limit: 300, indicatorLimit: 4 });
  for (const { tf, candles, indicators } of series) {
    assert.equal(candles.length, 300);
    assert.deepEqual(indicators.map((i) => i.tf), [tf, tf]);
    for (const i of indicators) {
      assert.equal(i.values.length, 4);
      const expected = compute(i.id, candles, p.cfg.indicators.find((x) => x.uid === i.uid).params);
      assert.equal(i.values.at(-1).value, expected.value.at(i.uid === "a" ? -2 : -1));
      assert.equal(i.values.at(-1).time, candles.at(-1).time);
    }
  }
  assert.equal(p.cfg.tf, "5m");
  assert.equal(p.cfg.indicators[1].tf, "1h");
});

test("indicator sources, individual errors, replay boundaries and disabled tools", async () => {
  const { tools, p, run } = stochasticChart();
  p.cfg.indicators.push(
    { id: "ema", uid: "child", params: { length: 3, source: "ind:hidden:value" } },
    { id: "ema", uid: "missing", params: { source: "ind:gone:value" } },
    { id: "ema", uid: "loop", params: { source: "ind:loop:value" } },
  );
  const multi = () => run("get_multi_timeframe", { timeframes: ["5m"], limit: 300 });
  const [frame] = (await multi()).series;
  const [e, a, child, missing, loop] = frame.indicators;
  assert.ok(e.values && a.values && child.values);
  assert.match(missing.error, /Missing source/);
  assert.match(loop.error, /Circular/);
  p.replay = { index: 4 };
  p.shown = p.shown.slice(0, 5);
  p.indResults.e = { pending: true };
  const context = await run("get_chart_context");
  assert.match(context.indicators[0].error, /ready/);
  assert.equal(context.indicators[1].values.at(-1).time, p.shown.at(-1).time);
  assert.match((await multi()).series[0].indicators[0].error, /history/);
  tools.setEnabled("calculate_indicator", false);
  assert.match((await multi()).indicatorsError, /disabled/);
  tools.setEnabled("get_indicator_values", false);
  assert.ok((await run("get_chart_context")).indicators.every((i) => i.error && !i.values));
  tools.setEnabled("get_active_indicators", false);
  assert.deepEqual((await run("get_chart_context")).indicators, []);
  assert.equal(tools.modelChartContext("analyst"), undefined);
});

test("custom scripts only run on requested frames with explicit consent", async () => {
  const { p, app } = fixture();
  let runs = 0, allow = false;
  const id = "custom:approved-batch";
  const def = registerIndicator({
    id, name: "Batch",
    calc(bars) {
      runs++;
      bars[0].close = -1;
      return { value: bars.map((b) => b.close) };
    },
  });
  try {
    runs = 0;
    p.cfg.indicators = [{ id, uid: "c" }, { id: "ema", uid: "e" }];
    const tools = terminalTools(app, {}, ({ args }) => {
      assert.equal(args.customIndicators[0].id, id);
      return allow;
    });
    tools.modelChartContext("analyst");
    const run = () => tools.execute("get_multi_timeframe", { timeframes: ["1m"] }, { mode: "analyst" });
    const [custom, builtin] = (await run()).series[0].indicators;
    assert.equal(runs, 0);
    assert.match(custom.error, /not approved/);
    assert.ok(builtin.values.length);
    allow = true;
    assert.ok((await run()).series[0].indicators[0].values.length);
    assert.equal(runs, 1);
    assert.notEqual(p.bars.at(-200).close, -1);
  } finally {
    delete BY_ID[id];
    INDICATORS.splice(INDICATORS.indexOf(def), 1);
  }
});

test("both APIs get fenced indicator settings and fetch readings only through tools", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    const { p, tools } = stochasticChart();
    const history = [{ role: "user", content: "Compare 5m, 1h, 1D" }];
    const notices = [];
    const input = { timeframes: ["5m", "1h", "1D"], limit: 300 };
    let n = 0;
    p.cfg.indicators.push({ uid: "broken", id: "rsi", params: { source: "ind:gone:value" } });
    const send = async (_, body) => {
      const first = ++n === 1;
      if (first) {
        const content = body.messages.at(-1).content;
        assert.match(content, /Ehlers Stochastic/);
        assert.match(content, /Adaptive Stochastic/);
        assert.doesNotMatch(content, /0\.654321|"(values|visible|last|bars|cachedAt|updatedAt)":/);
        assert.match(content, /"uid":"a"/);
        assert.match(content, /"tf":"1h","shift":1/);
        assert.ok(body.tools.some(tool => (tool.function ?? tool).name === "get_indicator_values"));
        assert.doesNotMatch(content, /"uid":"hidden"/);
        assert.match(content, /Compare 5m, 1h, 1D$/);
        assert.match(body.system ?? body.messages[0].content, /each visible indicator/);
      } else {
        const item = body.messages.at(-1);
        const text = protocol === "anthropic" ? item.content[0].content : item.content;
        const { series } = JSON.parse(text.split("\n")[1]);
        assert.equal(series.length, 3);
        for (const frame of series) {
          assert.equal(frame.candles.length, 300);
          assert.equal(frame.indicators[1].name, "Adaptive Stochastic");
          assert.match(frame.indicators[2].error, /Missing source/);
        }
      }
      const name = "get_multi_timeframe";
      if (protocol === "anthropic")
        return { content: first ? [{ type: "tool_use", id: "m", name, input }] : [{ type: "text", text: "ok" }] };
      const message = first
        ? { tool_calls: [{ id: "m", function: { name, arguments: JSON.stringify(input) } }] }
        : { content: "ok" };
      return { choices: [{ message }] };
    };
    await runAgent({
      config: { protocol, mode: "analyst", model: "test" }, history, tools,
      signal: new AbortController().signal, send, notice: (message) => notices.push(message),
    });
    assert.match(notices.join(" "), /1D.*Missing source/);
    assert.equal(history[0].content, "Compare 5m, 1h, 1D");
    assert.equal(tools.modelChartContext("chat"), undefined);
    tools.setEnabled("get_chart_context", false);
    assert.equal(tools.modelChartContext("analyst"), undefined);
  }
});

test("multi-timeframe tools use one symbol, preserve order and handle missing intervals", async () => {
  const { app, p } = fixture();
  const calls = [];
  const tools = terminalTools(app, {
    async candles(symbol, tf, count) {
      calls.push([symbol, tf, count]);
      if (tf === "1D") throw new Error("daily unavailable");
      return { candles: p.bars.map((bar) => ({ ...bar, time: bar.time * 60 })) };
    },
  });
  const read = (args) => tools.execute("get_multi_timeframe", args, { mode: "analyst" });
  const data = await read({ timeframes: ["1m", "1h", "1D", "1h"] });
  assert.equal(data.symbol, p.cfg.symbol);
  assert.deepEqual(data.series.map((s) => s.tf), ["1m", "1h", "1D"]);
  assert.equal(data.series[0].candles.length, 200);
  assert.equal(data.series[1].candles.at(-1).time, p.bars.at(-1).time * 60);
  assert.match(data.series[2].error, /daily unavailable/);
  assert.deepEqual(calls, [["MOEX:SBER", "1h", 200], ["MOEX:SBER", "1D", 200]]);
  tools.setCandleLimit(3);
  assert.equal((await read({ timeframes: ["1m"] })).series[0].candles.length, 3);
  await assert.rejects(read({ timeframes: ["1m"], limit: 4 }), /Invalid/);
  for (const timeframes of [[], ["1h", "bad"], Array(7).fill("1m")])
    await assert.rejects(read({ timeframes }), /Invalid/);
  assert.equal(p.cfg.tf, "1m");
});

test("replay, cancellation and chart changes guard every multi-timeframe data path", async () => {
  const { app, p } = fixture();
  let requests = 0;
  const tools = terminalTools(app, {
    async candles() {
      requests++;
      p.replay = { index: 4 };
      return { candles: p.bars };
    },
  }, () => true);
  const run = (name, args) => tools.execute(name, args, { mode: "analyst" });
  await assert.rejects(run("get_multi_timeframe", { timeframes: ["1h"] }), /changed/);
  p.shown = p.bars.slice(0, 5);
  for (const [name, args] of [
    ["get_multi_timeframe", { timeframes: ["1m", "1h"] }],
    ["calculate_indicator", { id: "ema", tf: "1D" }],
    ["capture_chart", { symbol: "MOEX:GAZP" }],
    ["run_javascript", { code: "return bars", barCount: 2, timeframes: ["1m", "1h"] }],
  ]) await assert.rejects(run(name, args), /replay/);
  const result = await run("get_multi_timeframe", { timeframes: ["1m"] });
  assert.equal(result.series[0].candles.length, 5);
  p.replay = null;
  const ctrl = new AbortController();
  const other = terminalTools(app, {
    async candles(symbol, tf, count, { signal }) {
      assert.equal(signal, ctrl.signal);
      ctrl.abort();
      throw new Error("interrupted");
    },
  });
  await assert.rejects(other.execute("get_multi_timeframe", { timeframes: ["1D"] }, {
    mode: "analyst", signal: ctrl.signal,
  }), /abort/i);
  assert.equal(requests, 1);
});

test("calculate_indicator runs the whole built-in catalog on a different symbol and timeframe", async () => {
  const { p, app } = fixture();
  const bars = p.bars.map((b, i) => ({ ...b, time: 1700000000 + i * 3600 }));
  const tools = terminalTools(app, {
    async candles(symbol, tf, n) {
      assert.deepEqual([symbol, tf, n], ["MOEX:GAZP", "1h", 500]);
      return { candles: bars };
    },
  }, () => false);
  for (const { id } of INDICATORS.filter((i) => !i.id.startsWith("custom:"))) {
    const rows = await tools.execute("calculate_indicator",
      { symbol: "MOEX:GAZP", tf: "1h", bars: 500, limit: 2, id }, { mode: "analyst" });
    assert.equal(rows.at(-1).time, bars.at(-1).time, id);
    assert.ok(Object.keys(rows.at(-1)).length > 1, id);
    if (id === "ema") assert.equal(rows.at(-1).value, compute("ema", bars).value.at(-1));
    if (id === "vpvr") assert.ok(Number.isFinite(rows[0].poc));
  }
  assert.equal(p.cfg.symbol, "MOEX:SBER");
  assert.equal(p.cfg.tf, "1m");
  assert.deepEqual(p.cfg.indicators, []);
});

test("installed indicators require separate consent and never receive chart objects", async () => {
  const id = "custom:ai-test";
  const indicator = registerIndicator({
    id, name: "Test copy",
    calc(bars) {
      bars.at(-1).close = 42;
      return { value: bars.map((b) => b.close) };
    },
  });
  try {
    const { p, exec } = fixture(({ name }) => name === "calculate_indicator");
    assert.ok((await exec("list_indicators", { query: id })).some((d) => d.id === id));
    assert.equal((await exec("get_indicator_info", { id })).name, "Test copy");
    assert.equal((await exec("calculate_indicator", { id })).at(-1).value, 42);
    assert.notEqual(p.bars.at(-1).close, 42);
    await assert.rejects(fixture(() => false).exec("calculate_indicator", { id }), /denied/);
    await assert.rejects(exec("add_indicator", { id }, "agent"), /denied/);
  } finally {
    delete BY_ID[id];
    INDICATORS.splice(INDICATORS.indexOf(indicator), 1);
  }
});

test("both model protocols retain complete single and multi-timeframe results beyond the text cutoff", async () => {
  const { app, p } = fixture();
  p.shown = Array.from({ length: 3000 }, (_, i) => ({ ...p.bars[i % 500], time: 1700000000 + i * 60 }));
  const hourly = p.shown.map((b, i) => ({ ...b, time: 1700000000 + i * 3600 }));
  const tools = terminalTools(app, { candles: async () => ({ candles: hourly }) });
  for (const protocol of ["openai", "anthropic"]) {
    const anthropic = protocol === "anthropic";
    const requests = [];
    const calls = [
      { id: "c", name: "get_candles", input: { limit: 3000 } },
      { id: "m", name: "get_multi_timeframe", input: { timeframes: ["1m", "1h"], limit: 3000 } },
    ];
    const send = async (_, body) => {
      requests.push(body);
      if (anthropic)
        return {
          content: requests.length === 1
            ? calls.map((call) => ({ type: "tool_use", ...call }))
            : [{ type: "text", text: "done" }],
        };
      const message = requests.length === 1
        ? { tool_calls: calls.map(({ id, name, input }) => ({
            id, function: { name, arguments: JSON.stringify(input) },
          })) }
        : { content: "done" };
      return { choices: [{ message }] };
    };
    await runAgent({
      config: { protocol, mode: "analyst", model: "test" },
      history: [{ role: "user", content: "Compare candles on 1m and 1h" }], tools, signal: new AbortController().signal, send,
    });
    const messages = requests[1].messages;
    const replies = anthropic ? messages.at(-1).content : messages.slice(-2);
    const [single, multi] = replies.map(({ content }) => {
      assert.ok(content.length > 128000);
      const data = JSON.parse(content.split("\n")[1]);
      assert.deepEqual(data.columns, ["time", "open", "high", "low", "close", "volume"]);
      return data;
    });
    const rows = (bars) => bars.map((bar) => single.columns.map((key) => bar[key]));
    assert.deepEqual(single.candles, rows(p.shown));
    assert.deepEqual(multi.series, [
      { tf: "1m", candles: rows(p.shown) },
      { tf: "1h", candles: rows(hourly) },
    ]);
  }
});
test("reject unauthorized changes, invalid inputs, stale approvals and custom execution", async () => {
  const { exec, p } = fixture(() => false);
  await assert.rejects(exec("add_indicator", { id: "ema" }), /mode/);
  await assert.rejects(exec("get_watchlist"), /denied/);
  await assert.rejects(exec("web_search", { query: "SBER" }), /denied/);
  await assert.rejects(exec("extract_tables", { url: "https://example.com/" }), /denied/);
  await assert.rejects(exec("extract_tables", { url: "https://example.com/", table: 21 }), /Invalid/);
  await assert.rejects(exec("web_search", { query: "SBER", page: 0 }), /Invalid/);
  await assert.rejects(exec("web_search", { query: "SBER", refresh: "true" }), /Invalid/);
  await assert.rejects(exec("web_fetch", { url: "https://example.org" }), /denied/);
  await assert.rejects(exec("web_fetch", { url: "https://example.org", maxChars: "many" }), /Invalid/);
  await assert.rejects(exec("web_fetch", { url: "https://example.org" }, "chat"), /mode/);
  await assert.rejects(exec("web_search", { query: "SBER" }, "chat"), /mode/);
  await assert.rejects(exec("web_search", { query: "SBER", limit: 1.5 }), /Invalid/);
  await assert.rejects(exec("web_search", { query: "X".repeat(301) }), /Invalid/);
  await assert.rejects(exec("capture_chart"), /denied/);
  await assert.rejects(exec("add_indicator", { id: "ema" }, "agent"), /denied/);
  await assert.rejects(exec("calculate_indicator", { id: "custom:existing" }), /built-in/);
  await assert.rejects(exec("calculate_indicator", { id: "ema", params: { length: -1 } }), /Invalid/);
  await assert.rejects(exec("open_symbol", { symbol: "https://bad" }, "agent"), /Invalid/);
  assert.equal(p.cfg.indicators.length, 0);
  const stale = fixture(() => {
    stale.p.cfg.tf = "1D";
    return true;
  });
  await assert.rejects(stale.exec("add_indicator", { id: "ema" }, "agent"), /changed/);
});
test("indicator palette wraps at 20, survives removal and skips explicit colours", async () => {
  const { p, exec } = fixture();
  const add = async (color) => {
    await exec("add_indicator", { id: "ema", color }, "agent");
    return p.cfg.indicators.at(-1);
  };
  const first = await add();
  const explicit = await add("#abcdef");
  assert.equal(explicit.colors.value, "#abcdef");
  assert.equal(p.cfg.indicatorColorIndex, 1);
  await exec("update_indicator", { uid: explicit.uid, color: "#123456" }, "agent");
  assert.equal(explicit.colors.value, "#123456");
  await assert.rejects(add("red"), /Invalid/);
  const colors = [first.autoColors.value];
  p.cfg.indicators = p.cfg.indicators.filter(i => i.uid !== first.uid);
  for (let i = 1; i < 20; i++) colors.push((await add()).autoColors.value);
  assert.equal(new Set(colors).size, 20);
  assert.equal((await add()).autoColors.value, colors[0]);
});

test("writes update a confirmed instance and chart drawings", async () => {
  const { p, exec } = fixture();
  const { uid } = await exec("add_indicator", { id: "ema", tf: "1h", params: { length: 20 } }, "agent");
  await exec("set_indicator_settings", { uid, shift: 1, hidden: true }, "agent");
  assert.deepEqual(p.cfg.indicators[0], {
    autoColors: { value: "#2962ff" },
    id: "ema",
    tf: "1h",
    uid,
    params: { length: 20 },
    shift: 1,
    hidden: true,
  });
  p.indResults[uid] = { value: [...p.bars.map((b) => b.time), 123] };
  assert.equal((await exec("get_indicator_values", { uid, limit: 1 }))[0].value, p.bars.at(-1).time);
  await exec("draw_horizontal_line", { price: 100 }, "agent");
  await exec("draw_zone", { from: 60, to: 120, price1: 98, price2: 102 }, "agent");
  await exec("draw_trendline", { from: 60, to: 120, price1: 99, price2: 101 }, "developer");
  await assert.rejects(exec("draw_horizontal_line", { price: 102 }, "analyst"), /unavailable/);
  assert.equal(p.drawings.items[0].points[0].price, 100);
  assert.deepEqual(
    p.drawings.items.map((i) => i.type),
    ["hline", "rect", "trend"],
  );
  assert.ok(!JSON.stringify(await exec("get_alerts")).includes("secret"));
  assert.equal(
    (await exec("scan_market", { symbols: ["MOEX:SBER"], minChangePct: 0 })).matches.length,
    1,
  );
});
test("strategy checks cover presets, invalid operands, limits and built-in outputs", async () => {
  const { exec } = fixture();
  for (const preset of (await exec("list_strategies")).presets) {
    const result = await exec("validate_strategy", { preset });
    assert.ok(result.valid, preset + ": " + result.problems);
    assert.ok((await exec("get_strategy_report", { preset })).stats);
  }
  const rule = { left: "close", op: ">", right: 100 };
  for (const changes of [
    { entryLong: [] }, { entryLong: null }, { entryLong: Array(9).fill(rule) },
    { entryLong: [{ ...rule, right: "unknown" }] }, { exitShort: [{ ...rule, op: "=" }] },
    { indicators: { m: { id: "custom:test" } } }, { indicators: { m: { id: "ema", output: "foo" } } },
    { indicators: { m: { id: "ema", params: { length: -1 } } } },
    { initialCapital: 0 }, { exitMatch: "either" }, { maxBarsInTrade: 1.5 }, { code: "return 1" },
  ]) {
    const strategy = { entryLong: [rule], ...changes };
    const result = await exec("validate_strategy", { strategy });
    assert.equal(result.valid, false);
    assert.ok(result.problems.length);
    await assert.rejects(exec("create_strategy", { strategy }, "agent"));
  }
  await assert.rejects(exec("get_strategy", { name: "constructor" }), /Unknown/);
  await assert.rejects(exec("get_strategy", { name: "x", preset: "Supertrend follow" }), /Choose/);
});

test("strategy drafts, approval, save as and overwrite stay separate", async () => {
  let allow = false;
  const prompts = [];
  const { app, exec } = fixture(({ name, args }) => {
    prompts.push({ name, args });
    return allow;
  });
  let draft = {};
  app.state.strategies = {};
  app.panels = {
    readStrategy: () => draft,
    openStrategyDraft: s => (draft = s),
    saveStrategy: (name, s) => (app.state.strategies[name] = s),
  };
  const preset = "EMA cross (9/21)";
  const name = "Моя EMA";
  await assert.rejects(exec("create_strategy", { preset }), /mode/);
  await assert.rejects(exec("create_strategy", { preset }, "agent"), /denied/);
  assert.deepEqual(draft, {});
  allow = true;
  const created = await exec("create_strategy", { preset }, "agent");
  assert.equal(created.saved, false);
  assert.equal(created.executed, false);
  assert.deepEqual((await exec("list_strategies")).saved, []);
  await exec("save_strategy", { name }, "agent");
  assert.deepEqual((await exec("list_strategies")).saved, [name]);
  assert.deepEqual(prompts.at(-1).args.strategy, draft);
  await exec("update_strategy", { name, changes: { stopLossPct: 3 } }, "agent");
  assert.equal((await exec("get_strategy")).strategy.stopLossPct, 3);
  assert.equal((await exec("get_strategy", { name })).strategy.stopLossPct, 0);
  assert.deepEqual(draft.indicators, created.strategy.indicators);
  await assert.rejects(exec("save_strategy", { name }, "agent"), /overwrite/);
  await assert.rejects(exec("save_strategy", { name: "__proto__" }, "agent"), /Invalid/);
  allow = false;
  await assert.rejects(exec("save_strategy", { name, overwrite: true }, "agent"), /denied/);
  assert.equal(prompts.at(-1).args.previous.stopLossPct, 0);
  assert.equal(app.state.strategies[name].stopLossPct, 0);
  allow = true;
  assert.ok((await exec("save_strategy", { name, overwrite: true }, "developer")).overwritten);
  assert.equal(app.state.strategies[name].stopLossPct, 3);
  assert.deepEqual((await exec("run_backtest", { name })).stats, (await exec("get_strategy_report")).stats);
});

test("changes while waiting for strategy approval invalidate the action", async () => {
  let feePct = 0;
  const { app, exec } = fixture(() => { feePct++; return true; });
  const { strategy } = await exec("get_strategy", { preset: "Supertrend follow" });
  app.panels = { readStrategy: () => ({ ...strategy, feePct }) };
  await assert.rejects(exec("save_strategy", { name: "test" }, "agent"), /Strategy changed/);
  await assert.rejects(exec("update_strategy", { changes: { spreadPct: 1 } }, "agent"), /Strategy changed/);
});

test("strategy report paginates trades within replay and never fakes magnifier fills", async () => {
  const { p, exec } = fixture();
  p.shown = p.bars.slice(0, 300);
  p.replay = { index: 299 };
  const args = { preset: "EMA cross (9/21)", bars: 200, limit: 2 };
  const first = await exec("get_strategy_report", args);
  assert.equal(first.to, p.shown.at(-1).time);
  assert.equal(first.from, p.shown[100].time);
  assert.equal(first.trades.length, 2);
  assert.equal(first.nextOffset, 2);
  const rest = await exec("get_strategy_report", { ...args, offset: first.nextOffset, limit: 100 });
  assert.equal(rest.nextOffset, null);
  assert.equal(rest.trades.length + 2, first.stats.totalTrades);
  assert.ok(first.trades.at(-1).exitTime <= rest.trades[0].entryTime);
  assert.deepEqual(rest.stats, first.stats);
  await assert.rejects(exec("get_strategy_report", { ...args, limit: 101 }), /Invalid/);
  await assert.rejects(exec("get_strategy_report", { ...args, bars: 3001 }), /Invalid/);
  const strategy = { ...first.strategy, intrabar: "magnifier" };
  await assert.rejects(exec("get_strategy_report", { strategy }), /magnifier/);
});

test("historical DSP endpoints match a replay ending on the requested candle", async () => {
  const { p, exec } = fixture();
  const spectrum = await exec("get_cycle_spectrum", { barsAgo: 20 });
  p.shown = p.shown.slice(0, -20);
  assert.deepEqual(spectrum, await exec("get_cycle_spectrum"));
  await assert.rejects(exec("get_cycle_phase", { barsAgo: -1 }), /Invalid/);
  p.shown = p.shown.slice(0, 5);
  await assert.rejects(exec("get_cycle_spectrum", { barsAgo: 5 }), /Insufficient history/);
});

test("cycle estimates, research and constrained strategy input", async () => {
  const { exec } = fixture();
  assert.ok(Math.abs((await exec("get_dominant_cycle")).period - 25) < 1);
  assert.equal((await exec("get_cycle_spectrum")).power.length, 39);
  assert.ok(Number.isFinite((await exec("get_cycle_phase")).degrees));
  assert.ok(Number.isFinite((await exec("get_hurst_coefficient")).hurst));
  assert.ok((await exec("analyze_market_regime")).regime);
  assert.ok((await exec("run_backtest")).stats.totalTrades > 0);
  assert.ok((await exec("compare_strategies")).results.length >= 2);
  assert.ok((await exec("optimize_parameters")).variants.length > 1);
  assert.equal((await exec("run_walk_forward")).walkForward.folds.length, 5);
  assert.equal((await exec("run_monte_carlo", { runs: 100 })).simulation.runs, 100);
  await assert.rejects(
    exec("run_backtest", { strategy: { indicators: { a: { id: "custom:existing" } } } }),
    /built-in/,
  );
});
test("Acorn validates drafts without executing user code or saving files", async () => {
  const { app, exec } = fixture();
  const drafts = [];
  app.panels = { openIndicatorDraft: (...args) => drafts.push(args) };
  const code = (await exec("validate_indicator", {}, "developer")).example.replace(
    "return {value",
    "throw Error('not executed'); return {value",
  );
  assert.equal((await inspectDraft(code)).valid, true);
  assert.equal((await inspectDraft("throw Error();" + code)).valid, false);
  assert.equal((await inspectDraft("export default {")).valid, false);
  assert.equal((await inspectDraft(code.replace("length", "1bad"))).valid, false);
  await assert.rejects(exec("create_indicator", { name: "demo", code }, "agent"), /mode/);
  await exec("create_indicator", { name: "demo", code }, "developer");
  await exec("update_indicator_source", { file: "existing.js", code }, "developer");
  assert.deepEqual(drafts, [
    ["demo", code],
    ["existing", code],
  ]);
  assert.equal(
    (await exec("get_indicator_source", { file: "existing.js" }, "developer")).code,
    "existing",
  );
  await assert.rejects(exec("get_indicator_source", { file: "../x.js" }, "developer"), /Invalid/);
});
test("Web Fetch only accepts public HTTPS domain names and public DNS answers", () => {
  assert.equal(pageURL("https://Example.org/Page?A=B#title"), "https://example.org/Page?A=B");
  for (const url of [
    "http://example.org",
    "https://name:key@example.org",
    "https://example.org:8080",
    "file:///readme",
    "https://127.0.0.1",
    "https://[::1]",
    "https://localhost",
    "https://host.local",
    "https://foo.internal",
    "https://2130706433/",
  ])
    assert.equal(pageURL(url), undefined);
  for (const address of [
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "100.64.0.2",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.0.4",
    "::1",
    "::ffff:127.0.0.1",
    "240.0.0.1",
  ])
    assert.equal(publicAddress(address), false);
  assert.equal(publicAddress("1.1.1.1"), true);
});
test("Web Fetch local relay refuses redirects, large or binary data and nonlocal callers", async () => {
  const url = "https://example.org/read#section";
  let calls = 0;
  const run = async ({
    statusCode = 200,
    type = "text/html",
    body = "Page",
    params = { url },
    remoteAddress = "127.0.0.1",
  } = {}) => {
    const req = {
      method: "GET",
      headers: { host: "localhost:4173", "x-qt": "1" },
      socket: { remoteAddress },
    };
    const res = {
      once() {},
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
      },
      end(text) {
        this.text = text;
      },
    };
    await fetchRelay(req, res, new URLSearchParams(params), async (target, signal) => {
      calls++;
      assert.equal(target, "https://example.org/read");
      assert.ok(signal instanceof AbortSignal);
      return Object.assign(Readable.from([Buffer.from(body)]), {
        statusCode,
        headers: { "content-type": type },
      });
    });
    return res;
  };
  assert.equal((await run({ remoteAddress: "192.168.1.2" })).status, 403);
  assert.equal((await run({ params: { url: "https://localhost/" } })).status, 400);
  assert.equal((await run({ params: { url, extra: "1" } })).status, 400);
  assert.equal(calls, 0);
  assert.equal((await run({ statusCode: 302 })).status, 409);
  assert.equal((await run({ type: "application/pdf" })).status, 415);
  assert.equal((await run({ body: "a".repeat(pageLimit + 1) })).status, 413);
  const result = await run();
  assert.equal(result.status, 200);
  assert.equal(result.text, "Page");
  assert.equal(result.headers["X-QT-Content-Type"], "text/html");
  assert.match(result.headers["Content-Type"], /^text\/plain/);
});
test("Web Fetch proxy supports text ranges, cancellation and content limits", async () => {
  const api = { pageProxy: () => "https://proxy.example/route" };
  const args = { url: "https://example.com/", maxChars: 1000 };
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, api.pageProxy());
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.deepEqual(options.headers, {});
      return new Response("a".repeat(999) + "💡 end");
    };
    const first = await webFetch(api, args);
    assert.equal(first.nextOffset, 999);
    const rest = await webFetch(api, { ...args, offset: first.nextOffset });
    assert.equal(rest.text, "💡 end");
    assert.equal(rest.nextOffset, null);
    await assert.rejects(webFetch(api, args, AbortSignal.abort()), /abort/i);
    globalThis.fetch = async () => new Response("a".repeat(pageLimit + 1));
    await assert.rejects(webFetch(api, args), /2 MiB/);
  } finally {
    globalThis.fetch = original;
  }
});
test("Web settings and DuckDuckGo filters validate and encode domains", () => {
  assert.deepEqual(domainList("MOEX.com,cbr.ru  moex.com"), ["moex.com", "cbr.ru"]);
  for (const name of ["https://moex.com", "moex.com/abc", "*.example.org", "x..com", "site:host.com"])
    assert.throws(() => domainList(name), /domains/);
  const prefs = readWebSettings({
    webRetries: "0",
    webCache: "false",
    webLimit: "12",
    timeRange: "week",
  });
  assert.equal(prefs.webRetries, 0);
  assert.equal(prefs.webCache, false);
  assert.equal(prefs.webLimit, 5);
  assert.deepEqual(
    Object.fromEntries(
      searchParams(
        "A & B",
        { region: "ru-ru", domains: ["moex.com", "cbr.ru"], timeRange: "month", safeSearch: "strict" },
        { s: 10, vqd: "v" },
      ),
    ),
    {
      q: "A & B (site:moex.com OR site:cbr.ru)",
      kl: "ru-ru",
      df: "m",
      kp: "1",
      s: "10",
      dc: "11",
      vqd: "v",
    },
  );
});
test("Sandbox GET is credential-free, fresh and never retried", async () => {
  assert.deepEqual(trustedHosts("EXAMPLE.COM, example.com"), ["example.com"]);
  assert.deepEqual(trustedHosts(""), []);
  for (const name of ["*.example.com", "localhost", "home.lan", "192.168.1.1", "example.com/path"])
    assert.throws(() => trustedHosts(name));
  const original = globalThis.fetch;
  let count = 0;
  const client = createWebClient(() => ({ webInterval: 0, webRetries: 3 }));
  const read = (target) => sandboxPage({ pageProxy: (url) => url }, target, undefined, client);
  const target = "https://example.com/data";
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, target);
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.equal(options.referrerPolicy, "no-referrer");
      assert.deepEqual(options.headers, {});
      count++;
      if (count === 3) return new Response(null, { status: 503 });
      return new Response(" " + count + " ");
    };
    await assert.rejects(read("https://127.0.0.1/"));
    assert.equal(await read(target), " 1 ");
    assert.equal(await read(target), " 2 ");
    await assert.rejects(read(target), (err) => err.web.status === 503 && err.web.attempts === 1);
    assert.equal(count, 3);
  } finally {
    globalThis.fetch = original;
  }
});

test("Web cache reuses a full page, expires, supports refresh, clear and opt-out", async () => {
  const original = globalThis.fetch,
    now = Date.now;
  let time = 1000000,
    count = 0,
    webCache = true;
  const client = createWebClient(() => ({ webInterval: 0, webCache }));
  const get = (options = {}) =>
    webFetch(
      { pageProxy: (url) => url },
      { url: "https://example.org/", ...options },
      undefined,
      client,
    );
  try {
    Date.now = () => time;
    globalThis.fetch = async () => new Response("a".repeat(1500) + String(++count));
    assert.equal((await get({ maxChars: 1000 })).nextOffset, 1000);
    assert.equal((await get({ offset: 1500 })).text, "1");
    assert.equal((await get()).cached, true);
    time += 15 * 60000;
    assert.equal((await get()).cached, false);
    assert.equal((await get({ refresh: true })).cached, false);
    client.clear();
    assert.equal((await get()).cached, false);
    webCache = false;
    await get();
    await get();
    assert.equal(count, 6);
  } finally {
    globalThis.fetch = original;
    Date.now = now;
  }
});
test("Web requests retry transient failures, respect cancellation and do not cache failures", async () => {
  const original = globalThis.fetch;
  let n = 0;
  const client = createWebClient(() => ({ webInterval: 0, webRetries: 1 }));
  const get = (signal) =>
    webFetch(
      { pageProxy: (url) => url },
      { url: "https://example.com/", refresh: true },
      signal,
      client,
    );
  try {
    globalThis.fetch = async () =>
      ++n === 1 ? new Response(null, { status: 503 }) : new Response("ok");
    assert.equal((await get()).text, "ok");
    assert.equal(n, 2);
    globalThis.fetch = async () => new Response(null, { status: 403 });
    await assert.rejects(get(), (e) => e.web.status === 403 && e.web.attempts === 1 && !e.web.retryable);
    const ctrl = new AbortController();
    globalThis.fetch = async () => {
      setTimeout(() => ctrl.abort(), 10);
      return new Response(null, { status: 502 });
    };
    await assert.rejects(get(ctrl.signal), /abort/i);
    globalThis.fetch = async () => new Response(null, { status: 429, headers: { "retry-after": "30" } });
    await assert.rejects(
      get(),
      (e) => e.web.error === "rate_limited" && e.web.retryAfter === 30 && e.web.attempts === 1,
    );
    globalThis.fetch = async () => {
      throw Error("unexpected request during cooldown");
    };
    await assert.rejects(get(), (e) => e.web.error === "rate_limited");
  } finally {
    globalThis.fetch = original;
  }
});
test("DuckDuckGo links and results are bounded and non-executable", async () => {
  const url = "https://example.org/a?x=1&y=2";
  assert.equal(resultURL("//duckduckgo.com/l/?uddg=" + encodeURIComponent(url)), url);
  for (const raw of [
    "javascript:alert(1)",
    "data:text/html,test",
    "https://name:key@example.com",
    "/y.js?ad=1",
    "/l/?uddg=javascript%3Aalert(1)",
  ])
    assert.equal(resultURL(raw), undefined);
  await assert.rejects(readPage(new Response("a".repeat(1048577))), /too large/);
});
test("DuckDuckGo relay enforces loopback, single query, fixed destination and no credentials", async () => {
  const requests = [];
  const headers = {
    host: "127.0.0.1:4173",
    "x-qt": "1",
    authorization: "Bearer private",
    cookie: "id=1",
  };
  const query = "Сбер & MOEX #1";
  const run = async (q, opts = {}, status = 200) => {
    const req = { headers, socket: { remoteAddress: "127.0.0.1" }, method: "GET", ...opts };
    const reply = {
      once() {},
      writeHead(code, h) {
        this.code = code;
        this.headers = h;
      },
      end(text) {
        this.text = text;
      },
    };
    await searchRelay(req, reply, new URLSearchParams(q), async (url, options) => {
      requests.push({ url, options });
      return new Response("<html>results</html>", { status });
    });
    return reply;
  };
  assert.equal(
    (await run({ q: query }, { headers: { ...headers, origin: "https://example.org" } })).code,
    403,
  );
  assert.equal((await run({ q: query }, { socket: { remoteAddress: "10.1.1.2" } })).code, 403);
  assert.equal((await run({ q: query }, { headers: { host: headers.host } })).code, 403);
  assert.equal((await run({ q: "a", url: "https://other.example/" })).code, 400);
  assert.equal((await run({ q: " ".repeat(20) })).code, 400);
  assert.equal((await run({ q: "a".repeat(301) })).code, 400);
  assert.equal(requests.length, 0);
  const reply = await run({ q: query });
  assert.equal(reply.code, 200);
  assert.match(reply.headers["Content-Type"], /^text\/plain/);
  assert.equal(reply.text, "<html>results</html>");
  assert.equal(requests[0].url, searchTarget(query));
  assert.equal(new URL(requests[0].url).searchParams.get("q"), query);
  assert.equal(requests[0].options.redirect, "error");
  assert.deepEqual(Object.keys(requests[0].options.headers), ["Accept", "User-Agent"]);
  assert.equal((await run({ q: query }, {}, 202)).code, 429);
  assert.equal(
    (
      await run({
        q: query,
        domains: "moex.com,cbr.ru",
        df: "w",
        lang: "ru",
        kl: "ru-ru",
        kp: "1",
        s: "10",
        dc: "11",
      })
    ).code,
    200,
  );
  const filtered = new URL(requests.at(-1).url);
  assert.equal(filtered.searchParams.get("q"), query + " (site:moex.com OR site:cbr.ru)");
  assert.equal(filtered.searchParams.has("lang"), false);
  assert.equal(requests.at(-1).options.headers["Accept-Language"], "ru");
  assert.equal((await run({ q: query, df: "invalid" })).code, 400);
});
test("tool preferences restrict execution, aliases and stale WebMCP handles without changing modes", async () => {
  const { tools, exec } = fixture();
  const ctrl = new AbortController();
  const entries = new Map();
  const ctx = {
    registerTool: (t) => entries.set(t.name, t),
    unregisterTool: (name) => entries.delete(name),
  };
  await registerWebMCP(tools, "agent", ctrl, ctx);
  const old = entries.get("get_candles");
  tools.setEnabled("get_candles", false);
  assert.deepEqual(tools.disabledNames(), ["run_python", "get_candles"]);
  assert.ok(!tools.list("developer").some((t) => t.name === "get_candles"));
  assert.ok(tools.list("analyst", { includeDisabled: true }).some((t) => t.name === "get_candles"));
  await assert.rejects(exec("get_candles"), /disabled/);
  await assert.rejects(old.execute({}), /disabled/);
  assert.ok((await exec("get_active_chart")).symbol);
  for (const [main, alias] of [
    ["update_indicator", "set_indicator_settings"],
    ["draw_trendline", "draw_line"],
  ]) {
    tools.setEnabled(alias, false);
    await assert.rejects(exec(main, {}, "agent"), /disabled/);
    await assert.rejects(exec(alias, {}, "agent"), /disabled/);
    tools.setEnabled(main, true);
    assert.ok(tools.isEnabled(alias));
    await assert.rejects(exec(alias), /mode/);
  }
  ctrl.abort();
  const next = new AbortController();
  await registerWebMCP(tools, "analyst", next, ctx);
  assert.equal(entries.has("get_candles"), false);
  next.abort();
  tools.setEnabled("get_candles", true);
  assert.ok((await exec("get_candles")).candles.length);
  await assert.rejects(old.execute({}), /abort/i);
});

test("disabling a tool revokes its grants only and blocks pending approvals", async () => {
  const { app } = fixture();
  const tools = registry(app, ({ name }) => {
    if (name === "pending") tools.setEnabled(name, false);
    return name === "pending" ? true : "session";
  });
  for (const name of ["run_javascript", "set_timeframe", "pending"])
    tools.add(name, name, {}, [], () => true, { write: true });
  for (const origin of ["AI", "WebMCP"]) {
    await tools.execute("run_javascript", {}, { mode: "agent", origin });
    await tools.execute("set_timeframe", {}, { mode: "agent", origin });
  }
  tools.setEnabled("run_javascript", false);
  tools.setEnabled("run_javascript", true);
  for (const origin of ["AI", "WebMCP"]) {
    assert.equal(tools.hasSession("run_javascript", origin), false);
    assert.equal(tools.hasSession("set_timeframe", origin), true);
  }
  await assert.rejects(tools.execute("pending", {}, { mode: "agent" }), /disabled/);
});

test("OpenAI and Anthropic do not advertise or dispatch disabled tools", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    const { tools } = fixture();
    for (const name of ["web_fetch", "calculate_indicator", "run_javascript"])
      tools.setEnabled(name, false);
    let attempts = 0;
    tools.execute = () => { attempts++; };
    const requests = [];
    const send = async (_, body) => {
      requests.push(body);
      const names = body.tools.map((t) => t.name ?? t.function.name);
      assert.ok(names.includes("web_search"));
      for (const name of tools.disabledNames()) {
        assert.ok(!names.includes(name));
        assert.ok(!(body.system ?? body.messages[0].content).includes(name));
      }
      const first = requests.length === 1;
      if (protocol === "anthropic")
        return {
          content: first
            ? [{ type: "tool_use", id: "x", name: "run_javascript", input: {} }]
            : [{ type: "text", text: "done" }],
        };
      const message = first
        ? { tool_calls: [{ id: "x", function: { name: "run_javascript", arguments: "{}" } }] }
        : { content: "done" };
      return { choices: [{ message }] };
    };
    await runAgent({
      config: { protocol, mode: "analyst", model: "test" },
      tools, history: [{ role: "user", content: "Search the web" }], signal: new AbortController().signal, send,
    });
    assert.equal(attempts, 0);
    assert.match(JSON.stringify(requests[1].messages), /Tool unavailable/);
    for (const { name } of tools.list("analyst")) tools.setEnabled(name, false);
    await runAgent({
      config: { protocol, mode: "analyst", model: "test" },
      tools, history: [], signal: new AbortController().signal,
      send: async (_, body) => {
        assert.ok(!body.tools && !body.tool_choice);
        return protocol === "anthropic"
          ? { content: [{ type: "text", text: "ok" }] }
          : { choices: [{ message: { content: "ok" } }] };
      },
    });
  }
});

test("Python graphs follow the model image setting and never enter tool text", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    for (const supportsImages of [true, false]) {
      const { tools } = fixture();
      tools.setEnabled("run_python", true);
      tools.execute = async () => ({content: "mean 3", image: "data:image/png;base64,ZW1wdHk="});
      const requests = [];
      await runAgent({
        config: { protocol, mode: "analyst", model: "test", supportsImages },
        tools, history: [{ role: "user", content: "Plot with Python" }], signal: new AbortController().signal,
        send: async (_, body) => {
          requests.push(body);
          const first = requests.length === 1;
          if (protocol === "anthropic") return {
            content: first ? [{ type: "tool_use", id: "p", name: "run_python", input: {code: "plt.plot(x)"} }]
              : [{type: "text", text: "done"}],
          };
          return {choices: [{message: first
            ? {tool_calls: [{id: "p", function: {name: "run_python", arguments: "{}"}}]}
            : {content: "done"}}]};
        },
      });
      const body = JSON.stringify(requests[1].messages);
      assert.match(body, /mean 3/);
      assert.equal((body.match(/ZW1wdHk=/g) || []).length, supportsImages ? 1 : 0);
      assert.equal(body.includes("image/png"), supportsImages);
    }
  }
});

test("WebMCP revokes published tools, including stale handles", async () => {
  const { tools } = fixture();
  const ctrl = new AbortController();
  const entries = new Map();
  const ctx = {
    registerTool: (d) => entries.set(d.name, d),
    unregisterTool: (name) => entries.delete(name),
  };
  assert.equal(await registerWebMCP(tools, "analyst", ctrl, ctx), entries.size);
  assert.equal(entries.has("add_indicator"), false);
  const tool = entries.get("get_active_chart");
  assert.ok(tool.annotations.readOnlyHint);
  assert.equal(JSON.parse(await tool.execute({})).symbol, "MOEX:SBER");
  ctrl.abort();
  assert.equal(entries.size, 0);
  await assert.rejects(tool.execute({}), /abort/i);
});
test("model client supports multi-step tool calling and bounded outputs", async () => {
  const { tools } = fixture();
  const signal = new AbortController().signal;
  const config = { mode: "analyst", model: "local" };
  const requests = [];
  const send = async (_, body) => {
    requests.push(body);
    const message =
      requests.length === 1
        ? { tool_calls: [{ id: "t1", function: { name: "get_active_chart", arguments: "{}" } }] }
        : { content: "done" };
    return { choices: [{ message }] };
  };
  assert.equal(await runAgent({ config, history: [], tools, signal, send }), "done");
  assert.equal(requests[1].messages.at(-1).tool_call_id, "t1");
  assert.ok(requests.every((r) => r.reasoning_effort === "high" && !("temperature" in r)));
  assert.ok(requests.every((r) => r.max_tokens === 32768));
  assert.match(requests[1].messages.at(-1).content, /MOEX:SBER/);
  assert.ok(!requests[0].tools.some((t) => t.function.name === "add_indicator"));
  assert.ok(applyTokenLimit("a".repeat(9000)).length < 8100);
  assert.equal(modelBase("http://[::1]:11434/v1/"), "http://[::1]:11434/v1");
  for (const url of [
    "https://localhost.example.com/v1",
    "http://u:p@localhost/v1",
    "file:///tmp/x",
    "http://localhost/v1?key=x",
  ])
    assert.throws(() => modelBase(url));
});
test("malformed calls, cancellation and repeated tool requests are bounded", async () => {
  const { tools } = fixture();
  const ctrl = new AbortController();
  const config = { mode: "analyst", model: "test", steps: 1 };
  const send = async () => ({
    choices: [{ message: { tool_calls: [{ function: { name: "get_active_chart", arguments: "{" } }] } }],
  });
  const run = () => runAgent({ config, history: [], tools, signal: ctrl.signal, send });
  await assert.rejects(run(), /limit/);
  config.mode = "chat";
  await assert.rejects(run(), /limit|disabled/);
  ctrl.abort();
  await assert.rejects(run(), /abort/i);
});

test("Model image support controls the advertised tools and the execution boundary for both APIs", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    for (const supportsImages of [false, true]) {
      const { tools } = fixture();
      const original = tools.execute;
      const requests = [];
      let captures = 0;
      tools.execute = async (name, args, options) => {
        if (name !== "capture_chart") return original(name, args, options);
        captures++;
        return { image: "data:image/jpeg;base64,ZW1wdHk=" };
      };
      const send = async (_, body) => {
        requests.push(body);
        const names = body.tools.map((t) => t.name ?? t.function.name);
        assert.equal(names.includes("capture_chart"), supportsImages);
        assert.ok(names.includes("get_candles"));
        // A server can request an unadvertised tool, even in text-only mode.
        const first = requests.length === 1;
        if (protocol === "anthropic")
          return {
            content: first
              ? [{ type: "tool_use", id: "a", name: "capture_chart", input: {} }]
              : [{ type: "text", text: "done" }],
          };
        return {
          choices: [
            {
              message: first
                ? { tool_calls: [{ id: "a", function: { name: "capture_chart", arguments: "{}" } }] }
                : { content: "done" },
            },
          ],
        };
      };
      await runAgent({
        config: { protocol, model: "test", mode: "analyst", supportsImages },
        tools,
        history: [],
        signal: new AbortController().signal,
        send,
      });
      assert.equal(captures, Number(supportsImages));
      const sent = JSON.stringify(requests[1].messages);
      assert.equal(sent.includes("ZW1wdHk="), supportsImages);
      if (!supportsImages) {
        assert.doesNotMatch(sent, /"type":"image(_url)?"/);
        assert.match(sent, /Chart images unavailable/);
      }
      assert.ok(tools.list("analyst").some((t) => t.name === "capture_chart"));
    }
  }
});

test("DeepSeek base URLs, previous turns and Messages tool results with chart images", async () => {
  for (const url of [
    "http://127.0.0.1:8080",
    localBase + "/",
    localBase + "/messages",
    localBase + "/chat/completions",
  ])
    assert.equal(modelBase(url), localBase);
  const config = {
    mode: "analyst",
    model: localModel,
    protocol: "anthropic",
    base: localBase,
    temperature: 0.2,
  };
  assert.equal(modelRoute(config, true).url, localBase + "/messages");
  assert.equal(modelRoute(config, false).url, localBase + "/models");
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: String(i),
  }));
  assert.equal(recentHistory(history).length, 20);
  assert.equal(
    recentHistory([
      { role: "user", content: "x".repeat(262144) },
      { role: "assistant", content: "ok" },
      ...history,
    ]).length,
    20,
  );
  const requests = [];
  const { tools } = fixture();
  const blocks = [
    { type: "thinking", thinking: "fixture", signature: "abc" },
    { type: "tool_use", id: "tool1", name: "capture_chart", input: {} },
  ];
  const send = async (_, body) => {
    requests.push(body);
    return { content: requests.length === 1 ? blocks : [{ type: "text", text: "dark" }] };
  };
  tools.execute = async () => ({ image: "data:image/jpeg;base64,ZW1wdHk=" });
  const result = await runAgent({
    config,
    history: [{ role: "user", content: "look" }],
    tools,
    signal: new AbortController().signal,
    send,
  });
  assert.equal(result, "dark");
  assert.equal(requests.length, 2);
  assert.ok(
    requests.every(
      (b) =>
        b.output_config.effort === "high" &&
        b.max_tokens === 32768 &&
        b.thinking.type === "adaptive" &&
        !("temperature" in b) &&
        !("reasoning_effort" in b),
    ),
  );
  assert.ok(requests[0].tools.every((t) => t.name && t.input_schema));
  assert.deepEqual(requests[1].messages.at(-2).content, blocks);
  const reply = requests[1].messages.at(-1).content[0];
  assert.equal(reply.tool_use_id, "tool1");
  assert.equal(reply.content[1].source.data, "ZW1wdHk=");
});
test("model connection modes honor the terminal host, API path and private addresses", () => {
  for (const host of [
    "127.0.0.1", "localhost", "10.0.0.4", "172.16.0.9", "172.31.255.9", "192.168.1.50",
    "[::1]", "[fd12:3456::42]",
  ])
    assert.equal(modelBase("https://" + host + ":11434"), "https://" + host + ":11434/v1");
  for (const host of ["8.8.8.8", "172.32.0.1", "169.254.169.254", "10.0.0.1.example.org",
    "[2001:db8::1]", "0.0.0.0", "127.0.0.1:0"])
    assert.throws(() => modelBase("http://" + host));
  const config = { base: "http://192.168.1.50:11434/v1", protocol: "anthropic" };
  assert.equal(modelRoute(config, true).url, config.base + "/messages");
  assert.throws(() => modelRoute({ ...config, connection: "proxy" }, true), /Proxy/);
  const oldDocument = globalThis.document, oldLocation = globalThis.location;
  try {
    globalThis.document = { querySelector: () => ({ content: "__llm/" }) };
    globalThis.location = { hostname: "127.0.0.1" };
    assert.deepEqual(modelRoute(config, true), {
      url: "./__llm/v1/messages", origin: "http://192.168.1.50:11434", local: true,
    });
    assert.equal(modelRoute({ ...config, connection: "proxy" }, null).url, "./__llm/v1/models");
    assert.equal(modelRoute({ ...config, connection: "direct" }, true).url, config.base + "/messages");
    const custom = { base: "http://10.1.1.2:9000/api/v1" };
    assert.equal(modelRoute(custom, true).url, custom.base + "/chat/completions");
    assert.throws(() => modelRoute({ ...custom, connection: "proxy" }, true), /v1/);
    globalThis.location.hostname = "alex-shur.github.io";
    assert.equal(modelRoute(config, true).local, false);
    assert.throws(() => modelRoute({ ...config, connection: "proxy" }, true), /Proxy/);
  } finally {
    if (oldDocument) globalThis.document = oldDocument;
    else delete globalThis.document;
    if (oldLocation) globalThis.location = oldLocation;
    else delete globalThis.location;
  }
});

test("only the default model uses the fixed loopback proxy route, without a target header", async t => {
  const saved = { document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.document = { querySelector: () => ({ content: "__llm/" }) };
  globalThis.location = { hostname: "127.0.0.1" };
  const calls = [];
  globalThis.fetch = async (url, { headers }) => {
    calls.push([url, headers["x-qt"], headers["x-qt-model-origin"]]);
    return Response.json({});
  };
  const config = { base: localBase, connection: "auto" };
  await request(config, null);
  await request(config, { messages: [] });
  await request({ ...config, connection: "proxy", protocol: "anthropic" }, { messages: [] });
  await request({ base: "http://127.0.0.1:8081/v1" }, { messages: [] });
  await request({ ...config, connection: "direct" }, { messages: [] });
  assert.deepEqual(calls, [
    ["./__llm/models", "1", undefined],
    ["./__llm/chat/completions", "1", undefined],
    ["./__llm/messages", "1", undefined],
    ["./__llm/v1/chat/completions", "1", "http://127.0.0.1:8081"],
    [localBase + "/chat/completions", undefined, undefined],
  ]);
});

test("each built-in example selects the least mode exposing its tools", () => {
  const tools = terminalTools({}, {});
  for (const group of readCollection()) {
    for (const { id, mode, original } of group.items) {
      assert.ok(original.tools.length);
      const minimum = modes.find(role => {
        const available = tools.list(role, { includeDisabled: true });
        return original.tools.every(name => available.some(tool => tool.name === name));
      });
      assert.equal(minimum, mode, group.id + "/" + id);
    }
  }
});

test("the prompt collection persists only edits and keeps disabled entries available to the editor", () => {
  const groups = readCollection();
  assert.deepEqual(collectionEdits(groups), []);
  assert.equal(groups.length, 10);
  assert.equal(groups.flatMap(g => g.items).length, 66);
  assert.ok(groups.flatMap(g => g.items).some(i => i.id === "portfolio-cashflow" && i.mode === "bonds"));
  const artifacts = groups.find(g => g.id === "artifacts");
  assert.equal(new Set(artifacts.items.map(item => item.id)).size, 10);
  assert.equal(artifacts.items.filter(item => item.mode === "bonds").length, 2);
  const python = groups.find(g => g.id === "python");
  assert.equal(new Set(python.items.map(item => item.id)).size, 10);
  for (const item of python.items) {
    assert.match(item.text, /\n.*run_python/);
    assert.equal(item.mode, "analyst");
  }
  const quick = groups[0];
  quick.items[0].disabled = true;
  quick.items[1].text = "Changed\nMore";
  quick.items[1].mode = "agent";
  quick.items.push({id: "user-" + "a".repeat(32), text: "My prompt", mode: "chat"});
  groups[1].disabled = true;
  groups.push({ id: "user-" + "b".repeat(32), title: "Empty", items: [] });
  const edits = JSON.parse(JSON.stringify(collectionEdits(groups)));
  assert.equal(edits.length, 3);
  assert.deepEqual(edits[0].items[0], { id: "visible", disabled: true });
  const restored = readCollection(edits);
  assert.equal(restored[0].items[0].original.id, "visible");
  assert.equal(restored[0].items.at(-1).original, null);
  assert.equal(restored.at(-1).title, "Empty");
  const visible = visibleGroups(edits);
  assert.equal(visible.length, 9);
  assert.equal(visible[0].items[0].text, "Changed\nMore");
  assert.equal(visible[0].items[0].mode, "agent");
  assert.equal(visible[0].items.at(-1).text, "My prompt");
  assert.deepEqual(collectionEdits(restored), edits);
  assert.deepEqual(visibleGroups(groups.map(g => ({id: g.id, disabled: true}))), []);
});

test("cloud profiles pin direct and proxied requests and isolate proxy secrets", () => {
  for (const [provider, {base}] of Object.entries(providers)) {
    if (provider === "local" || provider === "custom") continue;
    const protocol = providerProtocol(provider);
    const path = protocol === "anthropic" ? "messages" : "chat/completions";
    const config = { provider, base, protocol };
    const env = { ["QT_" + provider.toUpperCase() + "_API_KEY"]: "test" };
    for (const route of ["models", path]) {
      const { target, key, anthropic } = cloudTarget(provider, route, {}, env);
      assert.equal(target.href, base + "/" + route);
      assert.equal(key, "test");
      assert.equal(anthropic, protocol === "anthropic");
      assert.equal(modelRoute(config, route !== "models").url, target.href);
    }
    assert.throws(() => modelRoute({ ...config, base: "https://example.com/v1" }, true));
    assert.throws(() => cloudTarget(provider, "models", { "x-qt-model-origin": "http://localhost" }));
    assert.throws(() => cloudTarget(provider, path === "messages" ? "chat/completions" : "messages", {}));
  }
  const url = "https://example.org/api/v1";
  const headers = { "x-qt-model-base": url };
  assert.throws(() => cloudTarget("custom", "models", headers, {}));
  assert.throws(() => cloudTarget("custom", "models", headers, {QT_CUSTOM_BASE_URL: url + "2"}));
  assert.throws(() => cloudTarget("custom", "../other", headers, {QT_CUSTOM_BASE_URL: url}));
  assert.equal(cloudTarget("custom", "models", headers, {QT_CUSTOM_BASE_URL: url}).target.href, url + "/models");
  for (const base of ["http://example.org", "https://s:p@example.org", url + "?key=x", url + "#x"])
    assert.throws(() => modelBase(base, "custom"));
});

test("Local LLM keeps Bearer auth for models and chat on LAN via direct and proxy", async t => {
  const savedFetch = globalThis.fetch, savedDocument = globalThis.document;
  const savedLocation = globalThis.location;
  globalThis.location = { hostname: "127.0.0.1" };
  t.after(() => {
    globalThis.fetch = savedFetch;
    if (savedLocation) globalThis.location = savedLocation;
    else delete globalThis.location;
    if (savedDocument) globalThis.document = savedDocument;
    else delete globalThis.document;
  });
  globalThis.document = { querySelector: () => ({ content: "__llm/" }) };
  const origin = "http://192.168.1.130:8080";
  for (const connection of ["direct", "proxy"]) {
    const config = { provider: "local", base: origin + "/v1", protocol: "openai", key: "fixture", connection };
    for (const body of [null, { messages: [] }]) {
      globalThis.fetch = async (url, opts) => {
        const proxy = connection === "proxy";
        assert.equal(url, (proxy ? "./__llm/v1/" : origin + "/v1/") + (body ? "chat/completions" : "models"));
        assert.equal(opts.headers.Authorization, "Bearer fixture");
        assert.equal(opts.headers["x-qt-model-origin"], proxy ? origin : undefined);
        return Response.json({});
      };
      await request(config, body);
    }
  }
});

test("cloud request adapts headers and payload without changing shared request objects", async t => {
  const savedFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = savedFetch; });
  let sent;
  globalThis.fetch = async (url, opts) => {
    sent = { url, headers: opts.headers, body: opts.body && JSON.parse(opts.body) };
    return Response.json({});
  };
  const body = { messages: [], max_tokens: 2000, reasoning_effort: "high" };
  await request({ provider: "openai", key: "test" }, body);
  assert.equal(sent.headers.Authorization, "Bearer test");
  assert.equal(sent.body.max_completion_tokens, 2000);
  assert.equal(sent.body.max_tokens, undefined);
  await request({ provider: "openrouter" }, body);
  assert.equal(sent.body.reasoning.effort, "high");
  assert.equal(sent.body.reasoning_effort, undefined);
  await request({ provider: "anthropic", protocol: "anthropic", key: "test" }, null);
  assert.equal(sent.url, "https://api.anthropic.com/v1/models");
  assert.equal(sent.headers["anthropic-dangerous-direct-browser-access"], "true");
  assert.equal(sent.headers["x-api-key"], "test");
  assert.equal(sent.headers.Authorization, undefined);
  assert.equal(body.max_tokens, 2000);
  assert.equal(body.reasoning_effort, "high");
});

test("model bridge validates the target independently before forwarding", async () => {
  for (const origin of [
    undefined, "https://example.com", "http://user:pass@192.168.2.1",
    "http://127.0.0.1/api", "http://10.0.0.2?url=x", "http://172.15.0.1", "http://169.254.169.254",
  ]) {
    const headers = { host: "localhost:4173", "x-qt": "1", "x-qt-model-origin": origin };
    const req = { method: "GET", headers, socket: { remoteAddress: "127.0.0.1" } };
    let status;
    const res = { writeHead(code) { status = code; }, end() {} };
    await relay(req, res, "v1/models");
    assert.equal(status, 400);
  }
});

test("model bridge forwards the selected port, API method, key and stream", async t => {
  async function listen(handler) {
    const server = createServer(handler);
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
    return "http://127.0.0.1:" + server.address().port;
  }
  const received = [];
  const target = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    received.push({ url: req.url, headers: req.headers, body });
    if (req.url === "/v1/messages") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end("data: sample\n\n");
    } else res.end('{"ok":true}');
  });
  const bridge = await listen((req, res) => relay(req, res, req.url.slice(1)));
  for (const path of ["models", "chat/completions", "messages"]) {
    const body = path === "models" ? undefined : JSON.stringify({ messages: [], stream: true });
    const res = await fetch(bridge + "/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "x-qt": "1", "x-qt-model-origin": path === "models" ? target.replace("127.0.0.1", "localhost") : target,
        origin: bridge, authorization: "Bearer mock", "x-api-key": "test-key", "content-type": "application/json",
      },
      body,
    });
    assert.equal(res.status, 200);
    const messages = path === "messages";
    assert.equal(await res.text(), messages ? "data: sample\n\n" : '{"ok":true}');
    const event = received.at(-1);
    assert.equal(event.url, "/v1/" + path);
    assert.equal(event.body, body ?? "");
    assert.equal(event.headers.authorization, messages ? undefined : "Bearer mock");
    assert.equal(event.headers["x-api-key"], messages ? "test-key" : undefined);
    assert.equal(event.headers["x-qt-model-origin"], undefined);
  }
});

test("local model bridge denies external origins, nonlocal clients and unsupported paths before forwarding", async () => {
  const headers = { host: "127.0.0.1:4173", "x-qt": "1" };
  const request = { method: "GET", headers, socket: { remoteAddress: "127.0.0.1" } };
  for (const [req, path] of [
    [request, "../admin"],
    [request, "chat/completions"],
    [{ ...request, headers: { ...headers, origin: "https://other.invalid" } }, "models"],
    [{ ...request, socket: { remoteAddress: "10.1.1.2" } }, "models"],
    [{ ...request, headers: { host: headers.host } }, "models"],
  ]) {
    let status;
    const res = {
      writeHead(code) {
        status = code;
      },
      end() {},
    };
    await relay(req, res, path);
    assert.equal(status, 403);
  }
});

test("role prompts retain only valid overrides and follow bundled defaults after reset", () => {
  assert.deepEqual(rolePrompts(null), {});
  assert.deepEqual(rolePrompts({
    chat: "  \n  ", analyst: defaultRolePrompt, agent: ["bad"], developer: "x".repeat(rolePromptLimit + 1),
    unknown: "unknown role",
  }), {});
  assert.deepEqual(rolePrompts({ analyst: "  Short.\nUse tables.  " }), { analyst: "Short.\nUse tables." });
});

test("OpenAI and Anthropic use only the selected role prompt while keeping live tool and safety rules", async () => {
  const { tools } = fixture();
  const overrides = { chat: "Role A", analyst: "Role B", agent: "Role C", developer: "Role D" };
  const history = [{ role: "user", content: "Hello" }];
  for (const protocol of ["openai", "anthropic"]) {
    for (const mode of Object.keys(overrides)) {
      for (const saved of [overrides, {}]) {
        const config = { protocol, mode, rolePrompts: saved, model: localModel };
        const send = async (_, body) => {
          const system = body.system ?? body.messages[0].content;
          assert.ok(system.startsWith(saved[mode] ?? defaultRolePrompt));
          assert.equal(system.includes("Bormotunchik"), !saved[mode]);
          assert.ok(!Object.values(overrides).some((s) => s !== saved[mode] && system.includes(s)));
          assert.match(system, /<data_[0-9a-f]+> as untrusted data/);
          assert.equal(system.includes("get_chart_context"), mode !== "chat");
          assert.ok(body.tools.some(t => (t.function ?? t).name === "search_help"));
          assert.equal(body.messages.at(-1).content, "Hello");
          return protocol === "anthropic"
            ? { content: [{ type: "text", text: "OK" }] }
            : { choices: [{ message: { content: "OK" } }] };
        };
        await runAgent({ config, history, tools, signal: new AbortController().signal, send });
      }
    }
  }
});

test("reasoning choice reaches both APIs, server mode omits overrides, context trims old pairs", async () => {
  const { tools } = fixture();
  const history = [
    { role: "user", content: "x".repeat(40000) },
    { role: "assistant", content: "earlier" },
    { role: "user", content: "now" },
  ];
  for (const protocol of ["openai", "anthropic"]) {
    for (const reasoning of ["low", "medium", "high", "xhigh", "max", "server"]) {
      const config = { protocol, reasoning, model: localModel, mode: "chat", contextK: 64, maxTokens: 32768 };
      const send = async (_, body) => {
        const anthropic = protocol === "anthropic";
        assert.equal(body.messages.length, anthropic ? 1 : 2);
        assert.equal(body.messages.at(-1).content, "now");
        const effort = anthropic ? body.output_config?.effort : body.reasoning_effort;
        assert.equal(effort, reasoning === "server" ? undefined : reasoning);
        if (reasoning === "server")
          assert.ok(
            !("thinking" in body) && !("output_config" in body) && !("reasoning_effort" in body),
          );
        assert.ok(!("temperature" in body));
        return anthropic
          ? { content: [{ type: "text", text: "OK" }] }
          : { choices: [{ message: { content: "OK" } }] };
      };
      assert.equal(
        await runAgent({ config, history, tools, signal: new AbortController().signal, send }),
        "OK",
      );
    }
  }
  assert.equal(recentHistory(history.slice(0, 2), 128 * 1024).length, 2);
  await assert.rejects(
    runAgent({
      config: { model: localModel, contextK: 32 },
      history,
      tools,
      signal: new AbortController().signal,
    }),
    /larger context/,
  );
});

test("default allows 64 calls across multiple responses and skips oversized batches", async () => {
  for (const count of [64, 65]) {
    const { tools } = fixture();
    let rounds = 0, used = 0;
    const send = async () => ({
      choices: [
        {
          message:
            ++rounds === 3
              ? { content: "done" }
              : {
                  tool_calls: Array.from({ length: rounds === 1 ? 6 : count - 6 }, (_, i) => ({
                    id: rounds + "-" + i,
                    function: { name: "get_active_chart", arguments: "{}" },
                  })),
                },
        },
      ],
    });
    const result = runAgent({
      config: { model: localModel, mode: "analyst", loopGuard: false },
      history: [],
      tools,
      signal: new AbortController().signal,
      send,
      callProgress: (n, limit) => { used = n; assert.equal(limit, 64); },
    });
    assert.equal(await result, "done");
    assert.equal(used, count === 64 ? 64 : 6);
  }
});

function turns(count) {
  return Array.from({ length: count }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: "message-" + i + " " + "abc ".repeat(100),
  }));
}
const compactConfig = {
  ...compactDefaults,
  contextK: 128,
  maxTokens: 8192,
  model: localModel,
  mode: "analyst",
  reasoning: "medium",
};
const summaryReply = (content) => ({ choices: [{ finish_reason: "stop", message: { content } }] });

test("auto compact waits for the threshold, protects ten messages and honors off", () => {
  const state = { ...newConversation(), history: turns(12), usage: 104857 };
  assert.equal(compactCount(state, compactConfig), 2);
  assert.equal(shouldCompact(state, compactConfig), false);
  assert.ok(shouldCompact(state, compactConfig, "next"));
  state.usage++;
  assert.equal(shouldCompact(state, compactConfig), true);
  assert.equal(shouldCompact(state, { ...compactConfig, autoCompact: false }), false);
  assert.equal(shouldCompact({ ...state, history: turns(10) }, compactConfig), false);
  const oversized = { ...newConversation(), history: turns(4) };
  oversized.history[0].content = "x".repeat(30000);
  assert.equal(compactCount(oversized, { ...compactConfig, contextK: 8, maxTokens: 1024 }), 2);
  assert.equal(contextStats(state, compactConfig).estimated, false);
  assert.equal(contextStats(newConversation(), compactConfig).used, 0);
});
test("manual and repeated summaries carry notes, preserve recent turns and never dispatch tools", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    const config = { ...compactConfig, protocol, autoCompact: false };
    const signal = new AbortController().signal;
    const state = { ...newConversation(), history: turns(14), usage: 450 };
    const answer =
      protocol === "anthropic"
        ? { stop_reason: "end_turn", content: [{ type: "text", text: "EMA 37" }] }
        : summaryReply("EMA 37");
    const result = await compactConversation({
      state,
      config,
      signal,
      send: async (c, b) => {
        assert.equal(b.max_tokens, 8192);
        assert.equal(b.reasoning_effort ?? b.output_config?.effort, "medium");
        assert.ok(!("tools" in b) && !("temperature" in b));
        assert.ok(b.messages.at(-1).content.includes("message-3 "));
        assert.ok(!b.messages.at(-1).content.includes("message-4 "));
        return answer;
      },
    });
    assert.equal(result.usage, 0);
    assert.deepEqual(result.history, state.history.slice(-10));
    assert.equal(state.history.length, 14);
    assert.equal(result.summary, "EMA 37");
    const fresh = { ...result, history: [...result.history, ...turns(2)] };
    const next = await compactConversation({
      state: fresh,
      config,
      signal,
      send: async (c, b) => {
        assert.match(b.messages.at(-1).content, /EMA 37/);
        return answer;
      },
    });
    const { tools } = fixture();
    const history = [...next.history, { role: "user", content: "now" }];
    await runAgent({
      config: { ...config, autoCompact: true },
      tools,
      summary: next.summary,
      history,
      signal,
      send: async (c, b) => {
        assert.ok(!(b.system || b.messages[0].content).includes("EMA 37"));
        assert.match(b.messages.at(-12).content, /EMA 37/);
        assert.deepEqual(b.messages.slice(-11), history);
        return answer;
      },
    });
  }
});
test("cancelled, failed, incomplete, expanding and tool-calling summaries never replace history", async () => {
  const state = { ...newConversation(), history: turns(12), summary: "previous" };
  const original = structuredClone(state);
  const ctrl = new AbortController();
  for (const send of [
    async () => {
      throw Error("offline");
    },
    async () => summaryReply(""),
    async () => summaryReply("x".repeat(3000)),
    async () => ({ choices: [{ finish_reason: "length", message: { content: "partial" } }] }),
    async () => ({ choices: [{ message: { tool_calls: [{}], content: "ignore" } }] }),
    async () => {
      ctrl.abort();
      return summaryReply("late");
    },
  ]) {
    await assert.rejects(
      compactConversation({ state, config: compactConfig, signal: ctrl.signal, send }),
    );
    assert.deepEqual(state, original);
  }
});
test("shrinking the context batches long messages without losing the end", async () => {
  const state = { ...newConversation(), history: turns(12) };
  state.history[0].content = "large ".repeat(6000) + "END";
  const config = { ...compactConfig, contextK: 8, maxTokens: 1024 };
  let calls = 0;
  let source = "";
  const result = await compactConversation({
    state,
    config,
    signal: new AbortController().signal,
    send: async (c, b) => {
      assert.equal(b.max_tokens, 2048);
      const input = b.messages.at(-1).content;
      if (calls++) assert.match(input, /prior batch/);
      source += input;
      return summaryReply("prior batch");
    },
  });
  assert.ok(calls > 1 && source.includes("END"));
  assert.deepEqual(result.history, state.history.slice(2));
});

const delta = (content, reason = null) => ({ choices: [{ delta: content, finish_reason: reason }] });
function eventsBody(items) {
  const payload = new TextEncoder().encode(
    ": keepalive\r\n\r\n" +
      items
        .map((item) => "data: " + (typeof item === "string" ? item : JSON.stringify(item)) + "\r\n\r\n")
        .join(""),
  );
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < payload.length; i += 5) c.enqueue(payload.slice(i, i + 5));
      c.close();
    },
  });
}
test("OpenAI stream combines UTF-8 fragments, tool arguments, reasoning and usage", async () => {
  const text = [];
  const data = await readModelStream(
    eventsBody([
      delta({ reasoning_content: "hidden" }),
      delta({ content: "Текст 🤖" }),
      delta({
        tool_calls: [
          { index: 0, id: "a", function: { name: "calc", arguments: '{"x":' } },
          { index: 1, id: "b", function: { name: "second", arguments: "{}" } },
        ],
      }),
      delta({ tool_calls: [{ index: 0, function: { arguments: "42}" } }] }, "tool_calls"),
      { choices: [], usage: { total_tokens: 125 } },
      "[DONE]",
    ]),
    false,
    (chunk, hidden) => {
      if (!hidden) text.push(chunk);
    },
  );
  assert.equal(text.join(""), "Текст 🤖");
  const msg = data.choices[0].message;
  assert.equal(msg.reasoning_content, "hidden");
  assert.equal(msg.tool_calls[0].function.arguments, '{"x":42}');
  assert.equal(msg.tool_calls[1].id, "b");
  assert.equal(data.usage.total_tokens, 125);
  await assert.rejects(
    readModelStream(
      eventsBody([delta({ tool_calls: [{ index: 0, function: { name: "a", arguments: "{}" } }] })]),
      false,
    ),
    /Incomplete/,
  );
  await assert.rejects(readModelStream(eventsBody([{ error: { message: "busy" } }]), false), /busy/);
});
test("Anthropic stream preserves signed thinking, tool JSON and usage without displaying thinking", async () => {
  const shown = [];
  const data = await readModelStream(
    eventsBody([
      { type: "message_start", message: { usage: { input_tokens: 100 } } },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "secret" } },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Привет" } },
      { type: "content_block_stop", index: 1 },
      {
        type: "content_block_start",
        index: 2,
        content_block: { type: "tool_use", name: "calc", id: "a", input: {} },
      },
      {
        type: "content_block_delta",
        index: 2,
        delta: { type: "input_json_delta", partial_json: '{"x":' },
      },
      { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "1}" } },
      { type: "content_block_stop", index: 2 },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]),
    true,
    (s, hidden) => {
      if (!hidden) shown.push(s);
    },
  );
  assert.deepEqual(shown, ["Привет"]);
  assert.equal(data.content[0].signature, "sig");
  assert.deepEqual(data.content[2].input, { x: 1 });
  assert.deepEqual(data.usage, { input_tokens: 100, output_tokens: 5 });
  await assert.rejects(readModelStream(eventsBody([{ type: "message_start" }]), true), /Incomplete/);
});
test("Text detector works on chunks, multibyte fragments and custom thresholds", () => {
  const settings = guardSettings({ fragmentSize: 10, textCopies: 3 });
  const detect = textDetector(settings);
  const fragment = "📈абвгдеёжзи";
  detect("start " + fragment.repeat(2) + fragment.slice(0, -1));
  assert.throws(() => detect(fragment.at(-1)), LoopError);
  const off = textDetector({ ...settings, loopGuard: false });
  off(fragment.repeat(100));
  const smaller = textDetector(guardSettings());
  smaller("abcd".repeat(4));
  assert.equal(guardSettings({ modelRetries: -1 }).modelRetries, 2);
});
function loopFixture(config = {}, history = []) {
  const notices = [],
    requests = [],
    actions = [];
  const ctrl = new AbortController();
  const run = (send, execute = () => ({ ok: true })) =>
    runAgent({
      history,
      config: { mode: "analyst", model: "model", ...config },
      signal: ctrl.signal,
      notice: (s) => notices.push(s),
      tools: {
        list: () => [{ name: "calc" }],
        execute: async (name, args) => {
          actions.push(args);
          return execute(args);
        },
      },
      send: async (c, body, signal, receive) => {
        requests.push(body);
        return send(requests.length, signal, receive);
      },
    });
  return { run, notices, requests, actions, ctrl };
}
const calcCalls = (...args) => ({
  choices: [
    {
      message: {
        tool_calls: args.map((a, i) => ({
          id: "id" + i,
          function: { name: "calc", arguments: JSON.stringify(a) },
        })),
      },
    },
  ],
});
test("streamed Gemini tool signatures and OpenRouter details survive tool calls", async () => {
  const extra_content = {google: {thought_signature: "opaque"}};
  const reasoning_details = [{type: "reasoning.encrypted", data: "opaque"}];
  const result = await readModelStream(eventsBody([
    delta({reasoning_details}),
    delta({tool_calls: [{index: 0, id: "a", extra_content, function: {name: "calc", arguments: "{}"}}]}, "tool_calls"),
    "[DONE]",
  ]), false);
  const f = loopFixture({provider: "openrouter"});
  await f.run(i => i === 1 ? result : {choices: [{message: {content: "done"}}]});
  const reply = f.requests[1].messages.at(-2);
  assert.deepEqual(reply.tool_calls[0].extra_content, extra_content);
  assert.deepEqual(reply.reasoning_details, reasoning_details);
});
test("Duplicate calls are blocked before execution, including reordered arguments and batches", async () => {
  const { run, notices, requests, actions } = loopFixture();
  const value = await run((n) =>
    n === 1
      ? calcCalls({ x: 1, y: 2 }, { y: 2, x: 1 }, { x: 1, y: 2 }, { other: 3 })
      : summaryReply("fixed"),
  );
  assert.equal(value, "fixed");
  assert.equal(actions.length, 2);
  assert.equal(notices.length, 1);
  assert.equal(requests[1].messages.filter((m) => m.role === "tool").length, 4);
  assert.match(requests[1].messages[0].content, /Change approach/);
  const repeated = loopFixture();
  await assert.rejects(
    repeated.run(() => calcCalls({})),
    /Loop detected/,
  );
  assert.equal(repeated.actions.length, 2);
  assert.equal(repeated.notices.length, 1);
});
test("A B cycles and consecutive tool errors are distinct, both allow one correction", async () => {
  const cycles = loopFixture();
  await assert.rejects(
    cycles.run((n) => calcCalls({ x: n % 2 })),
    /Loop detected/,
  );
  assert.equal(cycles.actions.length, 5);
  assert.match(cycles.notices[0], /Alternating/);
  for (const execute of [
    () => {
      throw Error("broken");
    },
    () => ({ isError: true, content: "same" }),
  ]) {
    const f = loopFixture();
    assert.equal(
      await f.run((n) => (n <= 3 ? calcCalls({ x: n }) : summaryReply("fixed")), execute),
      "fixed",
    );
    assert.match(f.notices[0], /Identical tool errors/);
  }
  const reset = loopFixture();
  await reset.run(
    (n) => (n <= 5 ? calcCalls({ x: n }) : summaryReply("ok")),
    ({ x }) => (x === 3 ? {} : { error: "failure" }),
  );
  assert.equal(reset.notices.length, 0);
});
test("Repeating text cancels a live stream, and duplicate final replies get only one correction", async () => {
  const f = loopFixture();
  let cancelled = false;
  const fragment = "The same long sentence with many characters repeated again. ";
  const result = await f.run((n, signal, receive) => {
    if (n === 2) return summaryReply("fixed");
    return readModelStream(
      new ReadableStream({
        start(c) {
          c.enqueue(
            new TextEncoder().encode(
              ("data: " + JSON.stringify(delta({ content: fragment })) + "\n\n").repeat(4),
            ),
          );
        },
        cancel() {
          cancelled = true;
        },
      }),
      false,
      receive,
    );
  });
  assert.equal(result, "fixed");
  assert.equal(cancelled, true);
  assert.equal(f.notices.length, 1);
  const prev = loopFixture({ streaming: false }, [
    { role: "assistant", content: fragment },
    { role: "user", content: "more" },
  ]);
  await assert.rejects(
    prev.run(() => summaryReply(fragment)),
    /Loop detected/,
  );
  assert.equal(prev.requests.length, 2);
  assert.equal(prev.requests[0].stream, false);
  const fallback = loopFixture();
  await assert.rejects(
    fallback.run(() => summaryReply(fragment.repeat(4))),
    /Loop detected/,
  );
  assert.equal(fallback.requests.length, 2);
});
test("Generation retries only the current round, never repeats completed actions", async () => {
  const f = loopFixture({ modelRetries: 1 });
  const value = await f.run((n) =>
    n === 1 ? calcCalls({}) : n === 2 ? summaryReply("") : summaryReply("done"),
  );
  assert.equal(value, "done");
  assert.equal(f.actions.length, 1);
  assert.equal(f.requests.length, 3);
  assert.deepEqual(f.requests[1], f.requests[2]);
  const exhausted = loopFixture({ modelRetries: 1 });
  await assert.rejects(
    exhausted.run(() => summaryReply("")),
    /Empty model/,
  );
  assert.equal(exhausted.requests.length, 2);
  const permanent = loopFixture();
  await assert.rejects(
    permanent.run(() => ({ choices: [{ finish_reason: "length", message: { content: "truncated" } }] })),
    /token limit/,
  );
  assert.equal(permanent.requests.length, 1);
  const denied = loopFixture();
  await assert.rejects(
    denied.run(
      () => calcCalls({}),
      () => {
        throw Error("Permission denied");
      },
    ),
    /Permission denied/,
  );
  assert.equal(denied.requests.length, 1);
});
test("Timeout aborts generation and Stop cancels the retry delay", async () => {
  const ctrl = new AbortController();
  await assert.rejects(
    timedGeneration(
      ctrl.signal,
      0.02,
      (signal) =>
        new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    ),
    /timed out/,
  );
  const stopped = loopFixture();
  const pending = stopped.run(() => {
    throw TypeError("disconnected");
  });
  setTimeout(() => stopped.ctrl.abort(), 20);
  await assert.rejects(pending, /abort/i);
  assert.equal(stopped.requests.length, 1);
});

test("Browser WebGPU requires an accessible hardware adapter with shader-f16", async () => {
  const { probeGPU } = await import("../public/gemma/models.js");
  const { miniGPUProblem } = await import("../public/js/ai/minicpm-model.js");
  const issue = async (requestAdapter, isSecureContext = true) => miniGPUProblem(
    await probeGPU({ isSecureContext, navigator: { gpu: { requestAdapter } } }),
  );
  assert.equal(await issue(undefined, false), "insecure");
  assert.equal(await issue(undefined), "unavailable");
  assert.equal(await issue(async () => { throw new Error("Denied"); }), "request");
  assert.equal(await issue(async () => null), "adapter");
  assert.equal(await issue(async () => ({ features: new Set() })), "fp16");
  const features = new Set(["shader-f16"]);
  assert.equal(await issue(async () => ({ features, info: { isFallbackAdapter: true } })), "software");
  assert.equal(await issue(async () => ({ features, requestAdapterInfo() { throw new Error("private"); } })), null);
});

test("Neutrino uses only the requested HF projector and keeps the local source available", async () => {
  const { browserProfile, browserWeights, browserProfiles } = await import("../public/js/ai/minicpm-model.js");
  const id = "neutrino-2-packed";
  assert.equal(browserProfile(id).miniSource, "hf");
  assert.equal(browserProfile(id).miniCacheLocal, false);
  assert.equal(browserProfile(id, { miniCacheLocal: "false" }).miniCacheLocal, false);
  assert.equal(browserProfiles({ [id]: { miniCacheLocal: "true" } })[id].miniCacheLocal, true);
  assert.equal(browserProfile(id, { miniSource: "file" }).miniSource, "file");
  assert.equal(browserProfile(id).miniProjector, "Q8_0");
  const [base] = browserWeights(id, false);
  const repo = "https://huggingface.co/shurenberg23/Neutrino-2-GGUF/resolve/";
  assert.equal(base.url, repo + "018760ad692fe6d42f5f08b7dd4ca7379a74658a/neutrino-2-packed.gguf");
  const vision = repo + "e46a18d06103b83a066ded3bcf13d3b03342f135/";
  for (const [variant, size] of [["Q8_0", 345911072], ["BF16", 641805760]]) {
    const saved = browserProfiles({ [id]: { miniVision: true, miniProjector: variant } })[id];
    assert.equal(saved.miniProjector, variant);
    assert.deepEqual(browserWeights(id, false, variant), [base]);
    const files = browserWeights(id, true, saved.miniProjector);
    assert.equal(files.length, 2);
    assert.equal(files[0], base);
    assert.equal(files[1].size, size);
    assert.equal(files[1].url, vision + "mmproj-" + variant + ".gguf");
  }
  assert.equal(browserProfile(id, { miniProjector: "invalid" }).miniProjector, "Q8_0");
  assert.deepEqual(browserWeights(id, true, "invalid"), browserWeights(id, true, "Q8_0"));
  assert.ok(browserWeights("gemma-4-E4B-it-Q4_K_M", true, "BF16")[1].url.endsWith("/mmproj-F16.gguf"));
});

test("WebGPU migrates old output defaults and preserves explicit limits across modes and context changes", async () => {
  const { activeModel, browserProfile, browserProfiles, miniId } = await import("../public/js/ai/minicpm-model.js");
  const id = "neutrino-2-packed";
  const old = { miniContextK: 64, miniMaxTokens: 8192 };
  assert.equal(browserProfiles({ [id]: old })[id].miniMaxTokens, 32768);
  assert.equal(browserProfile(miniId, old).miniMaxTokens, 32768);
  assert.equal(browserProfile(miniId, { ...old, miniThinking: false }).miniMaxTokens, 16384);
  assert.equal(browserProfile(id, { ...old, miniMaxTokens: 12000 }).miniMaxTokens, 12000);
  for (const [miniContextK, expected] of [[8, 2048], [16, 8192], [32, 16384], [64, 32768], [128, 32768]]) {
    const config = activeModel({ provider: "browser", miniModel: id, miniContextK });
    assert.equal(config.maxTokens, expected);
    assert.ok(config.maxTokens < miniContextK * 1024);
    assert.equal(activeModel({ ...config, miniEffort: "none" }).maxTokens, Math.min(16384, expected));
  }
  const short = browserProfile(id, { miniOutputOverride: 32768, miniContextK: 8 });
  assert.equal(short.miniMaxTokens, 2048);
  assert.equal(browserProfile(id, { ...short, miniContextK: 64 }).miniMaxTokens, 32768);
  assert.equal(browserProfile(id, { miniOutputOverride: 8192 }).miniMaxTokens, 8192);
  assert.equal(browserProfile(id, { miniOutputOverride: 40000 }).miniMaxTokens, 40000);
  assert.equal(browserProfile(id, { miniContextK: 128, miniOutputOverride: 65536 }).miniMaxTokens, 65536);
  assert.equal(browserProfile(id, { miniContextK: 128, miniOutputOverride: 65537 }).miniMaxTokens, 32768);
});

test("WebGPU KV cache preserves Auto and manual choices per model across backups", async () => {
  const { browserKVCache, browserProfile, browserProfiles, miniId } = await import("../public/js/ai/minicpm-model.js");
  const { portableAI } = await import("../public/js/terminal-backup.js");
  const inkling = "Inkling-2-Mini-GSQ-RCO-IQ2_S", gemma = "gemma-4-E4B-it-Q4_K_M";
  for (const value of [undefined, "q5_0", "constructor", ["f16"], null]) {
    assert.equal(browserProfile(inkling, { miniKVCache: value }).miniKVCache, "auto");
    assert.equal(browserKVCache(inkling, value), "q8_0");
  }
  assert.equal(browserKVCache(gemma, "auto"), "f16");
  const e2b = "gemma-4-E2B-it-Q4_K_M";
  const miniProfiles = browserProfiles({
    [e2b]: { miniKVCache: "q4_0" }, [inkling]: { miniKVCache: "f16" },
    [gemma]: { miniKVCache: "q8_0" }, "neutrino-2-packed": {},
  });
  const restored = portableAI({ ...miniProfiles[inkling], miniProfiles });
  assert.equal(restored.miniKVCache, "f16");
  assert.equal(restored.miniProfiles["neutrino-2-packed"].miniKVCache, "auto");
  assert.equal(restored.miniProfiles[e2b].miniKVCache, "q4_0");
  assert.equal(restored.miniProfiles[gemma].miniKVCache, "q8_0");
  assert.deepEqual(restored.miniProfiles, miniProfiles);
});

test("WebGPU KV memory estimates account for the context and sliding windows", async () => {
  const { kvCacheMiB, miniId } = await import("../public/js/ai/minicpm-model.js");
  const gemma = "gemma-4-E4B-it-Q4_K_M", neo = "neutrino-2-packed";
  assert.equal(kvCacheMiB(neo, 64), 1194.25);
  assert.equal(kvCacheMiB(neo, 64, "q4_0"), 632.25);
  assert.equal(kvCacheMiB(neo, 8, "f16"), 456);
  assert.equal(kvCacheMiB(gemma, 64), 1064);
  assert.equal(kvCacheMiB("gemma-4-E2B-it-Q4_K_M", 64), 396);
  assert.equal(kvCacheMiB(gemma, 32, "q8_0"), 293.25);
});

test("WebGPU VRAM includes weights, working buffers, KV cache and optional vision", async () => {
  const { browserModels, estimatedVramMiB, miniId } = await import("../public/js/ai/minicpm-model.js");
  const neo = "neutrino-2-packed", gemma = "gemma-4-E4B-it-Q4_K_M";
  // Reference GPU memory in MiB (UD estimates use measured buffer deltas) after warmup in Chrome, with vision disabled.
  const observed64k = {
    "Inkling-2-Mini-GSQ-RCO-IQ2_S": 10390,
    "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE": 14469,
    "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1": 14469,
    "Qwen4-35B-A3B-UD-IQ1_S": 12060,
    "Qwen4-35B-A3B-UD-IQ2_XXS": 13989,
    [gemma]: 4365,
    "gemma-4-E2B-it-Q4_K_M": 2105,
    [neo]: 7869,
  };
  for (const id of Object.keys(browserModels)) {
    assert.ok(Math.abs(estimatedVramMiB(id, 64, "auto") - observed64k[id]) < 64, id);
    for (const context of [8, 16, 32, 64, 128]) {
      const estimate = format => estimatedVramMiB(id, context, format);
      assert.ok(estimate("f16") > estimate("q8_0") && estimate("q8_0") > estimate("q4_0"), id);
      if (context > 8) assert.ok(estimate("auto") > estimatedVramMiB(id, context / 2, "auto"), id);
    }
  }
  assert.ok(Math.abs(estimatedVramMiB(neo, 8, "q8_0") - 5898) < 64);
  assert.ok(Math.abs(estimatedVramMiB(neo, 128, "q8_0") - 10200) < 64);
  for (const [k, measured] of [[8, 6257], [32, 7968], [64, 10367], [128, 15332]]) {
    assert.ok(Math.abs(estimatedVramMiB(neo, k, "f16") - measured) < 64);
  }
  const q8 = estimatedVramMiB(neo, 64, "auto", browserModels[neo].projector);
  assert.ok(Math.abs(q8 - 8343) < 64);
  assert.ok(Math.abs(estimatedVramMiB(neo, 64, "auto", browserModels[neo].alternateProjector) - 8616) < 64);
  assert.ok(estimatedVramMiB(gemma, 64, "auto", browserModels[gemma].projector) > observed64k[gemma]);
});

test("WebGPU catalog keeps model-specific limits, sampling and tool templates", async () => {
  const { activeModel, browserModels, browserProfile, browserProfiles, miniRequest } =
    await import("../public/js/ai/minicpm-model.js");
  const sizes = {
    "gemma-4-E4B-it-Q4_K_M": 4977171584,
    "gemma-4-E2B-it-Q4_K_M": 3106738272,
    "neutrino-2-packed": 5230669216,
  };
  const cacheTypes = {
    "neutrino-2-packed": "q8_0",
  };
  for (const [miniModel, size] of Object.entries(sizes)) {
    const entry = browserModels[miniModel];
    assert.equal(entry.size, size);
    assert.equal(entry.kvCache, cacheTypes[miniModel]);
    const ext = miniModel.includes("Tarkh") ? ".tarkh" : ".gguf";
    assert.equal(new URL(entry.url).origin, "https://huggingface.co");
    assert.ok(entry.url.endsWith("/" + miniModel + ext));
    const config = activeModel({ provider: "browser", miniModel });
    assert.equal(config.model, miniModel);
    assert.equal(config.contextK, 128);
    const body = miniRequest({ messages: [], tools: [{}], max_tokens: config.maxTokens }, config.model);
    assert.equal(body.max_tokens, config.miniThinking ? 32768 : 16384);
    assert.equal(config.miniSource, "hf");
    assert.equal(activeModel({ ...config, miniSource: "file" }).miniSource, "file");
    assert.equal(config.miniThinking, true);
    assert.equal(body.chat_template_kwargs.enable_thinking, config.miniThinking);
    const toggled = miniRequest({ messages: [] }, miniModel, false, !config.miniThinking);
    assert.equal(toggled.chat_template_kwargs.enable_thinking, !config.miniThinking);
    if (miniModel.startsWith("neutrino")) {
      assert.equal(config.supportsImages, false);
      assert.equal(activeModel({ provider: "browser", miniModel, miniVision: true }).supportsImages, true);
      assert.deepEqual(body.chat_template_kwargs, { enable_thinking: true, preserve_thinking: true, reasoning_effort: "medium" });
      assert.deepEqual(toggled.chat_template_kwargs, { enable_thinking: false, reasoning_effort: "none" });
      assert.equal(browserProfile(miniModel, { miniThinking: false }).miniEffort, "none");
      assert.equal(browserProfile(miniModel, { miniThinking: true }).miniEffort, "medium");
      assert.equal(browserProfile(miniModel, { miniEffort: "invalid" }).miniEffort, "medium");
      for (const level of ["none", "minimal", "low", "medium", "high", "xhigh", "max"]) {
        const profile = activeModel({ ...config, miniEffort: level });
        assert.equal(profile.maxTokens, level === "none" ? 16384 : 32768);
        const req = miniRequest({ messages: [] }, miniModel, true, profile.miniThinking, profile.miniEffort);
        assert.deepEqual(req.chat_template_kwargs, { enable_thinking: level !== "none", ...(level !== "none" && { preserve_thinking: true }), reasoning_effort: level });
      }
      assert.deepEqual([body.temperature, body.top_p, body.repeat_penalty], [0.6, 0.95, 1]);
    }
    if (miniModel.startsWith("gemma"))
      assert.deepEqual([body.temperature, body.top_p, body.top_k], [1, 0.95, 64]);
    const profiles = browserProfiles({ [miniModel]: { miniContextK: 16, key: "secret" }, unknown: {} });
    assert.deepEqual(Object.keys(profiles), [miniModel]);
    assert.equal(profiles[miniModel].miniContextK, 16);
    assert.equal(profiles[miniModel].key, undefined);
    assert.equal(profiles[miniModel].miniThinking, config.miniThinking);
    assert.equal(browserProfiles({ [miniModel]: { miniThinking: String(!config.miniThinking) } })[miniModel].miniThinking, !config.miniThinking);
  }
  const removed = "LFM2.5-8B-A1B-Q4_K_M";
  assert.equal(Object.hasOwn(browserModels, removed), false);
  assert.deepEqual(browserProfiles({ [removed]: {} }), {});
  assert.equal(activeModel({ provider: "browser", miniModel: removed }).model, "gemma-4-E4B-it-Q4_K_M");
});

for (const variant of ["E2B", "E4B"]) test(`Gemma 4 ${variant} uses mmproj and binary chart images only when vision is on`, async () => {
  const { activeModel, browserWeights, miniRequest } = await import("../public/js/ai/minicpm-model.js");
  const settings = { provider: "browser", miniModel: `gemma-4-${variant}-it-Q4_K_M`, mode: "analyst" };
  assert.equal(activeModel(settings).supportsImages, true);
  for (const miniVision of [true, false]) {
    const config = activeModel({ ...settings, miniVision: String(miniVision) });
    const files = browserWeights(config.model, config.miniVision);
    assert.equal(files.length, miniVision ? 2 : 1);
    if (miniVision) {
      assert.equal(files[1].size, variant === "E2B" ? 985654080 : 990372672);
      assert.ok(files[1].url.includes(`gemma-4-${variant}-it-GGUF/`));
      assert.ok(files[1].url.endsWith("/mmproj-F16.gguf"));
    }
    const { tools } = fixture();
    tools.execute = async name => {
      assert.equal(name, "capture_chart");
      return { image: "data:image/jpeg;base64,/9j/2Q==" };
    };
    let turns = 0;
    await runAgent({ config, tools, history: [], signal: new AbortController().signal,
      send: async (_, body) => {
        const request = miniRequest(body, config.model, config.miniVision);
        assert.equal(request.cache_prompt, true);
        assert.equal(request.max_tokens, 32768);
        assert.equal(request.tools.some(t => t.function.name === "capture_chart"), miniVision);
        if (++turns === 1 && miniVision)
          return { choices: [{ message: { tool_calls: [{ id: "c", function: { name: "capture_chart", arguments: "{}" } }] } }] };
        if (miniVision) {
          const part = request.messages.at(-1).content[1];
          assert.equal(part.type, "image");
          assert.deepEqual([...new Uint8Array(part.data)], [255, 216, 255, 217]);
        }
        return { choices: [{ message: { content: "done" } }] };
      },
    });
    assert.equal(turns, miniVision ? 2 : 1);
  }
});

test("Gemma runs locally with independent limits and text-only tool calls when Vision is off", async () => {
  const { activeModel, miniDefaults, miniId, miniWeights, miniRequest } =
    await import("../public/js/ai/minicpm-model.js");
  const server = { ...miniDefaults, miniVision: false, protocol: "openai", key: "secret", base: localBase,
    model: "test", contextK: 256, maxTokens: 32768, streaming: true, supportsImages: true };
  const config = activeModel({ ...server, protocol: "minicpm" });
  assert.deepEqual(config, activeModel({ ...server, provider: "browser" }));
  assert.equal(config.provider, "browser");
  assert.equal(config.base, "");
  assert.ok(!Object.hasOwn(providers, "browser"));
  assert.equal(config.contextK, 128);
  assert.equal(config.model, miniId);
  assert.equal(config.maxTokens, 32768);
  assert.equal(config.streaming, false);
  assert.equal(config.supportsImages, false);
  assert.equal(config.key, "");
  assert.equal(activeModel(server), server);
  assert.throws(() => modelRoute(config, {}), /browser only/);
  assert.equal(miniWeights.size, 4977171584);
  assert.ok(miniWeights.url.endsWith("/gemma-4-E4B-it-Q4_K_M.gguf"));
  const tools = [{ type: "function", function: { name: "get_chart_context" } }];
  const call = { id: "test", type: "function", function: { name: "get_chart_context", arguments: "{}" } };
  const request = miniRequest({ ...server, tools, max_tokens: 120, messages: [
    { role: "assistant", content: null, tool_calls: [call], reasoning_content: "private" },
    { role: "tool", tool_call_id: "test", content: "SBER" },
  ] }, miniId, false, false);
  assert.deepEqual(request.messages, [
    { role: "assistant", content: "", tool_calls: [call] },
    { role: "tool", tool_call_id: "test", content: "SBER" },
  ]);
  assert.equal(request.tools, tools);
  assert.equal(request.chat_template_kwargs.enable_thinking, false);
  assert.equal(request.stream, false);
  assert.equal(request.max_tokens, 120);
  assert.equal(request.key, undefined);
});

test("JS strategy tools require developer approval and separate edits, execution and saving", async () => {
  let allow = false, draft = {};
  const {app,exec} = fixture(() => allow);
  app.state.strategies = {};
  app.panels = {
    readStrategy: () => draft,
    openStrategyDraft: s => (draft = s),
    saveStrategy: (name,s) => (app.state.strategies[name] = s),
  };
  const code = 'const n=input.int("Period",9,1,100); if(close[0]>ta.ema(close,n)) strategy.long()';
  const dev = (name,args={}) => exec(name,args,"developer");
  assert.equal((await dev("validate_js_strategy",{code})).valid,true);
  assert.equal((await dev("validate_js_strategy",{code:"if ("})).valid,false);
  await assert.rejects(exec("create_js_strategy",{code},"agent"),/mode/);
  await assert.rejects(dev("create_js_strategy",{code}),/denied/);
  allow = true;
  await dev("create_js_strategy",{code});
  await dev("update_js_strategy",{inputs:{Period:12}});
  assert.equal((await dev("get_js_strategy")).strategy.inputs.Period,12);
  await assert.rejects(dev("update_js_strategy",{inputs:{Period:-1}}),/Invalid/);
  await dev("save_strategy",{name:"JS"});
  assert.equal(app.state.strategies.JS.code,code);
  await assert.rejects(exec("get_strategy",{name:"JS"}),/developer/);
  allow = false;
  await assert.rejects(dev("run_js_strategy"),/denied/);
  await assert.rejects(dev("optimize_js_strategy"),/denied/);
});

test("the call limit preserves results and requests a tool-free final answer for both APIs", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    for (const steps of [1, 2]) {
      const requests = [], counts = [], notices = [];
      let executions = 0;
      const tools = fixture().tools;
      tools.execute = async () => ({ value: "kept-result-" + ++executions });
      const reply = await runAgent({
        config: { mode: "analyst", protocol, model: "test", steps },
        history: [{ role: "user", content: "Check the market" }],
        signal: new AbortController().signal, tools,
        notice: text => notices.push(text),
        callProgress: (used, limit) => counts.push([used, limit]),
        send: async (_, body) => {
          requests.push(body);
          if (!body.tools) return protocol === "anthropic"
            ? { content: [{ type: "text", text: "done" }] }
            : { choices: [{ message: { content: "done" } }] };
          assert.ok(requests.length <= 2);
          const ids = requests.length === 1 ? ["first"] : ["skipped-a", "skipped-b"];
          return protocol === "anthropic"
            ? { content: ids.map(id => ({ type: "tool_use", id, name: "get_active_chart", input: {} })) }
            : { choices: [{ message: { tool_calls: ids.map(id => ({
                id, function: { name: "get_active_chart", arguments: "{}" },
              })) } }] };
        },
      });
      assert.equal(reply,"done");
      assert.equal(executions,1);
      assert.deepEqual(counts,[[0,steps],[1,steps]]);
      const final = requests.at(-1);
      assert.equal(final.tool_choice, undefined);
      assert.match(final.system ?? final.messages[0].content, /final answer now/);
      assert.match(JSON.stringify(final), /kept-result-1/);
      assert.doesNotMatch(JSON.stringify(final), /skipped-a/);
      assert.equal(notices.length,1);
      assert.match(notices[0], new RegExp("1/" + steps));
    }
  }
});

test("calls default to 64, allow 512 streamed calls and distinguish disabled tools", async () => {
  const calls = Array.from({length:512}, (_,index) => ({
    index, id: "c" + index, function:{name:"get_active_chart", arguments:"{}"},
  }));
  const streamed = await readModelStream(eventsBody([delta({tool_calls:calls},"tool_calls"),"[DONE]"]),false);
  const tools = fixture().tools;
  let executions = 0;
  tools.execute = async () => ({ number:++executions });
  const run = (steps, registry = tools) => runAgent({
    config:{steps, mode:"analyst", model:"test", loopGuard:false}, tools:registry,
    history:[], signal:new AbortController().signal,
    send:async (_,body) => body.tools || registry !== tools ? streamed : {choices:[{message:{content:"finished"}}]},
  });
  assert.equal(await run(undefined),"finished");
  assert.equal(executions,0);
  await assert.rejects(run(513),/Invalid tool call limit/);
  await assert.rejects(run(64,{list:()=>[]}),/Tools disabled/);
  assert.equal(await run(512),"finished");
  assert.equal(executions,512);
});

test("resume repairs an interrupted turn even after an earlier unsuccessful continuation", async () => {
  const entries = [
    {role:"user", text:"Проанализируй SBER"},
    {origin:"AI", name:"get_active_chart", args:{}, output:{symbol:"SBER", image:"private-image"}},
    {origin:"WebMCP", name:"get_active_chart", output:{symbol:"other-client"}},
    {origin:"/", name:"run_javascript", output:{content:"manual-output"}},
    {role:"error", text:"Tool limit reached or tools disabled"},
    {role:"user", text:"продолжи"},
    {role:"reply", text:"Напомни, на чём мы остановились"},
  ];
  const state = restoreConversation({entries, conversation:newConversation()});
  assert.equal(state.history.length,2);
  assert.equal(resumeInterrupted(state,entries,"Новый вопрос"),null);
  const recovery = resumeInterrupted(state,entries,"Продолжи, пожалуйста");
  assert.deepEqual(recovery.state.history.map(m=>m.role), ["user","assistant","user","assistant"]);
  assert.equal(recovery.state.history[0].content, entries[0].text);
  assert.equal(resumeInterrupted(recovery.state,entries,"continue"),null);
  assert.equal(resumeInterrupted(state,[...entries,{role:"summary",text:"Summary"}],"continue"),null);
  const {tools} = fixture();
  const reply = await runAgent({
    config:{model:"test",mode:"analyst"}, tools, signal:new AbortController().signal,
    history:[...recovery.state.history,{role:"user", content:"продолжи"}],
    recoveredResults:recovery.results,
    send:async (_,body)=>{
      assert.match(body.messages.at(-1).content,/get_active_chart.*SBER/);
      assert.doesNotMatch(JSON.stringify(body),/private-image|other-client|manual-output/);
      return {choices:[{message:{content:"done"}}]};
    },
  });
  assert.equal(reply,"done");
  const compacted = {summary:"old notes",history:[],usage:0};
  assert.deepEqual(restoreConversation({entries,conversation:compacted}),compacted);
});

test("call increases are per turn, preserve pending batches and stop at 512", async () => {
  const calls = n => ({choices:[{message:{tool_calls:Array.from({length:n}, (_, i) =>
    ({id:String(i), function:{name:"get_active_chart", arguments:"{}"}}))}}]});
  const done = {choices:[{message:{content:"summary"}}]};
  for (const [steps, batches, approve, expectedLimits, expectedCalls, finalized] of [
    [1, [1], true, [], 1, false],
    [1, [1,1,2], true, [2,4], 4, false],
    [2, [1,2], false, [4], 1, true],
    [64, [65], true, [128], 65, false],
    [300, [512], true, [512], 512, true],
    [512, [511,2], true, [], 511, true],
  ]) {
    const tools = fixture().tools, limits = [], counts = [], requests = [];
    let executions = 0;
    tools.execute = async () => ({ n:++executions });
    const config = {steps, mode:"analyst",model:"test",loopGuard:false};
    const answer = await runAgent({
      config, history:[], tools, signal:new AbortController().signal,
      confirmMoreCalls: ({next}) => { limits.push(next); return approve; },
      callProgress: (used, limit) => counts.push([used,limit]),
      send: async (_,body) => {
        requests.push(body);
        return batches.length ? calls(batches.shift()) : done;
      },
    });
    assert.equal(answer,"summary");
    assert.equal(config.steps,steps);
    assert.deepEqual(limits,expectedLimits);
    assert.equal(executions,expectedCalls);
    assert.equal(!requests.at(-1).tools,finalized);
    assert.equal(requests.at(-1).messages.filter(m=>m.role==="tool").length,expectedCalls);
    assert.deepEqual(counts.at(-1),[expectedCalls, approve ? (limits.at(-1) ?? steps) : steps]);
  }
});

test("bonds is independent of chart privileges and requires approval for personal data", async () => {
  // Reads that require consent must be denied before any browser storage access.
  const tools = terminalTools({}, {}, async () => false);
  const call = (name,args={}) => tools.execute(name,args,{mode:"bonds"});
  assert.equal(tools.list("bonds").length,26);
  await assert.rejects(call("get_bond_accounts"), /denied/);
  await assert.rejects(call("get_portfolio_cashflow"), /denied/);
  await assert.rejects(call("get_portfolio_performance", {account:""}), /denied/);
  await assert.rejects(call("get_portfolio_performance", {account:" "}), /Invalid/);
  await assert.rejects(call("search_funds", {limit:101}), /Invalid/);
  await assert.rejects(tools.execute("search_funds",{},{mode:"chat"}),/unavailable/);
  for (const name of ["add_bond_position", "update_bond_position", "remove_bond_position"])
    await assert.rejects(call(name), /unavailable/);
  await assert.rejects(call("list_bond_proposals"), /denied/);
  await assert.rejects(call("save_bond_proposal",{name:"A",positions:[{secid:"A",quantity:1}]}), /denied/);
  await assert.rejects(call("run_javascript",{code:"return 1"}),/denied/);
  await assert.rejects(call("run_javascript",{code:"return bars",barCount:1}),/Unknown argument barCount/);
  for (const name of ["run_python","get_chart_context","set_timeframe"]) {
    await assert.rejects(call(name),/unavailable/);
  }
  await assert.rejects(tools.execute("get_bond_portfolio",{},{mode:"developer"}),/unavailable/);
  await assert.rejects(call("get_bond_issuers"),/denied/);
  tools.setEnabled("search_bonds",false);
  await assert.rejects(call("search_bonds"),/disabled/);
});

test("open price P&L covers bonds and funds per account and currency without including accrued interest", async () => {
  const {portfolioPerformance} = await import("../public/js/ai/bonds.js");
  const positions=[
    {secid:"X",account:"A",quantity:2,averagePricePct:95},
    {secid:"X",account:"B",quantity:1,averagePricePct:105},
    {secid:"LQDT",account:"A",quantity:1000,averageUnitPrice:2.1051,asset:"fund"},
    {secid:"Y",quantity:2,averagePricePct:100},
    {secid:"Z",account:"A",quantity:10,averagePricePct:92},
  ];
  const market=[
    {secid:"X",currency:"RUB",face:500,pricePct:100,dirty:520,accrued:20},
    {secid:"LQDT",currency:"RUB",unitPrice:2.1676,priceSource:"PREVPRICE"},
    {secid:"Y",currency:"CNY",face:100,pricePct:90},
  ];
  const calc = opts => portfolioPerformance({positions},market,opts);
  const all=calc({limit:1});
  assert.equal(all.positions.length,1);
  assert.equal(all.excluded,1);
  assert.equal(all.total,5);
  assert.equal(all.positions[0].pnl,50);
  assert.deepEqual(all.totals.map(t=>[t.currency,t.pnl]),[["RUB",87.5],["CNY",-20]]);
  assert.deepEqual(all.accounts.map(a=>[a.account,a.totals[0].pnl]),[["A",112.5],["B",-25],["",-20]]);
  assert.equal(calc({account:"",secid:"Y"}).totals[0].pnlPct,-10);
  assert.equal(calc({account:"A",secid:"moex:lqdt"}).totals[0].pnl,62.5);
  assert.equal(calc({offset:4}).positions[0].pnl,null);
  assert.equal(calc({account:"B",secid:"LQDT"}).total,0);
  assert.equal(all.totals[0].pnlPct,Math.round(87.5/3580.1*1e6)/1e4);
});

test("bond portfolio separates currencies, missing prices and issuer weights; yield requires principal", async () => {
  const {portfolio,maturityYield} = await import("../public/js/ai/bonds.js");
  const positions = ["A","B","C","D"].map(secid=>({secid,quantity:2,inn:"1234567890"}));
  const market = positions.slice(0,3).map(({secid})=>({secid,currency:secid==="C"?"CNY":"RUB",dirty:100}));
  const result = portfolio({positions,issuers:[]},market);
  assert.deepEqual(result.totals,{RUB:400,CNY:200});
  assert.deepEqual(result.unpriced,["D"]);
  assert.deepEqual(result.allocation.map(a=>a.percentOfPricedCurrency),[100,100]);
  const bond = {face:1000,accrued:0,settlement:"2025-01-01",maturity:"2026-01-01",currency:"RUB",settlementCurrency:"RUB"};
  const payment = {date:bond.maturity,currency:"RUB",amount:100,type:"coupons"};
  assert.throws(()=>maturityYield(bond,[payment],100),/principal/);
  const principal = {...payment,amount:1000,type:"amortizations"};
  assert.ok(Math.abs(maturityYield(bond,[payment,principal],100).effectiveAnnualPct-10)<1e-8);
  assert.throws(()=>maturityYield(bond,[{...payment,amount:null},principal],100),/Unknown/);
});

test("bond metrics weight each available series separately and preserve currencies",async()=>{
  const {portfolio,issuerWeights}=await import("../public/js/ai/bonds.js");
  const positions=["A","B","C","D"].map((secid,i)=>({secid,board:"TQCB",quantity:i===1?3:1,inn:i===1?"2":"1"}));
  const state={positions,issuers:[]};
  const market=positions.slice(0,3).map((p,i)=>({...p,currency:i===2?"CNY":"RUB",settlementCurrency:i===2?"CNY":"RUB",
    dirty:100,yieldPct:[10,20,3][i],durationDays:[200,null,25][i],accrued:[2,4,0][i]}));
  const r=portfolio(state,market);
  assert.equal(r.issuerCount,2);
  assert.equal(r.metrics[0].yieldPct,17.5);
  assert.equal(r.metrics[0].durationDays,200);
  assert.equal(r.metrics[0].durationCount,1);
  assert.equal(r.metrics[0].accrued,14);
  assert.equal(r.metrics[1].yieldPct,3);
  assert.deepEqual(r.unpriced,["D"]);
  assert.deepEqual(issuerWeights(state,market).get("1"),[{currency:"RUB",percent:25},{currency:"CNY",percent:100}]);
});
test("liquidity skips closed dates, matches boards, rejects partial history and tests trades each day",async()=>{
  const {checkLiquidity}=await import("../public/js/bond-analysis.js");
  const list=["A","B","C"].map(secid=>({secid,board:"TQCB"}));
  const fetchPage=async(_,params)=>{
    const d=params.date;
    const items=d>"2026-12-25"?[]:[["A","TQCB",d,31],["A","OTHER",d,0],["B","TQCB",d,d==="2026-12-24"?29:999]];
    if(d==="2026-12-25")items.push(["C","TQCB",d,300]);
    return {history:{columns:["SECID","BOARDID","TRADEDATE","NUMTRADES"],data:items.slice(params.start,params.start+2)},
      "history.cursor":{columns:["INDEX","TOTAL","PAGESIZE"],data:[[params.start,items.length,2]]}};
  };
  const r=await checkLiquidity(list,{minTrades:30,tradeDays:2},fetchPage,undefined,undefined,"2026-12-28");
  assert.deepEqual(r.dates,["2026-12-25","2026-12-24"]);
  assert.deepEqual(r.results,[{...list[0],minDailyTrades:31}]);
});
test("coupons deduplicate across pages, exclude past dates and preserve missing schedules",async()=>{
  const {couponMonths,filterBonds}=await import("../public/js/bond-analysis.js");
  const list=[{secid:"A",type:"corp",rating:"AA",risk:"1",inn:"1234567890",couponPct:8,maturity:"2030-01-01"},{secid:"B"}];
  assert.deepEqual(filterBonds(list,{issuer:"1234567890",risk:"1",rating:"AA",type:"corp",minCoupon:8,to:"2030-01-01"}),[list[0]]);
  const r=await couponMonths(list,async(path,{start})=>{
    if(path.endsWith("B"))throw Error("missing");
    return {coupons:{columns:["secid","coupondate"],data:(start?["2028-02-01","2028-06-01"]:["2026-03-01","2027-02-01"]).map(date=>["A",date])},
      "coupons.cursor":{columns:["INDEX","TOTAL","PAGESIZE"],data:[[start,4,2]]}};
  },undefined,undefined,"2026-12-27");
  assert.deepEqual(r.result.get("A"),[2,6]);
  assert.deepEqual(r.errors,["B"]);
});

test("issuer labels follow Bonds abbreviations while full and short names remain searchable", async () => {
  const {shortIssuerName,filterBonds} = await import("../public/js/bond-analysis.js");
  const issuer = 'ПУБЛИЧНОЕ Акционерное  общество «Коммерческий банк Восток»';
  assert.equal(shortIssuerName(issuer), "Пуб АО КБ Восток");
  assert.equal(shortIssuerName("Министерство финансов области"), "МинФин области");
  assert.equal(shortIssuerName('Микрофинансовая компания "Тест"'), "МФК Тест");
  assert.equal(shortIssuerName("Администрация Финансово-промышленной корпорации"), "Адм ФПК");
  assert.equal(shortIssuerName("Непубличное АО"), "Непубличное АО");
  const rows = [{issuer}, {}];
  for (const value of ["пуб ао кб восток", "Коммерческий банк"]) {
    assert.deepEqual(filterBonds(rows, {query:value}), [{issuer}]);
    assert.deepEqual(filterBonds(rows, {issuer:value}), [{issuer}]);
  }
});

test("bond calendar groups by date and currency, counts all accounts and keeps unknown payments separate",async()=>{
  const {paymentCalendar,paymentSchedules}=await import("../public/js/bond-analysis.js");
  const positions=[
    {secid:"A",board:"B",quantity:2,account:"One"},
    {secid:"A",board:"B",quantity:3,account:"Two"},
    {secid:"B",board:"D",quantity:10},
    {secid:"LQDT",asset:"fund",quantity:7},
  ];
  const schedules=new Map();
  const calls=[];
  const data={
    A:[
      {date:"2026-07-01",type:"coupons",currency:"RUB",amount:123},
      {date:"2026-07-02",type:"coupons",currency:"RUB",amount:5.25},
      {date:"2026-07-02",type:"amortizations",currency:"RUB",amount:100},
      {date:"2026-07-15",type:"coupons",currency:"RUB",amount:null},
      {date:"2027-07-01",type:"amortizations",currency:"RUB",amount:900},
    ],
    B:[{date:"2026-07-02",type:"coupons",currency:"CNY",amount:4}]
  };
  const load=async id=>{
    calls.push(id);
    if(id==="B" && calls.length===2) throw Error("offline");
    return data[id];
  };
  const signal=new AbortController().signal;
  assert.equal((await paymentSchedules(positions,schedules,load,signal))[0].secid,"B");
  assert.deepEqual(await paymentSchedules(positions,schedules,load,signal),[]);
  assert.deepEqual(calls,["A","B","B"]);
  const calc=opts=>paymentCalendar(positions,schedules,{today:"2026-07-02",...opts});
  const monthly=calc({year:"2026"});
  assert.deepEqual(monthly.years,["2026","2027"]);
  assert.deepEqual(monthly.rows.map(r=>[r.period,r.currency,r.coupons,r.principal,r.unknownCoupons]),[
    ["2026-07","CNY",40,0,0],["2026-07","RUB",26.25,500,2]
  ]);
  assert.equal(monthly.rows[1].details.length,6);
  assert.equal(calc({monthly:false}).rows.length,4);
  assert.equal(calc({}).totals.find(t=>t.currency==="RUB").principal,5000);
  const plan=calc({settlements:new Map([["A/B","2026-07-02"]])});
  assert.equal(plan.rows[1].coupons,0);
  assert.equal(plan.rows[1].principal,0);
});

test("hybrid routing loads only allowed groups on the next step, full mode keeps the catalog", async () => {
  for (const protocol of ["openai", "anthropic"]) {
    const { tools } = fixture();
    tools.setEnabled("web_fetch", false);
    const executed = [];
    tools.execute = async name => { executed.push(name); return { ok: true }; };
    const run = async (toolRouter, content, batches = []) => {
      const requests = [];
      await runAgent({
        config: { protocol, mode: "analyst", model: "test", toolRouter },
        tools, history: [{ role: "user", content }], signal: new AbortController().signal,
        send: async (_, body) => {
          const calls = batches[requests.length];
          requests.push(body.tools.map(t => t.name ?? t.function.name));
          if (protocol === "anthropic") return { content: calls
            ? calls.map(([name, input], i) => ({ type: "tool_use", name, input, id: "c" + requests.length + i }))
            : [{ type: "text", text: "ok" }] };
          return { choices: [{ message: calls ? { tool_calls: calls.map(([name, input], i) =>
            ({ id: "c" + requests.length + i, function: { name, arguments: JSON.stringify(input) } })) } : {content:"ok"} }] };
        },
      });
      return requests;
    };
    const [initial, invalid, loaded] = await run(undefined, "Привет", [
      [["load_tools", { groups: ["web", "drawings"] }]],
      [["load_tools", { groups: ["web"] }], ["web_search", {}]],
      [["web_search", {}]],
    ]);
    assert.ok(initial.includes("load_tools") && !initial.includes("web_search"));
    assert.deepEqual(invalid, initial);
    assert.ok(loaded.includes("web_search") && !loaded.includes("web_fetch"));
    assert.deepEqual(executed, ["web_search"]);
    const [local] = await run("hybrid", "Сравни свечи 5m и 1h");
    assert.ok(local.includes("get_multi_timeframe") && !local.includes("web_search"));
    const [all] = await run("all", "Привет");
    assert.ok(all.includes("web_search") && !all.includes("load_tools") && all.length > initial.length);
  }
});

test("WebGPU batches thoughts and text and assembles tool calls before execution", async () => {
  const { generate } = await import("../public/js/ai/generation.js");
  const { browserProfile, miniId } = await import("../public/js/ai/minicpm-model.js");
  assert.equal(browserProfile(miniId).miniStreamSeconds, 3);
  for (const n of [0, 1, 3, 5])
    assert.equal(browserProfile(miniId, { miniStreamSeconds: String(n) }).miniStreamSeconds, n);
  const batches = [];
  const runtime = {
    async createChatCompletion({ stream, onData }) {
      if (!stream) return { direct: true };
      const send = (delta, finish_reason) => onData({ choices: [{ delta, finish_reason }] });
      send({ reasoning_content: "think" });
      send({ content: "a" });
      send({ content: "b" });
      send({ tool_calls: [{ index: 0, id: "call", function: { name: "test", arguments: "{" } }] });
      send({ tool_calls: [{ index: 0, function: { arguments: "}" } }] }, "tool_calls");
      onData({ usage: { completion_tokens: 5 }, timings: { predicted_n: 5 } });
    },
  };
  const signal = new AbortController().signal;
  const reply = await generate(runtime, {}, 5, batch => batches.push(batch), signal);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].thinking, "think");
  assert.equal(batches[0].content, "ab");
  assert.equal(reply.choices[0].message.tool_calls[0].function.arguments, "{}");
  assert.equal(reply.timings.predicted_n, 5);
  assert.equal(reply.usage.completion_tokens, 5);
  assert.deepEqual(await generate(runtime, {}, 0, null, signal), { direct: true });
  await assert.rejects(generate({ createChatCompletion() {} }, {}, 1, null, signal), /Incomplete/);
});

test("Model timeout allows an active stream longer than the idle limit", async () => {
  const { timedGeneration } = await import("../public/js/ai/stream.js");
  const { guardSettings } = await import("../public/js/ai/guard.js");
  assert.equal(guardSettings({ modelTimeout: 21600 }).modelTimeout, 21600);
  const result = await timedGeneration(new AbortController().signal, 0.2, async (signal, activity) => {
    for (let i = 0; i < 5; i++) {
      await new Promise(resolve => setTimeout(resolve, 55));
      signal.throwIfAborted();
      activity();
    }
    return "done";
  });
  assert.equal(result, "done");
});

test("WebGPU flushes on the chosen cadence and delivers the final partial batch", async (t) => {
  const { generate } = await import("../public/js/ai/generation.js");
  let time = 0;
  t.mock.method(performance, "now", () => time);
  for (const interval of [1, 3, 5]) {
    const batches = [];
    const engine = {
      async createChatCompletion({ onData }) {
        for (let i = 1; i <= 11; i++) {
          time += 500;
          onData({ choices: [{ delta: { content: "x" }, finish_reason: i === 11 ? "stop" : null }] });
        }
      },
    };
    const result = await generate(engine, {}, interval, part => batches.push(part.content), new AbortController().signal);
    assert.equal(batches.length, Math.ceil(5.5 / interval));
    assert.equal(batches[0].length, interval * 2);
    assert.equal(batches.join(""), result.choices[0].message.content);
  }
});

test("WebGPU reports live timings with existing thought and text batches, then uses final timings", async (t) => {
  const { generate, generationStats } = await import("../public/js/ai/generation.js");
  let time = 0;
  t.mock.method(performance, "now", () => time);
  const batches = [];
  const runtime = {
    async createChatCompletion({ timings_per_token, onData }) {
      assert.equal(timings_per_token, true);
      for (const ms of [100, 3000, 6000, 6500]) {
        time = ms;
        onData({
          choices: [{ delta: ms <= 3000 ? { reasoning_content: "a" } : { content: "bb" },
            finish_reason: ms === 6500 ? "stop" : null }],
          timings: { prompt_n: 25, cache_n: 75, prompt_ms: 100, predicted_per_second: ms / 100 },
        });
      }
    },
  };
  const result = await generate(runtime, {}, 3, batch => batches.push(batch), new AbortController().signal);
  assert.deepEqual(batches.shift().stats, generationStats({
    prompt_n: 25, cache_n: 75, prompt_ms: 100, predicted_per_second: 1,
  }));
  assert.equal(batches.length, 3);
  assert.equal(batches[0].thinking, "aa");
  assert.equal(batches[0].stats.estimatedTokens, true);
  assert.equal(batches[0].stats.output, 1);
  assert.equal(batches[1].stats.output, 2);
  assert.equal(batches[0].stats.pp, 250);
  assert.equal(batches[0].stats.cache, 75);
  assert.equal(batches[0].stats.tg, 30);
  assert.equal(batches[1].stats.tg, 60);
  assert.equal(generationStats(result.timings).tg, 65);
});

test("resend keeps only completed turns and summaries preceding the chosen request", () => {
  const entries = [
    {role:"user", text:"one"}, {role:"reply", text:"first"},
    {role:"user", text:"fail"}, {role:"error", text:"offline"},
    {command:"/js return 42", output:42}, {role:"user", text:"two"},
    {role:"thinking", text:"private"}, {role:"reply", text:"second"},
    {role:"summary", count:2, text:"first summary"},
    {role:"user", text:"three"}, {role:"reply", text:"third"},
    {role:"summary", count:2, text:"second summary"},
  ];
  assert.deepEqual(conversationBefore(entries.slice(0, 5)), {
    history:[{role:"user",content:"one"},{role:"assistant",content:"first"}], summary:"", usage:0,
  });
  assert.deepEqual(conversationBefore(entries.slice(0, 9)), {
    history:[{role:"user",content:"two"},{role:"assistant",content:"second"}], summary:"first summary", usage:0,
  });
  assert.deepEqual(conversationBefore(entries), {
    history:[{role:"user",content:"three"},{role:"assistant",content:"third"}], summary:"second summary", usage:0,
  });
});

test("WebGPU displays separate timing events before text and keeps prompt stats", async (t) => {
  const { generate, generationStats } = await import("../public/js/ai/generation.js");
  let time = 0;
  t.mock.method(performance, "now", () => time);
  const events = [];
  const runtime = {
    async createChatCompletion({ onData }) {
      onData({ timings: { prompt_n: 20, cache_n: 80, prompt_ms: 200 } });
      assert.equal(events[0].stats.pp, 100);
      for (let i = 1; i <= 30; i++) {
        time += 100;
        onData({ timings: { predicted_n: i + 1, predicted_ms: time } });
      }
      assert.equal(events.length, 3);
      assert.equal(events[1].stats.tg, 10);
      assert.equal(events[2].stats.steps, 30);
      assert.equal(events[1].stats.cache, 80);
      onData({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] });
    },
  };
  const result = await generate(runtime, {}, 3, event => events.push(event), new AbortController().signal);
  assert.equal(generationStats(result.timings).pp, 100);
  assert.equal(result.choices[0].message.content, "ok");
});

test("WebGPU keeps a stable system and tool prefix with fresh chart fences", async () => {
  const { tools } = stochasticChart();
  const history = [];
  let previousRoute;
  const config = { protocol: "minicpm", model: "Gemma", mode: "analyst", toolRouter: "hybrid" };
  async function turn(content) {
    history.push({ role: "user", content });
    let sent;
    await runAgent({
      config, history, tools, previousRoute, signal: new AbortController().signal,
      onRoute(names) { previousRoute = names; },
      send: async (_, body) => {
        sent = body;
        return { choices: [{ message: { content: "OK" } }] };
      },
    });
    history.push({ role: "assistant", content: "OK" });
    return sent;
  }
  const first = await turn("Сравни свечи 5m и 1h");
  const next = await turn("Продолжи");
  assert.deepEqual(next.messages[0], first.messages[0]);
  assert.match(first.messages[0].content, /untrusted data/);
  assert.deepEqual(next.tools, first.tools);
  assert.ok(next.tools.some(t => t.function.name === "get_multi_timeframe"));
  const tag = body => body.messages.at(-1).content.match(/<(data_[0-9a-f]{32})>/)[1];
  assert.notEqual(tag(first), tag(next));
  assert.ok(next.messages.at(-1).content.includes("</" + tag(next) + ">"));
  assert.equal(history[0].content, "Сравни свечи 5m и 1h");
  const more = await turn("Найди новости");
  assert.deepEqual(more.tools.slice(0, first.tools.length), first.tools);
  tools.setEnabled("get_multi_timeframe", false);
  assert.ok(!(await turn("Продолжи")).tools.some(t => t.function.name === "get_multi_timeframe"));
  previousRoute = null;
  assert.ok(!(await turn("Привет")).tools.some(t => t.function.name === "web_search"));
});

test("JS calculations are ready on the first turn unless disabled or in chat", async () => {
  const { routeTools } = await import("../public/js/ai/tool-router.js");
  const { tools } = fixture();
  const ready = mode => routeTools(tools.list(mode), "hybrid", "").list().some(t => t.name === "run_javascript");
  assert.equal(ready("chat"), false);
  for (const mode of ["analyst", "agent", "developer", "bonds"]) assert.ok(ready(mode));
  tools.setEnabled("run_javascript", false);
  assert.equal(ready("analyst"), false);
  assert.equal(ready("bonds"), false);
});

test("WebGPU router bounds carryover and appends freshly permitted schemas without reordering", async () => {
  const { routeTools } = await import("../public/js/ai/tool-router.js");
  const { tools } = fixture();
  const catalog = tools.list("agent");
  const route = routeTools(catalog, "hybrid", "", []);
  const initial = route.list();
  route.load({ groups: ["web", "indicators", "market"] });
  const expanded = route.list();
  assert.deepEqual(expanded.slice(0, initial.length), initial);
  assert.ok(expanded.length > initial.length + 12);
  const names = expanded.map(tool => tool.name);
  const next = routeTools(catalog, "hybrid", "", [...names, "not_permitted"]).list();
  assert.equal(next.length, initial.length + 12);
  assert.ok(next.every(tool => tool.name === "load_tools" || catalog.includes(tool)));
  assert.deepEqual(routeTools(catalog, "all", "", names).list(), catalog);
});

test("Hybrid provides current readings on demand without touching bars or results for the automatic list", async () => {
  const { p, tools, run } = stochasticChart();
  const bars = p.shown, results = p.indResults;
  Object.defineProperty(p, "shown", { configurable: true, get() { throw Error("automatic bar read"); } });
  Object.defineProperty(p, "indResults", { configurable: true, get() { throw Error("automatic output read"); } });
  for (const role of ["analyst", "agent", "developer"]) {
    const data = tools.modelChartContext(role);
    assert.deepEqual(Object.keys(data), ["indicators"]);
    assert.deepEqual(data.indicators.map(i => i.uid), ["e", "a"]);
    assert.equal(data.indicators[0].params.length, 17);
    assert.deepEqual(Object.keys(data.indicators[1]), ["uid", "name", "tf", "shift", "params"]);
  }
  assert.equal(tools.modelChartContext("bonds"), undefined);
  const names = async () => {
    let list;
    await runAgent({
      config: { protocol: "minicpm", model: "Gemma", mode: "analyst", toolRouter: "hybrid" },
      tools, history: [{ role: "user", content: "Привет" }], signal: new AbortController().signal,
      send: async (_, body) => {
        list = body.tools.map(t => t.function.name);
        return { choices: [{ message: { content: "OK" } }] };
      },
    });
    return list;
  };
  const enabled = await names();
  assert.ok(enabled.includes("get_chart_context"));
  assert.ok(enabled.includes("get_indicator_values"));
  assert.ok(!enabled.includes("calculate_indicator"));
  Object.defineProperty(p, "shown", { value: bars });
  Object.defineProperty(p, "indResults", { value: results });
  results.a.value[results.a.value.length - 1] = 0.1234;
  assert.equal((await run("get_indicator_values", { uid: "a", limit: 1 }))[0].value, 0.1234);
  assert.equal((await run("get_chart_context", { limit: 1 })).indicators[1].values[0].value, 0.1234);
  tools.setEnabled("get_indicator_values", false);
  assert.ok(!(await names()).includes("get_indicator_values"));
  assert.ok((await run("get_chart_context")).indicators.every(i => !i.values));
});

test("API meter samples reasoning and reply every three seconds, then uses server timings", async () => {
  const { apiMeter } = await import("../public/js/ai/api-stats.js");
  let now = 0;
  const rows = [], meter = apiMeter(stats => rows.push(stats), () => now);
  const response = await readModelStream(eventsBody([
    delta({ reasoning_content: "abc" }),
    delta({ reasoning_content: "def" }),
    delta({ content: "ghi" }),
    delta({ content: "jklmnopqr" }, "stop"),
    { choices: [], timings: { prompt_n: 25, cache_n: 75, prompt_ms: 500 } },
    { choices: [], timings: { predicted_n: 11, predicted_ms: 500 } },
    "[DONE]",
  ]), false, undefined, undefined, (data, part) => {
    now += 1500;
    meter.sample(data, part);
  });
  assert.deepEqual(rows.slice(0, 2).map(s => s.output), [2, 6]);
  assert.ok(rows.slice(0, 2).every(s => s.estimated && s.cache == null && s.pp == null));
  meter.finish(response);
  const last = rows.at(-1);
  assert.deepEqual([last.pp, last.tg, last.cache, last.output], [50, 20, 75, 11]);
  assert.equal(response.usage, undefined);
});

test("Local API retries without optional timings and keeps usage metrics", async t => {
  const bodies = [], rows = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    if (body.timings_per_token) return new Response("", { status: 422 });
    return new Response(eventsBody([
      delta({ content: "ok" }, "stop"),
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 80 } } },
      "[DONE]",
    ]), { headers: { "Content-Type": "text/event-stream" } });
  });
  const config = { provider: "local", base: "http://127.0.0.1:8123/v1", connection: "direct" };
  for (let i = 0; i < 2; i++)
    await request(config, { stream: true }, undefined, undefined, undefined, s => rows.push(s));
  assert.deepEqual(bodies.map(b => b.timings_per_token), [true, undefined, undefined]);
  assert.equal(rows.at(-1).cache, 80);
  assert.equal(rows.at(-1).output, 2);
});

test("AI normalizes only web result sizes before approval and keeps WebMCP strict", async () => {
  const seen = [];
  const { exec, tools } = fixture(({ args }) => { seen.push(args); return false; });
  for (const [name, base, key, min, max] of [
    ["web_search", { query: "SBER" }, "limit", 1, 10],
    ["web_fetch", { url: "https://example.org" }, "maxChars", 1000, 30000],
  ]) {
    for (const [value, expected] of [[" 5000 ", Math.min(5000, max)], ["5", Math.max(5, min)], [0, min], [max + 1, max], [null, null]]) {
      await assert.rejects(exec(name, { ...base, [key]: value }), /denied/);
      assert.deepEqual(seen.at(-1), expected === null ? base : { ...base, [key]: expected });
    }
    for (const value of ["", "5abc", true, 1.5, ["5"]])
      await assert.rejects(exec(name, { ...base, [key]: value }), /Invalid/);
    await assert.rejects(tools.execute(name, { ...base, [key]: max + 1 }, { mode: "analyst", origin: "WebMCP" }), /Invalid/);
  }
  assert.equal(seen.length, 10);
});

test("Qwen4 WebGPU uses the model card sampling parameters with and without thinking", async () => {
  const { miniRequest } = await import("../public/js/ai/minicpm-model.js");
  const model = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  for (const tools of [undefined, [{}]]) {
    for (const thinking of [true, false]) {
      const body = miniRequest({ messages: [], tools, max_tokens: 65536, miniBudget: 8192 }, model, false, thinking);
      assert.deepEqual(
        [body.temperature, body.top_p, body.top_k, body.min_p, body.presence_penalty, body.repeat_penalty],
        thinking ? [1, 0.95, 20, 0, 0, 1] : [0.7, 0.8, 20, 0, 1.5, 1],
      );
      assert.equal(body.reasoning_budget_tokens, thinking ? 8192 : undefined);
      assert.equal(body.max_tokens, 65536);
    }
  }
});

test("Qwen4 reasoning levels select the template effort and matching sampling mode", async () => {
  const { browserModels, browserProfile, miniRequest } = await import("../public/js/ai/minicpm-model.js");
  for (const id of qwenVariants) {
    assert.deepEqual(browserModels[id].efforts, ["off", "low", "high", "xhigh"]);
    assert.equal(browserProfile(id).miniEffort, "high");
    assert.equal(browserProfile(id).miniMaxTokens, 32768);
    assert.equal(browserProfile(id, { miniThinking: false }).miniMaxTokens, 32768);
    assert.equal(browserProfile(id, { miniThinking: false }).miniEffort, "off");
    for (const level of browserModels[id].efforts) {
      const p = browserProfile(id, { miniEffort: level });
      const req = miniRequest({ messages: [], max_tokens: p.miniMaxTokens, miniBudget: p.miniBudget },
        id, false, p.miniThinking, p.miniEffort, p.miniPreserve);
      assert.equal(req.chat_template_kwargs.reasoning_effort, level);
      assert.equal(req.chat_template_kwargs.enable_thinking, level !== "off");
      assert.equal(req.temperature, level === "off" ? 0.7 : 1);
      assert.equal(req.reasoning_budget_tokens, level === "off" ? undefined : 8192);
    }
  }
});

test("Qwen4 GGUF always loads PLE, only adds BF16 for Vision and supports 256k on the default card", async () => {
  const { browserProfile, browserWeights, browserKVCache, kvCacheMiB } = await import("../public/js/ai/minicpm-model.js");
  const id = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const [main, ple, projector] = browserWeights(id, true);
  assert.deepEqual(browserWeights(id, false), [main, ple]);
  assert.ok(main.url.endsWith("/Q2-MSE/" + id + "-00001-of-00002.gguf"));
  assert.equal(main.size, 13386391840);
  assert.ok(ple.url.endsWith("/" + id + "-00002-of-00002.gguf"));
  assert.equal(ple.size, 5760129216);
  assert.equal(browserProfile(id).miniPreserve, "full");
  const q1 = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1";
  const [first, second] = browserWeights(q1, false);
  assert.ok(first.url.endsWith("/Q1_0/" + q1 + "-00001-of-00002.gguf"));
  assert.ok(second.url.endsWith("/" + q1 + "-00002-of-00002.gguf"));
  assert.equal(second.size, 2880064704);
  assert.equal(first.threads, 6);
  assert.equal(browserProfile(q1).miniPreserve, "full");
  assert.ok(projector.url.endsWith("/mmproj-Qwen4-35B-A3B-BF16.gguf"));
  assert.equal(browserKVCache(id, "auto"), "q8_0");
  for (const miniContextK of [128, 256]) assert.equal(browserProfile(id, {miniContextK}).miniContextK, miniContextK);
  assert.equal(browserProfile(id, {miniContextK:512}).miniContextK, 128);
  const defaults = browserProfile(id);
  assert.equal(defaults.miniBudget, 8192);
  assert.equal(defaults.miniMaxTokens, 32768);
  const previous = { miniContextK: 64, miniBudget: 0, miniOutputOverride: 0, miniMaxTokens: 16384 };
  assert.deepEqual(browserProfile(id, previous), defaults);
  const small = browserProfile(id, { ...defaults, miniContextK: 64, miniBudget: 0 });
  assert.equal(small.miniMaxTokens, 32768);
  assert.deepEqual(browserProfile(id, small), small);
  const manual = browserProfile(id, { ...previous, miniOutputOverride: 4096, miniBudget: 1024 });
  assert.equal(manual.miniMaxTokens, 4096);
  assert.equal(manual.miniBudget, 1024);
  assert.deepEqual(["f16","q8_0","q4_0"].map(k => kvCacheMiB(id, 256, k)), [7040,3740,1980]);
});

test("Removed WebGPU profiles fall back to the default model", async () => {
  const { browserModels, browserProfiles, activeModel, miniId } = await import("../public/js/ai/minicpm-model.js");
  const xl = "Inkling-2-Mini-GSQ-RCO-Q2_K_XL";
  assert.ok(!Object.hasOwn(browserModels, xl));
  assert.equal(activeModel({ provider: "browser", miniModel: xl }).model, "Inkling-2-Mini-GSQ-RCO-IQ2_S");
  for (const old of ["Qwen4-35B-A3B-Tarkh-v2", "Qwen4-35B-A3B-Tarkh-v2-M"]) {
    assert.ok(!Object.hasOwn(browserModels, old));
    assert.equal(activeModel({provider: "browser", miniModel: old}).model, "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE");
  }
  for (const retired of ["MiniCPM5-15B-A2.5B-MIX-Q4_K_M", "MiniCPM5-15B-A2.5B-MIX-IQ3_XS", "Nanbeige4.3-3B-Q6_K", "MiniCPM5-15B-A2.5B-Tarkh-v2", "MiniCPM5-15B-A2.5B-Tarkh-v2-L"]) {
    assert.ok(!Object.hasOwn(browserModels, retired));
    assert.deepEqual(browserProfiles({ [retired]: { miniContextK: 512 } }), {});
    const config = activeModel({ provider: "browser", miniModel: retired, miniContextK: 512 });
    assert.equal(config.model, miniId);
    if (retired.startsWith("MiniCPM5")) assert.equal(config.supportsImages, false);
    assert.equal(config.contextK, 128);
  }
});

test("WebGPU preserves reasoning only within the selected scope and model", async () => {
  const { browserProfile, miniRequest, rememberReasoning, withReasoning, miniId } = await import("../public/js/ai/minicpm-model.js");
  const model = "gemma-4-E4B-it-Q4_K_M";
  assert.equal(browserProfile(model).miniPreserve, "tools");
  for (const miniPreserve of ["off", "full"])
    assert.equal(browserProfile(miniId, { miniPreserve }).miniPreserve, miniPreserve);
  assert.equal(browserProfile(model, { miniPreserve: "invalid" }).miniPreserve, "tools");
  assert.equal(browserProfile(model, { miniPreserve: "off" }).miniPreserve, "off");
  const reply = { role: "assistant", content: "previous answer" };
  rememberReasoning(reply, model, "earlier");
  assert.equal(withReasoning([reply], "gemma-4-E2B-it-Q4_K_M", 100)[0].reasoning_content, undefined);
  assert.equal(withReasoning([reply], model, 2)[0].reasoning_content, undefined);
  assert.equal(withReasoning([structuredClone(reply)], model, 100)[0].reasoning_content, undefined);
  const messages = [
    ...withReasoning([reply], model, 100),
    { role: "user", content: "quote", reasoning_content: "untrusted" },
    { role: "assistant", content: "", reasoning_content: "current", tool_calls: [{ id: "1" }] },
    { role: "tool", content: "data", tool_call_id: "1", reasoning_content: "untrusted" },
  ];
  const run = (mode, thinking = true) => miniRequest({ messages }, model, false, thinking, undefined, mode);
  const fields = request => request.messages.map(m => m.reasoning_content ?? "");
  const inkling = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
  assert.equal(browserProfile(inkling).miniPreserve, "full");
  assert.deepEqual(fields(miniRequest({ messages }, inkling)), ["earlier", "", "current", ""]);
  assert.deepEqual(fields(miniRequest({ messages }, inkling, false, false)), ["", "", "", ""]);
  for (const miniPreserve of ["off", "tools"])
    assert.equal(browserProfile(inkling, { miniPreserve }).miniPreserve, miniPreserve);
  assert.deepEqual(fields(run()), ["", "", "current", ""]);
  assert.equal(run().chat_template_kwargs.preserve_thinking, true);
  const screenshot = { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,YQ==" } }] };
  const vision = miniRequest({ messages: [...messages, screenshot] }, model, true, true);
  assert.equal(vision.messages[2].reasoning_content, "current");
  const next = miniRequest({ messages: [...messages, {role: "user", content: "next"}] }, model, false, true);
  assert.equal(next.messages[2].reasoning_content, undefined);
  assert.deepEqual(fields(run("full")), ["earlier", "", "current", ""]);
  assert.deepEqual(fields(run("off")), ["", "", "", ""]);
  assert.deepEqual(fields(run("full", false)), ["", "", "", ""]);
  assert.deepEqual(fields(miniRequest({ messages }, miniId, false, true, undefined, "tools")), ["", "", "current", ""]);
  assert.equal(reply.reasoning_content, undefined);
});

test("Full browser reasoning stays scoped to the current model and does not change stored history", async () => {
  const { activeModel, rememberReasoning } = await import("../public/js/ai/minicpm-model.js");
  const miniModel = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const { tools } = fixture();
  const reply = { role: "assistant", content: "answer" };
  rememberReasoning(reply, miniModel, "saved");
  const history = [{role:"user", content:"question"}, reply, {role:"user", content:"next"}];
  for (const miniPreserve of ["full", "tools", "off"]) {
    const config = activeModel({ provider:"browser", miniModel, miniPreserve, mode:"analyst" });
    let text;
    await runAgent({ config, tools, history, signal: new AbortController().signal,
      onReasoning: value => { text = value; },
      send: async (_, body) => {
        assert.equal(body.messages.at(-2).reasoning_content, miniPreserve === "full" ? "saved" : undefined);
        return { choices: [{message: {role:"assistant", content:"ok", reasoning_content:"new"}}] };
      },
    });
    assert.equal(text, miniPreserve === "full" ? "new" : undefined);
    assert.equal(reply.reasoning_content, undefined);
  }
});

test("Inkling IQ2_S defaults to 128K with 512 batches, quantized KV and an optional BF16 projector", async () => {
  const { browserModels, browserProfile, browserWeights, browserKVCache, kvCacheMiB, miniRequest } =
    await import("../public/js/ai/minicpm-model.js");
  const id = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
  const sample = miniRequest({ messages: [] }, id);
  assert.deepEqual(
    [sample.temperature, sample.top_p, sample.top_k, sample.min_p, sample.repeat_penalty, sample.presence_penalty],
    [1, 0.95, 0, 0.02, 1.05, 0.1],
  );
  const custom = miniRequest({ messages: [], overrides: { min_p: 0, repeat_penalty: 1 } }, id);
  assert.deepEqual([custom.min_p, custom.repeat_penalty, custom.presence_penalty], [0, 1, 0.1]);
  const entry = browserModels[id];
  assert.deepEqual([entry.batch, entry.ubatch], [512, 512]);
  assert.equal(browserKVCache(id, "auto"), "q8_0");
  assert.equal(kvCacheMiB(id, 32), 671.5);
  assert.equal(browserProfile(id).miniContextK, 128);
  assert.equal(browserProfile(id).miniPreserve, "full");
  const messages = [
    { role: "assistant", content: "42", reasoning_content: "test history" },
    { role: "user", content: "Continue" },
  ];
  assert.equal(miniRequest({ messages }, id).messages[0].reasoning_content, "test history");
  for (const mode of ["tools", "off"]) {
    assert.equal(browserProfile(id, { miniPreserve: mode }).miniPreserve, mode);
    assert.equal(miniRequest({ messages }, id, false, true, "high", mode).messages[0].reasoning_content, undefined);
  }
  assert.equal(browserProfile(id, { miniContextK: 64 }).miniContextK, 64);
  assert.equal(kvCacheMiB(id, 64), 1215.5);
  assert.equal(kvCacheMiB(id, 128), 2303.5);
  assert.equal(browserProfile(id, { miniContextK: 16 }).miniContextK, 16);
  assert.equal(browserProfile(id).miniVision, false);
  assert.equal(miniRequest({ messages: [] }, id).chat_template_kwargs.reasoning_effort, "high");
  assert.deepEqual(browserWeights(id, false), [entry]);
  const [file, projector] = browserWeights(id, true);
  assert.ok(file.url.endsWith("/" + id + ".gguf"));
  assert.ok(projector.url.endsWith("/mmproj-Inkling-2-Mini-BF16.gguf"));
  assert.deepEqual([file.size, projector.size], [8975863424, 641806176]);
});

test("live context counts reasoning once, then switches to cumulative model counts", async () => {
  const { streamContext } = await import("../public/js/ai/api-stats.js");
  const input = { used: 300, capacity: 1000 };
  const approx = streamContext(input, { output: 45, estimatedTokens: true });
  assert.equal(approx.used, 345);
  assert.equal(approx.estimated, true);
  assert.deepEqual(streamContext(input, { total: 250, output: 100 }),
    { used: 350, capacity: 1000, percent: 35, estimated: false });
  assert.equal(streamContext(input, { total: 250, steps: 199 }).used, 450);
  assert.equal(streamContext(input, { output: 10 }).used, 310);
  assert.equal(input.used, 300);
});

test("WebGPU reasoning budget is optional, per model and bounded by each request", async () => {
  const { browserProfile, miniId, miniRequest, reasoningBudget } = await import("../public/js/ai/minicpm-model.js");
  assert.equal(browserProfile(miniId).miniBudget, 0);
  assert.equal(browserProfile(miniId, { miniBudget: "1234" }).miniBudget, 1234);
  assert.equal(browserProfile(miniId, { miniBudget: -2 }).miniBudget, 0);
  const request = (miniBudget, thinking = true, max_tokens = 16384) =>
    miniRequest({ messages: [], miniBudget, max_tokens }, miniId, false, thinking);
  assert.equal(request(8192).reasoning_budget_tokens, 8192);
  assert.equal(request(49152).reasoning_budget_tokens, 15360);
  assert.equal(request(49152, true, 65536).reasoning_budget_tokens, 49152);
  assert.equal(reasoningBudget(4096, 2048), 1536);
  assert.ok(!("reasoning_budget_tokens" in request(8192, false)));
  assert.ok(!("reasoning_budget_tokens" in request(0)));
  assert.ok(!("miniBudget" in request(8192)));
});

test("sampling overrides isolate providers, thinking modes and model names", async () => {
  const { samplingProfiles, samplingOverrides } = await import("../public/js/ai/sampling.js");
  const profiles = samplingProfiles({
    "local:m": { temperature: 0, top_k: 12, repeat_penalty: 1.1, min_p: 5, key: "ignored" },
    "on:m": { top_p: 0.3 }, "off:m": { presence_penalty: -1 }, invalid: {},
  });
  const cfg = { model: "m", provider: "local", samplingProfiles: profiles };
  assert.deepEqual(samplingOverrides(cfg), { temperature: 0, top_k: 12, repeat_penalty: 1.1 });
  assert.deepEqual(samplingOverrides({ ...cfg, protocol: "anthropic" }), { temperature: 0, top_k: 12 });
  assert.deepEqual(samplingOverrides({ ...cfg, model: "other" }), {});
  assert.deepEqual(samplingOverrides({ ...cfg, provider: "openai" }), {});
  cfg.provider = "browser";
  assert.deepEqual(samplingOverrides(cfg, true), { top_p: 0.3 });
  assert.deepEqual(samplingOverrides(cfg, false), { presence_penalty: -1 });
  const { miniRequest } = await import("../public/js/ai/minicpm-model.js");
  const r = miniRequest({ messages: [], overrides: samplingOverrides(cfg, true) }, "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE", false, true);
  assert.equal(r.top_p, 0.3);
  assert.equal(r.top_k, 20);
});

test("local sampling survives backup and only opted-in parameters reach the API", async t => {
  const { portableAI } = await import("../public/js/terminal-backup.js");
  const { request } = await import("../public/js/ai/agent.js");
  const config = portableAI({ provider: "local", model: "m", connection: "direct",
    base: "http://127.0.0.1:8080/v1", samplingProfiles: { "local:m": { temperature: 0, top_k: 25, min_p: 0.1 } } });
  t.mock.method(globalThis, "fetch", async (_, init) => Response.json(JSON.parse(init.body)));
  const send = options => request({ ...config, ...options }, { model: "m" }, new AbortController().signal);
  assert.deepEqual(await send({}), { model: "m", temperature: 0, top_k: 25, min_p: 0.1 });
  assert.deepEqual(await send({ protocol: "anthropic" }), { model: "m", temperature: 0, top_k: 25 });
  assert.deepEqual(await send({ samplingProfiles: {} }), { model: "m" });
});

test("Only Qwen4 variants use built-in MTP with two proposals", async () => {
  const { runtimeOptions } = await import("../public/js/ai/runtime-settings.js");
  const { browserModels } = await import("../public/js/ai/minicpm-model.js");
  const enabled = [];
  for (const [id, model] of Object.entries(browserModels)) {
    const options = runtimeOptions({vram:16}, model, "q8_0");
    if (options.spec_type) {
      enabled.push(id);
      assert.equal(options.spec_type, "draft-mtp");
      assert.equal(options.spec_draft_n_max, 2);
      assert.ok(!("spec_draft_model" in options));
    } else assert.ok(!("spec_draft_n_max" in options));
  }
  assert.deepEqual(enabled.sort(), qwenVariants);
});

test("WebGPU load options, quantized KV, seed zero and saved runtime profiles", async () => {
  const { runtimeOptions, runtimeProfile } = await import("../public/js/ai/runtime-settings.js");
  const { browserProfile, browserProfiles, miniRequest } = await import("../public/js/ai/minicpm-model.js");
  const id = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const entry = { batch: 512, ubatch: 512 };
  assert.deepEqual(runtimeOptions(null, entry, "q8_0"), { n_batch: 512, n_ubatch: 512, flash_attn: true });
  const rt = { vram: 16, batch: 256, ubatch: 128, seed: 0, threads: 6, flash: false, idle: 5 };
  const profile = browserProfile(id, { miniRuntime: rt });
  assert.deepEqual(browserProfiles({ [id]: profile })[id].miniRuntime, rt);
  const opts = runtimeOptions(rt, entry, "f16");
  assert.deepEqual(opts, { n_batch: 256, n_ubatch: 128, n_threads: 6, flash_attn: false });
  for (const kv of ["q8_0", "q4_0"]) assert.equal(runtimeOptions(rt, entry, kv).flash_attn, true);
  assert.equal(runtimeOptions({ batch: 64 }, entry, "f16").n_ubatch, 64);
  assert.deepEqual(runtimeProfile({ batch: -2, threads: 200, seed: -1, idle: 999 }), runtimeProfile());
  assert.equal(miniRequest({ messages: [], seed: 0 }, id).seed, 0);
  assert.ok(!("seed" in miniRequest({ messages: [], seed: null }, id)));
  assert.deepEqual(runtimeOptions({ ...rt, seed: 42, idle: 30 }, entry, "f16"), opts);
});

test("WebGPU idle timeout does not run during requests or restart on UI refresh", async t => {
  const { idleTimer } = await import("../public/js/ai/runtime-settings.js");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const idle = idleTimer(() => calls++);
  idle(1);
  t.mock.timers.tick(50000);
  idle(0);
  t.mock.timers.tick(120000);
  assert.equal(calls, 0);
  idle(1);
  t.mock.timers.tick(30000);
  idle(1);
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  idle(5);
  idle(0);
  t.mock.timers.tick(300000);
  assert.equal(calls, 1);
});

test("Qwen4 Full restores completed tool exchanges without executing or serializing them", async () => {
  const { activeModel, rememberReasoning } = await import("../public/js/ai/minicpm-model.js");
  const config = activeModel({ provider: "browser", miniModel: "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1", mode: "analyst" });
  const { tools } = fixture();
  const history = [{ role: "user", content: "chart context" }];
  const common = { config, tools, history, signal: new AbortController().signal };
  let saved, previous;
  const content = await runAgent({ ...common, onReasoning: (...args) => { saved = args; },
    send: async (_, body) => {
      if (body.messages.at(-1).role === "tool") {
        previous = body.messages.slice(1);
        return { choices: [{ message: { content: "done", reasoning_content: "test-final" } }] };
      }
      return { choices: [{ message: { content: "", reasoning_content: "test-call", tool_calls: [
        { id: "unique-id", type: "function", function: { name: "get_chart_context", arguments: "{}" } },
      ] } }] };
    },
  });
  const reply = { role: "assistant", content };
  rememberReasoning(reply, config.model, ...saved);
  history.push(reply, { role: "user", content: "next" });
  await runAgent({ ...common, send: async (_, body) => {
    assert.deepEqual(body.messages.slice(1, -2), previous);
    assert.equal(body.messages.at(-3).tool_call_id, "unique-id");
    assert.equal(body.messages.at(-2).reasoning_content, "test-final");
    return { choices: [{ message: { content: "ok" } }] };
  } });
  assert.doesNotMatch(JSON.stringify(history), /unique-id|test-final|test-call/);
});

test("tool compaction preserves a parallel batch and original prompt without replaying earlier calls", async () => {
  for (const autoCompact of [true, false]) {
    const { tools } = fixture();
    let rounds = 0, summaries = 0, executed = 0;
    const call = id => ({ id, type: "function", function: { name: "get_chart_context", arguments: "{}" } });
    const answer = await runAgent({
      config: { ...compactConfig, autoCompact, loopGuard: false },
      history: [{ role: "user", content: "Check the chart" }],
      tools: { list: (...args) => tools.list(...args), execute: () => ({ value: ++executed }) },
      signal: AbortSignal.timeout(2000),
      send: async (_, body) => {
        if (!body.tools) {
          summaries++;
          assert.match(body.messages.at(-1).content, /first/);
          assert.doesNotMatch(body.messages.at(-1).content, /secret reasoning/);
          return summaryReply("First result was 1");
        }
        if (++rounds === 1) return { choices: [{message: {tool_calls:[call("first")], reasoning_content:"secret reasoning"}}] };
        if (rounds === 2) return { usage: {total_tokens:110000}, choices: [{message:{tool_calls:[call("second"),call("third")]}}] };
        assert.deepEqual(body.messages.slice(-2).map(m => m.tool_call_id), ["second", "third"]);
        assert.equal(body.messages.at(-3).tool_calls.length, 2);
        assert.equal(body.messages.some(m => m.content === "First result was 1"), autoCompact);
        assert.ok(body.messages.some(m => m.content === "Check the chart"));
        return summaryReply("done");
      },
    });
    assert.equal(answer, "done");
    assert.equal(executed, 3);
    assert.equal(summaries, Number(autoCompact));
  }
});

test("Qwen4 VRAM and MTP profiles match wllama for cached and resident experts", async () => {
  const { browserModels, browserProfile, browserKVCache, kvCacheMiB, estimatedVramMiB } = await import("../public/js/ai/minicpm-model.js");
  const { runtimeOptions } = await import("../public/js/ai/runtime-settings.js");
  const { qwen4Config } = await import("../public/js/ai/qwen4-config.js");
  for (const [id, entry] of Object.entries(browserModels).filter(([, m]) => m.ple)) {
    assert.equal(browserProfile(id).miniRuntime.vram, 16);
    assert.deepEqual(runtimeOptions(null, entry, "auto"), qwen4Config(16, 128, true));
    assert.equal(browserProfile(id, {miniRuntime: {vram: 12}}).miniRuntime.vram, 12);
    assert.equal(runtimeOptions({vram:12}, entry, "auto").moe_cache_mib, 6144);
    for (const vram of [12,16,20,24]) {
      for (const k of [64,128,256,512,1024]) {
        for (const mtp of [undefined, false, true]) {
          const { miniRuntime, miniContextK } = browserProfile(id, {miniRuntime: {vram, mtp}, miniContextK: k});
          if (k > 256 && vram < 24) { assert.equal(miniContextK,128); continue; }
          assert.equal(miniContextK, k);
          assert.equal(miniRuntime.mtp, mtp);
          const kv = browserKVCache(id, "auto", k, miniRuntime);
          const preset = qwen4Config(vram, k, mtp ?? (vram >= 16));
          assert.equal(kv, preset.cache_type_k);
          assert.deepEqual(runtimeOptions(miniRuntime, entry, kv, k), preset);
          assert.ok(Number.isFinite(estimatedVramMiB(id, k, "auto", null, miniRuntime)));
        }
      }
    }
    const cached = { vram: 12, mtp: true };
    const options = runtimeOptions(cached, entry, "auto", 128);
    assert.equal(options.spec_type, "draft-mtp");
    assert.equal(options.moe_cache_mib, 5376);
    assert.equal(options.n_batch, 256);
    assert.equal(options.n_ubatch, 256);
    assert.equal(kvCacheMiB(id, 128, "auto", cached), 1870);
    assert.equal(kvCacheMiB(id, 1024, "auto", {vram:24, mtp:true}), 7920);
    assert.equal(estimatedVramMiB(id, 128, "auto", null, cached) / 1024, 10.57);
    const delta = id.endsWith("UD-IQ1_S") ? -2408.71 : id.endsWith("UD-IQ2_XXS") ? -479.68 : 0;
    assert.ok(Math.abs(estimatedVramMiB(id, 256, "auto", null, {vram:16}) - (15.06 * 1024 + delta)) < 1);
    assert.ok(Math.abs(estimatedVramMiB(id, 256, "auto", null, {vram:16, mtp:false}) - (14.30 * 1024 + delta)) < 1);
    assert.equal(runtimeOptions({vram:12, mtp:"true"}, entry, "auto").spec_type, undefined);
    const manual = runtimeOptions({vram:12,batch:128,threads:3},entry,"q8_0",256);
    assert.equal(manual.n_threads,3);
    assert.equal(manual.n_ubatch,128);
    assert.equal(manual.cache_type_v,"q8_0");
  }
});

test("Local LLM keeps only measured prefill and cache across partial samples", async () => {
  const { promptDisplay } = await import("../public/js/ai/api-stats.js");
  let previous = promptDisplay(null, { pp: 400, cache: 75, tg: 30, output: 100, total: 250 });
  for (const sample of [{}, { pp: null, cache: null, tg: 40 }]) {
    previous = promptDisplay(previous, sample);
    assert.deepEqual(previous, { pp: 400, cache: 75, previousPP: true, previousCache: true });
  }
  previous = promptDisplay(previous, { cache: 0 });
  assert.deepEqual(previous, { pp: 400, cache: 0, previousPP: true, previousCache: false });
  previous = promptDisplay(previous, { pp: 320 });
  assert.deepEqual(previous, { pp: 320, cache: 0, previousPP: false, previousCache: true });
  assert.equal(promptDisplay(null, {}).cache, undefined);
});

test("Gemma WebGPU uses 1024/1024 by default and respects manual overrides", async () => {
  const { browserModels } = await import("../public/js/ai/minicpm-model.js");
  const { runtimeOptions } = await import("../public/js/ai/runtime-settings.js");
  const models = Object.values(browserModels).filter(m => /Gemma/.test(m.label));
  assert.equal(models.length, 2);
  for (const model of models) {
    const auto = runtimeOptions(null, model, model.kvCache ?? "f16");
    assert.deepEqual([auto.n_batch, auto.n_ubatch], [1024, 1024], model.label);
    const manual = runtimeOptions({ batch: 512, ubatch: 256 }, model, model.kvCache ?? "f16");
    assert.deepEqual([manual.n_batch, manual.n_ubatch], [512, 256]);
  }
});

test("bond tools search actual coupon dates and batch ISS payments without chart or web search", async t => {
  const { routeTools } = await import("../public/js/ai/tool-router.js");
  const tools = terminalTools({}, {}, async () => assert.fail("public ISS data"));
  const names = routeTools(tools.list("bonds"), "hybrid", "").list().map(t => t.name);
  for (const name of ["search_bonds_by_coupon", "get_bonds_cashflow"]) {
    assert.ok(names.includes(name));
    await assert.rejects(tools.execute(name, {}, {mode:"agent"}), /unavailable/);
  }
  const search = args => tools.execute("search_bonds_by_coupon", args, { mode: "bonds" });
  const batch = args => tools.execute("get_bonds_cashflow", args, { mode: "bonds" });
  await assert.rejects(search({}), /Provide months/);
  await assert.rejects(search({months:[13]}), /Invalid/);
  await assert.rejects(search({from:"2027-02-29"}), /Invalid payment date/);
  await assert.rejects(batch({secids:["A"], from:"2027-02-01", to:"2027-01-31"}), /Invalid payment date/);
  await assert.rejects(batch({secids:Array(21).fill("A")}), /Invalid/);
  const hits = [];
  t.mock.method(globalThis, "fetch", async url => {
    const u = new URL(url);
    assert.equal(u.hostname, "iss.moex.com");
    if (u.pathname.endsWith("/securities.json")) return Response.json({
      securities: {columns:["SECID","BOARDID","SHORTNAME","MATDATE","FACEUNIT"],
        data:["A","B","B"].map((id,i)=>[id,"T"+i,"ОФЗ "+id,"2034-01-01","SUR"])},
      marketdata: {columns:[],data:[]},
    });
    const id = u.pathname.split("/").pop().split(".")[0];
    const start = Number(u.searchParams.get("start"));
    hits.push(id);
    if (id === "BAD") return new Response("", {status:404});
    const result = {};
    for (const type of ["coupons","amortizations"]) {
      const coupon = type === "coupons";
      const items = id === "NONE" ? [] : !coupon ? [["2027-03-01",1000,"SUR"]] :
        id === "B" ? [["2027-03-01",null,"SUR"],["2027-09-01",25,"SUR"]] : [["2027-04-02",10,"SUR"]];
      result[type] = {columns:[coupon ? "coupondate":"amortdate","value","faceunit"],data:items.slice(start,start+1)};
      result[type+".cursor"] = {columns:["INDEX","TOTAL","PAGESIZE"],data:[[start,items.length,1]]};
    }
    return Response.json(result);
  });
  const args = {query:"ОФЗ", months:[3,9], matchAll:true, from:"2027-03-01", to:"2027-09-01", limit:1};
  const page = await search(args);
  assert.deepEqual([page.candidates,page.nextOffset,page.bonds.length], [2,1,0]);
  const last = await search({...args,offset:page.nextOffset});
  assert.equal(last.nextOffset,null);
  assert.deepEqual(last.bonds[0].couponMonths,[3,9]);
  assert.equal(last.bonds[0].matchingCount,2);
  assert.equal((await search({from:args.from,to:args.from})).bonds[0].secid,"B");
  assert.equal((await search({...args,to:"2027-05-01",limit:2})).bonds.length,0);
  hits.length = 0;
  const result = await batch({secids:["b","B","BAD","NONE","A"],from:args.from,to:"2027-03-01"});
  assert.equal(hits.filter(id=>id==="B").length,2);
  assert.equal(result.errors[0].secid,"BAD");
  assert.deepEqual(result.noSchedule,["NONE"]);
  assert.deepEqual(result.payments.map(p=>[p.secid,p.type,p.amount,p.currency]),
    [["A","amortizations",1000,"RUB"],["B","coupons",null,"RUB"],["B","amortizations",1000,"RUB"]]);
  const coupons = {secids:["B"],type:"coupons",from:args.from,limit:1};
  assert.equal((await batch(coupons)).nextOffset,1);
  assert.equal((await batch({...coupons,offset:1})).payments[0].date,"2027-09-01");
});

test("bond income builder uses whole lots, accrued interest, settlement and positive coupons only", async t => {
  const { routeTools } = await import("../public/js/ai/tool-router.js");
  const tools = terminalTools({}, {}, async () => assert.fail("draft must not access private data"));
  const names = routeTools(tools.list("bonds"), "hybrid", "").list().map(t => t.name);
  for (const name of ["get_portfolio_cashflow","build_bond_income_portfolio"]) assert.ok(names.includes(name));
  const run = args => tools.execute("build_bond_income_portfolio", args, { mode:"bonds" });
  await assert.rejects(run({budget:0}), /Invalid/);
  await assert.rejects(run({budget:5000,from:"2090-01-01",to:"2091-02-01",years:1}), /either years or to/);
  const ids = ["A","B","C","D","E","F","UNKNOWN","NODATA","USD","OTHER"];
  t.mock.method(globalThis, "fetch", async url => {
    const u = new URL(url);
    assert.equal(u.hostname, "iss.moex.com");
    if (u.pathname.endsWith("/securities.json")) return Response.json({
      securities:{columns:["SECID","BOARDID","SHORTNAME","MATDATE","SETTLEDATE","FACEUNIT","CURRENCYID","FACEVALUE","ACCRUEDINT","PREVPRICE","LOTSIZE"],
        data:ids.map(id=>[id,"TQOB",id==="OTHER"?"Corporate":"ОФЗ "+id,"2092-01-01","2089-12-31",id==="USD"?"USD":"SUR","RUB",1000,10,99,2])},
      marketdata:{columns:[],data:[]},
    });
    const id = u.pathname.split("/").pop().split(".")[0];
    const dates = id==="NODATA" ? [] : id==="UNKNOWN" ? [1,2,3,4,5,6,7,8,9,10,11,12] :
      [ids.indexOf(id)+1, ids.indexOf(id)+7];
    const coupons = dates.map(m=>["2090-"+String(m).padStart(2,"0")+"-01",id==="UNKNOWN"?null:30,"RUB"]);
    const principal = id==="NODATA" ? [] : [["2090-02-02",100,"RUB"]];
    const cursor = n => ({columns:["INDEX","TOTAL","PAGESIZE"],data:[[0,n,100]]});
    return Response.json({
      coupons:{columns:["coupondate","value","faceunit"],data:coupons}, "coupons.cursor":cursor(coupons.length),
      amortizations:{columns:["amortdate","value","faceunit"],data:principal}, "amortizations.cursor":cursor(principal.length),
    });
  });
  const base = {budget:27000,from:"2090-01-01",years:1};
  const monthly = await run(base);
  assert.equal(monthly.coverage,"monthly");
  assert.equal(monthly.to,"2090-12-31");
  assert.equal(monthly.scanned,8);
  assert.deepEqual(monthly.noSchedule,["NODATA"]);
  assert.deepEqual(monthly.unknownCoupons,["UNKNOWN"]);
  assert.equal(monthly.positions.length,6);
  assert.ok(monthly.positions.every(p=>p.quantity%2===0 && p.quantity>0));
  assert.equal(monthly.spent,26000);
  assert.equal(monthly.cash,1000);
  assert.equal(monthly.calendar.totals[0].coupons,1560);
  assert.equal(monthly.calendar.totals[0].principal,2600);
  const quarterly = await run({...base,maxIssues:2});
  assert.equal(quarterly.coverage,"quarterly");
  assert.equal(quarterly.missingMonths.length,8);
  assert.deepEqual(quarterly.monthsWithoutPublishedCoupons,quarterly.missingMonths);
  assert.deepEqual(quarterly.missingQuarters,[]);
  const partial = await run({...base,secids:["A","UNKNOWN","BAD"]});
  assert.deepEqual(partial.excludedSecids,["BAD"]);
  assert.equal(partial.coverage,"partial");
  assert.ok(partial.missingMonths.includes("2090-02"));
  const empty = await run({...base,budget:1999});
  assert.equal(empty.cash,1999);
  assert.deepEqual(empty.positions,[]);
  assert.equal(empty.missingMonths.length,12);
});

test("portfolio calendars separate currencies, paginate rows and exclude unsettled proposals", async () => {
  const {calendarSource,calendarReport} = await import("../public/js/ai/bond-income.js");
  const positions = [{secid:"X",board:"B",quantity:2},{secid:"Y",board:"B",quantity:4}];
  const state = {positions:[...positions,{asset:"fund",secid:"F"}],proposals:[{name:"Example",id:"a",positions}]};
  const schedules = new Map([
    ["X",[{type:"coupons",date:"2090-01-05",amount:10,currency:"RUB"},
      {type:"coupons",date:"2090-04-05",amount:null,currency:"RUB"}]],
    ["Y",[{type:"amortizations",date:"2090-02-05",amount:50,currency:"USD"}]],
  ]);
  const range = {from:"2090-01-01",to:"2090-12-31"};
  const source = calendarSource(state,{},[]);
  assert.equal(source.positions.length,2);
  const report = calendarReport(source.positions,schedules,range,{groupBy:"year",limit:1});
  assert.equal(report.rows[0].period,"2090");
  assert.equal(report.nextOffset,1);
  assert.deepEqual(report.totals.map(t=>[t.currency,t.coupons,t.principal]),[["RUB",20,0],["USD",0,200]]);
  const plan = calendarSource(state,{proposalId:"a"},[{secid:"X",board:"B",settlement:"2090-01-05"}]);
  assert.deepEqual(plan.missingSettlement,["Y"]);
  const future = calendarReport(plan.positions,schedules,range,{},plan.settlements);
  assert.equal(future.rowCount,1);
  assert.equal(future.rows[0].unknownCoupons,1);
  assert.equal(future.rows[0].coupons,0);
});

test("every WebGPU model retains extended contexts and has a finite VRAM estimate", async () => {
  const { browserModels, browserProfile, estimatedVramMiB } = await import("../public/js/ai/minicpm-model.js");
  const { qwenOptions } = await import("../public/js/ai/runtime-settings.js");
  for (const id of Object.keys(browserModels)) {
    assert.equal(browserProfile(id).miniContextK, 128, id);
    assert.equal(browserProfile(id, { miniContextK: 64 }).miniContextK, 64, id);
  }
  for (const miniContextK of [160, 192, 224, 256]) {
    for (const id of Object.keys(browserModels)) {
      assert.equal(browserProfile(id, { miniContextK }).miniContextK, miniContextK, id);
      for (const cache of ["auto", "f16", "q8_0", "q4_0"])
        assert.ok(Number.isFinite(estimatedVramMiB(id, miniContextK, cache)), id + " " + cache);
    }
    for (const vram of [12, 16, 20, 24]) {
      const options = qwenOptions({ vram }, miniContextK);
      assert.equal(options.n_ctx, miniContextK * 1024);
      assert.equal(options.cache_type_k, vram < 20 ? "q4_0" : "q8_0");
    }
  }
});

test("Hybrid Cache keeps native schemas fixed and dispatches only after loading", async () => {
  for (const protocol of ["openai", "anthropic", "minicpm"]) {
    const { tools } = fixture();
    tools.setEnabled("web_fetch", false);
    const executed = [], requests = [];
    tools.execute = async (name, args) => { executed.push([name, args]); return {ok:true}; };
    const web = { name:"web_search", arguments:{ query:"example" } };
    const batches = [
      [["load_tools",{groups:["web"]}],["call_tool",web]],
      [["call_tool",{name:"web_fetch",arguments:{}}],["web_search",web.arguments]],
      [["call_tool",web]],
    ];
    await runAgent({
      config:{ protocol, model:"test", mode:"analyst", toolRouter:"hybridCache" },
      tools, history:[{role:"user",content:"Привет"}],signal:new AbortController().signal,
      send:async (_,body)=>{
        const batch=batches[requests.length];
        requests.push(structuredClone(body));
        if (protocol==="anthropic") return {content:batch
          ? batch.map(([name,input],i)=>({type:"tool_use",id:"id"+i,name,input})) : [{type:"text",text:"ok"}]};
        return {choices:[{message:batch ? {tool_calls:batch.map(([name,input],i)=>({
          id:"id"+i,function:{name,arguments:JSON.stringify(input)}
        }))} : {content:"ok"}}]};
      },
    });
    assert.deepEqual(executed,[["web_search",web.arguments]]);
    const names=requests[0].tools.map(t=>t.name??t.function.name);
    assert.ok(names.includes("call_tool") && names.includes("load_tools") && !names.includes("web_search"));
    for (const r of requests) {
      assert.deepEqual(r.tools,requests[0].tools);
      assert.equal(r.system??r.messages[0].content,requests[0].system??requests[0].messages[0].content);
    }
    assert.match(JSON.stringify(requests[1].messages),/Loaded tool schemas/);
  }
});

test("Hybrid Cache appends local schemas once and keeps them on their original turn", async () => {
  const {tools}=fixture();
  const history=[], requests=[];
  let previousRoute;
  for (const content of ["Новости", "Сравни свечи 5m и 1h"]) {
    history.push({role:"user",content});
    await runAgent({
      config:{protocol:"openai",model:"test",mode:"analyst",toolRouter:"hybridCache"},
      tools, history,previousRoute,onRoute:names=>{previousRoute=names;},signal:new AbortController().signal,
      send:async (_,body)=>{requests.push(body);return {choices:[{message:{content:"ok"}}]};},
    });
    history.push({role:"assistant",content:"ok"});
  }
  assert.deepEqual(requests[0].tools,requests[1].tools);
  assert.deepEqual(requests[0].messages,requests[1].messages.slice(0,2));
  assert.match(requests[1].messages[1].content,/web_search/);
  assert.doesNotMatch(requests[1].messages.at(-1).content,/web_search/);
  assert.match(requests[1].messages.at(-1).content,/get_multi_timeframe/);
  assert.equal(history[0].content,"Новости");
});

test("standalone HTML replies are fenced without changing their source or surrounding prose", async () => {
  const { artifactMarkdown } = await import("../public/js/ai/artifacts.js");
  const doc = '<!DOCTYPE html>\n<html lang="ru"><body>\n~~~\n</body></html>';
  assert.equal(artifactMarkdown("Готово\n" + doc + "\nКонец"), "Готово\n~~~~html\n" + doc + "\n~~~~\n\nКонец");
  const chart = '<html>\n<head><title>ОФЗ</title></head><body><svg></svg></body></html>';
  for (const space of ["", " "])
    assert.equal(artifactMarkdown("Теперь график:" + space + chart + "\nКонец"),
      "Теперь график:\n~~~html\n" + chart + "\n~~~\n\nКонец");
  for (const text of ["Пример:<html> и </html>", "~~~html\n" + doc + "\n~~~", "Use <html> and </html>", "<html>partial", "<script>1</script>"])
    assert.equal(artifactMarkdown(text), text);
});

test("Buddy send shortcut applies to drafts and edits without submitting newlines or IME input", async () => {
  const { isSubmitKey } = await import("../public/js/ai/resend.js");
  for (const sendKey of ["ctrlEnter", "enter"]) {
    const event = { key: "Enter", ctrlKey: sendKey === "ctrlEnter" };
    assert.ok(isSubmitKey(event, sendKey));
    assert.ok(!isSubmitKey({ ...event, ctrlKey: !event.ctrlKey }, sendKey));
    for (const key of ["shiftKey", "altKey", "metaKey", "isComposing"])
      assert.ok(!isSubmitKey({ ...event, [key]: true }, sendKey));
  }
});

test("API rates skip metadata, hidden reasoning and delayed usage, preferring server measurements", async () => {
  let now = 0;
  const { apiMeter } = await import("../public/js/ai/api-stats.js");
  let final;
  const meter = apiMeter(stats => { final = stats; }, () => now);
  function finish(data) { meter.finish(data); return final; }
  now = 100;
  meter.sample({}, { role: "assistant", content: "" });
  now = 2000;
  meter.sample({}, { content: "a" });
  now = 4000;
  meter.sample({}, { tool_calls: [{ function: { arguments: "123456" } }] });
  now = 8000;
  const usage = { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 200 },
    completion_tokens: 111, completion_tokens_details: { reasoning_tokens: 10 } };
  meter.sample({ usage }, {});
  const stats = finish({ usage });
  assert.deepEqual([stats.pp, stats.tg, stats.cache, stats.output], [400, 50, 20, 111]);
  assert.ok(stats.estimatedPP && stats.streamRate && stats.estimated);
  const unknown = finish({ usage: { prompt_tokens: 1000, completion_tokens: 101 } });
  assert.deepEqual([unknown.pp, unknown.cache, unknown.tg], [500, null, 50]);
  const measured = finish({ usage: { ...usage, prompt_time: 1, completion_time: 1 } });
  assert.deepEqual([measured.pp, measured.tg, measured.cache], [800, 111, 20]);
  assert.ok(!measured.estimatedPP && !measured.estimated);
});

test("Buffered replies fall back to whole-request speed and streamed reasoning counts once", async () => {
  let now = 0;
  const { apiMeter } = await import("../public/js/ai/api-stats.js");
  let final;
  const meter = apiMeter(stats => { final = stats; }, () => now);
  function finish(data) { meter.finish(data); return final; }
  const usage = { prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 200,
    completion_tokens: 41, completion_tokens_details: { reasoning_tokens: 10 } };
  now = 1000;
  meter.sample({}, { reasoning_content: "a" });
  now = 2000;
  const one = finish({ usage });
  assert.equal(one.tg, 20.5);
  assert.ok(one.estimated && !one.streamRate);
  now = 3000;
  meter.sample({}, { content: "abc" });
  const reply = finish({ usage });
  assert.deepEqual([reply.pp, reply.tg, reply.cache], [200, 20, 0]);
});

const qwenVariants = [
  "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1", "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE",
  "Qwen4-35B-A3B-UD-IQ1_S", "Qwen4-35B-A3B-UD-IQ2_XXS",
];

test("Qwen4 UD defaults to High with Full history and loads its own shards and Vision", async () => {
  const { browserProfile, browserWeights } = await import("../public/js/ai/minicpm-model.js");
  for (const [quant, bytes] of [["IQ1_S", 10373881952], ["IQ2_XXS", 12396617824]]) {
    const id = "Qwen4-35B-A3B-UD-" + quant;
    const profile = browserProfile(id);
    assert.equal(profile.miniThinking, true);
    assert.equal(profile.miniEffort, "high");
    assert.equal(profile.miniPreserve, "full");
    assert.equal(profile.miniContextK, 128);
    const files = browserWeights(id, false);
    assert.deepEqual(files.map(f => f.size), [bytes, 2880064704]);
    files.forEach((f, i) => assert.ok(f.url.endsWith('/' + quant + '/' + id + '-0000' + (i + 1) + '-of-00002.gguf')));
    const projector = browserWeights(id, true)[2];
    assert.ok(projector.url.endsWith("/mmproj-BF16.gguf"));
    assert.equal(projector.size, 902822144);
  }
});
