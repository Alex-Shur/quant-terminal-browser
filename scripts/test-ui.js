import { readFile } from "node:fs/promises";
// Optional browser regression test. The app itself does not depend on Playwright.
import assert from "node:assert/strict";
import { preview } from "./preview.js";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const { server, url } = await preview({ mount: "/quant-terminal-browser/" });
const start = Date.UTC(2026, 8, 1);
const bars = new Map();
for (const [interval, minutes] of [
  [1, 1],
  [10, 10],
  [60, 60],
  [24, 1440],
  [7, 10080],
]) {
  const values = Array.from({ length: 1000 }, (_, i) => {
    const begin = new Date(start + (i - 999) * minutes * 60000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    const close = 250 + Math.sin(i / 15) * 10;
    return { begin, open: close - 1, high: close + 2, low: close - 2, close, volume: 500 + i };
  });
  bars.set(interval, values);
}
const tickers = ["SBER", "GAZP", "LKOH", "GMKN", "IMOEX", "ROSN"];

async function checkHowTo(page) {
  const guide = page.locator(".guide");
  const field = guide.locator("input");
  const switchTo = async (lang, section) => {
    await page.click('[data-guide-lang="' + lang + '"]');
    await guide.locator('article[lang="' + lang + '"] h1').waitFor();
    assert.equal(await page.getAttribute('.guide-languages [aria-pressed="true"]', "data-guide-lang"), lang);
    assert.equal(await guide.locator("nav [aria-current]").textContent(), section);
    assert.equal(await page.getAttribute("html", "lang"), "ru");
  };
  const checkDocument = async (filename, term) => {
    assert.equal(await guide.locator("article h1").textContent(), "Quant Terminal");
    assert.ok(await guide.locator("article table").count() > 0);
    assert.equal(await guide.locator("pre code.language-js").count(), 4);
    assert.equal(await guide.locator("pre code.language-csv").count(), 2);
    assert.ok(await guide.locator("article a").evaluateAll((links) => links.length > 0 &&
      links.every((link) => document.getElementById("guide-" + decodeURIComponent(link.hash.slice(1))))));
    await field.fill(term);
    assert.equal(await guide.locator("mark.current").count(), 1);
    await field.press("Enter");
    assert.match(await guide.locator(".guide-count").textContent(), /^2 \/ /);
    await field.press("Shift+Enter");
    assert.match(await guide.locator(".guide-count").textContent(), /^1 \/ /);
    await field.fill("");
    assert.equal(await guide.locator("mark").count(), 0);
    const link = guide.locator("[download]");
    assert.ok((await link.getAttribute("href")).endsWith("/" + filename));
    const [file] = await Promise.all([page.waitForEvent("download"), link.click()]);
    assert.equal(file.suggestedFilename(), filename);
    assert.equal(await file.failure(), null);
  };
  await page.click("#howToBtn");
  await guide.locator('article[lang="ru"] h1').waitFor();
  await checkDocument("HowTo.md", "стратег");
  const items = await guide.locator("nav button").count();
  await guide.locator("nav button", { hasText: "Методы ta" }).click();
  await page.waitForFunction(() => document.querySelector(".guide nav [aria-current]")?.textContent === "Методы ta");
  await switchTo("en", "ta methods");
  assert.equal(await guide.locator("nav button").count(), items);
  assert.equal(await field.getAttribute("placeholder"), "Search the guide");
  await checkDocument("HowTo.en.md", "strategy");
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 720 });
  await guide.locator("select").selectOption({ index: 1 });
  await page.waitForFunction(() => document.querySelector(".guide nav [aria-current]")?.textContent === "Quick start");
  await switchTo("ru", "Быстрый старт");
  assert.ok(await guide.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.ok(await page.locator(".modal-head").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  assert.ok(await guide.isHidden());
  assert.ok(await page.isVisible("#howToBtn"));
  await page.setViewportSize(viewport);
}

async function checkInstrumentTabs(page, exchange, market, symbol) {
  const tabs = page.locator('#instrumentList [role="tab"]');
  const ready = () => page.waitForFunction(() => window.app?.active?.bars.length && !app.active.loading);
  const initial = await page.evaluate(() => ({
    symbol: app.active.cfg.symbol, tf: app.active.cfg.tf, indicators: app.active.cfg.indicators.length,
  }));
  assert.equal(await tabs.count(), 1);
  await page.click("#newInstrument");
  assert.equal(await tabs.count(), 2);
  assert.ok(await page.isVisible(".symbol-tree"));
  await page.keyboard.press("Escape");
  assert.equal(await tabs.count(), 1);

  const open = async () => {
    await page.click("#newInstrument");
    await page.click(`.symbol-toggle[data-key="${exchange}"]`);
    await page.click(`.symbol-toggle[data-key="${market}"]`);
    await page.click(`.symbol-leaf[data-symbol="${symbol}"]`);
    await ready();
  };
  await page.evaluate(() => {
    const p = app.active;
    p.chart.timeScale().setVisibleLogicalRange({ from: 55, to: 150 });
    const center = p.bars.at(-1).close;
    p.chart.priceScale("right").setVisibleRange({ from: center * 0.7, to: center * 1.3 });
  });
  const view = () => page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      range: app.active.chart.timeScale().getVisibleLogicalRange(),
      price: app.active.chart.priceScale("right").getVisibleRange(),
    };
  });
  const before = await view();
  assert.deepEqual(before.range, { from: 55, to: 150 });
  await open();
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), symbol);
  assert.equal(await tabs.count(), 2);
  await page.click('#tfButtons [data-tf="15m"]');
  await ready();
  await page.evaluate(() => app.active.removeIndicator(app.active.cfg.indicators[0].uid));
  await tabs.nth(1).focus();
  await page.keyboard.press("ArrowLeft");
  await ready();
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), initial.symbol);
  assert.equal(await page.evaluate(() => app.active.cfg.tf), initial.tf);
  assert.equal(await page.evaluate(() => app.active.cfg.indicators.length), initial.indicators);
  assert.deepEqual(await view(), before);
  await page.click("#instrumentMenu");
  await page.click('.menu:not(#overflow) [data-index="1"]');
  await ready();
  assert.equal(await page.evaluate(() => app.active.cfg.tf), "15m");
  await open();
  assert.equal(await tabs.count(), 3);
  assert.equal(await tabs.nth(1).innerText(), await tabs.nth(2).innerText());
  await page.click('[data-close-instrument="1"]');
  assert.equal(await tabs.count(), 2);
  assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true");

  // A slow response for the last tab must never overwrite the selected chart.
  await page.evaluate(async (id) => {
    const { api } = await import("./js/api.js");
    const real = api.candles;
    api.candles = (sym, tf, count, opts) => {
      if (sym !== id || !opts?.onProgress) return real(sym, tf, count, opts);
      api.candles = real;
      return new Promise((resolve) => {
        window.finishTab = () => resolve({ symbol: id, candles: [], notes: [] });
      });
    };
  }, initial.symbol);
  await tabs.nth(0).click();
  assert.ok(await page.evaluate(() => app.active.loading && app.active.bars.length > 0));
  await tabs.nth(1).click();
  await ready();
  await page.evaluate(() => window.finishTab());
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), symbol);
  assert.ok(await page.evaluate(() => app.active.bars.length > 0));
  await page.evaluate(() => {
    app.setLayout("2v");
    app.setActive(app.panes[1]);
  });
  await ready();
  assert.equal(await tabs.count(), 1);
  await page.evaluate(() => {
    app.setActive(app.panes[0]);
    app.setLayout("1");
  });
  assert.equal(await tabs.count(), 2);
  await page.waitForFunction(() => app.saveTimer === null);
  await page.reload();
  await ready();
  assert.equal(await tabs.count(), 2);
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), symbol);
  assert.equal(await page.evaluate(() => app.active.cfg.tf), "15m");
  assert.equal(await page.evaluate(() => app.active.cfg.indicators.length), initial.indicators - 1);
  await page.click('[data-close-instrument="1"]');
  await ready();
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), initial.symbol);
  assert.equal(await tabs.count(), 1);
  assert.equal(await page.locator("[data-close-instrument]").count(), 0);
}

async function checkSymbolBrowser(page, exchange, market, watched, extra, query) {
  const branch = (key) => page.locator(`.symbol-toggle[data-key="${key}"]`);
  const leaf = (symbol) => page.locator(`.symbol-leaf[data-symbol="${symbol}"]`);
  const openMarket = async (control) => {
    await page.click(control);
    await branch(exchange).click();
    await branch(market).click();
    await leaf(watched).waitFor();
  };
  const waitChart = (symbol) => page.waitForFunction(
    (id) => !app.active.loading && app.active.bars.length && app.active.cfg.symbol === id, symbol,
  );
  const initial = await page.evaluate(() => app.active.cfg.symbol);
  const watchlist = () => page.evaluate(() => app.state.watchlists[app.state.activeWatchlist]);
  const before = await watchlist();
  assert.ok(before.includes(watched));

  await openMarket("#symbolBtn");
  assert.ok(await leaf(watched).isEnabled());
  await leaf(watched).click();
  await waitChart(watched);
  assert.ok(await page.isHidden("#modal"));

  await openMarket("#compareBtn");
  await leaf(extra).click();
  await page.waitForFunction((id) => !app.active.loading && app.active.compareSeries.has(id), extra);
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), watched);
  assert.deepEqual(await watchlist(), before);
  await page.locator('[data-act="rmcompare"]').first().evaluate((el) => el.click());
  await waitChart(watched);

  await page.locator(".chart").first().click({ button: "right", position: { x: 330, y: 170 } });
  await page.click('.menu:not(#overflow) [data-index="0"]');
  await branch("MOEX").waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("s");
  assert.equal(await page.inputValue("#symQ"), "S");
  await page.fill("#symQ", query);
  await page.locator("#symList .symbol-leaf").nth(1).waitFor();
  const second = await page.locator("#symList .symbol-leaf").nth(1).getAttribute("data-symbol");
  await page.keyboard.press("ArrowDown");
  assert.ok(await leaf(second).evaluate((b) => b.classList.contains("sel")));
  await page.keyboard.press("Escape");

  await page.click("#alertBtn");
  await page.fill("#aMsg", "Draft message");
  await page.click("#aAdd");
  await page.click("#aBrowse");
  await branch(exchange).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.inputValue("#aSym"), watched);
  await openMarket("#aBrowse");
  await leaf(extra).click();
  assert.equal(await page.inputValue("#aSym"), extra);
  assert.equal(await page.inputValue("#aMsg"), "Draft message");
  assert.equal(await page.locator("#aRule .rule").count(), 2);
  assert.equal(await page.evaluate(() => app.active.cfg.symbol), watched);
  await page.keyboard.press("Escape");

  await openMarket("#wlBrowse");
  assert.ok(await leaf(watched).isDisabled());
  await leaf(extra).click();
  await page.waitForFunction((id) => app.state.watchlists[app.state.activeWatchlist].includes(id), extra);
  await page.waitForSelector(`.symbol-leaf[data-symbol="${extra}"]:disabled`);
  assert.ok(await page.isVisible("#modal"));
  assert.deepEqual(await watchlist(), [...before, extra]);
  await page.keyboard.press("Escape");
  await page.locator('.legend [data-act="symbol"]').first().click();
  await branch(exchange).waitFor();
  await page.fill("#symQ", initial);
  await page.press("#symQ", "Enter");
  await waitChart(initial);
  assert.ok(await page.isHidden("#modal"));
}

async function checkLiveChart(page) {
  const result = await page.evaluate(async () => {
    const pane = app.active;
    pane.stopLive();
    const chart = pane.chart;
    const ts = chart.timeScale();
    const scale = chart.priceScale("right");
    const painted = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const snapshot = () => ({
      heights: chart.panes().map((p) => p.getHeight()),
      price: scale.getVisibleRange(),
      y: pane.main.priceToCoordinate(250),
      spacing: ts.options().barSpacing,
      offset: ts.scrollPosition(),
    });
    const next = () => ({ ...pane.bars.at(-1), time: pane.bars.at(-1).time + 3600 });

    // Let an isolated high scroll out of view, then send another tick before paint.
    pane.bars.at(-160).high = 300;
    pane.render(true);
    await painted();
    chart.panes()[1].setHeight(245);
    await painted();
    const before = snapshot();
    pane.merge([next()]);
    pane.merge([{ ...pane.bars.at(-1), volume: 450 }]);
    await painted();
    const after = snapshot();
    ts.setVisibleLogicalRange({ from: 920, to: 1015 });
    await painted();
    const zoomed = scale.getVisibleRange();
    pane.merge([{ ...next(), high: 315 }]);
    await painted();
    const expanded = scale.getVisibleRange();

    // Future points of an overlay can be offscreen while the latest candle is visible.
    pane.cfg.indicators.push({ uid: "cloud", id: "ichimoku", params: {} });
    pane.render(true);
    await painted();
    const projection = ts.scrollPosition();
    pane.merge([next()]);
    await painted();
    const followed = ts.scrollPosition();
    pane.cfg.indicators.pop();

    const views = [];
    for (const type of ["candles", "heikin"]) {
      pane.cfg.type = type;
      pane.render(true);
      await painted();
      scale.setVisibleRange({ from: 228, to: 288 });
      chart.panes()[1].priceScale("right").setVisibleRange({ from: -5, to: 105 });
      ts.setVisibleLogicalRange({ from: 940.5, to: 1024.5 });
      await painted();
      const manual = snapshot();
      const bar = next();
      pane.merge([{ ...pane.bars.at(-1), volume: 555 }, bar, { ...bar, time: bar.time + 3600 }]);
      await painted();
      const updated = snapshot();
      const rsi = chart.panes()[1].priceScale("right").getVisibleRange();
      const times = pane.main.data().map((b) => b.time);
      const aligned = times.length === pane.bars.length && times.every((t, i) => t === pane.times[i]);
      const volume = pane.volume.data().at(-3).value;
      ts.setVisibleLogicalRange({ from: 710, to: 810 });
      await painted();
      pane.merge([next()]);
      await painted();
      views.push({ manual, updated, rsi, aligned, volume, history: ts.getVisibleLogicalRange() });
    }
    pane.cfg.type = "candles";
    return { before, after, zoomed, expanded, projection, followed, views };
  });
  assert.equal(result.before.price.to, 300);
  assert.equal(result.before.heights[1], 245);
  assert.deepEqual(result.after, result.before);
  assert.ok(result.zoomed.to < 300);
  assert.equal(result.expanded.to, 315);
  assert.ok(result.projection < 0);
  assert.equal(result.followed, result.projection);
  for (const view of result.views) {
    assert.deepEqual(view.updated, view.manual);
    assert.deepEqual(view.rsi, { from: -5, to: 105 });
    assert.ok(view.aligned);
    assert.equal(view.volume, 555);
    assert.deepEqual(view.history, { from: 710, to: 810 });
  }
}

function respondISS(u) {
  const path = u.pathname;
  const p = u.searchParams;
  if (path.endsWith("/candleborders.json"))
    return {
      borders: [...bars].map(([interval, rows]) => ({
        interval,
        begin: rows[0].begin,
        end: rows.at(-1).begin,
      })),
    };
  if (path.endsWith("/candles.json")) {
    const offset = Number(p.get("start"));
    const rows = bars
      .get(Number(p.get("interval")))
      .filter((r) => r.begin.slice(0, 10) >= p.get("from") && r.begin.slice(0, 10) <= p.get("till"));
    return { candles: rows.slice(offset, offset + 500) };
  }
  if (path.endsWith("/securities.json"))
    return {
      securities: tickers.map((secid) => ({
        secid,
        shortname: secid === "SBER" ? "Сбербанк" : secid,
        boardid: "TQBR",
        lotsize: 10,
        minstep: 0.01,
        is_traded: 1,
      })),
      marketdata: tickers.map((secid) => ({
        secid,
        boardid: "TQBR",
        last: 275,
        voltoday: 1000,
        valtoday: 275000,
        lasttoprevprice: 1,
      })),
    };
  return {
    boards: [
      {
        secid: path.split("/").pop().split(".")[0],
        boardid: "TQBR",
        market: "shares",
        engine: "stock",
        is_primary: 1,
        has_candles: 1,
      },
    ],
  };
}
let browser;
try {
  const path = "__preview?url=" + encodeURIComponent("https://iss.moex.com/iss/securities/SBER.json");
  assert.equal((await fetch(url + path)).status, 404);
  const local = await preview({ proxy: true });
  try {
    assert.equal((await fetch(local.url + path, { method: "POST" })).status, 403);
    assert.equal(
      (await fetch(local.url + path, { headers: { Origin: "https://other.example" } })).status,
      403,
    );
    assert.equal((await fetch(local.url + "__preview?url=https://example.org/")).status, 403);
    assert.match(await (await fetch(local.url)).text(), /qt-local-preview/);
  } finally {
    local.server.closeAllConnections();
    await new Promise((resolve) => local.server.close(resolve));
  }
  browser = await chromium.launch({ executablePath: process.env.QT_TEST_CHROMIUM || undefined });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
    timezoneId: "America/Chicago",
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  const unexpected = [],
    proxyRequests = [];
  await page.route("**/*", (route) => {
    const address = route.request().url();
    const u = new URL(address);
    if (address.startsWith(url) && !address.includes("/api/")) return route.continue();
    if (u.hostname === "iss.moex.com")
      return route.fulfill({
        json: [{}, respondISS(u)],
        headers: { "access-control-allow-origin": "*" },
      });
    if (u.hostname === "relay.example.org") {
      proxyRequests.push(u.searchParams.get("url"));
      return route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } });
    }
    unexpected.push(address);
    return route.abort();
  });
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.stack);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log("browser:", m.text(), m.location().url);
  });
  let click = (s) => page.locator(s).first().click(),
    esc = () => page.keyboard.press("Escape");
  let main = async () => {
    await page.waitForSelector(".legend .ohlc");
    await page.evaluate(() => document.fonts.ready);
  };
  await page.goto(url);
  await main();
  console.log("Static preview", url, "title", await page.title());
  assert.equal(await page.evaluate(() => document.fonts.check("13px Inter", "График")), true);
  assert.equal(await page.evaluate(() => app.active.bars.length), 1000);
  assert.equal(await page.evaluate(() => app.active.provider), "MOEX ISS");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const historyRequests = [];
  const trackHistory = (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/SBER/candles.json")) historyRequests.push(url.searchParams.get("from"));
  };
  page.on("request", trackHistory);
  await page.reload();
  await main();
  // The fixture ends at midnight, so just one candle is in the latest trading date.
  assert.ok(historyRequests.length && historyRequests.every((day) => day === "2026-09-01"));
  page.off("request", trackHistory);
  const checkCache = await page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const original = Date.now;
    const load = async () => {
      let last;
      const { cfg } = app.active;
      const chart = await api.candles(cfg.symbol, cfg.tf, app.settings.bars || 3000, {
        onProgress: (progress) => { last = progress; },
      });
      return [last.fromCache, last.received ?? 0, chart.candles.length];
    };
    try {
      const memory = await load();
      Date.now = () => original() + 3600000;
      const stored = await load();
      await api.clearHistory();
      Date.now = original;
      const cleared = await load();
      return { memory, stored, cleared };
    } finally {
      Date.now = original;
    }
  });
  assert.deepEqual(checkCache, {
    memory: [1000, 0, 1000], stored: [999, 1, 1000], cleared: [0, 1000, 1000],
  });
  const cryptoPages = [];
  const bybit = "https://api.bybit.com/v5/market/kline?*";
  await page.route(bybit, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const count = Number(params.get("limit"));
    cryptoPages.push(count);
    const list = bars.get(60).slice(-count).reverse().map((b) =>
      [Date.parse(b.begin.replace(" ", "T") + "Z"), b.open, b.high, b.low, b.close, b.volume]);
    return route.fulfill({ json: { retCode: 0, result: { list } }, headers: { "access-control-allow-origin": "*" } });
  });
  const cryptoHit = await page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const first = await api.candles("BYBIT:BTCUSDT.P", "1h", 500);
    let cached;
    const next = await api.candles("BYBIT:BTCUSDT.P", "1h", 400, {
      onProgress: (p) => { cached = p.fromCache; },
    });
    return { cached, same: JSON.stringify(first.candles.slice(-400)) === JSON.stringify(next.candles) };
  });
  assert.ok(cryptoHit.same && cryptoHit.cached > 390);
  assert.ok(cryptoPages.length === 2 && cryptoPages[1] <= 5);
  await page.unroute(bybit);
  await checkLiveChart(page);
  await page.context().setOffline(true);
  await page.reload();
  await main();
  assert.ok(await page.evaluate(() => !!app.active.cachedAt && app.active.bars.length === 1000));
  await click("#howToBtn");
  await page.waitForSelector(".guide article h1");
  await click('[data-guide-lang="en"]');
  await page.waitForSelector("#guide-quick-start");
  await click('[data-guide-lang="ru"]');
  await page.waitForSelector("#guide-быстрый-старт");
  await esc();
  await click('[data-tab="paper"]');
  await click("#ppBuy");
  assert.equal(await page.evaluate(() => app.state.paper.history.length), 0);
  await click('[data-tab="paper"]');
  await page.context().setOffline(false);
  await page.waitForFunction(() => !app.active.loading && !app.active.cachedAt);
  await checkHowTo(page);
  await checkSymbolBrowser(page, "MOEX", "moex", "MOEX:GAZP", "MOEX:ROSN", "MOEX:SB");
  await checkInstrumentTabs(page, "MOEX", "moex", "MOEX:GAZP");
  await click("#settingsBtn");
  await page.selectOption("#sUtc", "MSK");
  await page.selectOption("#sDensity", "compact");
  await click("[data-ok]");
  await click("#tfMenu");
  await click('[data-pin="10m"]');
  await esc();
  await click("#tfButtons [data-tf='10m']");
  await page.waitForFunction(() => window.app.active.cfg.tf === "10m" && !window.app.active.loading);
  await click("#templates");
  await page.fill("#snapshotName", "Template");
  await click("#snapshotSave");
  await esc();
  await click('[data-tf="1D"]');
  await click("#templates");
  await click("[data-load]");
  await page.waitForFunction(() => window.app.active.cfg.tf === "10m" && !window.app.active.loading);
  await click("#spaces");
  await page.fill("#snapshotName", "My workspace");
  await click("#snapshotSave");
  await esc();
  await click('[data-tab="tester"]');
  await click("#tRun");
  await page.waitForSelector("#tEq");
  await click('[data-view="Statistics"]');
  assert.equal(await page.locator("#tOut .stat").count(), 16);
  await click('[data-view="Trades"]');
  await click('[data-view="Drawdown"]');
  assert.ok((await page.locator("#tEq").boundingBox()).height >= 150);
  await click('[data-view="Properties"]');
  await page.fill('[data-s="feePct"]', "2.5");
  await click('[data-tab="screener"]');
  await page.waitForSelector("#scTable tr");
  await click('[data-tab="tester"]');
  assert.equal(await page.inputValue('[data-s="feePct"]'), "2.5");
  await click("#tRun");
  await click('[data-view="Quant checks"]');
  await click("[data-run]");
  await page.waitForSelector(".quant-verdict");
  await click('[data-tf="1D"]');
  await page.waitForFunction(() => !window.app.active.loading);
  assert.equal(await page.evaluate(() => window.app.active.extraMarkers.length), 0);
  assert.equal(await page.locator("#tOut").textContent(), "");
  await click('[data-tab="editor"]');
  await page.waitForSelector("#edCode");
  await page.fill("#edCode", "// draft");
  await click('[data-tab="tester"]');
  await click('[data-tab="editor"]');
  await page.waitForSelector("#edCode");
  assert.equal(await page.inputValue("#edCode"), "// draft");
  await click("#sideToggle");
  // Reloading during the 400ms debounce should flush pending changes.
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    if (app.saveTimer !== null) throw new Error("Pending save on pagehide");
  });

  await page.reload();
  await main();
  assert.equal(await page.isVisible("#side"), false);
  assert.ok(
    await page.evaluate(
      () =>
        app.state.workspaces["My workspace"] &&
        app.settings.quick.includes("10m") &&
        app.settings.zone === "MSK",
    ),
  );
  await click("#spaces");
  await click("[data-load]");
  await main();
  assert.ok(await page.isVisible("#side"));
  await click("#alertBtn");
  await page.waitForSelector("#aSym");
  await page.fill("#aMsg", "MOEX test");
  await click("#aOk");
  await page.waitForSelector("#alList [data-id]");
  assert.ok((await page.innerText("#alList")).includes("MOEX test"));
  await click('#alList [data-act="toggle"]');
  assert.equal(
    await page.evaluate(async () => (await import("./js/api.js")).api.alerts.list()[0].active),
    false,
  );
  await click("#exportBtn");
  await click(".menu:not(#overflow) [data-index='1']");
  await page.waitForSelector("#cTime");
  await esc();
  await click("#more");
  await click("#syncSymbol");
  await click("#layoutSel");
  await click('[data-layout="4"]');
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".pane").count(), 4);
  await click("#themeBtn");
  await click("#layoutSel");
  await click('[data-layout="1"]');
  await click("#indicatorsBtn");
  await click(".favorite");
  await esc();
  await click("#replayBtn");
  await page
    .locator(".chart")
    .first()
    .click({ position: { x: 310, y: 185 } });
  await page.waitForSelector('[data-r="exit"]');
  await click('[data-r="exit"]');
  await click('[data-tab="financials"]');
  await page.locator("#bottomBody .hint-text").first().waitFor();
  await click('[data-tab="seasonals"]');
  await click('[data-tab="paper"]');
  await page.waitForTimeout(250);
  for (let w of [360, 390, 600, 820, 1024, 1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width: w, height: w > 1200 ? 900 : 768 });
    await page.waitForTimeout(80);
    let fits = await page.evaluate(
      () => document.querySelector("#sideToggle").getBoundingClientRect().right <= innerWidth,
    );
    assert.ok(fits, "toolbar " + w);
    if (w === 360) {
      assert.equal(await page.isVisible("#side"), false);
      await click("#sideToggle");
      assert.equal(await page.isVisible("#side"), true);
      await esc();
      assert.equal(await page.isVisible("#side"), false);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await click("#settingsBtn");
  await click(".proxy-settings summary");
  assert.equal(await page.inputValue("#proxyUrl"), "");
  await page.fill("#proxyUrl", "https://relay.example.org/forward?url={url}");
  await page.check('[data-proxy="calendar"]');
  await Promise.all([page.waitForNavigation(), click("[data-ok]")]);
  await main();
  await page.evaluate(async () => (await import("./js/api.js")).api.calendar());
  assert.equal(
    await page.evaluate(async () => (await import("./js/api.js")).api.alerts.list()[0].active),
    false,
  );
  assert.deepEqual(proxyRequests, ["https://nfs.faireconomy.media/ff_calendar_thisweek.json"]);
  await click('[data-tab="editor"]');
  await page.waitForSelector("#edSaveAdd");
  await click("#edSaveAdd");
  await page.waitForFunction(() =>
    app.active.cfg.indicators.some((d) => d.id === "custom:ema-ribbon-squeeze"),
  );
  await click('[data-tab="tester"]');
  await click('[data-view="Properties"]');
  await page.setInputFiles("#tImpFile", {
    name: "prices.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "time,open,high,low,close,volume\n" +
        Array.from({ length: 100 }, (_, i) =>
          [1704067200 + i * 86400, 10, 12, 8, 11, 100].join(","),
        ).join("\n"),
    ),
  });
  await page.waitForFunction(() => app.active.cfg.symbol === "CSV:PRICES" && !app.active.loading);
  await page.evaluate(() => app.flushSave());
  await page.reload();
  await main();
  assert.equal(await page.evaluate(() => app.active.bars.length), 100);
  assert.equal(
    await page.evaluate(
      async () => !!(await import("./lib/indicators.js")).BY_ID["custom:ema-ribbon-squeeze"],
    ),
    true,
  );
  // Back up an actual workspace and restore it from a file in the same profile.
  await click("#settingsBtn");
  const [backup] = await Promise.all([page.waitForEvent("download"), click("#backup")]);
  const settings = JSON.parse(await readFile(await backup.path(), "utf8"));
  assert.equal(settings.panes[0].symbol, "CSV:PRICES");
  assert.ok(settings.workspaces["My workspace"]);
  assert.ok(!JSON.stringify(settings).includes("relay.example.org"));
  assert.ok(!JSON.stringify(settings).includes("MOEX test"));
  settings.settings.zone = "UTC";
  page.once("dialog", (dialog) => dialog.accept());
  await Promise.all([
    page.waitForNavigation(),
    page.setInputFiles("#backupFile", {
      name: "settings.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(settings)),
    }),
  ]);
  await main();
  assert.equal(await page.evaluate(() => app.settings.zone), "UTC");
  assert.deepEqual(
    await page.evaluate(async () => (await import("./browser/sources.js")).proxy.selected),
    ["calendar"],
  );

  // A fresh user whose browser cannot load ISS must be able to open Settings
  // on the error screen, choose a proxy and recover without clearing storage.
  const blocked = await browser.newPage({ locale: "ru-RU" });
  blocked.setDefaultTimeout(8000);
  blocked.on("pageerror", (e) => errors.push(e.message));
  await blocked.addInitScript(() => {
    const fetch = window.fetch;
    window.issRequests = [];
    window.fetch = (input, options) => {
      if (new URL(input, location.href).hostname === "iss.moex.com")
        window.issRequests.push([options.credentials, options.redirect, options.cache]);
      return fetch(input, options);
    };
  });
  let passportMode = false,
    marker = "granted";
  let directCount = 0,
    forwarded = 0;
  await blocked.route("**/*", (route) => {
    const address = route.request().url();
    if (address.startsWith(url) && !address.includes("/api/")) return route.continue();
    const u = new URL(address);
    if (u.hostname === "iss.moex.com") {
      directCount++;
      if (passportMode) {
        const headers = {
          "Access-Control-Allow-Origin": new URL(url).origin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Expose-Headers": "X-MicexPassport-Marker",
        };
        const probe = u.searchParams.get("iss.only") === "marketdata";
        const candles = u.pathname.endsWith("/candles.json");
        // Other ISS responses must not override the active chart's marker.
        if (marker && (probe || candles)) headers["X-MicexPassport-Marker"] = marker;
        if (!probe && !candles) headers["X-MicexPassport-Marker"] = "denied";
        if (marker === "forbidden") return route.fulfill({ status: 403, headers, body: "" });
        const json = probe
          ? { marketdata: { columns: ["SECID", "LAST"], data: [["SBER", 275]] } }
          : [{}, respondISS(u)];
        return route.fulfill({ headers, json });
      }
      return route.abort("connectionfailed");
    }
    if (u.hostname === "relay.example.org" && u.searchParams.has("url")) {
      const target = new URL(u.searchParams.get("url"));
      if (target.origin === "https://iss.moex.com") {
        forwarded++;
        return route.fulfill({
          json: [{}, respondISS(target)],
          headers: { "access-control-allow-origin": "*" },
        });
      }
    }
    unexpected.push(address);
    return route.abort();
  });
  await blocked.goto(url);
  await blocked.waitForSelector(".pane-msg.load-error button");
  assert.ok(directCount > 0);
  await blocked.click("#settingsBtn");
  await blocked.click(".proxy-settings summary");
  await blocked.fill("#proxyUrl", "http://relay.example.org/");
  await blocked.check('[data-proxy="moex"]');
  await blocked.click("[data-ok]");
  await blocked.waitForSelector("#proxyError:not(:empty)");
  await blocked.fill("#proxyUrl", "https://relay.example.org/forward");
  const countBefore = directCount;
  await Promise.all([blocked.waitForNavigation(), blocked.click("[data-ok]")]);
  await blocked.waitForSelector(".legend .ohlc");
  assert.equal(await blocked.evaluate(() => app.active.bars.length), 1000);
  assert.ok(forwarded > 0);
  assert.equal(directCount, countBefore);

  const storedTimes = () => blocked.evaluate(async () => {
    const { api } = await import("./js/api.js");
    return (await api.store.all("history")).map((item) => item.at);
  });
  const publicTimes = await storedTimes();
  assert.ok(publicTimes.length >= 2);
  passportMode = true;
  await blocked.click("#settingsBtn");
  await blocked.click(".proxy-settings summary");
  const passport = blocked.locator("#moexPassport");
  const moexProxy = blocked.locator('[data-proxy="moex"]');
  assert.equal(await passport.isChecked(), false);
  assert.equal(await moexProxy.isChecked(), true);
  await passport.check();
  assert.equal(await moexProxy.isDisabled(), true);
  assert.equal(await moexProxy.isChecked(), false);
  await blocked.click("#checkPassport");
  await blocked.waitForSelector('#passportResult[data-access="granted"]');
  const proxyCount = forwarded;
  await Promise.all([blocked.waitForNavigation(), blocked.click("[data-ok]")]);
  await blocked.waitForSelector('#feed[data-access="granted"]');
  assert.ok((await blocked.innerText("#feed")).includes("Реальное время"));
  const requests = await blocked.evaluate(() => window.issRequests);
  assert.ok(requests.length > 2);
  for (const flags of requests) assert.deepEqual(flags, ["include", "error", "no-store"]);
  assert.equal(forwarded, proxyCount);
  for (const [value, expected] of [
    ["denied", "delayed"],
    ["", "unknown"],
    ["forbidden", "forbidden"],
  ]) {
    marker = value;
    await blocked.click("#feed");
    await blocked.waitForSelector('#feed[data-access="' + expected + '"]');
    assert.ok(!(await blocked.innerText("#feed")).includes("Реальное время"));
  }
  assert.equal(await blocked.evaluate(() => app.active.bars.length), 0);
  assert.deepEqual(await storedTimes(), publicTimes, "Passport data must not enter IndexedDB");
  assert.equal(forwarded, proxyCount);
  await blocked.click("#settingsBtn");
  await blocked.click(".proxy-settings summary");
  assert.equal(await passport.isChecked(), true);
  await passport.uncheck();
  assert.equal(await moexProxy.isChecked(), true);
  assert.equal(await moexProxy.isEnabled(), true);
  passportMode = false;
  await Promise.all([blocked.waitForNavigation(), blocked.click("[data-ok]")]);
  await blocked.waitForSelector(".legend .ohlc");
  assert.ok(forwarded > proxyCount);
  assert.equal(await blocked.evaluate(() => window.issRequests.length), 0);
  await blocked.close();
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log(
    "Passed: static subpath, IndexedDB, offline reload, settings export/import, blocked ISS recovery, MOEX Passport and access markers, proxy routing, CSV, custom scripts, assets, Russian localization, HowTo, symbol browser, instrument tabs, workspace persistence, reload, templates, strategy report, drafts, alerts, live chart scaling, chart actions, replay, responsive toolbar",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
