import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function checkIntermediateReply(browser, url) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  try {
    await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url);
    await page.click('[data-tab="ai"]');
    await page.click("#aiSetup");
    await page.evaluate(() => {
      document.querySelector("#ai-provider").closest("details").open = true;
      Object.defineProperty(navigator, "gpu", { value: {
        requestAdapter: async () => ({ features: new Set(["shader-f16"]) }),
      } });
      const Native = Worker;
      window.Worker = class {
        constructor(url, options) {
          if (!String(url).includes("minicpm-worker")) return new Native(url, options);
        }
        terminate() {}
        postMessage({ id, type, body }) {
          const emit = data => this.onmessage({ data: { id, ...data } });
          if (type === "load") return emit({ result: "WebGPU" });
          const next = body.messages.some(m => m.role === "tool");
          const content = next ? [
            "Final response", "### График купонных выплат",
            '<iframe style="border: 0; width: 100%; height: 400px;" srcdoc="',
            "<html><head><title>График ежемесячных купонов ОФЗ</title></head><body>",
            "<svg viewBox='0 0 800 400'>",
            ...Array.from({ length: 60 }, (_, i) =>
              "<circle cx='" + (5 + i * 10) + "' cy='370' r='4' fill='#007bff' data-month='" + i + "'/>"),
            '</svg></body></html>', '"></iframe>', "", "***", "После графика",
          ].join("\n") : "Checking **chart**";
          if (!next) emit({ event: "delta", data: { thinking: "Test trace" } });
          emit({ event: "delta", data: { content } });
          const message = next ? { content } : { content, tool_calls: [
            { id: "c1", function: { name: "get_active_chart", arguments: "{}" } },
          ] };
          window.finishRound = () => emit({ result: { choices: [{ message }] } });
        }
      };
    });
    await page.selectOption("#ai-provider", "browser");
    await page.selectOption('[name="miniModel"]', "gemma-4-E4B-it-Q4_K_M");
    await page.click("#aiSave");
    await page.fill("#aiPrompt", "Check my chart");
    await page.click("#aiSend");
    const preview = page.locator(".ai-streaming");
    await preview.filter({ hasText: "Checking chart" }).waitFor();
    await page.evaluate(() => window.finishRound());
    await preview.filter({ hasText: "Final response" }).waitFor();
    const progress = page.locator(".ai-msg:not(.ai-streaming)").filter({ hasText: "Checking chart" });
    assert.equal(await progress.count(), 1);
    await page.evaluate(() => window.finishRound());
    await page.waitForFunction(() => !document.querySelector("#aiPrompt").disabled);
    assert.equal(await progress.count(), 1);
    const card = page.locator("#aiStream .ai-artifact");
    await card.waitFor();
    assert.equal(await card.locator("strong").textContent(), "График ежемесячных купонов ОФЗ");
    assert.equal(await card.locator("iframe").count(), 0);
    assert.doesNotMatch(await page.innerText("#aiStream"), /<iframe|srcdoc|<\/iframe>/);
    assert.match(await page.innerText("#aiStream"), /После графика/);
    await card.locator("button").first().click();
    const plot = card.frameLocator("iframe").locator("svg circle");
    await plot.first().waitFor({ state: "attached" });
    assert.equal(await plot.count(), 60);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#aiSaveChat")]);
    const md = await readFile(await download.path(), "utf8");
    assert.match(md, /Checking \*\*chart\*\*[\s\S]*get_active_chart[\s\S]*Final response/);
    assert.doesNotMatch(md, /Test trace/);
    await page.click("#aiNew");
    await page.click("#aiSessions");
    await page.locator(".ai-session-open").filter({ hasText: "Check my chart" }).click();
    await progress.waitFor();
    await card.waitFor();
    assert.equal(await card.locator("iframe").count(), 0);
    assert.equal(await progress.count(), 1);
    assert.equal(await page.locator(".ai-msg").filter({ hasText: "Final response" }).count(), 1);
  } finally { await page.context().close(); }
}
