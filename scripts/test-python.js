// Optional integration test. Set QT_PYODIDE_DIR for offline runs against a Pyodide distribution.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { preview } from "./preview.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const { server, url } = await preview({ mount: "/quant-terminal-browser/" });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.QT_TEST_CHROMIUM, args: ["--disable-gpu"] });
  const page = await browser.newPage({ locale: "ru-RU", viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(90000);
  const errors = [];
  await page.addInitScript(() => {
    window.testCalls = new Map();
    Object.defineProperty(document, "modelContext", { value: {
      registerTool(tool, {signal}) {
        testCalls.set(tool.name, tool);
        signal.addEventListener("abort", () => testCalls.delete(tool.name));
      },
    } });
  });
  page.on("pageerror", e => errors.push(e.message));
  let downloads = 0;
  await page.route("https://**/*", route => route.abort());
  await page.route("https://cdn.jsdelivr.net/pyodide/**", route => {
    downloads++;
    const dir = process.env.QT_PYODIDE_DIR;
    if (!dir) return route.continue();
    return route.fulfill({
      path: join(dir, basename(new URL(route.request().url()).pathname)),
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  const tab = () => page.click('[data-tab="ai"]');
  async function settings() {
    await page.click("#aiSetup");
    const section = page.locator('#aiSections [data-group="python"]');
    if (!await section.evaluate(el => el.open)) await section.locator("summary").click();
  }
  async function run(code) {
    await page.fill("#aiPrompt", "/python " + code);
    await page.click("#aiSend");
    await page.waitForFunction(() => !document.querySelector("#aiPrompt").disabled);
    return page.locator(".ai-js-output").last().textContent();
  }
  await page.goto(url);
  await tab();
  await page.fill("#aiPrompt", "/python print(5)");
  await page.click("#aiSend");
  assert.match(await page.textContent("#aiState"), /Python/);
  assert.equal(await page.locator(".ai-sandbox").count(), 0);
  await settings();
  assert.equal(await page.inputValue('[name="pythonEnabled"]'), "false");
  assert.ok(await page.isDisabled("#aiPyLoad"));
  assert.equal(downloads, 0);
  await page.selectOption('[name="pythonEnabled"]', "true");
  await page.fill('[name="pythonTimeout"]', "5");
  await page.click("#aiSave");
  await page.reload();
  await tab();
  assert.equal(await page.inputValue('[name="pythonEnabled"]'), "true");
  assert.equal(downloads, 0);
  const result = await run([
    "import js",
    "assert not hasattr(js, 'document') and not hasattr(js, 'localStorage')",
    "assert not js.fetch and not js.XMLHttpRequest and not js.Worker",
    "assert df.empty and not frames",
    "x = pd.Series([1., 3., 5.])",
    "print('mean', np.mean(x))",
    "plt.plot(x)",
    "plt.show()",
  ].join("\n"));
  assert.match(result, /mean 3.0/);
  await page.locator(".ai-sandbox img").evaluate(img => img.decode());
  const first = downloads;
  assert.ok(first > 5);
  await settings();
  await page.click('[data-group="mcp"] summary');
  await page.selectOption("#aiWeb", "analyst");
  await page.waitForFunction(() => testCalls.has("run_python"));
  await page.click("#aiSave");
  const task = page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const candles = api.candles;
    api.candles = async (symbol, tf, ...rest) => symbol === "MOEX:TEST"
      ? { candles: [1, 2, 3].map(time => ({time, close: tf === "1h" ? time * 10 : time, secret: "private"})) }
      : candles(symbol, tf, ...rest);
    try {
      return JSON.parse(await testCalls.get("run_python").execute({
        symbol: "MOEX:TEST", timeframes: ["5m", "1h"], barCount: 2,
        code: "assert 'secret' not in df\nprint('x' in globals(), symbol, tf, df.close.mean(), frames['1h'].close.mean())\n6 * 7",
      }));
    } finally { api.candles = candles; }
  });
  await page.locator(".ai-confirm pre").filter({hasText: "MOEX:TEST"}).waitFor();
  await page.click(".ai-confirm .ai-allow-session");
  assert.equal((await task).content, "False MOEX:TEST 5m 2.5 25.0\n42");
  await page.click('#aiPyAccess [data-origin="WebMCP"]');
  assert.equal(downloads, first);
  assert.match(await run("while True: pass"), /timeout/);
  assert.equal(await page.locator('iframe[src*="python-frame"]').count(), 0);
  await settings();
  await page.click("#aiPyClear");
  await page.waitForFunction(() => document.getElementById("aiPyStatus").textContent.includes("Python"));
  assert.ok(!await page.evaluate(async () => (await caches.keys()).some(k => k.startsWith("qt-python-"))));
  assert.deepEqual(errors, []);
  console.log("Python sandbox OK · " + first + " assets · PNG, cache, isolation, timeout, clear");
} finally {
  await browser?.close();
  server.close();
}
