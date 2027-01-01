import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFile, mkdtemp, rm } from "node:fs/promises";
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

async function checkCallIncrease(browser, url) {
  const page = await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(8000);
  let round, final;
  await page.route("**/*", route => {
    const req = route.request();
    if (!req.url().startsWith(url)) return route.abort();
    if (!req.url().includes("/__llm/")) return route.continue();
    final = req.postDataJSON();
    const message = ++round <= 2 ? {
      tool_calls:[{id:"id"+round,type:"function",function:{name:"get_active_chart",arguments:"{}"}}],
    } : {content:"Finished"};
    return route.fulfill({json:{choices:[{message}]}});
  });
  try {
    await page.addInitScript(() => localStorage.setItem("qt-ai-local-v1",JSON.stringify({steps:1})));
    await page.goto(url);
    await page.click('[data-tab="ai"]');
    for (const approve of [true,false]) {
      round = 0;
      await page.fill("#aiPrompt","Chart " + approve);
      await page.click("#aiSend");
      const dialog = page.locator(".ai-confirm");
      await dialog.waitFor();
      assert.match(await dialog.innerText(),/1\/1/);
      assert.match(await dialog.locator(".primary").innerText(),/2/);
      await dialog.locator(approve ? ".primary" : "button:not(.primary)").click();
      await page.waitForFunction(()=>!document.querySelector("#aiPrompt").disabled);
      assert.equal(round,3);
      assert.equal(!!final.tools,approve);
      assert.equal(final.messages.filter(m=>m.role==="tool").length,approve ? 2 : 1);
      assert.ok((await page.innerText("#aiCallCount")).endsWith(approve ? "2/2" : "1/1"));
    }
    console.log("Passed: increase and stop tool calls, reset on next turn");
  } finally { await page.context().close(); }
}

async function checkLargeMarkdown(page) {
  const result = await page.evaluate(async () => {
    const { renderMarkdown } = await import("./js/ai/markdown.js");
    const stream = document.createElement("div");
    stream.className = "qt-ai";
    stream.style.cssText = "position:fixed;inset:0 auto auto 0;height:380px;width:420px;overflow:auto;display:block";
    const message = document.createElement("div");
    message.className = "ai-msg ai-streaming";
    stream.append(message);
    document.body.append(stream);
    try {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const text = "~~~js\r\n" + "const x = 1;\r\n".repeat(200) + "~~~\r\n\r\n" +
        "## Section\n\n**Text** and more.\n\n".repeat(500) + "[Guide][ref]\n\n";
      renderMarkdown(message, text);
      await frame();
      await frame();
      const code = message.querySelector("pre");
      stream.scrollTop = 700;
      const more = text + "| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>";
      renderMarkdown(message, more);
      await frame();
      const stable = code?.isConnected && stream.scrollTop === 700;
      message.classList.remove("ai-streaming");
      renderMarkdown(message, more + "\n\n[ref]: https://example.com");
      await frame();
      return {
        stable, retained: code?.isConnected && stream.scrollTop === 700,
        headings: message.querySelectorAll("h2").length,
        cells: message.querySelectorAll("td").length,
        link: message.querySelector("a")?.href, unsafe: !!message.querySelector("script"),
      };
    } finally {
      stream.remove();
    }
  });
  assert.deepEqual(result, {
    stable: true, retained: true, headings: 500, cells: 2, link: "https://example.com/", unsafe: false,
  });
}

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
    assert.equal(await guide.locator("pre code.language-js").count(), 8);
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
    for (const name of ["LICENSE", "LICENSE.ru.md", "LICENSE-MIT", "NOTICE"]) {
      const credit = guide.locator('.guide-credits [download="' + name + '"]');
      const [copy] = await Promise.all([page.waitForEvent("download"), credit.click()]);
      assert.ok([name, name + ".txt"].includes(copy.suggestedFilename()));
      assert.equal(await readFile(await copy.path(), "utf8"), await readFile(new URL("../public/" + name, import.meta.url), "utf8"));
    }
    const link = guide.locator(".guide-tools [download]");
    assert.ok((await link.getAttribute("href")).endsWith("/" + filename));
    const [file] = await Promise.all([page.waitForEvent("download"), link.click()]);
    assert.equal(file.suggestedFilename(), filename);
    assert.equal(await file.failure(), null);
  };
  await page.click("#howToBtn");
  await guide.locator('article[lang="ru"] h1').waitFor();
  await checkDocument("HowTo.md", "стратег");
  const items = await guide.locator("nav button").count();
  await guide.locator("article a", { hasText: "Локальные LLM и CORS" }).first().click();
  await page.waitForFunction(() => document.querySelector(".guide nav [aria-current]")?.textContent === "Локальные LLM и CORS");
  await switchTo("en", "Local LLMs and CORS");
  await switchTo("ru", "Локальные LLM и CORS");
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

async function checkWatchlistMenu(page) {
  const chart = page.locator(".chart").first();
  const sub = page.locator(".submenu");
  const open = async () => {
    await chart.click({ button: "right", position: { x: 330, y: 170 } });
    await page.locator('.popup.menu [aria-haspopup="menu"]').hover();
    await sub.waitFor();
  };
  const entry = name => sub.getByText(name, { exact: true });
  const state = () => page.evaluate(() => app.state.watchlists);
  // All lists fetches every quote. Keep this fixture on the mocked MOEX feed.
  const mainSymbols = await page.evaluate(() => app.state.watchlists.Main.splice(0));
  const original = await state();
  await page.selectOption("#wlSel", "");
  await open();
  assert.equal(await entry("MOEX").getAttribute("aria-checked"), "true");
  assert.equal(await entry("Main").getAttribute("aria-checked"), "false");
  await entry("Main").click();
  assert.deepEqual((await state()).Main, [...original.Main, "MOEX:SBER"]);
  await open();
  assert.equal(await entry("Main").getAttribute("aria-checked"), "true");
  await entry("Main").click();
  assert.deepEqual(await state(), original);
  await open();
  await entry("Новый список").click();
  await page.fill("#watchlistName", "MOEX");
  await page.click("#modalCard [data-ok]");
  assert.deepEqual(await state(), original);
  await page.fill("#watchlistName", "Test <1>");
  await page.press("#watchlistName", "Enter");
  assert.deepEqual((await state())["Test <1>"], ["MOEX:SBER"]);
  assert.equal(await page.inputValue("#wlSel"), "");
  await open();
  assert.equal(await entry("Test <1>").getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await page.selectOption("#wlSel", "Test <1>");
  await page.click("#wlDel");
  await page.waitForSelector(".qt-question[open]");
  await page.keyboard.press("Escape");
  assert.equal(await page.inputValue("#wlSel"), "Test <1>");
  await page.click("#wlDel");
  await page.click(".qt-question [data-accept]");
  await page.selectOption("#wlSel", "MOEX");
  assert.deepEqual(await state(), original);
  await page.evaluate(symbols => {
    app.state.watchlists.Main = symbols;
    app.persist();
    app.flushSave();
  }, mainSymbols);
}

async function checkIndicatorMenu(page) {
  const uid = await page.evaluate(() => app.active.addIndicator("ema", { length: 4 }));
  const open = async () => {
    await page.locator(".popup.menu").getByText(/Настройки индикатора/).click();
    return page.inputValue('#modalCard [data-k="length"]');
  };
  const atSeries = async id => {
    const { x, y } = await page.evaluate(id => {
      const p = app.active;
      const plot = p.indSeries.get(id);
      const rect = p.chart.panes()[plot.pane].getHTMLElement().getBoundingClientRect();
      const i = p.shown.length - 12, s = plot.series[0];
      return { x: rect.left + p.chart.timeScale().logicalToCoordinate(i),
        y: rect.top + s.priceToCoordinate(s.dataByIndex(i).value) };
    }, id);
    await page.mouse.click(x, y, { button: "right" });
    return open();
  };
  const [ema, rsi] = await page.evaluate(() => app.active.cfg.indicators.map(i => i.uid));
  assert.equal(await atSeries(ema), "21");
  await page.keyboard.press("Escape");
  assert.equal(await atSeries(uid), "4");
  await page.fill('#modalCard [data-k="length"]', "8");
  await page.click("#modalCard [data-ok]");
  await page.locator(`.legend [data-uid="${uid}"] .name`).click({ button: "right" });
  assert.equal(await open(), "8");
  await page.keyboard.press("Escape");
  assert.equal(await atSeries(rsi), "14");
  await page.keyboard.press("Escape");
  await page.evaluate(uid => app.active.removeIndicator(uid), uid);
}

async function checkDrawingSettings(page) {
  const chart = page.locator(".chart").first();
  const position = { x: 260, y: 112 };
  const open = async () => {
    await chart.click({ button: "right", position });
    await page.locator(".popup.menu").getByText("Настройки рисунка", { exact: true }).click();
    await page.waitForSelector(".drawing-settings");
  };
  await page.evaluate(() => app.setTool("hline"));
  await chart.click({ position });
  const read = () => page.evaluate(() => app.getDrawings(app.active.cfg.symbol).at(-1));
  const before = await read();
  assert.equal(before.type, "hline");
  await page.evaluate(() => app.setTool("text"));
  await chart.click({ position });
  const note = page.locator(".qt-question input");
  await note.fill("Заметка");
  await note.press("Enter");
  assert.equal((await read()).text, "Заметка");
  await page.click('[data-act="clear"]');
  await page.keyboard.press("Escape");
  assert.equal((await read()).text, "Заметка");
  await page.evaluate(() => app.active.deleteSelectedDrawing());
  assert.deepEqual(await read(), before);
  await open();
  await page.selectOption(".drawing-settings [data-width]", "5");
  await page.keyboard.press("Escape");
  assert.deepEqual(await read(), before);
  await open();
  await page.click(".drawing-settings summary");
  await page.click('.drawing-settings [data-swatch="#009688"]');
  await page.selectOption(".drawing-settings [data-width]", "3");
  await page.selectOption(".drawing-settings [data-style]", "dotted");
  await page.fill(".drawing-settings [data-opacity]", "65");
  await page.fill(".drawing-settings [data-caption]", "Уровень 1");
  await page.click("#modalCard [data-ok]");
  assert.deepEqual(await read(), { ...before, color: "#009688", style: "dotted", width: 3, opacity: 65, label: "Уровень 1" });
  await open();
  assert.equal(await page.inputValue("#drawingColor"), "#009688");
  assert.equal(await page.inputValue(".drawing-settings [data-caption]"), "Уровень 1");
  await page.click("#modalCard [data-cancel]");
  await page.evaluate(() => {
    const p = app.active;
    p.drawings.setItems(p.drawings.items.slice(0, -1));
    app.saveDrawings(p.cfg.symbol, p.drawings.items);
  });
}

async function checkPriceAxisDrag(page) {
  const chart = page.locator(".chart").first();
  await page.evaluate(() => app.setTool("hline"));
  await chart.click({position: {x: 260, y: 112}});
  const read = () => page.evaluate(() => {
    const p = app.active;
    const rect = p.chartEl.getBoundingClientRect();
    const point = p.drawings.items.at(-1).points[0];
    return { point, y: rect.top + p.main.priceToCoordinate(point.price),
      axis: rect.right - p.chart.priceScale("right").width() / 2,
      plot: rect.left + 180, auto: p.chart.priceScale("right").options().autoScale };
  });
  const drag = async (x, y) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 42, {steps: 6});
    await page.mouse.up();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  };
  const before = await read();
  await drag(before.axis, before.y);
  const after = await read();
  assert.deepEqual(after.point, before.point, "Scaling the price axis must leave the line unchanged");
  assert.equal(after.auto, false);
  assert.ok(Math.abs(after.y - before.y) > 1, "The price scale should change");
  await drag(after.plot, after.y);
  assert.notEqual((await read()).point.price, before.point.price, "Dragging inside the plot moves the line");
  await page.evaluate(autoScale => {
    const p = app.active;
    p.drawings.setItems(p.drawings.items.slice(0,-1));
    app.saveDrawings(p.cfg.symbol, p.drawings.items);
    p.chart.priceScale("right").applyOptions({autoScale});
  }, before.auto);
  // Place a control point within the hit tolerance of the first pixels
  // of the price scale. Exercise both the selected handle and the object.
  const tools = await page.evaluate(async () => {
    const { TOOLS } = await import("./js/drawings.js");
    return TOOLS.filter(t => t.points).map(({id, points}) => ({id, points}));
  });
  const {original, range} = await page.evaluate(() => {
    const ts = app.active.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    ts.applyOptions({barSpacing: 4});
    return {original:app.active.drawings.items, range};
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  for (const tool of tools) {
    for (const selected of [true, false]) {
      const fixture = await page.evaluate(({tool, selected}) => {
        const p = app.active, ts = p.chart.timeScale(), d = p.drawings;
        const w = ts.width(), h = p.chart.panes()[0].getHeight();
        const point = (x, y) => {
          const index = ts.coordinateToLogical(x);
          return {time:p.timeOfLogical(index), price:p.main.coordinateToPrice(y)};
        };
        const y = Math.round(h * 0.32);
        const points = [point(w-2,y), point(w-140,y+47), point(w-70,y+86)].slice(0,tool.points);
        const item = {id:"axis-test", type:tool.id, points, text:"Test"};
        d.setItems([item]);
        if (selected) d.selected = item;
        const rect = p.chartEl.getBoundingClientRect();
        const axis = Math.ceil(rect.left + w) + 1;
        const x = axis - rect.left;
        return {points, axis, y:rect.top+y, plot:rect.left+d.x(points[0].time),
          overlaps: selected ? d.handleAt(item,x,y) === 0 : d.hitTest(x,y) === item};
      }, {tool, selected});
      const label = tool.id + (selected ? " handle" : " body");
      assert.ok(fixture.overlaps, label + " must overlap the axis hit area");
      await drag(fixture.axis, fixture.y);
      const result = await page.evaluate(() => {
        const p = app.active, item = p.drawings.items[0];
        return {points:item.points, selected:p.drawings.selected === item,
          y:p.chartEl.getBoundingClientRect().top + p.main.priceToCoordinate(item.points[0].price)};
      });
      assert.deepEqual(result.points, fixture.points, label + " moved while scaling");
      assert.equal(result.selected, selected, label + " selection changed while scaling");
      assert.ok(Math.abs(result.y - fixture.y) > 1, label + " blocked scaling");
      if (selected) {
        await drag(fixture.plot, result.y);
        assert.notDeepEqual(await page.evaluate(() => app.active.drawings.items[0].points),
          fixture.points, label + " cannot be dragged inside the plot");
      }
      await page.evaluate(() => app.active.chart.priceScale("right").applyOptions({autoScale:true}));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
  }
  await page.evaluate(({original, range, autoScale}) => {
    const p = app.active;
    p.chart.timeScale().setVisibleLogicalRange(range);
    p.drawings.setItems(original);
    app.saveDrawings(p.cfg.symbol, original);
    p.chart.priceScale("right").applyOptions({autoScale});
  }, {original,range,autoScale:before.auto});
  console.log("Price axis and plot dragging passed:", tools.map(t=>t.id).join(", "));
}

async function checkLineStyles(page) {
  let uid = await page.evaluate(() => app.active.addIndicator("macd"));
  const expand = key => page.locator('.plot-row:has([data-c="' + key + '"]) summary').click();
  const appearance = () => page.evaluate(uid => app.active.indSeries.get(uid).series.map(s => {
    const { lineWidth, color, lastValueVisible } = s.options();
    return [lineWidth, color, lastValueVisible];
  }), uid);
  const open = () => page.evaluate((uid) => {
    const pane = app.active;
    app.openIndicatorSettings(pane, pane.cfg.indicators.find((ind) => ind.uid === uid));
  }, uid);
  const styles = () => page.evaluate((uid) => app.active.indSeries.get(uid).series.map((s) => {
    const { lineStyle, lineType } = s.options();
    return [lineStyle, lineType];
  }), uid);
  const macdDefaults = (await appearance()).slice(1);
  await open();
  assert.equal(await page.locator(".plot-stroke:not([hidden]) [data-line-style]").count(), 2);
  assert.equal(await page.locator("[data-opacity]").count(), 3);
  assert.equal(await page.locator(".plot-stroke:not([hidden]) [data-line-width]").count(), 8);
  const macd = page.locator('[data-line-style="macd"]');
  const shift = page.locator("#modalCard [data-shift]");
  assert.equal(await shift.inputValue(), "0");
  await shift.fill("-1");
  assert.match(await page.locator("[data-shift-hint]").textContent(), /более поздние/);
  await shift.fill("1.5");
  await page.click("#modalCard [data-ok]");
  assert.equal(await shift.isVisible(), true);
  await shift.fill("1");
  const previous = await page.evaluate((uid) => app.active.indResults[uid].macd.at(-2), uid);
  assert.ok(Number.isFinite(previous));
  assert.equal(await macd.locator("option").count(), 5);
  await expand("hist");
  await page.fill('[data-opacity-value="hist"]', "25");
  await expand("hist");
  await expand("macd");
  const row = page.locator('.plot-row:has([data-c="macd"])');
  const hex = row.locator("[data-c]");
  assert.equal(await page.locator('#modalCard input[type="color"]').count(), 0);
  assert.equal(await row.locator("[data-swatch]").count(), 80);
  assert.equal(await row.locator('[data-swatch][aria-pressed="true"]').getAttribute("data-swatch"), macdDefaults[0][1]);
  await row.locator('[data-swatch="#2962ff"]').press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await hex.inputValue(), "#bbdefb");
  await hex.fill("oops");
  await page.click("#modalCard [data-ok]");
  assert.equal(await hex.getAttribute("aria-invalid"), "true");
  assert.ok(await hex.isVisible());
  await macd.selectOption("3");
  await page.check('[data-line-width="macd"][value="3"]');
  await page.click('.plot-row:has([data-c="macd"]) [data-swatch="#ff9800"]');
  await page.fill('[data-opacity-value="macd"]', "64");
  assert.equal(await page.inputValue('[data-opacity="macd"]'), "64");
  const preview = row.locator("line");
  assert.equal(await preview.getAttribute("stroke"), "rgba(255,152,0,0.64)");
  assert.equal(await preview.getAttribute("stroke-width"), "3");
  assert.equal(await preview.getAttribute("stroke-dasharray"), "18 18");
  await expand("macd");
  await expand("signal");
  await page.selectOption('[data-line-style="signal"]', "2");
  await page.locator('[data-opacity="signal"]').press("Home");
  assert.equal(await page.inputValue('[data-opacity-value="signal"]'), "0");
  await page.click("#modalCard [data-ok]");
  const expected = [[3, "rgba(255,152,0,0.64)", true], [1, "rgba(255,109,0,0)", false]];
  assert.deepEqual((await appearance()).slice(1), expected);
  const histColor = await page.evaluate(uid => app.active.indSeries.get(uid).series[0].data().find(d => d.color).color, uid);
  assert.match(histColor, /,0\.25\)$/);
  assert.deepEqual((await styles()).slice(1), [[3, 0], [2, 0]]);
  assert.equal(await page.evaluate((uid) => app.active.indResults[uid].macd.at(-1), uid), previous);
  assert.match(await page.locator(`.legend [data-uid="${uid}"] .name`).textContent(), /\+1/);
  await open();
  assert.equal(await shift.inputValue(), "1");
  assert.equal(await macd.inputValue(), "3");
  await expand("macd");
  assert.equal(await page.inputValue('[data-opacity-value="macd"]'), "64");
  assert.equal(await hex.inputValue(), "#ff9800");
  await hex.fill("#09C");
  await hex.blur();
  assert.equal(await hex.inputValue(), "#0099cc");
  assert.equal(await row.locator('[data-swatch][aria-pressed="true"]').count(), 0);
  assert.equal(await page.inputValue('[data-line-width="macd"]:checked'), "3");
  await page.check('[data-line-width="macd"][value="1"]');
  await page.fill('[data-opacity-value="macd"]', "99");
  await macd.selectOption("1");
  await page.keyboard.press("Escape");
  assert.deepEqual((await appearance()).slice(1), expected);
  assert.deepEqual((await styles()).slice(1), [[3, 0], [2, 0]]);
  await open();
  await page.click("#modalCard [data-reset]");
  assert.deepEqual((await styles()).slice(1), [[0, 0], [0, 0]]);
  assert.deepEqual((await appearance()).slice(1), macdDefaults);
  assert.equal(await page.evaluate((uid) => app.active.cfg.indicators.find(x => x.uid === uid).shift, uid), 0);
  await page.evaluate((uid) => app.active.removeIndicator(uid), uid);

  uid = await page.evaluate(async () => {
    const { registerIndicator } = await import("./lib/indicators.js");
    const def = registerIndicator({
      id: "custom:style-test", name: "Styled highs and lows",
      outputs: [{ key: "high", lineStyle: 2, lineWidth: 4, opacity: 60 }, { key: "low", lineStyle: 4 }],
      calc: bars => ({ high: bars.map(b => b.high), low: bars.map(b => b.low) }),
    });
    return app.active.addIndicator(def.id);
  });
  assert.deepEqual(await styles(), [[2, 0], [4, 0]]);
  await open();
  const high = page.locator('[data-line-style="high"]');
  const defaults = await appearance();
  assert.match(defaults[0][1], /^rgba\(.*0\.6\)$/);
  assert.notEqual(await page.inputValue('[data-c="high"]'), await page.inputValue('[data-c="low"]'));
  await expand("high");
  await page.fill('[data-c="high"]', "F0a");
  await page.check('[data-line-width="high"][value="2"]');
  await page.fill('[data-opacity-value="high"]', "100");
  assert.equal(await high.inputValue(), "2");
  await high.selectOption("0");
  await page.click("#modalCard [data-ok]");
  assert.deepEqual(await styles(), [[0, 0], [4, 0]]);
  assert.deepEqual((await appearance())[0], [2, "#ff00aa", false]);
  await open();
  await page.click("#modalCard [data-reset]");
  assert.deepEqual(await styles(), [[2, 0], [4, 0]]);
  assert.deepEqual(await appearance(), defaults);
  await page.evaluate((uid) => app.active.removeIndicator(uid), uid);

  await page.evaluate(() => app.openSettings());
  const candles = page.locator('.chart-color:has(#lUp)');
  assert.equal(await page.locator('#modalCard input[type="color"]').count(), 0);
  await candles.locator("summary").click();
  await candles.locator('[data-swatch="#009688"]').click();
  assert.equal(await page.inputValue("#lUp"), "#009688");
  await page.keyboard.press("Escape");
}

async function checkPlotTypes(page) {
  const uid = await page.evaluate(() => {
    const pane = app.active, uid = pane.addIndicator("bb");
    app.openIndicatorSettings(pane, pane.cfg.indicators.find(x => x.uid === uid));
    return uid;
  });
  const row = page.locator('.plot-row:has([data-c="upper"])');
  await row.locator("summary").click();
  assert.equal(await row.locator("[data-kind] option").count(), 12);
  await row.locator("[data-kind]").selectOption("cloud");
  assert.equal(await row.locator("[data-fill-to]").inputValue(), "lower");
  await row.locator("[data-tone=secondary]").click();
  await row.locator('[data-swatch="#009688"]').click();
  await row.locator("[data-fill-opacity]").fill("46");
  await row.locator("[data-gradient]").check();
  await page.click("#modalCard [data-ok]");
  const saved = await page.evaluate(uid => {
    const p = app.active, plot = p.indSeries.get(uid);
    return [plot.configs[0], plot.bands[0].series === plot.series[0]];
  }, uid);
  assert.deepEqual(saved, [{
    kind: "cloud", fillTo: "lower", fillOpacity: 46, gradient: true, baseValue: 0,
    colorBy: "auto", downColor: "#009688",
  }, true]);
  const checks = await page.evaluate(async uid => {
    const p = app.active, ind = p.cfg.indicators.find(x => x.uid === uid);
    const kinds = (await import("./lib/plots.js")).plotKinds;
    const result = {};
    for (const kind of Object.keys(kinds)) {
      Object.assign(ind.plots.upper, { kind, colorBy: "direction" });
      p.render(false);
      const plot = p.indSeries.get(uid), s = plot.series[0];
      p.render(false);
      await new Promise(requestAnimationFrame);
      if (s !== p.indSeries.get(uid).series[0]) throw Error("Series not reused: " + kind);
      const data = s.data().filter(d => d.value != null || d.close != null);
      if (!data.length) throw Error("No values: " + kind);
      if (kind === "candles" && data.at(-1).open !== data.at(-2).close) throw Error("Wrong candle open");
      if (kind === "area" && s.options().topColor === s.options().bottomColor) throw Error("No gradient");
      if (kind === "linemarkers" && !s.options().pointMarkersVisible) throw Error("Missing markers");
      if (kind === "dots" && s.options().lineVisible) throw Error("Dots connected");
      if (kind === "line" && !data.some(d => d.color === "#009688")) throw Error("Missing down colour");
      result[kind] = s.seriesType() === "Line" ? s.options().lineType : s.seriesType();
    }
    p.removeIndicator(uid);
    return result;
  }, uid);
  assert.deepEqual(checks, { line: 0, linemarkers: 0, step: 1, curved: 2, dots: 0,
    histogram: "Histogram", area: "Area", baseline: "Baseline", bars: "Bar", candles: "Candlestick",
    band: 0, cloud: 0 });

  const custom = await page.evaluate(async () => {
    const { registerIndicator } = await import("./lib/indicators.js");
    const def = registerIndicator({
      id: "custom:plottest", name: "Test plots", overlay: false,
      outputs: [
        { key: "price", kind: "candles", color: "#009688" },
        { key: "osc", kind: "area", gradient: true, colorBy: "value", baseValue: 5, color: "#123456", downColor: "#abcdef" },
        { key: "slope", kind: "line", colorBy: "direction", color: "#123456", downColor: "#abcdef" },
      ],
      calc(bars) {
        const values = bars.map((_, i) => [5, 1, 8, NaN, 9][i % 5]);
        return { price: bars, osc: values, slope: values };
      },
    });
    const p = app.active, uid = p.addIndicator(def.id);
    const [price, osc, slope] = p.indSeries.get(uid).series.map(s => s.data());
    const result = {
      wicks: price[4].high === p.shown[4].high && price[4].low === p.shown[4].low,
      close: p.indResults[uid].price[4] === price[4].close,
      area: [osc[0].lineColor, osc[1].lineColor, osc[2].topColor, osc[3].bottomColor],
      slope: [slope[0].color, slope[1].color],
    };
    p.removeIndicator(uid);
    return result;
  });
  assert.deepEqual(custom, {
    wicks: true, close: true, slope: ["#abcdef", "#123456"],
    area: ["#123456", "#abcdef", "rgba(0,0,0,0)", "rgba(0,0,0,0)"],
  });
}

async function checkEhlers(page) {
  await page.click("#indicatorsBtn");
  await page.fill("#indQ", "Ehlers DSP");
  assert.equal(await page.locator("#indList [data-id]").count(), 33);
  await page.fill("#indQ", "спектрограмма");
  await page.click('#indList [data-id="acp"] .grow');
  await page.keyboard.press("Escape");
  const uid = await page.evaluate(() => app.active.cfg.indicators.at(-1).uid);
  await page.waitForFunction(uid => app.active.indSeries.get(uid)?.spectrum?.cache, uid);
  const pos = await page.evaluate(uid => {
    const p = app.active;
    const plot = p.indSeries.get(uid), sp = plot.spectrum;
    const r = p.chart.panes()[plot.pane].getHTMLElement().getBoundingClientRect();
    const i = p.times.length - 40;
    const pixel = sp.image.getContext("2d").getImageData(i - sp.cache.first, 48 - 30, 1, 1).data;
    return {
      x: r.x + p.chart.timeScale().timeToCoordinate(p.times[i]),
      y: r.y + plot.series[0].priceToCoordinate(30),
      rows: sp.image.height, alpha: pixel[3], power: (sp.result.power[i][20] * 100).toFixed(1),
    };
  }, uid);
  assert.equal(pos.rows, 39);
  assert.equal(pos.alpha, 255);
  await page.mouse.move(pos.x, pos.y);
  const readout = await page.evaluate(uid => app.active.indSeries.get(uid).spectrum.readout, uid);
  assert.ok(readout.includes("Период 30") && readout.includes(pos.power + "%"), readout);
  await page.mouse.move(10, 10);
  await page.evaluate(uid => {
    const p = app.active;
    app.openIndicatorSettings(p, p.cfg.indicators.find(x => x.uid === uid));
  }, uid);
  await page.fill('[data-k="minPeriod"]', "32");
  await page.fill('[data-k="maxPeriod"]', "32");
  await page.click("#modalCard [data-ok]");
  assert.ok(await page.isVisible("#modalCard"));
  await page.fill('[data-k="minPeriod"]', "8");
  await page.click("#modalCard [data-ok]");
  await page.waitForFunction(uid => app.active.indSeries.get(uid).spectrum.image.height === 25, uid);
  assert.deepEqual(await page.evaluate(uid => {
    const p = app.active, plot = p.indSeries.get(uid);
    const range = plot.series[0].priceScale().getVisibleRange();
    p.removeIndicator(uid);
    return [range.from, range.to, plot.spectrum.series === null];
  }, uid), [7.5, 32.5, true]);

  const [rsi, fisher] = await page.evaluate(() => {
    const p = app.active;
    const rsi = p.addIndicator("rsi"), fisher = p.addIndicator("inversefishertransform");
    app.openIndicatorSettings(p, p.cfg.indicators.find(x => x.uid === fisher));
    return [rsi, fisher];
  });
  await page.selectOption('#modalCard [data-k="mode"]', "Oscillator 0–100");
  await page.selectOption('#modalCard [data-k="source"]', "ind:" + rsi + ":value");
  await page.click("#modalCard [data-ok]");
  const result = await page.evaluate(([rsi, fisher]) => {
    const p = app.active;
    const separate = p.indSeries.get(rsi).pane !== p.indSeries.get(fisher).pane;
    const x = p.indResults[rsi].value.at(-1), y = p.indResults[fisher].value.at(-1);
    p.removeIndicator(fisher);
    p.removeIndicator(rsi);
    return { separate, x, y };
  }, [rsi, fisher]);
  assert.ok(result.separate && Math.abs(result.y - Math.tanh(0.1 * (result.x - 50))) < 1e-10);
}

async function checkZigZag(page) {
  const plots = await page.evaluate(() => {
    const p = app.active;
    p.stopLive();
    window.beforeZigZag = { cfg: p.cfg, bars: p.bars };
    const ind = { id: "zigzag", uid: "zz", params: {} };
    p.cfg = { ...p.cfg, indicators: [ind] };
    return [["1D", 10], ["15m", 1], ["5m", 1]].map(([tf, amplitude]) => {
      p.cfg.tf = tf;
      const step = { "1D": 86400, "15m": 900, "5m": 300 }[tf];
      p.bars = Array.from({ length: 160 }, (_, i) => {
        const c = 100 + amplitude * Math.sin(i / 9);
        return { time: 1728000000 + i * step, open: c, high: c + 0.02, low: c - 0.02, close: c, volume: 1 };
      });
      p.render(true);
      const data = p.indSeries.get("zz").series[0].data();
      return [p.indicatorParamsLabel(ind), data.filter(d => Number.isFinite(d.value)).length];
    });
  });
  assert.deepEqual(plots.map(([label]) => label), ["5% 10", "0.5% 10", "0.5% 10"]);
  assert.ok(plots.every(([, points]) => points > 100));
  const legend = page.locator('.legend [data-uid="zz"]');
  const settings = legend.locator(".vals [data-act=settings]");
  assert.equal(await settings.count(), 0);
  await legend.hover();
  await legend.locator("button[data-act=settings]").click();
  const deviation = page.locator('[data-k="deviation"]');
  assert.equal(await deviation.inputValue(), "0.5");
  await page.selectOption("#modalCard [data-tf]", "1D");
  assert.equal(await deviation.inputValue(), "5");
  await page.selectOption("#modalCard [data-tf]", "");
  assert.equal(await deviation.inputValue(), "0.5");
  await deviation.fill("5");
  await page.click("#modalCard [data-ok]");
  assert.match(await settings.innerText(), /Нет отрезков/);
  await settings.click();
  assert.equal(await deviation.inputValue(), "5");
  await page.click("#modalCard [data-reset]");
  assert.equal(await settings.count(), 0);
  assert.match(await legend.innerText(), /0\.5%/);
  await page.evaluate(() => {
    Object.assign(app.active, window.beforeZigZag);
    delete window.beforeZigZag;
    app.active.render(true);
    app.persist();
  });
}

async function checkTimeframeSwitch(page) {
  const result = await page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const p = app.active;
    p.stopLive();
    const saved = { cfg: p.cfg, bars: p.bars, mtf: p.mtf, mtfLoading: p.mtfLoading };
    const original = api.candles;
    const frames = [];
    const painted = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const inspect = () => {
      // Check the chart itself: the registry alone cannot reveal leaked lines.
      const expected = new Set([p.main, p.volume, ...[...p.indSeries.values()].flatMap(plot => plot.series)]);
      const times = new Set(p.times);
      const actual = p.chart.panes().flatMap(pane => pane.getSeries());
      return {
        extra: actual.filter(s => !expected.has(s)).length,
        stale: actual.some(s => s.data().some(row => !times.has(row.time))),
        hourly: p.indSeries.has("hourly"),
        error: !!p.indResults.hourly.error,
      };
    };
    try {
      p.cfg = { ...p.cfg, indicators: [
        { uid: "ehlers", id: "ehlersstochastic" },
        { uid: "hourly", id: "adaptivestochastic", tf: "1h" },
        { uid: "after", id: "rsi" },
        { uid: "overlay", id: "ema" },
      ] };
      for (const tf of ["1h", "1D", "1h", "1D", "1h"]) {
        p.cfg.tf = tf;
        p.bars = Array.from({ length: 160 }, (_, i) => {
          const close = 250 + Math.sin(i / 5);
          return { time: 1704067200 + i * (tf === "1D" ? 86400 : 3600),
            open: close, close, high: close + 1, low: close - 1, volume: 100 };
        });
        p.mtf = {};
        p.mtfLoading = {};
        p.render(true);
        await painted();
        frames.push(inspect());
      }
      p.cfg.indicators[1].tf = "1D";
      api.candles = () => { throw new Error("Synchronous provider failure"); };
      p.render(true);
      await painted();
      frames.push(inspect());
      return frames;
    } finally {
      api.candles = original;
      Object.assign(p, saved);
      p.render(true);
    }
  });
  const visible = { extra: 0, stale: false, hourly: true, error: false };
  const unavailable = { extra: 0, stale: false, hourly: false, error: true };
  assert.deepEqual(result, [visible, unavailable, visible, unavailable, visible, unavailable]);
}

async function checkHourlyIndicator(page) {
  const result = await page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const p = app.active;
    p.stopLive();
    const saved = { cfg: p.cfg, bars: p.bars, mtf: p.mtf };
    const candles = api.candles;
    const hour = Date.UTC(2026, 11, 24, 10) / 1000;
    const bar = (min, price) => ({
      time: hour + min * 60, open: price, high: price, low: price, close: price, volume: 1,
    });
    const values = () => p.indSeries.get("hourly").series[0].data().map((row) => row.value);
    try {
      p.cfg = { ...p.cfg, tf: "5m", indicators: [{ id: "sma", uid: "hourly", tf: "1h", params: { length: 1 } }] };
      p.bars = Array.from({ length: 12 }, (_, i) => bar(i * 5, 245 + i));
      p.mtf = {};
      let higher = [bar(-60, 240), bar(0, 252)];
      api.candles = async () => ({ candles: higher });
      p.render(true);
      await new Promise(requestAnimationFrame);
      const before = values();
      higher = [bar(-60, 240), bar(0, 254)];
      await p.loadMtf("1h");
      const forming = values();
      // The 10:00 candle closes at 256. The 11:00 candle is still forming.
      higher = [bar(-60, 240), bar(0, 256), bar(60, 271)];
      p.merge([bar(60, 270)]);
      const pending = values().at(-1);
      const priorWhileLoading = p.computeIndicator({ ...p.cfg.indicators[0], shift: 1 }, p.shown).value.at(-1);
      await new Promise(requestAnimationFrame);
      p.merge([bar(65, 271)]);
      const live = values();
      const legend = p.indResults.hourly.value;
      p.cfg.indicators[0].shift = 1;
      p.render(false);
      const previousHour = values();
      p.replay = { index: 12 };
      p.render(false);
      const replayPrevious = values().at(-1);
      p.cfg.indicators[0].shift = -1;
      p.render(false);
      const replayNext = p.indResults.hourly.value.at(-1);
      p.cfg.indicators[0].shift = 0;
      p.replay = { index: 4 }; // 10:20, the fifth 5m bar closes at 249
      p.render(false);
      const partial = values();
      p.replay.index = 11;
      p.render(false);
      const replay = values();
      p.replay.index++;
      p.render(false);
      const next = values().at(-1);
      p.replay.index = 2;
      p.render(false);
      return { before, forming, pending, priorWhileLoading, live, legend, previousHour, replayPrevious, replayNext, partial, replay, next, back: values() };
    } finally {
      api.candles = candles;
      p.replay = null;
      Object.assign(p, saved);
      p.render(true);
    }
  });
  assert.deepEqual(result.before, Array(12).fill(252));
  assert.deepEqual(result.forming, Array(12).fill(254));
  assert.equal(result.pending, 254);
  assert.equal(result.priorWhileLoading, 254);
  assert.deepEqual(result.live, [...Array(12).fill(256), 271, 271]);
  assert.deepEqual(result.legend, result.live);
  assert.deepEqual(result.previousHour, [...Array(12).fill(240), 256, 256]);
  assert.equal(result.replayPrevious, 256);
  assert.ok(Number.isNaN(result.replayNext));
  assert.deepEqual(result.partial, Array(5).fill(249));
  assert.deepEqual(result.replay, Array(12).fill(256));
  assert.equal(result.next, 270);
  assert.deepEqual(result.back, Array(3).fill(247));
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

  const latest = page.locator(".pane.active .chart-latest");
  const view = () => page.evaluate(() => {
    const pane = app.active;
    const ts = pane.chart.timeScale();
    return {
      margin: ts.getVisibleLogicalRange().to - ts.timeToIndex(pane.times.at(-1), false),
      spacing: ts.options().barSpacing,
      price: pane.main.priceScale().getVisibleRange(),
      offset: ts.scrollPosition(),
      replay: pane.replay?.index,
    };
  });
  const history = await view();
  assert.ok(history.margin < 0);
  await latest.click();
  await latest.waitFor({ state: "hidden" });
  const end = await view();
  assert.ok(Math.abs(end.margin - 8) < 0.01);
  assert.equal(end.spacing, history.spacing);
  assert.deepEqual(end.price, history.price);

  // The target is the current replay candle even with future indicator points.
  await page.evaluate(() => {
    const pane = app.active;
    pane.cfg.indicators.push({ uid: "forward", id: "ichimoku", params: {} });
    pane.startReplay(500);
    pane.chart.timeScale().setVisibleLogicalRange({ from: 200, to: 282 });
  });
  await latest.waitFor();
  const replayHistory = await view();
  await latest.click();
  await latest.waitFor({ state: "hidden" });
  const replayEnd = await view();
  assert.equal(replayEnd.replay, 500);
  assert.ok(replayEnd.offset < 0 && Math.abs(replayEnd.margin - 8) < 0.01);
  assert.equal(replayEnd.spacing, replayHistory.spacing);
  await page.selectOption('.replay-bar [data-r="speed"]', "5");
  for (const [language, back, exit] of [["en", "Step back", "Exit"], ["ru", "Назад", "Выход"]]) {
    await page.evaluate(() => app.openSettings());
    await page.selectOption("#sLang", language);
    await page.click("#modalCard [data-ok]");
    assert.equal(await page.getAttribute('.replay-bar [data-r="back"]', "title"), back);
    assert.equal(await page.textContent('.replay-bar [data-r="exit"]'), exit);
    assert.equal(await page.inputValue('.replay-bar [data-r="speed"]'), "5");
    assert.equal((await view()).replay, 500);
  }
  await page.evaluate(() => {
    app.active.cfg.indicators.pop();
    app.active.stopReplay();
    app.active.stopLive();
  });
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
async function checkCandleArchive(browser) {
  if (!process.getBuiltinModule?.("node:sqlite")) return;
  const dir = await mkdtemp(join(tmpdir(), "qt-archive-"));
  try {
    for (const mode of ["cold", "warm", "failed"]) {
      const local = await preview({ proxy: true, cacheFile: join(dir, "cache.db") });
      const page = await browser.newPage({ serviceWorkers: "block" });
      try {
        const dates = [], states = [];
        page.on("response", r => {
          if (r.url().includes("__ohlcv?")) states.push(r.headers()["x-qt-cache"]);
        });
        await page.route("**/*", route => {
          const u = new URL(route.request().url());
          if (!u.href.startsWith(local.url)) return route.abort();
          if (u.pathname === "/__ohlcv" && mode === "failed") return route.abort();
          if (u.pathname !== "/__preview") return route.continue();
          const target = new URL(u.searchParams.get("url"));
          if (target.pathname.endsWith("/candles.json")) dates.push(target.searchParams.get("from"));
          return route.fulfill({ json: [{}, respondISS(target)] });
        });
        await page.goto(local.url);
        await page.waitForFunction(() => window.app?.active?.bars?.length === 1000, null, {timeout: 8000});
        if (mode === "cold") {
          await page.waitForFunction(() => performance.getEntriesByType("resource")
            .filter(r => r.name.includes("__ohlcv?")).length >= 2, null, {timeout: 5000});
          assert.deepEqual(states, ["MISS", "STORED"]);
        }
        if (mode === "warm") {
          assert.deepEqual(states, ["HIT"]);
          assert.ok(dates.length && dates.every(d => d === "2026-09-01"));
          await page.evaluate(async () => (await import("./browser/providers.js")).clearHistory());
        } else assert.ok(dates.some(d => d < "2026-09-01"));
      } finally {
        await page.close();
        local.server.closeAllConnections();
        await new Promise(resolve => local.server.close(resolve));
      }
    }
    console.log("Passed: SQLite candles across profiles, fresh trading date and cache-outage fallback");
  } finally { await rm(dir, {recursive: true, force: true}); }
}

let browser;
try {
  const path = "__preview?url=" + encodeURIComponent("https://iss.moex.com/iss/securities/SBER.json");
  assert.equal((await fetch(url + path)).status, 404);
  const local = await preview({ proxy: true, cacheFile: null });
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
  await checkCandleArchive(browser);
  await checkCallIncrease(browser, url);
  await (await import("./test-ai-intermediate.js")).checkIntermediateReply(browser, url);
  await (await import("./test-chat-resume.js")).checkChatResume(browser, url);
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
    if (u.pathname.endsWith("/__ohlcv")) unexpected.push(address);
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
  await checkWatchlistMenu(page);
  await checkIndicatorMenu(page);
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
  await checkTimeframeSwitch(page);
  await checkHourlyIndicator(page);
  await checkZigZag(page);
  await checkEhlers(page);
  await checkDrawingSettings(page);
  await checkPriceAxisDrag(page);
  await checkLineStyles(page);
  await checkPlotTypes(page);
  await (await import("./test-ai-ui.js")).checkAssistant(page);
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
  await checkLargeMarkdown(page);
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
  await click("#tJS");
  assert.equal(await page.locator("#jsInputs input").count(),3);
  const example = await page.inputValue("#jsCode");
  await page.fill("#jsCode",example + `
    if (typeof fetch !== "undefined" || typeof document !== "undefined") throw Error("sandbox");
    if (barIndex === 10) plotshape("BUY",low[0]);
    bgcolor("#2962ff11");
    plot(timeframe("1h").close,"Hour");
    if (!barIndex) log("Started");`);
  await click("#tRun");
  await page.waitForSelector("#tEq");
  assert.equal(await page.evaluate(() => app.active.strategyVisuals.plots.length),3);
  assert.equal(await page.evaluate(() => app.active.strategyVisuals.shapes.length),1);
  await click('[data-view="Quant checks"]');
  await click("[data-run]");
  await page.waitForSelector(".quant-verdict");
  await click("#tClear");
  assert.equal(await page.evaluate(() => app.active.strategyVisuals),null);
  await click('[data-view="Strategy"]');
  await click("#tBuilder");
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
  const full = await page.evaluate(async () => {
    const { snapshot, parseBackup } = await import("./js/terminal-backup.js");
    const data = parseBackup(JSON.stringify(await snapshot(app)));
    return [!!data.state.workspaces["My workspace"], data.imports.some(i => i.info.name === "PRICES"),
      data.custom.some(i => i.file === "ema-ribbon-squeeze.js"), data.alerts.length > 0,
      data.sources.address.includes("relay.example.org")];
  });
  assert.deepEqual(full, [true, true, true, true, true]);
  settings.settings.zone = "UTC";
  await Promise.all([
    page.waitForNavigation(),
    page.click(".qt-question [data-accept]"),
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
  await (await import("./test-bonds-ui.js")).checkBonds(browser,url);
  await (await import("./test-terminal-backup.js")).checkTerminalBackup(browser, url);
  console.log(
    "Passed: static subpath, IndexedDB, offline reload, settings export/import, blocked ISS recovery, MOEX Passport and access markers, proxy routing, CSV, custom scripts, assets, Russian localization, HowTo, symbol browser, instrument tabs, workspace persistence, reload, templates, strategy report, drafts, alerts, live chart scaling, chart actions, replay, responsive toolbar",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
