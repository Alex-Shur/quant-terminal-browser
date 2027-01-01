import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function checkAssistant(page) {
  async function downloadChat() {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#aiSaveChat")]);
    assert.match(file.suggestedFilename(), /^quant-terminal-chat-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.md$/);
    return readFile(await file.path(), "utf8");
  }
  const pattern = "**/__llm/**";
  const modelRequests = [];
  const posts = [];
  const searches = [];
  const searchParams = [];
  const pages = [];
  await page.route("**/__fetch?*", (route) => {
    const request = route.request();
    assert.equal(request.headers()["x-qt"], "1");
    assert.ok(!request.headers().authorization);
    pages.push(new URL(request.url()).searchParams.get("url"));
    return route.fulfill({
      contentType: "text/plain",
      headers: { "x-qt-content-type": "text/html" },
      body:
        '<title>Page &amp; text</title><nav>Navigation</nav><main><script>window.untrusted=true</script><img src="/should-not-load.png"><p>Тест <b>HTML</b></p><p hidden>Secret</p><p>' +
        "abc ".repeat(3100) +
        "End of page</p><table><caption>Rates</caption><thead><tr><th rowspan=2>Year</th><th colspan=2>MOEX</th></tr><tr><th>Low</th><th>High</th></tr></thead><tbody><tr><td>2025</td><td>11,7</td><td>23</td></tr><tr><td>2026</td><td>13</td><td>31</td></tr></tbody></table><table><tr><th>Rate</th></tr><tr><td>42%</td></tr></table></main>",
    });
  });
  const results = `
    <div class="result result--ad"><a class="result__a" href="https://ads.example/">Ad</a></div>
    <div class="result"><a class="result__a" href="javascript:alert(1)">Unsafe</a></div>
    <div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.moex.com%2F">MOEX &amp; ISS</a>
    <a class="result__snippet">Биржа <b>Сбер</b><img src="/should-not-load.png"></a></div>
    <div class="result"><a class="result__a" href="https://www.moex.com/">Duplicate</a></div>
    <div class="result"><a class="result__a" href="https://example.org/">Example</a></div>`;
  await page.route("**/__search?*", (route) => {
    const request = route.request();
    assert.equal(request.headers()["x-qt"], "1");
    assert.ok(!request.headers().authorization);
    const query = new URL(request.url()).searchParams.get("q");
    const params = new URL(request.url()).searchParams;
    searchParams.push(params);
    searches.push(query);
    return route.fulfill({
      contentType: "text/plain",
      body:
        query === "blocked"
          ? '<form id="challenge-form"></form>'
          : query === "paging"
            ? params.has("s")
              ? results +
                '<div class="result"><a class="result__a" href="https://moex.com/next">More MOEX</a></div>'
              : results + '<form><input name="s" value="10"><input name="vqd" value="test1"></form>'
            : results,
    });
  });
  await page.route(pattern, async (route) => {
    const req = route.request();
    modelRequests.push(req);
    assert.equal(req.headers()["x-qt"], "1");
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (req.method() === "GET") {
      const data = req.url().endsWith("/cloud/openrouter/models")
        ? [{ id: "fixture-local" }, { id: "fixture/second" }, { id: "fixture/second" }, { id: "org/Third" }]
        : [{ id: "fixture-local" }, { id: "fixture-picked" }];
      return route.fulfill({ headers, json: { data } });
    }
    const body = req.postDataJSON();
    const requestText = body.messages.at(-1)?.content?.split?.("\n\nUser request:\n").at(-1);
    posts.push(body);
    if (requestText?.startsWith?.("## Markdown")) {
      const content = [
        "### Answer",
        "A **bold** and *italic* reply",
        "",
        "> Quote",
        "",
        "| Symbol | Price |",
        "| --- | ---: |",
        "| SBER | 250 |",
        "",
        "```js",
        "const x = '<img src=bad>';",
        "```",
        "",
        "[MOEX](https://www.moex.com/) [bad](javascript:alert(1)) [local](/admin)",
        "![Do not fetch](https://example.org/blocked.png)",
        "<script>window.injected=true</script>",
      ].join("\n");
      return route.fulfill({ headers, json: { choices: [{ message: { content } }] } });
    }
    if (requestText === "Fetch JS") {
      assert.match(body.messages[0].content, /await fetch/);
      const message = {
        tool_calls: [
          {
            id: "js",
            type: "function",
            function: {
              name: "run_javascript",
              arguments: JSON.stringify({
                code: 'return (await fetch("https://example.com/data")).json()',
              }),
            },
          },
        ],
      };
      return route.fulfill({ headers, json: { choices: [{ message }] } });
    }
    const switchTf = /^Switch TF (\w+)$/.exec(requestText);
    if (switchTf) {
      assert.ok(body.tools.some((t) => t.function.name === "set_timeframe"));
      const message = {
        tool_calls: [{
          id: "tf",
          type: "function",
          function: { name: "set_timeframe", arguments: JSON.stringify({ tf: switchTf[1] }) },
        }],
      };
      return route.fulfill({ headers, json: { choices: [{ message }] } });
    }
    if (requestText === "Compute JS") {
      assert.ok(body.tools.some((t) => t.function.name === "run_javascript"));
      const message = {
        tool_calls: [
          {
            id: "js",
            type: "function",
            function: { name: "run_javascript", arguments: JSON.stringify({ code: "return 6 * 7" }) },
          },
        ],
      };
      return route.fulfill({ headers, json: { choices: [{ message }] } });
    }
    if (requestText === "Look up MOEX") {
      assert.ok(body.tools.some((t) => t.function.name === "web_search"));
      return route.fulfill({
        headers,
        json: {
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    id: "search",
                    type: "function",
                    function: {
                      name: "web_search",
                      arguments: JSON.stringify({ query: "MOEX ISS", limit: 1 }),
                    },
                  },
                ],
              },
            },
          ],
        },
      });
    }
    if (body.messages[0].content.startsWith("Summarize earlier")) {
      assert.ok(!body.tools);
      return route.fulfill({ headers, json: { choices: [{ message: { content: "EMA 37" } }] } });
    }
    const message =
      posts.length === 1
        ? {
            tool_calls: [
              { id: "t1", type: "function", function: { name: "get_active_chart", arguments: "{}" } },
            ],
          }
        : { content: "OK <img src=bad>" };
    const usage = { total_tokens: requestText === "Trigger compact" ? 110000 : 1024 };
    return route.fulfill({ headers, json: { choices: [{ message }], usage } });
  });
  await page.evaluate(() => {
    // Intercept writes in this page only. Never read or overwrite the host clipboard.
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(text) { window.copied = text; },
        async write([item]) {
          const blob = await item.getType("image/png");
          window.copied = { type: blob.type, size: blob.size };
        },
      },
    });
    localStorage.setItem("qt-ai-local-v1", JSON.stringify({
      rolePrompts: { agent: "Stored role" }, defaultsVersion: 5, steps: 32,
      miniProfiles: { "MiniCPM5-15B-A2.5B-Tarkh-v2": { miniSource: "file" } },
    }));
    const calls = (window.testCalls = new Map());
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        registerTool(t, { signal }) {
          calls.set(t.name, t);
          signal.addEventListener("abort", () => calls.delete(t.name));
        },
      },
    });
  });
  const copy = async (button) => {
    assert.ok(await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const block = el.parentElement.getBoundingClientRect();
      return el.textContent === "" && el.title && el.title === el.getAttribute("aria-label") &&
        el.querySelector("svg use")?.getAttribute("href").endsWith("#copy") &&
        box.top >= block.top && box.top - block.top <= 10 &&
        box.right <= block.right && block.right - box.right <= 12;
    }));
    await page.evaluate(() => { window.copied = null; });
    await button.click();
    await page.waitForFunction(() => window.copied !== null);
    assert.equal(await button.getAttribute("data-state"), "ok");
    assert.match(await button.locator("svg use").getAttribute("href"), /#check$/);
    return page.evaluate(() => window.copied);
  };
  await page.click('[data-tab="ai"]');
  const activity = page.locator("#aiActivity");
  const checkActivity = async (busy) => {
    assert.equal(await activity.isVisible(), busy);
    assert.equal(await page.getAttribute("#aiStream", "aria-busy"), String(busy));
    const send = page.locator("#aiSend");
    assert.match(await send.getAttribute("aria-label"), busy ? /^(Stop|Стоп)$/ : /^(Send|Отправить)$/);
    assert.equal(await send.textContent(), "");
    assert.match(await send.getAttribute("title"), busy ? /^(Stop|Стоп)$/ : /Enter/);
    assert.match(await send.locator("svg use").getAttribute("href"), busy ? /#stop$/ : /#send$/);
    assert.equal(await send.evaluate(el => el.classList.contains("ai-stop")), busy);
  };
  await activity.waitFor({ state: "attached" });
  await checkActivity(false);
  const input = page.locator("#aiPrompt");
  const dimensions = () => input.evaluate((field) => ({
    height: field.clientHeight,
    content: field.scrollHeight,
    form: field.form.getBoundingClientRect().height,
    window: innerHeight,
    bottom: document.querySelector("#aiSend").getBoundingClientRect().bottom,
  }));
  const empty = await dimensions();
  const examples = page.locator("#aiWelcome");
  const portrait = examples.locator(".ai-portrait img");
  const avatar = page.locator(".ai-head .ai-avatar img");
  async function checkPortrait(filename) {
    await portrait.evaluate(img => img.decode());
    assert.equal(await portrait.evaluate(img => img.naturalWidth), 200);
    assert.equal(await portrait.evaluate(img => getComputedStyle(img).position), "static");
    const src = await portrait.getAttribute("src");
    assert.ok(src.endsWith("/icons/" + filename));
    assert.equal(src, await avatar.getAttribute("src"));
  }
  await checkPortrait("bormotunchik.png");
  assert.match(await portrait.getAttribute("alt"), /Бормотунчик/);
  assert.equal(await page.textContent(".ai-title"), "Напарник");
  assert.equal(await page.getAttribute("#aiSetup", "title"), "Настройки напарника");
  assert.equal(await page.getAttribute("#aiSaveChat", "title"), "Сохранить чат в Markdown (.md)");
  assert.equal(await page.getAttribute("#aiSessions", "title"), "Сессии чата");
  await page.click("#aiSessions");
  assert.ok(await page.isVisible("#aiSessionsEmpty"));
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#aiDrawer"));
  assert.ok(await page.isDisabled("#aiSaveChat"));
  assert.ok(await avatar.isVisible());
  const groups = examples.locator("details");
  assert.deepEqual(await groups.locator("summary b").allTextContents(), [
    "Быстрый старт", "Артефакты", "Анализ рынка", "Ehlers DSP", "Торговые сценарии",
    "Работа с графиком", "Исследования и разработка", "Разработка стратегий", "Облигации", "Python · Анализ данных",
  ]);
  assert.deepEqual(await groups.evaluateAll(nodes => nodes.map(g => g.querySelectorAll(".ai-chip").length)),
    [5, 10, 5, 5, 4, 3, 4, 9, 10, 10]);
  assert.ok(await groups.first().evaluate(g => g.open));
  const openExamples = async (id) => {
    const group = examples.locator(`details[data-group="${id}"]`);
    await group.locator("summary").click();
    assert.ok(await group.evaluate(g => g.open));
    assert.equal(await examples.locator("details[open]").count(), 1);
    return group.locator(".ai-chip");
  };
  // Check every built-in from Chat, including unavailable Python tools.
  const selected = await groups.evaluateAll(nodes => {
    const mode = document.querySelector("#aiMode");
    return nodes.map(group => Array.from(group.querySelectorAll(".ai-chip"), button => {
      mode.value = "chat";
      mode.dispatchEvent(new Event("change"));
      button.click();
      const text = document.querySelector("#aiPrompt").value;
      if (!text.startsWith(button.querySelector("span").textContent)) throw Error(text);
      if (group.dataset.group === "python" && !document.querySelector("#aiState").textContent.includes("run_python"))
        throw Error("Missing disabled Python notice");
      return mode.value;
    }));
  });
  await (await openExamples("bonds")).first().click();
  assert.equal(await page.inputValue("#aiMode"), "bonds");
  const analysts = count => Array(count).fill("analyst");
  assert.deepEqual(selected, [
    [...analysts(4), "chat"], [...analysts(8), "bonds", "bonds"], analysts(5), analysts(5), analysts(4), Array(3).fill("agent"),
    ["analyst", "analyst", "developer", "analyst"],
    ["agent", "agent", "analyst", "agent", "analyst", "analyst", "agent", "developer", "developer"], Array(10).fill("bonds"), analysts(10),
  ]);
  await (await openExamples("ehlers")).nth(2).click();
  assert.match(await input.inputValue(), /Ehlers Stochastic и Adaptive Stochastic\.\nИспользуй настройки/);
  assert.equal(await page.textContent("#aiState"), "");
  await (await openExamples("actions")).last().click();
  assert.match(await input.inputValue(), /EMA 20.*1h.*\n.*сдвиг \+1/);
  assert.match(await page.textContent("#aiState"), /Агент/);
  const strategies = await openExamples("strategies");
  await strategies.first().click();
  assert.match(await input.inputValue(), /Создай стратегию пересечения EMA.*\n.*EMA 21/);
  assert.match(await page.textContent("#aiState"), /Агент/);
  await strategies.nth(4).click();
  assert.match(await input.inputValue(), /3000 свечей/);
  assert.equal(await page.textContent("#aiState"), "");
  await (await openExamples("research")).nth(2).click();
  assert.match(await input.inputValue(), /Проверь синтаксис/);
  assert.match(await page.textContent("#aiState"), /Разработчик/);
  assert.equal(await page.inputValue("#aiMode"), "developer");
  await (await openExamples("actions")).first().click();
  assert.equal(await page.inputValue("#aiMode"), "developer");
  await page.selectOption("#aiMode", "analyst");
  assert.equal(posts.length, 0);
  await page.click("#aiNew");
  assert.ok(await groups.first().evaluate(g => g.open));
  assert.equal(await input.inputValue(), "");
  await groups.first().getByText("Как настроить и запустить локальный прокси для терминала?", { exact: true }).click();
  assert.match(await input.inputValue(), /HowTo.*Python и Node\.js.*GitHub Pages/);
  const analysisTitle = "Проведи мультитаймфреймовый анализ текущего инструмента.";
  await examples.getByText(analysisTitle, { exact: true }).click();
  const draftText = await page.inputValue("#aiPrompt");
  assert.equal(draftText.split("\n")[0], analysisTitle);
  assert.deepEqual(draftText.match(/^- \w+/gm), ["- 1D", "- 1h", "- 5m"]);
  assert.match(draftText, /по 300 свечей.*Не переключай открытый график\.$/);
  assert.equal(await page.locator("#aiCompose .ai-md").count(), 0);
  assert.equal(posts.length, 0);
  const example = await dimensions();
  assert.ok(example.height > empty.height && example.content <= example.height + 1);
  await input.fill("Текст с переносами ".repeat(18));
  const wrapped = await dimensions();
  assert.ok(wrapped.height > empty.height && wrapped.content <= wrapped.height + 1);
  await input.fill("Строка\n".repeat(150));
  const full = await dimensions();
  assert.ok(full.height > wrapped.height && full.content > full.height);
  assert.ok(full.form <= full.window * 0.75 + 1 && full.bottom <= full.window);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: viewport.width, height: 1100 });
  const tall = await dimensions();
  assert.ok(Math.abs(tall.form - tall.window * 0.75) < 1);
  await page.setViewportSize({ width: viewport.width, height: 540 });
  const short = await dimensions();
  assert.ok(short.height < full.height && short.bottom <= short.window);
  await page.setViewportSize(viewport);
  await input.fill("First line");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "First line\n");
  assert.match(await page.getAttribute("#aiSend", "title"), /Ctrl\+Enter/);
  await input.fill("1\n2\n3");
  await input.press("Shift+Enter");
  assert.ok((await dimensions()).height > empty.height);
  await input.fill("");
  assert.equal((await dimensions()).height, empty.height);
  await page.click("#aiSetup");
  assert.equal(await page.inputValue("#ai-sendKey"), "ctrlEnter");
  assert.ok(await page.isVisible("#aiSections > .ai-field:first-child #ai-sendKey"));
  const sections = page.locator("#aiSections > details");
  async function expand(group) {
    const section = page.locator('#aiSections [data-group="' + group + '"]');
    if (!(await section.evaluate((el) => el.open))) await section.locator(":scope > summary").click();
    assert.equal(await page.locator("#aiSections > details[open]").count(), 1);
    assert.ok(await section.evaluate((el) => el.open));
  }
  assert.equal(await sections.count(), 10);
  assert.equal(await page.locator("#aiSections details[open]").count(), 0);
  assert.match(await sections.first().locator(":scope > summary").textContent(), /deepseek-v4.1-flash/);
  const firstHeading = sections.first().locator(":scope > summary");
  await firstHeading.press("Enter");
  assert.ok(await page.locator('[name="base"]').isVisible());
  await firstHeading.press("Space");
  assert.ok(await page.locator('[name="base"]').isHidden());
  await expand("collection");
  const collection = page.locator("#aiCollection");
  const chooseGroup = id => page.selectOption("#aiCollectionGroup", id);
  const confirmChange = () => collection.locator(".ai-collection-confirm button").first().click();
  const editFirst = collection.locator(".ai-collection-edit").first();
  await editFirst.click();
  const defaultText = await page.inputValue("#aiCollectionText");
  assert.match(await page.textContent("#aiCollectionItemAction"), /Сбросить/);
  await page.fill("#aiCollectionText", "Правка");
  await page.click("#aiCollectionItemAction");
  assert.equal(await page.inputValue("#aiCollectionText"), defaultText);
  await page.fill("#aiCollectionText", "<b>Свой текст</b>\nБез автозапуска");
  await page.selectOption("#aiCollectionMode", "developer");
  await collection.locator(".ai-collection-line input").nth(1).uncheck();
  await page.click("#aiCollectionAddItem");
  await page.fill("#aiCollectionText", "Свой в готовой группе");
  await chooseGroup("market");
  await page.uncheck("#aiCollectionEnabled");
  await page.click("#aiCollectionAddGroup");
  await page.fill("#aiCollectionTitle", "Мои идеи");
  await page.click("#aiCollectionAddItem");
  await page.click("#aiSave");
  assert.ok(await page.locator("#aiCollectionText:invalid").isVisible());
  await page.fill("#aiCollectionText", "Моя идея\nПодробности");
  await page.click("#aiSave");
  assert.equal(await groups.count(), 10);
  assert.equal(await groups.last().locator("summary b").textContent(), "Мои идеи");
  assert.equal(await groups.first().locator("button").count(), 5);
  assert.equal(await examples.locator("button b").count(), 0);
  await groups.first().locator("button").first().click();
  assert.equal(await input.inputValue(), "<b>Свой текст</b>\nБез автозапуска");
  assert.match(await page.textContent("#aiState"), /Разработчик/);
  await (await openExamples(await groups.last().getAttribute("data-group"))).first().click();
  assert.equal(await input.inputValue(), "Моя идея\nПодробности");
  assert.equal(posts.length, 0);
  await page.click("#aiSetup");
  await expand("collection");
  await page.click("#aiCollectionReset");
  await confirmChange();
  assert.equal(await page.inputValue("#aiCollectionTitle"), "Мои идеи");
  await page.click("#aiCollectionRename");
  await page.fill("#aiCollectionTitle", "Другое название");
  await page.click("#aiCollectionGroupAction");
  await confirmChange();
  await chooseGroup("quick");
  assert.equal(await collection.locator(".ai-collection-edit").count(), 6);
  assert.ok(await collection.locator(".ai-collection-line input").nth(1).isChecked());
  await collection.locator(".ai-collection-edit").last().click();
  await page.click("#aiCollectionItemAction");
  await confirmChange();
  await page.click("#aiSave");
  assert.equal(await examples.locator(".ai-chip").count(), 65);
  const pythonExamples = await openExamples("python");
  await pythonExamples.filter({hasText: "NumPy FFT"}).click();
  const spectrum = await input.inputValue();
  assert.match(spectrum, /NumPy FFT.*\n.*run_python.*np\.fft\.rfft/);
  assert.equal(posts.length, 0);
  await examples.locator(".ai-python-notice button").click();
  assert.ok(await page.isVisible('[name="pythonEnabled"]'));
  assert.equal(await page.inputValue('[name="pythonEnabled"]'), "false");
  await page.click("#aiSetup");
  assert.equal(await input.inputValue(), spectrum);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).collection), []);
  await page.click("#aiNew");
  await page.click("#aiSetup");
  await expand("model");
  assert.equal(await page.inputValue('[name="base"]'), "http://127.0.0.1:8080/v1");
  assert.equal(await page.inputValue('[name="model"]'), "deepseek-v4.1-flash");
  assert.equal(await page.inputValue('[name="maxTokens"]'), "65536");
  assert.equal(await page.inputValue('[name="contextK"]'), "256");
  assert.equal(await page.inputValue('[name="steps"]'), "64");
  assert.equal(await page.getAttribute('[name="steps"]', "max"), "512");
  assert.equal(await page.inputValue('[name="candleLimit"]'), "3000");
  assert.equal(await page.inputValue('[name="reasoning"]'), "high");
  assert.deepEqual(
    await page
      .locator('[name="reasoning"] option')
      .evaluateAll((options) => options.map((o) => o.value)),
    ["server", "low", "medium", "high", "xhigh", "max"],
  );
  assert.equal(await page.locator("#aiConfig .ai-help").count(), 67);
  const provider = page.locator("#ai-provider");
  assert.equal(await provider.inputValue(), "local");
  assert.equal(await provider.locator("option").count(), 11);
  assert.deepEqual((await provider.locator("option").allTextContents()).slice(0, 2), ["Local LLM", "Browser WebGPU"]);
  assert.deepEqual(await page.locator("#ai-protocol option").evaluateAll(items => items.map(o => o.value)),
    ["openai", "anthropic"]);
  let signedIn = false;
  const authorize = "https://auth.openai.com/api/accounts/authorize?fixture=1";
  await page.context().route(authorize, route => route.fulfill({ contentType: "text/html", body: "<script>window.close()</script>" }));
  await page.route("**/__chatgpt/*", route => {
    const req = route.request();
    assert.equal(req.headers()["x-qt"], "1");
    if (req.url().endsWith("/start")) {
      signedIn = true;
      return route.fulfill({ json: { url: authorize } });
    }
    if (req.url().endsWith("/logout")) {
      signedIn = false;
      return route.fulfill({ json: { revoked: true } });
    }
    return route.fulfill({ json: { connected: signedIn, email: signedIn ? "test@example.org" : "" } });
  });
  await page.route("**/__llm/chatgpt/models", route => {
    assert.ok(!route.request().headers().authorization);
    return route.fulfill({ json: { models: [
      { slug: "hidden", visibility: "hide" },
      { slug: "test-slug", display_name: "Test model", visibility: "list" },
    ] } });
  });
  await provider.selectOption("chatgpt");
  assert.ok(await page.isHidden("#ai-key"));
  assert.ok(await page.isHidden("#ai-connection"));
  assert.ok(await page.isHidden("#ai-maxTokens"));
  await page.click("#aiSignIn");
  await page.click(".qt-question [data-accept]");
  await page.locator("#aiAccount").filter({hasText: "test@example.org"}).waitFor();
  await page.waitForFunction(() => document.getElementById("ai-model").value === "test-slug");
  await page.click("#aiModelToggle");
  assert.deepEqual(await page.locator("#aiModelList [role=option]").allTextContents(), ["Test model"]);
  await page.click("#aiModelList [role=option]");
  assert.equal(await page.inputValue("#ai-model"), "test-slug");
  // Closing settings with the gear leaves the OAuth provider unsaved.
  await page.click("#aiSetup");
  assert.match(await page.innerText("#aiPendingProvider"), /ChatGPT/);
  const beforeDraft = modelRequests.length;
  await input.fill("Only for ChatGPT");
  await input.press("Control+Enter");
  await page.locator("#aiConfig").waitFor();
  assert.equal(modelRequests.length, beforeDraft);
  assert.equal(await provider.inputValue(), "chatgpt");
  await page.click("#aiSetup");
  await page.click("#aiKeepProvider");
  assert.ok(await page.isHidden("#aiPendingProvider"));
  assert.equal(await input.inputValue(), "Only for ChatGPT");
  assert.equal(await provider.inputValue(), "local");
  await input.fill("");
  await page.click("#aiSetup");
  await provider.selectOption("chatgpt");
  await page.locator("#aiAccount").filter({hasText: "test@example.org"}).waitFor();
  await page.click("#aiSignOut");
  await page.locator("#aiSignIn").waitFor();
  assert.equal(signedIn, false);
  await page.context().unroute(authorize);
  await page.unroute("**/__chatgpt/*");
  await page.unroute("**/__llm/chatgpt/models");
  await provider.selectOption("openrouter");
  assert.equal(await page.inputValue("#ai-base"), "https://openrouter.ai/api/v1");
  assert.equal(await page.locator("#ai-base").isEditable(), false);
  assert.equal(await page.inputValue("#ai-reasoning"), "server");
  await page.fill("#ai-key", "router-only-key");
  await page.click("#aiTest");
  await page.locator("#aiModelList").waitFor();
  assert.ok(modelRequests.at(-1).url().endsWith("/__llm/cloud/openrouter/models"));
  assert.equal(modelRequests.at(-1).headers().authorization, "Bearer router-only-key");
  const modelInput = page.locator("#ai-model");
  const modelList = page.locator("#aiModelList");
  const modelOptions = modelList.locator('[role="option"]');
  assert.equal(await modelInput.getAttribute("role"), "combobox");
  assert.equal(await modelOptions.count(), 3);
  await modelOptions.nth(1).click();
  assert.equal(await modelInput.inputValue(), "fixture/second");
  assert.ok(await modelList.isHidden());
  assert.equal(await page.textContent('[data-group="model"] summary small'), "fixture/second");
  await modelInput.fill("third");
  assert.equal(await modelOptions.count(), 1);
  await modelInput.press("ArrowDown");
  await modelInput.press("Enter");
  assert.equal(await modelInput.inputValue(), "org/Third");
  assert.ok(await modelList.isHidden());
  await page.click("#aiModelToggle");
  assert.equal(await modelOptions.count(), 3);
  await modelInput.press("ArrowUp");
  await modelInput.press("Escape");
  assert.equal(await modelInput.inputValue(), "org/Third");
  await modelInput.fill("provider/manual-v2");
  assert.ok(await modelList.isHidden());
  await provider.selectOption("anthropic");
  assert.ok(await page.locator("#aiModelToggle").isHidden());
  assert.equal(await page.inputValue("#ai-key"), "");
  assert.equal(await page.inputValue("#ai-protocol"), "anthropic");
  await page.fill("#ai-key", "claude-only-key");
  await page.click("#aiTest");
  await page.locator("#aiModelList").waitFor();
  assert.equal(modelRequests.at(-1).headers()["x-api-key"], "claude-only-key");
  assert.equal(modelRequests.at(-1).headers().authorization, undefined);
  await provider.selectOption("openrouter");
  assert.equal(await page.inputValue("#ai-key"), "router-only-key");
  assert.equal(await page.inputValue("#ai-model"), "provider/manual-v2");
  await provider.selectOption("local");
  assert.equal(await page.inputValue("#ai-key"), "");
  assert.equal(await page.inputValue("#ai-model"), "deepseek-v4.1-flash");
  assert.equal(await page.inputValue("#ai-reasoning"), "high");
  // Never query the host GPU or download weights in these checks.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "gpu", { configurable: true, writable: true, value: undefined });
  });
  await page.selectOption("#ai-protocol", "anthropic");
  await page.fill("#ai-key", "temporary-local-key");
  await provider.selectOption("browser");
  assert.ok(await page.isHidden("#ai-protocol"));
  assert.ok(await page.isHidden("#ai-base"));
  assert.equal(await page.inputValue("#ai-key"), "");
  assert.equal(await page.inputValue('[name="miniContextK"]'), "128");
  for (const name of ["Memory", "Reasoning", "Advanced"]) {
    const group = page.locator("#aiMini" + name);
    assert.ok(!(await group.evaluate(node => node.open)));
    await group.locator("summary").click();
  }
  await page.selectOption('[name="miniContextK"]', "128");
  assert.match(await page.innerText("#aiMiniMemorySummary"), /128K/);
  assert.equal(await page.inputValue('[name="miniContextK"]'), "128");
  assert.equal(await page.inputValue('[name="miniMaxTokens"]'), "16384");
  const modelSelect = page.locator('[name="miniModel"]');
  const kvCache = page.locator('[name="miniKVCache"]');
  const kvSize = page.locator("#aiMiniKVSize");
  const vram = page.locator("#aiMiniInfo");
  assert.equal(await vram.textContent(), "Требуется VRAM ≈ 6,2 ГиБ");
  assert.equal(await kvCache.inputValue(), "auto");
  assert.deepEqual(await kvCache.locator("option").evaluateAll(options => options.map(o => o.value)),
    ["auto", "f16", "q8_0", "q4_0"]);
  assert.match(await kvSize.textContent(), /128k ≈ 2\s?088 МиБ/);
  const download = page.locator("#aiMiniDownload");
  const downloadHelp = page.locator('button[aria-describedby="aiMiniDownload-description"]');
  const downloadTip = page.locator("#aiMiniDownload-description");
  const e2b = "gemma-4-E2B-it-Q4_K_M";
  const gemmaId = "gemma-4-E4B-it-Q4_K_M";
  const neutrino = "neutrino-2-packed";
  const qwen = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const modelNames = [
    qwen, "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1", gemmaId, "Inkling-2-Mini-GSQ-RCO-IQ2_S", neutrino, e2b,
    "Qwen4-35B-A3B-UD-IQ1_S", "Qwen4-35B-A3B-UD-IQ2_XXS"];
  assert.equal(await modelSelect.inputValue(), gemmaId);
  const modelLabels = [
    "★ 4.6 Qwen4-35B-A3B (IQ2-S  ple=Q2-MSE) - 19,15 ГБ", "★ 4.4 Qwen4-35B-A3B (IQ2-S  ple=Q1) - 16,27 ГБ", "★ 4.5 Gemma 4 E4B - 4,98 ГБ",
    "★ 4.5 Inkling 2 Mini IQ2_S - 8,98 ГБ", "★ 4.3 Neutrino 2 - 5,23 ГБ", "★ 4.0 Gemma 4 E2B - 3,11 ГБ",
    "★ 4.5 Qwen4-35B-A3B (UD-IQ1_S) - 13,25 ГБ", "★ 4.6 Qwen4-35B-A3B (UD-IQ2_XXS) - 15,28 ГБ"];
  assert.deepEqual(await modelSelect.locator("option").allTextContents(),
    [...modelLabels].sort((a, b) => parseFloat(b.slice(2)) - parseFloat(a.slice(2))));
  const thinking = page.locator('[name="miniThinking"]');
  const outputLimit = page.locator('[name="miniMaxTokens"]');
  const descriptions = new Set();
  for (const [i, id] of modelNames.entries()) {
    await modelSelect.selectOption(id);
    assert.equal(await page.inputValue('[name="miniContextK"]'), "128");
    assert.equal(await page.isVisible('#aiMini [name="miniVision"]'), true);
    const format = id === gemmaId || id === e2b ? "FP16" : "Q8_0";
    assert.ok((await kvCache.locator("option:checked").textContent()).startsWith("Auto (" + format + ")"));
    assert.ok((await page.textContent("#aiMiniRating")).startsWith(modelLabels[i].slice(0, 5) + " / 5"));
    descriptions.add(await page.textContent("#aiMiniDescription"));
    assert.equal(await thinking.inputValue(), "true");
    assert.equal(await outputLimit.inputValue(), id.startsWith("Qwen4") ? "65536" : "16384");
    const url = new URL(await download.getAttribute("href"));
    assert.equal(url.origin, "https://huggingface.co");
    const ext = ".gguf";
    const filename = id + (id.startsWith("Qwen4") ? "-00001-of-00002" : "") + ext;
    assert.ok(url.pathname.endsWith("/" + filename));
    assert.equal(await page.getAttribute("#aiMiniFile", "accept"), ext);
    const hint = await download.getAttribute("title");
    assert.equal(hint, await page.getAttribute("#aiMiniSize", "title"));
    assert.equal(await downloadTip.textContent(), hint);
    const card = page.locator("#gpuRuntime-vram");
    assert.equal(await card.isVisible(), id.startsWith("Qwen4"));
    if (id === qwen) {
      assert.equal(await card.inputValue(), "16");
      assert.deepEqual(await card.locator("option").allTextContents(),
        ["Эконом · 12 ГиБ", "Стандарт · 16 ГиБ", "Max · 20 ГиБ", "Max · 24 ГиБ"]);
      await card.selectOption("12");
      assert.match(await page.textContent("#aiMiniMemory"), /6144 МиБ · MTP выкл/);
      const mtp = page.locator("#gpuRuntime-mtp");
      await mtp.selectOption("on");
      assert.match(await page.textContent("#aiMiniMemory"), /5376 МиБ · MTP вкл/);
      assert.match(await kvSize.textContent(), /1\s?870 МиБ/);
      await mtp.selectOption("0");
      await card.selectOption("24");
      await page.selectOption('[name="miniContextK"]', "1024");
      assert.match(await page.textContent("#aiMiniMemorySummary"), /1024K · Q4_0/);
      await card.selectOption("16");
      assert.match(await page.textContent("#aiMiniMemorySummary"), /256K · Q4_0/);
      assert.match(await page.textContent("#aiMiniMemory"), /MTP вкл/);
      await page.selectOption('[name="miniContextK"]', "128");
      await card.selectOption("12");
      await downloadHelp.hover();
      assert.ok(await downloadTip.isVisible());
      await downloadHelp.click();
      await downloadHelp.press("Escape");
      assert.ok(await downloadTip.isHidden());
    }
    assert.match(hint, /в кеше.*очистить кеш.*скачается заново/);
    assert.match(hint, /Локальный файл.*Файл на устройстве/);
    assert.ok(hint.endsWith(filename));
    assert.ok(await page.isHidden("#aiMiniFile"));
    assert.ok(await page.isHidden('[name="miniCacheLocal"]'));
    assert.ok(await page.isVisible('[name="miniSource"]'));
    assert.equal(await page.inputValue('[name="miniSource"]'), "hf");
    await page.selectOption('[name="miniSource"]', "file");
    assert.ok(await page.isVisible("#aiMiniFile"));
    assert.equal(await page.inputValue('[name="miniCacheLocal"]'), "false");
    await page.selectOption('[name="miniSource"]', "hf");
    assert.equal(url.searchParams.get("download"), "true");
    assert.equal(await download.isVisible(), true);
  }
  assert.equal(descriptions.size, modelNames.length);
  await modelSelect.selectOption(e2b);
  await page.selectOption('[name="miniContextK"]', "64");
  await page.locator('[name="miniVision"]').setChecked(false);
  assert.match(await kvSize.textContent(), /64k ≈ 396 МиБ/);
  assert.equal(await vram.textContent(), "Требуется VRAM ≈ 2,1 ГиБ");
  await kvCache.selectOption("q8_0");
  assert.match(await kvSize.textContent(), /64k ≈ 210,38 МиБ/);
  assert.equal(await vram.textContent(), "Требуется VRAM ≈ 1,9 ГиБ");
  await modelSelect.selectOption(neutrino);
  await page.selectOption('[name="miniContextK"]', "64");
  const effort = page.locator('[name="miniEffort"]');
  assert.ok(await thinking.isHidden());
  assert.equal(await effort.inputValue(), "medium");
  assert.equal(await effort.locator("option").count(), 7);
  await effort.selectOption("none");
  assert.equal(await outputLimit.inputValue(), "8192");
  await effort.selectOption("high");
  assert.equal(await outputLimit.inputValue(), "16384");
  assert.match(await page.textContent("#aiMiniMode"), /high/);
  assert.equal(await kvCache.inputValue(), "auto");
  assert.match(await kvSize.textContent(), /64k ≈ 1\s?194,25 МиБ/);
  await kvCache.selectOption("q4_0");
  assert.match(await kvSize.textContent(), /632,25 МиБ/);
  await modelSelect.selectOption(e2b);
  assert.equal(await kvCache.inputValue(), "q8_0");
  await thinking.selectOption("false");
  assert.equal(await outputLimit.inputValue(), "8192");
  await thinking.selectOption("true");
  assert.equal(await outputLimit.inputValue(), "16384");
  await page.selectOption('[name="miniContextK"]', "16");
  assert.match(await kvSize.textContent(), /16k ≈ 57,38 МиБ/);
  assert.equal(await vram.textContent(), "Требуется VRAM ≈ 1,7 ГиБ");
  await kvCache.selectOption("auto");
  assert.match(await kvSize.textContent(), /16k ≈ 108 МиБ/);
  assert.equal(await outputLimit.inputValue(), "8192");
  await page.selectOption('[name="miniContextK"]', "64");
  assert.equal(await outputLimit.inputValue(), "16384");
  assert.equal(await outputLimit.getAttribute("max"), "65535");
  await page.selectOption('[name="miniContextK"]', "128");
  assert.equal(await outputLimit.getAttribute("max"), "65536");
  await outputLimit.fill("65536");
  await outputLimit.blur();
  assert.equal(await outputLimit.inputValue(), "65536");
  await page.selectOption('[name="miniContextK"]', "64");
  await outputLimit.fill("23000");
  await thinking.selectOption("false");
  assert.equal(await outputLimit.inputValue(), "23000");
  await modelSelect.selectOption(gemmaId);
  await modelSelect.selectOption(e2b);
  await thinking.selectOption("true");
  assert.equal(await outputLimit.inputValue(), "23000");
  await outputLimit.fill("");
  await outputLimit.blur();
  assert.equal(await outputLimit.inputValue(), "16384");
  await modelSelect.selectOption(gemmaId);
  const vision = page.locator('[name="miniVision"]');
  await page.locator("#aiMiniAdvanced > summary").click();
  assert.ok(await page.isHidden('[name="miniStreamSeconds"]'));
  assert.ok(await vision.isVisible());
  const projector = page.locator("#aiMiniProjectorDownload");
  await modelSelect.selectOption(neutrino);
  const variant = page.locator('[name="miniProjector"]');
  assert.equal(await page.inputValue('[name="miniSource"]'), "hf");
  assert.ok(await variant.isHidden());
  assert.match(await page.textContent("#aiMiniMode"), /high/);
  assert.equal(await vision.isChecked(), false);
  assert.ok(await projector.isHidden());
  await vision.setChecked(true);
  assert.match(await projector.getAttribute("href"), /mmproj-Q8_0\.gguf\?download=true$/);
  assert.ok(await variant.isVisible());
  assert.equal(await variant.inputValue(), "Q8_0");
  assert.ok(await page.isHidden("#aiMiniProjector"));
  assert.ok(await page.isHidden("#aiMiniAlternate"));
  const q8VisionVRAM = await vram.textContent();
  assert.equal(q8VisionVRAM, "Требуется VRAM ≈ 7,6 ГиБ");
  await variant.selectOption("BF16");
  assert.match(await projector.getAttribute("href"), /mmproj-BF16\.gguf\?download=true$/);
  assert.notEqual(await vram.textContent(), q8VisionVRAM);
  const bf16VisionVRAM = await vram.textContent();
  await vision.setChecked(false);
  assert.ok(await variant.isHidden());
  assert.equal(await vram.textContent(), "Требуется VRAM ≈ 7,1 ГиБ");
  assert.notEqual(bf16VisionVRAM, await vram.textContent());
  await vision.setChecked(true);
  await page.selectOption('[name="miniSource"]', "file");
  assert.ok(await variant.isHidden());
  assert.equal(await vram.textContent(), q8VisionVRAM);
  assert.ok(await page.isVisible("#aiMiniFile"));
  assert.match(await page.getAttribute("#aiMiniAlternate", "href"), /mmproj-BF16\.gguf\?download=true$/);
  assert.ok(await page.isVisible("#aiMiniProjector"));
  await page.selectOption('[name="miniSource"]', "hf");
  await modelSelect.selectOption(gemmaId);
  assert.ok(await variant.isHidden());
  await modelSelect.selectOption(neutrino);
  assert.equal(await variant.inputValue(), "BF16");
  await modelSelect.selectOption(e2b);
  assert.ok(await vision.isVisible());
  await page.selectOption('[name="miniSource"]', "file");
  assert.ok(await page.isVisible("#aiMiniFile"));
  await page.click("#aiSave");
  await page.locator("#aiMiniStatus").filter({hasText: "gemma-4-E2B-it-Q4_K_M.gguf"}).waitFor();
  await modelSelect.selectOption(gemmaId);
  assert.ok(await page.isHidden("#aiMiniAlternate"));
  assert.equal(await vision.isChecked(), true);
  assert.ok(await projector.isVisible());
  assert.match(await projector.getAttribute("href"), /\/mmproj-F16\.gguf\?download=true$/);
  assert.ok(await page.isHidden("#aiMiniProjector"));
  await page.selectOption('[name="miniSource"]', "file");
  assert.ok(await page.isVisible("#aiMiniProjector"));
  await vision.setChecked(false);
  assert.ok(await page.isHidden("#aiMiniProjector"));
  assert.ok(await projector.isHidden());
  await modelSelect.selectOption(e2b);
  assert.ok(!await vision.isChecked());
  await modelSelect.selectOption(gemmaId);
  assert.equal(await vision.isChecked(), false);
  await page.selectOption('[name="miniSource"]', "hf");
  await modelSelect.selectOption(e2b);
  assert.equal(await page.inputValue('[name="miniContextK"]'), "64");
  assert.match(await page.textContent("#aiMiniMode"), /лимит вывода/);
  await thinking.selectOption("false");
  assert.match(await page.textContent("#aiMiniMode"), /выключен/);
  await page.selectOption('[name="miniContextK"]', "32");
  await page.selectOption('[name="miniSource"]', "file");
  assert.ok(await download.isVisible());
  await modelSelect.selectOption(gemmaId);
  assert.equal(await page.inputValue('[name="miniContextK"]'), "128");
  assert.equal(await page.inputValue('[name="miniSource"]'), "hf");
  await modelSelect.selectOption(e2b);
  assert.equal(await thinking.inputValue(), "false");
  await modelSelect.selectOption(gemmaId);
  assert.equal(await thinking.inputValue(), "true");
  await modelSelect.selectOption(e2b);
  assert.equal(await page.inputValue('[name="miniContextK"]'), "32");
  await modelSelect.selectOption(gemmaId);
  const gpu = page.locator("#aiMiniGPU");
  await gpu.filter({ hasText: "dom.webgpu.enabled" }).waitFor();
  assert.match(await gpu.textContent(), /WebGPU: false · FP16: —/);
  await page.evaluate(() => {
    navigator.gpu = { requestAdapter: async () => ({ features: new Set() }) };
  });
  await page.click("#aiSave");
  await page.locator("#aiMiniStatus").filter({ hasText: "shader-f16" }).waitFor();
  assert.match(await page.innerText("#toasts .gpu-error:last-child"), /Не удалось загрузить модель.*Gemma 4 E4B/);
  assert.match(await gpu.textContent(), /WebGPU: true · FP16: false/);
  assert.ok(await page.isVisible("#aiConfig"));
  await page.evaluate(() => { navigator.gpu.requestAdapter = async () => null; });
  await page.click("#aiSave");
  await page.locator("#aiMiniStatus").filter({ hasText: "Адаптер WebGPU не найден" }).waitFor();
  assert.match(await gpu.textContent(), /WebGPU: false/);
  await page.evaluate(() => {
    navigator.gpu.requestAdapter = async () => ({ features: new Set(["shader-f16"]), isFallbackAdapter: true });
  });
  await page.click("#aiSave");
  await page.locator("#aiMiniStatus").filter({ hasText: "программный адаптер" }).waitFor();
  assert.equal(await gpu.evaluate(el => el.classList.contains("ai-risk")), true);
  await page.selectOption('[name="miniContextK"]', "16");
  await provider.selectOption("local");
  assert.equal(await page.inputValue("#ai-protocol"), "anthropic");
  assert.equal(await page.inputValue("#ai-key"), "temporary-local-key");
  await page.fill("#ai-key", "");
  await page.selectOption("#ai-protocol", "openai");
  await page.evaluate(() => {
    navigator.gpu.requestAdapter = async () => ({ features: new Set(["shader-f16"]) });
  });
  await provider.selectOption("browser");
  await gpu.filter({ hasText: "WebGPU: true · FP16: true" }).waitFor();
  assert.equal(await gpu.evaluate(el => el.classList.contains("up")), true);
  assert.ok(await page.locator("#aiRemote").isHidden());
  assert.equal(await page.inputValue('[name="miniContextK"]'), "16");
  assert.equal(await page.inputValue('[name="miniMaxTokens"]'), "8192");
  await page.selectOption('[name="miniContextK"]', "8");
  assert.equal(await page.inputValue('[name="miniMaxTokens"]'), "2048");
  await page.selectOption('[name="miniContextK"]', "32");
  assert.equal(await page.inputValue('[name="miniMaxTokens"]'), "16384");
  await page.selectOption('[name="miniSource"]', "file");
  await page.setInputFiles("#aiMiniFile", { name: "bad.gguf", mimeType: "application/octet-stream", buffer: Buffer.from("GGUF") });
  async function switchLanguage(language) {
    await page.evaluate(() => app.openSettings());
    await page.selectOption("#sLang", language);
    await page.click("#modalCard [data-ok]");
    assert.equal(await page.getAttribute("html", "lang"), language);
  }
  await switchLanguage("en");
  assert.match(await page.textContent("#aiMiniReview"), /Multimodal/);
  assert.match(await download.getAttribute("title"), /clear the cache.*download the model again/);
  assert.match(await downloadHelp.getAttribute("aria-label"), /Download model from Hugging Face/);
  await downloadHelp.focus();
  assert.ok(await downloadTip.isVisible());
  assert.equal(await downloadTip.textContent(), await download.getAttribute("title"));
  await downloadHelp.press("Escape");
  assert.match(await modelSelect.getAttribute("title"), /preliminary rating/);
  assert.deepEqual(await modelSelect.locator("option").allTextContents(),
    [...modelLabels].sort((a, b) => parseFloat(b.slice(2)) - parseFloat(a.slice(2))).map(label => label.replace(",", ".").replace("ГБ", "GB")));
  assert.equal(await page.textContent("#aiSave"), "Load and save");
  assert.equal(await page.textContent("#aiNew").then(s => s.trim()), "New");
  assert.equal(await page.textContent('#aiMode option[value="analyst"]'), "Analyst");
  assert.equal(await page.textContent('#aiWelcome summary b'), "Quick start");
  await checkPortrait("bormotunchik-en.png");
  assert.match(await portrait.getAttribute("alt"), /Bormotunchik/);
  assert.equal(await page.textContent(".ai-title"), "Trading Buddy");
  assert.equal(await page.getAttribute("#aiSetup", "aria-label"), "Buddy settings");
  assert.equal(await page.getAttribute("#aiSetup", "title"), "Buddy settings");
  assert.equal(await page.getAttribute("#aiSaveChat", "aria-label"), "Download chat as Markdown (.md)");
  assert.equal(await page.getAttribute("#aiSessions", "title"), "Chat sessions");
  assert.equal(await examples.locator("h3").textContent(), "Chart analysis");
  assert.match(await page.getAttribute("#aiPrompt", "placeholder"), /Ask about the chart/);
  assert.match(await page.getAttribute('[name="miniContextK"]', "title"), /GPU memory/);
  assert.match(await kvCache.getAttribute("title"), /recommended format/);
  assert.match(await kvCache.locator("option:checked").textContent(), /Auto \(FP16\) — Recommended/);
  assert.equal(await kvSize.textContent(), "KV cache at 32k ≈ 552 MiB");
  assert.equal(await vram.textContent(), "VRAM required ≈ 3.8 GiB");
  assert.match(await vram.getAttribute("title"), /KV cache/);
  assert.equal(await page.textContent('label[for="ai-webLimit"]'), "Results");
  assert.equal(await page.textContent('label[for="ai-loopGuard"]'), "Protection");
  assert.ok(await page.locator("#aiMiniFile").isVisible());
  assert.equal(await page.locator("#aiMiniFile").evaluate(el => el.files[0].name), "bad.gguf");
  await switchLanguage("ru");
  await checkPortrait("bormotunchik.png");
  assert.match(await download.getAttribute("title"), /Скачивать файл вручную необязательно/);
  assert.equal(await page.textContent("#aiSave"), "Загрузить и сохранить");
  assert.equal(await page.textContent('#aiWelcome summary b'), "Быстрый старт");
  assert.equal(await page.textContent('label[for="ai-webLimit"]'), "Ссылок");
  assert.equal(await page.textContent('label[for="ai-loopGuard"]'), "Защита");
  assert.equal(await page.locator("#aiMiniFile").evaluate(el => el.files[0].name), "bad.gguf");
  assert.doesNotMatch(await page.innerHTML(".qt-ai"), /\{\{qt\d+/);
  await page.click("#aiSave");
  await page.waitForFunction(() => document.querySelector("#aiMiniStatus").textContent.includes("gemma-4-E4B-it-Q4_K_M.gguf"));
  assert.ok(await page.locator("#aiConfig").isVisible());
  await provider.selectOption("local");
  await page.evaluate(() => { delete navigator.gpu; });
  assert.ok(await page.locator("#aiMini").isHidden());
  assert.ok(await page.locator("#aiRemote").isVisible());
  const connection = page.locator('[name="connection"]');
  assert.equal(await connection.inputValue(), "auto");
  assert.match(await page.textContent("#aiRoute"), /Node.js/);
  assert.deepEqual(await connection.locator("option").allTextContents(), ["Auto", "Direct", "Proxy"]);
  const imageSupport = page.locator('[name="supportsImages"]');
  assert.equal(await imageSupport.inputValue(), "true");
  for (const [key, value] of Object.entries({
    webLimit: 5,
    webInterval: 2,
    webRetries: 2,
    webCache: true,
    searchTTL: 5,
    fetchTTL: 15,
    safeSearch: "moderate",
    region: "auto",
    language: "auto",
    timeRange: "all",
  }))
    assert.equal(await page.inputValue('[name="' + key + '"]'), String(value));
  await expand("guard");
  for (const [name, value] of Object.entries({
    streaming: true,
    loopGuard: true,
    sameCalls: 3,
    sameErrors: 3,
    pairCycles: 3,
    fragmentSize: 50,
    textCopies: 4,
    modelRetries: 2,
    modelTimeout: 600,
  }))
    assert.equal(await page.inputValue('[name="' + name + '"]'), String(value));
  await expand("web");
  await page.fill('[name="webDomains"]', "https://moex.com/");
  assert.equal(await page.locator("#aiConfig").evaluate((form) => form.checkValidity()), false);
  await expand("output");
  await page.click("#aiSave");
  assert.ok(await page.locator('[name="webDomains"]').evaluate((el) => el === document.activeElement));
  assert.ok(
    await page.locator("#aiSave").evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
  );
  await page.fill('[name="webDomains"]', "");
  await page.fill('[name="webInterval"]', "0");
  assert.equal(await page.inputValue('[name="autoCompact"]'), "true");
  assert.equal(await page.inputValue('[name="compactPercent"]'), "80");
  assert.equal(await page.inputValue('[name="summaryTokens"]'), "8192");
  assert.equal(await page.inputValue('[name="keepMessages"]'), "10");
  await expand("output");
  const help = page.locator('.ai-field:has([name="contextK"]) .ai-help');
  await help.hover();
  await page.locator('[role="tooltip"]:visible').waitFor();
  await help.focus();
  await help.press("Escape");
  assert.equal(await page.locator('#aiConfig [role="tooltip"]:visible').count(), 0);
  await page.fill('[name="contextK"]', "32");
  assert.equal(await page.locator("#aiConfig").evaluate((form) => form.checkValidity()), false);
  await page.fill('[name="contextK"]', "128");
  const candleLimit = page.locator('[name="candleLimit"]');
  for (const invalid of ["0", "1.5", "10001"]) {
    await candleLimit.fill(invalid);
    assert.equal(await candleLimit.evaluate((input) => input.checkValidity()), false);
  }
  await candleLimit.fill("4200");
  // This fixture inspects every tool schema in the first request.
  assert.equal(await page.inputValue('[name="toolRouter"]'), "hybrid");
  await page.selectOption('[name="toolRouter"]', "all");
  await page.selectOption('[name="reasoning"]', "xhigh");
  assert.match(await page.textContent("#aiIntro"), /256k/);
  assert.equal(await page.locator('[name="temperature"]').count(), 0);
  assert.equal(await page.evaluate(() => testCalls.size), 0);
  await expand("mcp");
  assert.match(await page.locator('[data-group="output"] summary small').textContent(), /128k · XHigh/);
  await page.selectOption("#aiWeb", "developer");
  await page.waitForFunction(() => testCalls.size === 64);
  assert.equal(await page.evaluate(() => testCalls.has("run_python")), false);
  const newsToggle = page.locator('#aiCatalog [data-tool="get_news"]');
  const lineToggle = page.locator('#aiCatalog [data-tool="draw_trendline"]');
  await page.click("#aiTools");
  const toolCount = async () => Number((await page.textContent("#aiTools")).match(/\d+$/)[0]);
  const allTools = await toolCount();
  const pythonToggle = page.locator('#aiCatalog [data-tool="run_python"]');
  assert.ok(!(await pythonToggle.isChecked()));
  await pythonToggle.check();
  await page.waitForFunction(() => testCalls.has("run_python"));
  assert.equal(await page.inputValue('[name="pythonEnabled"]'), "true");
  assert.equal(await page.locator('#aiWelcome [data-group="python"] .ai-chip').count(), 10);
  assert.equal(await examples.locator(".ai-python-notice").count(), 0);
  await pythonToggle.uncheck();
  await page.waitForFunction(() => testCalls.size === 64 && !testCalls.has("run_python"));
  assert.equal(await page.inputValue('[name="pythonEnabled"]'), "false");
  const newsDetails = page.locator('.ai-tool:has([data-tool="get_news"]) details');
  await newsDetails.locator("summary").click();
  assert.match(await newsDetails.locator("p").textContent(), /новостных/);
  await switchLanguage("en");
  assert.ok(await newsDetails.evaluate(d => d.open));
  assert.match(await newsDetails.locator("p").textContent(), /headlines/);
  assert.equal(await page.inputValue("#aiWeb"), "developer");
  await switchLanguage("ru");
  assert.equal(await page.evaluate(() => testCalls.size), 64);
  assert.match(await newsDetails.locator("p").textContent(), /новостных/);
  await newsDetails.locator("summary").click();
  assert.ok(await newsToggle.isChecked());
  await page.evaluate(() => { window.oldNews = testCalls.get("get_news"); });
  await newsToggle.uncheck();
  await page.waitForFunction(() => !testCalls.has("get_news") && testCalls.size === 63);
  assert.equal(await toolCount(), allTools - 1);
  assert.equal(await page.locator("#aiCatalog details[open]").count(), 0);
  assert.ok(await page.evaluate(async () => {
    try {
      await oldNews.execute({});
      return false;
    } catch (e) {
      return e.name === "AbortError";
    } finally {
      delete window.oldNews;
    }
  }));
  await lineToggle.uncheck();
  await page.waitForFunction(() => !testCalls.has("draw_trendline") && !testCalls.has("draw_line"));
  await lineToggle.check();
  await page.waitForFunction(() => testCalls.has("draw_line") && !testCalls.has("get_news"));
  await page.click("#aiSetup");
  await expand("mcp");
  const sandboxCall = () =>
    page.evaluate(async () => {
      try {
        return JSON.parse(
          await testCalls
            .get("run_javascript")
            .execute({ code: "console.log(bars.length);return await Promise.resolve(42)", barCount: 3 }),
        );
      } catch (error) {
        return error.message;
      }
    });
  const deniedJS = sandboxCall();
  await page.locator(".ai-confirm pre").filter({ hasText: "Promise.resolve(42)" }).waitFor();
  await page.click(".ai-confirm .btn:not(.primary)");
  assert.match(await deniedJS, /denied/);
  const allowedJS = sandboxCall();
  await page.click(".ai-confirm .primary");
  assert.deepEqual(await allowedJS, { content: "3\n=> 42", isError: false, barCount: 3 });
  const webSession = sandboxCall();
  await page.click(".ai-confirm .ai-allow-session");
  assert.equal((await webSession).isError, false);
  assert.equal((await sandboxCall()).content, "3\n=> 42");
  assert.ok(await page.locator('#aiJsAccess [data-origin="WebMCP"]').isVisible());
  // Exercise the real chart renderer and isolated JS worker with deterministic feed data.
  await page.evaluate(async () => {
    const { api } = await import("./js/api.js");
    window.restoreCandles = api.candles;
    window.chartBefore = [app.active, app.active.cfg.tf, app.active.loadToken, app.active.cfg.symbol];
    api.candles = async (symbol, tf, n) => {
      if (symbol !== "MOEX:TEST") return restoreCandles(symbol, tf, n);
      const step = { "5m": 300, "1h": 3600, "1D": 86400 }[tf];
      return {
        candles: Array.from({ length: n }, (_, i) => {
          const open = 200 + 10 * Math.sin(i / 9);
          return {
            time: 1704067200 + step * i, open, high: open + 4, low: open - 4,
            close: open + (i % 2 ? 3 : -3), volume: 100 + i, providerSecret: "private",
          };
        }),
      };
    };
  });
  const studyReadings = await page.evaluate(async () => {
    const p = app.active;
    const before = p.cfg.indicators;
    p.cfg.indicators = [
      { id: "ehlersstochastic", uid: "es", params: { length: 17, source: "hl2" } },
      { id: "adaptivestochastic", uid: "as", params: { smoothing: 5 }, shift: 1 },
      { id: "ema", uid: "invisible", hidden: true, params: {} },
    ];
    try {
      p.render(false);
      const chart = JSON.parse(await testCalls.get("get_chart_context").execute({ limit: 3 }));
      const { series } = JSON.parse(await testCalls.get("get_multi_timeframe").execute({
        symbol: "MOEX:TEST", timeframes: ["5m", "1h", "1D"], limit: 300,
      }));
      return {
        aligned: chart.indicators.map((i) => i.values?.length === 3 &&
          Number.isFinite(i.values.at(-1).value) &&
          i.values.at(-1).value === p.indResults[i.uid].value[p.shown.length - 1]),
        readings: series.map((frame) => frame.indicators.map((i) =>
          i.tf === frame.tf && i.values?.length === 5 && Number.isFinite(i.values.at(-1).value))),
      };
    } finally {
      p.cfg.indicators = before;
      p.render(false);
    }
  });
  assert.deepEqual(studyReadings.aligned, [true, true]);
  assert.deepEqual(studyReadings.readings, [[true, true], [true, true], [true, true]]);
  const mtf = await page.evaluate(async () => {
    const call = (name, args) => testCalls.get(name).execute({ symbol: "MOEX:TEST", ...args }).then(JSON.parse);
    const timeframes = ["5m", "1h", "1D"];
    const { series } = await call("get_multi_timeframe", { timeframes, limit: 30 });
    const indicator = await call("calculate_indicator", { id: "ema", tf: "1D", bars: 100, limit: 2 });
    const js = await call("run_javascript", {
      timeframes, barCount: 30,
      code: `return [bars === barsByTf["5m"], ...Object.values(barsByTf).map(a => a[1].time - a[0].time), "providerSecret" in bars[0]]`,
    });
    return { sizes: series.map((s) => s.candles.length), indicator, js };
  });
  assert.deepEqual(mtf.sizes, [30, 30, 30]);
  assert.equal(mtf.indicator[1].time - mtf.indicator[0].time, 86400);
  assert.ok(Number.isFinite(mtf.indicator[1].value));
  assert.equal(mtf.js.content, "=> [true,300,3600,86400,false]");
  const imageCall = page.evaluate(async () => {
    const data = JSON.parse(await testCalls.get("capture_chart").execute({
      symbol: "MOEX:TEST", tf: "1h", limit: 100,
    }));
    const img = new Image();
    img.src = data.image;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(20, 85, 1050, 470).data;
    let green = 0, red = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] - pixels[i] > 45) green++;
      if (pixels[i] - pixels[i + 1] > 45) red++;
    }
    const { api } = await import("./js/api.js");
    api.candles = restoreCandles;
    const [pane, tf, token, symbol] = chartBefore;
    const unchanged = app.active === pane && pane.cfg.tf === tf &&
      pane.loadToken === token && pane.cfg.symbol === symbol;
    delete window.restoreCandles;
    delete window.chartBefore;
    return [data.symbol, data.tf, data.bars, img.width, img.height, green > 1000, red > 1000, unchanged];
  });
  await page.locator(".ai-confirm pre").filter({ hasText: "MOEX:TEST" }).waitFor();
  await page.click(".ai-confirm .primary");
  assert.deepEqual(await imageCall, ["MOEX:TEST", "1h", 100, 1200, 704, true, true, true]);
  await page.click("#aiSetup");
  const screenshot = page.locator(".ai-call:has(img)").last();
  await screenshot.locator("summary").click();
  const png = await copy(screenshot.locator(".ai-copy").last());
  assert.ok(png.type === "image/png" && png.size > 1000);
  await page.click("#aiSetup");
  const fetchCall = () =>
    page.evaluate(async () => {
      try {
        return JSON.parse(
          await testCalls.get("web_fetch").execute({ url: "https://example.com/", maxChars: 1000 }),
        );
      } catch (e) {
        return e.message;
      }
    });
  const deniedPage = fetchCall();
  await page.waitForSelector(".ai-confirm");
  assert.equal(await page.locator(".ai-confirm .ai-allow-session").count(), 0);
  await page.click(".ai-confirm .btn:not(.primary)");
  assert.match(await deniedPage, /denied/);
  assert.deepEqual(pages, []);
  const allowedPage = fetchCall();
  await page.click(".ai-confirm .primary");
  const fetched = await allowedPage;
  assert.equal(fetched.title, "Page & text");
  assert.equal(fetched.nextOffset, 1000);
  assert.match(fetched.text, /Тест HTML/);
  assert.doesNotMatch(fetched.text, /Navigation|Secret|untrusted|<img/);
  assert.equal(await page.evaluate(() => window.untrusted), undefined);
  const tableCall = page.evaluate(async () =>
    JSON.parse(await testCalls.get("extract_tables").execute({ url: "https://example.com/", limit: 1 })),
  );
  await page.click(".ai-confirm .primary");
  const table = await tableCall;
  assert.equal(table.cached, true);
  assert.equal(table.nextOffset, 1);
  assert.equal(table.tables.length, 2);
  assert.deepEqual(table.columns, ["Year", "MOEX / Low", "MOEX / High"]);
  assert.deepEqual(table.rows, [["2025", "11,7", "23"]]);
  assert.equal(pages.length, 1);
  const denySearch = page.evaluate(async () => {
    try {
      await testCalls.get("web_search").execute({ query: "Decline me" });
    } catch (e) {
      return e.message;
    }
  });
  await page.click(".ai-confirm .btn:not(.primary)");
  assert.match(await denySearch, /denied/);
  assert.equal(searches.length, 0);
  const backtest = await page.evaluate(async () =>
    JSON.parse(await testCalls.get("run_backtest").execute({ bars: 150 })),
  );
  assert.equal(backtest.bars, 150);
  assert.ok(Number.isFinite(backtest.stats.netProfitPct));
  const strategyCall = (tool, args = {}) => page.evaluate(async ([tool, args]) =>
    JSON.parse(await testCalls.get(tool).execute(args)), [tool, args]);
  const changeStrategy = async (tool, args) => {
    const pending = strategyCall(tool, args);
    await page.click(".ai-confirm .primary");
    return pending;
  };
  const initial = await strategyCall("get_strategy");
  const wasCollapsed = await page.locator("#bottom").evaluate(el => el.classList.contains("collapsed"));
  const strategy = {
    indicators: { m: { id: "macd", params: { fast: 8, slow: 18, signal: 5, source: "hl2" } } },
    entryLong: [{ left: "m.macd", op: "crossesAbove", right: "m.signal" }],
    exitLong: [{ left: "m.macd", op: "crossesBelow", right: "m.signal" }],
    exitMatch: "any", intrabar: "ohlc",
  };
  const jsCode = 'const n=input.int("Period",12,4,50); if (barIndex%n===0) strategy.long(); if (barIndex%n===4) strategy.close();';
  assert.ok((await strategyCall("validate_js_strategy",{code:jsCode})).valid);
  await changeStrategy("create_js_strategy",{code:jsCode});
  assert.equal(await page.inputValue("#jsCode"),jsCode);
  await changeStrategy("update_js_strategy",{inputs:{Period:10}});
  assert.equal((await changeStrategy("get_js_strategy",{})).strategy.inputs.Period,10);
  const jsRun = await changeStrategy("run_js_strategy",{bars:150});
  assert.equal(jsRun.stats.totalTrades,15);
  const jsQuant = await changeStrategy("optimize_js_strategy",{bars:150});
  assert.equal(jsQuant.checks.walkForward.folds.length,5);
  const reportBefore = await strategyCall("get_strategy_report", { strategy, bars: 150 });
  assert.equal((await changeStrategy("create_strategy", { strategy })).saved, false);
  assert.ok(await page.isVisible("#tRun"));
  assert.equal(await page.inputValue("#tPreset"), "");
  assert.deepEqual((await strategyCall("get_strategy")).strategy.indicators, strategy.indicators);
  assert.deepEqual((await strategyCall("get_strategy_report", { bars: 150 })).stats, reportBefore.stats);
  await changeStrategy("update_strategy", { changes: { stopLossPct: 2 } });
  await page.click('#strategyLab [data-view="Properties"]');
  await page.fill('#tProps [data-s="feePct"]', "0.17");
  const name = "Test MACD";
  assert.ok((await changeStrategy("save_strategy", { name })).saved);
  assert.ok((await strategyCall("list_strategies")).saved.includes(name));
  assert.equal(await page.inputValue("#tPreset"), "sv:" + name);
  await page.selectOption("#tPreset", "ex:EMA cross (9/21)");
  await page.selectOption("#tPreset", "sv:" + name);
  const loaded = (await strategyCall("get_strategy", { name })).strategy;
  assert.equal(loaded.feePct, 0.17);
  assert.equal(loaded.stopLossPct, 2);
  assert.deepEqual(loaded.indicators, strategy.indicators);
  assert.deepEqual((await strategyCall("get_strategy")).strategy, loaded);
  await page.evaluate(({ strategy, name }) => {
    delete app.state.strategies[name];
    app.panels.openStrategyDraft(strategy);
    app.persist();
  }, { ...initial, name });
  if (wasCollapsed) await page.click('#bottomTabs [data-tab="tester"]');
  const draft = await page.evaluate(async () => {
    const tool = testCalls.get("validate_indicator");
    const { example } = JSON.parse(await tool.execute({}));
    return JSON.parse(await tool.execute({ code: example }));
  });
  assert.deepEqual(draft, { valid: true, problems: [], executed: false });
  const old = await page.evaluate(() => app.active.cfg.indicators.length);
  const add = () =>
    page.evaluate(async () => {
      try {
        return JSON.parse(
          await testCalls.get("add_indicator").execute({ id: "ema", params: { length: 50 } }),
        );
      } catch (e) {
        return e.message;
      }
    });
  const denied = add();
  await page.click(".ai-confirm .btn:not(.primary)");
  assert.match(await denied, /denied/);
  assert.equal(await page.evaluate(() => app.active.cfg.indicators.length), old);
  const accepted = add();
  await page.click(".ai-confirm .primary");
  const { uid } = await accepted;
  assert.ok(uid);
  assert.equal(await page.evaluate(() => app.active.cfg.indicators.at(-1).params.length), 50);
  await page.evaluate((uid) => app.active.removeIndicator(uid), uid);
  const initialTf = await page.evaluate(() => app.active.cfg.tf);
  const otherTf = initialTf === "1h" ? "1D" : "1h";
  const switchWeb = (tf) => page.evaluate(async (tf) => {
    const data = await testCalls.get("set_timeframe").execute({ tf });
    return JSON.parse(data).tf;
  }, tf);
  const webSwitch = switchWeb(otherTf);
  await page.locator(".ai-confirm h3").filter({ hasText: otherTf }).waitFor();
  await page.click(".ai-confirm .ai-allow-session");
  assert.equal(await webSwitch, otherTf);
  assert.ok(await page.locator('#aiTfAccess [data-origin="WebMCP"]').isVisible());
  assert.equal(await switchWeb(initialTf), initialTf);
  await page.selectOption("#aiWeb", "chat");
  assert.equal(await page.evaluate(() => testCalls.size), 0);
  assert.equal(await page.locator("#aiTfAccess button").count(), 0);
  assert.equal(await page.locator("#aiJsAccess button").count(), 0);
  await expand("model");
  const modelAddress = page.locator('#aiConfig [name="base"]');
  await modelAddress.fill("http://192.168.1.50:11434/v1");
  assert.match(await page.textContent("#aiRoute"), /без шифрования/);
  await page.click("#aiTest");
  await page.locator("#aiStatus").filter({ hasText: "Proxy" }).waitFor();
  assert.equal(modelRequests.at(-1).headers()["x-qt-model-origin"], "http://192.168.1.50:11434");
  assert.ok(modelRequests.at(-1).url().endsWith("/__llm/v1/models"));
  await connection.selectOption("direct");
  assert.match(await page.textContent("#aiRoute"), /Напрямую/);
  await modelAddress.fill("http://127.0.0.1:11434/v1");
  const directURL = "http://127.0.0.1:11434/v1/models";
  let directHeaders;
  await page.route(directURL, route => {
    directHeaders = route.request().headers();
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { data: [{ id: "deepseek-v4.1-flash-q4" }] },
    });
  });
  await page.click("#aiTest");
  await page.locator("#aiStatus").filter({ hasText: "Direct" }).waitFor();
  assert.equal(directHeaders["x-qt"], undefined);
  assert.equal(directHeaders["x-qt-model-origin"], undefined);
  await modelInput.fill("deepseek-v4.1-flash");
  await page.click("#aiTest");
  await modelList.waitFor();
  assert.equal(await modelInput.inputValue(), "deepseek-v4.1-flash");
  await modelOptions.first().click();
  assert.equal(await modelInput.inputValue(), "deepseek-v4.1-flash-q4");
  await page.unroute(directURL);
  await connection.selectOption("proxy");
  await modelAddress.fill("http://127.0.0.1:8080/v1");
  assert.match(await page.textContent("#aiRoute"), /Node.js/);
  await page.fill('#aiConfig [name="key"]', "test-token");
  await page.click("#aiTest");
  await page.waitForFunction(
    () => document.querySelector('#aiConfig [name="model"]').value === "fixture-local",
  );
  await modelList.getByText("fixture-picked", { exact: true }).click();
  assert.equal(await modelInput.inputValue(), "fixture-picked");
  await expand("prompts");
  const roles = page.locator("#aiPromptRole");
  const editor = page.locator("#aiRolePrompt");
  const savedPrompts = () => page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).rolePrompts);
  assert.equal(await roles.inputValue(), "analyst");
  const original = await editor.inputValue();
  assert.match(original, /Bormotunchik \(Бормотунчик\).*Trading Buddy/);
  await page.locator(".ai-auto-rules summary").click();
  assert.match(await page.innerText("#aiAutoRules"), /get_chart_context/);
  const analyst = "Сначала вывод.\nЗатем таблица по ТФ.";
  await editor.fill(analyst);
  await roles.selectOption("agent");
  assert.equal(await editor.inputValue(), "Stored role");
  await roles.selectOption("chat");
  assert.doesNotMatch(await page.innerText("#aiAutoRules"), /get_chart_context/);
  await editor.fill("Short answers.");
  await roles.selectOption("developer");
  await editor.fill("Test drafts.");
  await page.click("#aiResetPrompt");
  assert.equal(await editor.inputValue(), original);
  await roles.selectOption("analyst");
  assert.equal(await editor.inputValue(), analyst);
  assert.deepEqual(await savedPrompts(), { agent: "Stored role" });
  await roles.selectOption("chat");
  await page.click("#aiSave");
  assert.equal(await page.inputValue("#aiMode"), "analyst");
  assert.deepEqual(await savedPrompts(), { agent: "Stored role", analyst, chat: "Short answers." });
  assert.match(await page.textContent("#aiIntro"), /128k/);
  await page.fill("#aiPrompt", "Chart?");
  await page.click("#aiSend");
  await page.getByText("OK <img src=bad>").waitFor();
  assert.equal(posts.at(-1).model, "fixture-picked");
  assert.equal((await dimensions()).height, empty.height);
  assert.ok(await portrait.isHidden());
  assert.ok(await avatar.isVisible());
  assert.equal(await page.locator("#aiStream img:not(.ai-portrait img)").count(), 0);
  await input.fill("Мой черновик {{qt42}}");
  await switchLanguage("en");
  assert.equal(await input.inputValue(), "Мой черновик {{qt42}}");
  assert.equal(await page.getAttribute(".ai-user > .ai-copy", "title"), "Copy · Message");
  assert.equal(await page.textContent("#aiCallCount"), "Calls · 1/64");
  assert.equal(await page.textContent(".ai-call .ai-copy-bar"), "Arguments");
  assert.equal(await page.inputValue("#aiMode"), "analyst");
  assert.match(await page.textContent("#aiTools"), /Tools/);
  await page.click('[data-tab="watchlist"]');
  await switchLanguage("ru");
  await page.click('[data-tab="ai"]');
  await input.waitFor();
  assert.equal(await input.inputValue(), "Мой черновик {{qt42}}");
  assert.equal(await page.getAttribute(".ai-user > .ai-copy", "title"), "Копировать · Сообщение");
  assert.equal(await page.textContent("#aiCallCount"), "Вызовы · 1/64");
  assert.equal(await page.textContent(".ai-call .ai-copy-bar"), "Аргументы");
  await input.fill("");
  assert.equal(await copy(page.locator(".ai-user > .ai-copy")), "Chart?");
  const toolCall = page.locator("#aiStream .ai-call").last();
  await toolCall.locator("summary").click();
  assert.equal(await copy(toolCall.locator(".ai-copy").first()), "{}");
  assert.equal(await copy(toolCall.locator(".ai-copy").last()), await toolCall.locator("pre").last().textContent());
  await toolCall.locator("summary").click();
  assert.equal(posts.length, 2);
  assert.ok(posts.every((p) => p.messages[0].content.startsWith(analyst)));
  assert.ok(!JSON.stringify(posts).includes("Stored role"));
  assert.ok(!posts[0].tools.some((t) => t.function.name === "get_news"));
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).disabledTools),
    ["get_news"],
  );
  await page.click("#aiTools");
  assert.ok(!(await newsToggle.isChecked()));
  await newsToggle.check();
  assert.equal(await toolCount(), allTools);
  await page.click("#aiTools");
  for (const name of ["get_candles", "get_visible_candles"]) {
    const tool = posts[0].tools.find((t) => t.function.name === name);
    assert.equal(tool.function.parameters.properties.limit.maximum, 4200);
  }
  assert.ok(posts.every((p) => p.max_tokens === 65536 && p.stream === true));
  assert.ok(posts.every((p) => p.reasoning_effort === "xhigh" && !("temperature" in p)));
  assert.equal(posts[1].messages.at(-1).role, "tool");
  assert.ok(posts[1].messages.at(-1).content.includes(await page.evaluate(() => app.active.cfg.symbol)));
  assert.ok(!JSON.stringify(posts).includes("test-token"));
  assert.ok(!(await page.evaluate(() => localStorage.getItem("qt-ai-local-v1").includes("test-token"))));
  await page.click('[data-tab="watchlist"]');
  await page.click('[data-tab="ai"]');
  await page.getByText("OK <img src=bad>").waitFor();
  await page.click("#aiSetup");
  await expand("prompts");
  assert.equal(await editor.inputValue(), analyst);
  await page.click("#aiResetPrompts");
  assert.equal(await editor.inputValue(), original);
  await roles.selectOption("agent");
  assert.equal(await editor.inputValue(), original);
  await expand("compact");
  await page.fill('[name="keepMessages"]', "2");
  await page.click("#aiSave");
  assert.deepEqual(await savedPrompts(), {});
  const ask = async (text) => {
    await page.fill("#aiPrompt", text);
    await page.click("#aiSend");
    await page.waitForFunction(() => !document.querySelector("#aiPrompt").disabled);
  };
  const prompt = page.locator("#aiPrompt");
  const menu = page.locator("#aiCommands");
  const options = menu.locator("code");
  assert.equal(await page.locator("#aiCompact").count(), 0);
  await prompt.fill("/");
  assert.deepEqual(await options.allTextContents(), [
    "/compress",
    "/reasoning",
    "/search",
    "/fetch",
    "/tables",
    "/js",
    "/python",
  ]);
  await prompt.press("Escape");
  assert.ok(await menu.isHidden());
  assert.equal(await prompt.inputValue(), "");
  await prompt.press("/");
  await menu.locator('[data-command="/reasoning"]').click();
  assert.equal(await prompt.inputValue(), "/reasoning ");
  assert.ok(await menu.isVisible());
  await menu.locator('[data-command="/reasoning low"]').hover();
  assert.equal(await menu.locator('[aria-selected="true"] code').textContent(), "low");
  await prompt.press("Enter");
  assert.ok(await page.isVisible(".ai-context #aiActiveModel + #aiLevelLabel #aiLevel"));
  assert.equal(await page.inputValue("#aiLevel"), "low");
  await prompt.fill("/rea");
  await prompt.press("Enter");
  await prompt.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, repeat: true });
  assert.ok(await menu.isVisible());
  await prompt.press("Escape");
  await prompt.press("/");
  await menu.locator('[data-command="/reasoning"]').click();
  await menu.locator('[data-command="/reasoning xhigh"]').click();
  assert.equal(await page.inputValue("#aiLevel"), "xhigh");
  assert.equal(await prompt.inputValue(), "");
  await prompt.fill("Draft");
  await prompt.press("Enter");
  assert.equal(await prompt.inputValue(), "Draft\n");
  await prompt.fill("/co");
  await prompt.press("Tab");
  assert.equal(await prompt.inputValue(), "/compress");
  await prompt.press("Control+Enter");
  assert.match(await page.textContent("#aiState"), /нечего сжимать|No older messages/);
  await prompt.fill("/");
  await prompt.press("ArrowDown");
  await prompt.press("Control+Enter");
  assert.deepEqual(await options.allTextContents(), ["server", "low", "medium", "high", "xhigh", "max"]);
  assert.equal(await menu.locator('[aria-selected="true"] code').textContent(), "xhigh");
  await prompt.press("ArrowUp");
  await prompt.press("Control+Enter");
  assert.equal(await page.inputValue('[name="reasoning"]'), "high");
  assert.equal(await prompt.inputValue(), "");
  await ask("/reasoning");
  await menu.getByText("server", { exact: true }).click();
  assert.equal(await page.inputValue('[name="reasoning"]'), "server");
  assert.equal(await page.inputValue("#aiLevel"), "server");
  await prompt.fill("Draft");
  await page.selectOption("#aiLevel", "high");
  assert.equal(await prompt.inputValue(), "Draft");
  assert.equal(await page.inputValue('[name="reasoning"]'), "high");
  await ask("/reasoning max");
  assert.equal(await page.inputValue("#aiLevel"), "max");
  await ask("/reasoning unknown");
  await ask("/compress extra");
  await ask("/unknown");
  assert.equal(await page.inputValue('[name="reasoning"]'), "max");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")));
  assert.equal(saved.reasoning, "max");
  assert.equal(saved.connection, "proxy");
  assert.equal(saved.candleLimit, 4200);
  assert.ok(!("key" in saved));
  assert.equal(saved.profiles.openrouter.model, "provider/manual-v2");
  assert.doesNotMatch(JSON.stringify(saved), /router-only-key|claude-only-key/);
  assert.equal(posts.length, 2);
  assert.equal(await page.locator(".ai-user").count(), 1);
  await ask("Trigger compact");
  assert.equal(await page.locator(".ai-summary").count(), 1);
  await page.click(".ai-summary summary");
  assert.equal(await copy(page.locator(".ai-summary .ai-copy")), "EMA 37");
  assert.equal(posts.at(-1).max_tokens, 8192);
  assert.equal(posts.at(-1).reasoning_effort, "max");
  assert.match(posts.at(-1).messages.at(-1).content, /Chart\?/);
  assert.doesNotMatch(posts.at(-1).messages.at(-1).content, /Trigger compact/);
  await ask("Continue");
  assert.equal(posts.at(-1).reasoning_effort, "max");
  assert.ok(posts.at(-1).messages.some((m) => m.content.includes("EMA 37")));
  assert.ok(posts.at(-1).messages.some((m) => m.content === "Trigger compact"));
  await prompt.fill("/");
  await menu.getByText("/compress").click();
  await page.waitForFunction(() => document.querySelectorAll(".ai-summary").length === 2);
  assert.equal(posts.length, 6);
  assert.ok(!JSON.stringify(posts).includes("/compress"));
  assert.ok(!JSON.stringify(posts).includes("/reasoning"));
  const chat = await downloadChat();
  assert.match(chat, /## Вы\n\nChart\?[\s\S]*get_active_chart[\s\S]*## Напарник\n\nOK <img src=bad>/);
  assert.match(chat, /Trigger compact[\s\S]*EMA 37[\s\S]*Continue/);
  assert.ok(!chat.includes(analyst));
  assert.doesNotMatch(chat, /Stored role|router-only-key|test-token/);
  await page.click("#aiNew");
  assert.ok(await page.isDisabled("#aiSaveChat"));
  assert.equal(await page.locator(".ai-summary").count(), 0);
  assert.equal(await page.locator("#aiMeter").evaluate((el) => el.value), 0);
  await ask("New session");
  assert.ok(posts.at(-1).tools.some((t) => t.function.name === "get_news"));
  assert.equal(posts.at(-1).messages.length, 2);
  const before = posts.length;
  await prompt.fill("Черновик второго чата");
  await page.click("#aiSessions");
  const firstChat = page.locator(".ai-session").filter({ hasText: "Chart?" });
  const secondChat = page.locator(".ai-session").filter({ hasText: "Второй диалог" });
  const current = page.locator(".ai-session").filter({ hasText: "New session" });
  assert.equal(await current.locator(".ai-session-chart").textContent(), await page.textContent("#aiChart"));
  await current.locator(".ai-session-rename").click();
  const nameInput = page.locator(".ai-session-edit input");
  assert.equal(await nameInput.inputValue(), "New session");
  await nameInput.fill("   ");
  assert.ok(await page.isDisabled('.ai-session-edit [aria-label="Сохранить название"]'));
  await nameInput.press("Escape");
  assert.ok(await current.isVisible());
  await current.locator(".ai-session-rename").click();
  await nameInput.fill("  Второй диалог  ");
  await nameInput.press("Enter");
  assert.equal(await secondChat.locator("strong").textContent(), "Второй диалог");
  assert.ok(await secondChat.locator('[aria-current="true"]').isVisible());
  await firstChat.locator('[aria-pressed="false"]').click();
  await firstChat.locator('[aria-pressed="true"]').waitFor();
  await firstChat.locator(".ai-session-open").click();
  assert.equal(await page.locator(".ai-summary").count(), 2);
  assert.equal(await prompt.inputValue(), "");
  const resumed = await downloadChat();
  assert.equal(resumed.slice(resumed.indexOf("## ")), chat.slice(chat.indexOf("## ")));
  await page.click("#aiSessions");
  await secondChat.locator(".ai-session-open").click();
  assert.equal(await prompt.inputValue(), "Черновик второго чата");
  assert.equal(await page.locator(".ai-summary").count(), 0);
  assert.equal(posts.length, before);
  await page.click("#aiSessions");
  await firstChat.locator("button").last().click();
  await page.click(".ai-confirm .primary");
  await firstChat.waitFor({ state: "detached" });
  await page.click("#aiSessionsClose");
  await prompt.fill("/");
  await menu.getByText("/search").click();
  assert.equal(await prompt.inputValue(), "/search ");
  await prompt.fill("/search Сбер & MOEX");
  await prompt.press("Control+Enter");
  const card = page.locator(".ai-search").last();
  const openWebResult = async () => {
    await card.locator("summary").filter({ hasText: /^✓/ }).waitFor();
    assert.equal(await card.evaluate((el) => el.open), false);
    await card.locator("summary").click();
  };
  await openWebResult();
  await card.locator("div a").first().waitFor();
  assert.deepEqual(searches, ["Сбер & MOEX"]);
  assert.equal(await card.locator("div a").count(), 2);
  assert.equal(await card.locator("img").count(), 0);
  assert.equal(await card.locator("a").first().getAttribute("href"), "https://www.moex.com/");
  assert.match(await card.textContent(), /MOEX & ISS/);
  assert.match(await copy(card.locator(".ai-copy").first()), /MOEX & ISS\nhttps:\/\/www.moex.com\/\n/);
  await prompt.fill("draft");
  await card.locator(".ai-read").first().click();
  await openWebResult();
  await card.locator("pre").waitFor();
  assert.equal(await copy(card.locator(".ai-copy")), await card.locator("pre").textContent());
  assert.equal(await prompt.inputValue(), "draft");
  assert.equal(pages.at(-1), "https://www.moex.com/");
  assert.equal(await card.locator("img,script").count(), 0);
  await card.locator(".ai-next").click();
  await openWebResult();
  await page.locator(".ai-search pre").filter({ hasText: "End of page" }).waitFor();
  await prompt.fill("/");
  await menu.getByText("/fetch").click();
  assert.equal(await prompt.inputValue(), "/fetch ");
  await ask("/fetch https://example.com/AbC?q=MOEX#section");
  assert.equal(pages.at(-1), "https://example.com/AbC?q=MOEX");
  assert.match(await card.textContent(), /Page & text/);
  await openWebResult();
  await card.locator(".ai-tables").click();
  await openWebResult();
  await card.locator(".ai-grid-scroll").waitFor();
  assert.equal(await card.locator("td").first().textContent(), "2025");
  assert.equal(await copy(card.locator(".ai-copy")), "Year\tMOEX / Low\tMOEX / High\n2025\t11,7\t23\n2026\t13\t31");
  await card.locator("select").selectOption("2");
  await openWebResult();
  await card.locator("td").filter({ hasText: "42%" }).waitFor();
  await ask("/tables https://example.com/AbC?q=MOEX");
  assert.equal(pages.length, 3);
  await openWebResult();
  await card.locator(".ai-refresh").click();
  await openWebResult();
  await card.locator("table").waitFor();
  await ask("/fetch https://localhost/");
  assert.match(await card.textContent(), /HTTPS/);
  assert.equal(pages.length, 4);
  await page.unroute("**/__fetch?*");
  await ask("/search blocked");
  assert.equal(await card.evaluate((el) => el.open), false);
  assert.match(await card.locator("summary").textContent(), /^×/);
  assert.match(await card.textContent(), /limited|ограничил/);
  assert.equal(await prompt.inputValue(), "/search blocked");
  assert.equal(posts.length, before);
  const lookup = ask("Look up MOEX");
  await page.locator(".ai-confirm pre").filter({ hasText: "MOEX ISS" }).waitFor();
  assert.equal(searches.length, 2);
  await page.click(".ai-confirm .primary");
  await lookup;
  assert.equal(searches.at(-1), "MOEX ISS");
  assert.equal(await card.evaluate((el) => el.open), false);
  const found = posts.at(-1).messages.at(-1);
  assert.equal(found.role, "tool");
  assert.match(found.content, /Биржа Сбер/);
  assert.doesNotMatch(found.content, /Example|Unsafe|Duplicate|<img|Decline me/);
  await page.click("#aiSetup");
  await expand("web");
  await page.fill('[name="webLimit"]', "2");
  await page.selectOption('[name="safeSearch"]', "strict");
  await page.selectOption('[name="region"]', "ru-ru");
  await page.selectOption('[name="language"]', "ru");
  await page.selectOption('[name="timeRange"]', "week");
  await page.click("#aiSave");
  await ask("/search paging");
  await openWebResult();
  assert.equal(searchParams.at(-1).get("df"), "w");
  assert.equal(searchParams.at(-1).get("kp"), "1");
  assert.equal(searchParams.at(-1).get("kl"), "ru-ru");
  assert.equal(searchParams.at(-1).get("lang"), "ru");
  await card.locator(".ai-next").click();
  await openWebResult();
  await card.locator("a").filter({ hasText: "More MOEX" }).waitFor();
  assert.equal(searchParams.at(-1).get("s"), "10");
  assert.equal(await card.locator("div a").count(), 1);
  assert.equal(await card.locator(".ai-next").count(), 0);
  await page.click("#aiSetup");
  await expand("web");
  await page.fill('[name="webDomains"]', "moex.com");
  await page.click("#aiSave");
  await ask("/search filter");
  assert.equal(searchParams.at(-1).get("domains"), "moex.com");
  assert.equal(await card.locator("div a").count(), 1);
  const count = searches.length;
  await ask("/search filter");
  assert.equal(searches.length, count);
  await openWebResult();
  await card.locator(".ai-refresh").click();
  await openWebResult();
  await card.locator(".ai-stamp").waitFor();
  assert.equal(searches.length, count + 1);
  await page.unroute("**/__search?*");
  await page.click("#aiNew");
  const callsBeforeJS = posts.length;
  const output = page.locator(".ai-js-output").last();
  await ask(
    '/js --bars=3 console.log(bars.length); self.transient=1; return await Promise.resolve([typeof document,typeof localStorage,origin,"<img>"]);',
  );
  assert.equal(await output.textContent(), '3\n=> ["undefined","undefined","null","<img>"]');
  assert.equal(await page.locator(".ai-sandbox img").count(), 0);
  const jsCard = page.locator(".ai-sandbox").last();
  assert.equal(await jsCard.evaluate((el) => el.open), false);
  await jsCard.locator("summary").click();
  assert.ok(await output.isVisible());
  assert.equal(await copy(jsCard.locator(".ai-copy").first()), await jsCard.locator(".ai-js-code").textContent());
  assert.equal(await copy(jsCard.locator(".ai-copy").last()), await output.textContent());
  await ask("/js return [typeof transient,bars.length]");
  assert.equal(await output.textContent(), '=> ["undefined",0]');
  await ask('/js throw Error("example")');
  assert.match(await output.textContent(), /example/);
  await checkActivity(false);
  assert.equal(await prompt.inputValue(), '/js throw Error("example")');
  const target = "https://example.invalid/sandbox";
  let reachedNetwork = false;
  await page.route(target, (route) => {
    reachedNetwork = true;
    return route.fulfill({ body: "unexpected" });
  });
  await ask('/js try {await fetch("' + target + '");return "network"}catch{return "blocked"}');
  assert.equal(await output.textContent(), "=> blocked");
  assert.equal(reachedNetwork, false);
  await page.unroute(target);
  const [large, timeout] = await page.evaluate(async () => {
    const { runJavascript } = await import("./js/ai/sandbox.js");
    return [
      await runJavascript({ code: 'return "x".repeat(9000)' }, app.active),
      await runJavascript({ code: "while(true){}", timeout_ms: 250 }, app.active),
    ];
  });
  assert.equal(large.content.length, 8192);
  assert.match(large.content, /output truncated/);
  assert.equal(timeout.isError, true);
  assert.match(timeout.content, /timed out/);
  await prompt.fill("/js await new Promise(()=>{})");
  await prompt.press("Control+Enter");
  await page.locator('iframe[src$="sandbox-frame.html"]').waitFor({ state: "attached" });
  await checkActivity(true);
  assert.match(await page.textContent("#aiState"), /JavaScript/);
  await page.click("#aiSend");
  await page.waitForFunction(() => !document.querySelector("#aiPrompt").disabled);
  await checkActivity(false);
  assert.equal(await prompt.inputValue(), "/js await new Promise(()=>{})");
  assert.equal(await page.locator('iframe[src$="sandbox-frame.html"]').count(), 0);
  assert.equal(posts.length, callsBeforeJS);
  const compute = ask("Compute JS");
  await page.locator(".ai-confirm pre").filter({ hasText: "return 6 * 7" }).waitFor();
  await checkActivity(true);
  assert.match(await page.textContent("#aiState"), /run_javascript/);
  await page.click(".ai-confirm .primary");
  await compute;
  assert.equal(await jsCard.evaluate((el) => el.open), false);
  const answer = posts.at(-1).messages.at(-1);
  assert.equal(answer.role, "tool");
  assert.match(answer.content, /=> 42/);
  const allowJS = async () => {
    const request = ask("Compute JS");
    await page.click(".ai-confirm .ai-allow-session");
    await request;
    await page.locator('#aiJsAccess [data-origin="AI"]').waitFor();
  };
  await allowJS();
  await ask("Compute JS");
  assert.match(posts.at(-1).messages.at(-1).content, /=> 42/);
  await page.click('#aiJsAccess [data-origin="AI"]');
  await allowJS();
  await page.selectOption("#aiMode", "agent");
  const grantTf = async () => {
    const change = ask("Switch TF " + otherTf);
    await page.locator(".ai-confirm h3").filter({ hasText: otherTf }).waitFor();
    await page.click(".ai-confirm .ai-allow-session");
    await change;
    assert.equal(await page.evaluate(() => app.active.cfg.tf), otherTf);
    await page.locator('#aiTfAccess [data-origin="AI"]').waitFor();
    await ask("Switch TF " + initialTf);
    assert.equal(await page.evaluate(() => app.active.cfg.tf), initialTf);
  };
  await grantTf();
  await page.click("#aiSessions");
  const lastChart = await page.locator('.ai-session-open[aria-current="true"] .ai-session-chart').textContent();
  assert.ok(lastChart.endsWith(" · " + otherTf));
  await page.click("#aiSessionsClose");
  await page.click('#aiTfAccess [data-origin="AI"]');
  assert.equal(await page.locator("#aiTfAccess button").count(), 0);
  assert.ok(await page.locator('#aiJsAccess [data-origin="AI"]').isVisible());
  await grantTf();
  await page.selectOption("#aiMode", "analyst");
  await page.click("#aiNew");
  assert.equal(await page.locator("#aiTfAccess button").count(), 0);
  assert.equal(await page.locator("#aiJsAccess button").count(), 0);
  await allowJS();
  const net = page.locator('[name="jsNetwork"]');
  const trusted = page.locator('[name="jsDomains"]');
  const reads = [];
  await page.route("**/__fetch?*", (route) => {
    const req = route.request();
    assert.equal(req.method(), "GET");
    assert.equal(req.headers()["x-qt"], "1");
    assert.ok(!req.headers().authorization && !req.headers().cookie);
    reads.push(new URL(req.url()).searchParams.get("url"));
    return route.fulfill({
      headers: { "x-qt-content-type": "application/json" },
      body: '{"example":123}',
    });
  });
  const getJS = '/js return (await fetch("https://example.com/data")).json()';
  await ask(getJS);
  assert.match(await output.textContent(), /network disabled/);
  await page.click("#aiSetup");
  await expand("sandbox");
  assert.equal(await net.inputValue(), "false");
  assert.ok(await trusted.isDisabled());
  await net.selectOption("true");
  await page.locator(".ai-confirm .ai-risk").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await net.inputValue(), "false");
  await net.selectOption("true");
  await page.click(".ai-confirm .primary");
  assert.ok(await trusted.isEnabled());
  assert.equal(await page.locator('[data-group="sandbox"] summary .ai-risk').count(), 1);
  await expand("web");
  await page.fill('[name="webInterval"]', "0");
  await page.click("#aiSave");
  await page.locator("#aiNetBadge").waitFor();
  assert.equal(await page.locator("#aiJsAccess button").count(), 0);
  await allowJS();
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).jsNetwork),
    true,
  );
  const replayNetwork = await page.evaluate(async () => {
    const { runJavascript } = await import("./js/ai/sandbox.js");
    return runJavascript({ code: 'await fetch("https://example.com/")' }, { replay: {} }, undefined, {
      active: () => true,
    });
  });
  assert.match(replayNetwork.content, /network disabled/);
  const denyRead = ask(getJS);
  await page.locator(".ai-confirm pre").filter({ hasText: "https://example.com/data" }).waitFor();
  assert.equal(await page.locator(".ai-confirm .ai-allow-session").count(), 0);
  await page.click(".ai-confirm .btn:not(.primary)");
  await denyRead;
  assert.match(await output.textContent(), /denied/);
  assert.equal(reads.length, 0);
  const allowRead = ask(getJS);
  await page.click(".ai-confirm .primary");
  await allowRead;
  assert.equal(await output.textContent(), '=> {"example":123}');
  assert.deepEqual(reads, ["https://example.com/data"]);
  await page.click("#aiSetup");
  await expand("sandbox");
  await trusted.fill("http://localhost");
  assert.ok(!(await trusted.evaluate((input) => input.checkValidity())));
  await trusted.fill("EXAMPLE.COM");
  await page.click("#aiSave");
  const autoFetch = ask("Fetch JS");
  await page.locator(".ai-confirm .ai-risk").filter({ hasText: "example.com" }).waitFor();
  await page.click(".ai-confirm .primary");
  await autoFetch;
  assert.match(posts.at(-1).messages.at(-1).content, /example.*123/);
  assert.equal(reads.length, 2);
  const subdomain = ask(getJS.replace("example.com", "sub.example.com"));
  await page.click(".ai-confirm .btn:not(.primary)");
  await subdomain;
  await ask('/js await fetch("http://example.com/")');
  assert.match(await output.textContent(), /public HTTPS/);
  await ask('/js await fetch("https://127.0.0.1/")');
  assert.match(await output.textContent(), /public HTTPS/);
  await ask('/js await fetch("https://example.com/",{method:"POST"})');
  assert.match(await output.textContent(), /GET only/);
  assert.equal(reads.length, 2);
  await ask('/js for(let i=0;i<4;i++)await fetch("https://example.com/data")');
  assert.match(await output.textContent(), /Limit of 3/);
  assert.equal(reads.length, 5);
  await page.click("#aiSetup");
  await expand("sandbox");
  await net.selectOption("false");
  await page.click("#aiSave");
  await ask(getJS);
  assert.match(await output.textContent(), /network disabled/);
  assert.equal(reads.length, 5);
  await page.unroute("**/__fetch?*");
  await page.click("#aiNew");
  const captureTool = page.locator("#aiCatalog summary").filter({ hasText: "capture_chart" });
  assert.equal(await captureTool.count(), 1);
  await page.click("#aiSetup");
  await expand("model");
  await imageSupport.selectOption("false");
  await page.click("#aiSave");
  assert.equal(await captureTool.count(), 0);
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).supportsImages),
    false,
  );
  await ask("Text only");
  assert.ok(!posts.at(-1).tools.some((t) => t.function.name === "capture_chart"));
  assert.ok(posts.at(-1).tools.some((t) => t.function.name === "get_candles"));
  await page.click("#aiSetup");
  await expand("model");
  await imageSupport.selectOption("true");
  await page.click("#aiSave");
  assert.equal(await captureTool.count(), 1);
  await page.click("#aiNew");
  const markdown = "## Markdown\n\n- **MOEX**\n- `1h`\n\n<img src=bad>";
  await prompt.fill(markdown);
  assert.equal(await page.locator("#aiCompose .ai-md, #aiStream .ai-user").count(), 0);
  assert.equal(await prompt.inputValue(), markdown);
  await prompt.press("Control+Enter");
  const answerMd = page.locator("#aiStream .ai-md:not(.ai-user)").last();
  await answerMd.locator("h3").waitFor();
  assert.equal(posts.at(-1).messages.at(-1).content.split("\n\nUser request:\n").at(-1), markdown);
  assert.equal(await page.locator(".ai-user h2").textContent(), "Markdown");
  assert.equal(await page.locator(".ai-user li strong").textContent(), "MOEX");
  assert.equal(await page.locator(".ai-user li code").textContent(), "1h");
  assert.equal(await page.locator(".ai-user img").count(), 0);
  assert.equal(await answerMd.locator("strong").textContent(), "bold");
  assert.equal(await answerMd.locator("em").textContent(), "italic");
  assert.equal(await answerMd.locator("blockquote p").textContent(), "Quote");
  assert.equal(await answerMd.locator("table td").first().textContent(), "SBER");
  assert.match(await answerMd.locator("pre code.language-js").textContent(), /<img src=bad>/);
  assert.equal(await answerMd.locator("img,script,iframe").count(), 0);
  assert.equal(await answerMd.locator("a").count(), 1);
  assert.equal(await answerMd.locator("a").getAttribute("rel"), "noopener noreferrer");
  assert.equal(await answerMd.locator("a").getAttribute("href"), "https://www.moex.com/");
  assert.equal(await copy(page.locator(".ai-user > .ai-copy")), markdown);
  const replyText = await copy(answerMd.locator(":scope > .ai-copy"));
  await prompt.fill("unsent draft");
  const exported = await downloadChat();
  assert.ok(exported.includes(markdown) && exported.includes(replyText));
  assert.doesNotMatch(exported, /Trigger compact|unsent draft/);
  await prompt.fill("");
  assert.ok(replyText.startsWith("### Answer\n") && replyText.includes("**bold**") && !replyText.includes("Copy"));
  const blocks = answerMd.locator(".ai-copy-bar .ai-copy");
  assert.equal(await copy(blocks.first()), "Symbol\tPrice\nSBER\t250");
  assert.equal(await copy(blocks.last()), await answerMd.locator("pre code").textContent());
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Denied"); };
  });
  await blocks.last().click();
  assert.equal(await blocks.last().getAttribute("data-state"), "error");
  assert.match(await blocks.last().locator("svg use").getAttribute("href"), /#x$/);
  await page.waitForFunction(() => document.querySelector(".ai-user > .ai-copy")?.dataset.state === "");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    document.execCommand = (command) => {
      window.copied = document.activeElement.value;
      return command === "copy";
    };
  });
  await prompt.fill("Unsent draft");
  assert.equal(await copy(page.locator(".ai-user > .ai-copy")), markdown);
  assert.equal(await prompt.inputValue(), "Unsent draft");
  assert.equal(await page.locator(".ai-copy-source").count(), 0);
  await page.evaluate(() => {
    delete document.execCommand;
    delete navigator.clipboard;
    delete window.copied;
  });
  await page.click("#aiNew");
  await page.click("#aiSetup");
  await expand("guard");
  await page.fill('[name="fragmentSize"]', "20");
  await page.fill('[name="textCopies"]', "2");
  await page.click("#aiSave");
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")).fragmentSize),
    20,
  );
  // A controlled stream lets us assert that partial text is visible before EOF.
  await page.evaluate(() => {
    const original = window.fetch;
    const state = (window.qtTestStream = { original, count: 0, cancelled: 0 });
    window.fetch = (url, init) => {
      if (!String(url).includes("__llm/")) return original(url, init);
      const n = ++state.count;
      if (n === 2) {
        state.warned = JSON.parse(init.body).messages[0].content.includes("Change approach");
        return Promise.resolve(
          Response.json({ choices: [{ message: { content: "Recovered answer" } }] }),
        );
      }
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(c) {
              const send = (delta) =>
                c.enqueue(
                  new TextEncoder().encode("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\n"),
                );
              init.signal.addEventListener("abort", () => c.error(init.signal.reason));
              state.repeat = () => send({ content: "Repeated fragment under test. ".repeat(2) });
              send({ reasoning_content: "hidden reasoning" });
              send({ content: "Visible **par" });
              send({ content: "tial** <img>" });
            },
            cancel() {
              state.cancelled++;
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      );
    };
  });
  const partial = page.locator(".ai-streaming");
  const live = ask("Streaming test");
  await partial.filter({ hasText: "Visible partial" }).waitFor();
  assert.ok(await page.isDisabled("#aiSessions"));
  await checkActivity(true);
  const animations = () => activity.evaluate((el) => el.getAnimations({ subtree: true }).length);
  assert.equal(await animations(), 0);
  assert.match(await activity.textContent(), /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] \d+ [sс]$/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => /^\d+ [sс]$/.test(document.querySelector("#aiActivity").textContent));
  await checkActivity(true);
  assert.equal(await animations(), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const thought = page.locator("#aiStream .ai-thinking").last();
  assert.ok(await thought.isVisible());
  assert.equal(await thought.evaluate(node => node.open), false);
  await thought.locator("summary").click();
  await thought.locator("div").filter({ hasText: "hidden reasoning" }).waitFor();
  assert.equal(await partial.textContent(), "Visible partial <img>");
  assert.equal(await partial.locator("strong").textContent(), "partial");
  assert.equal(await partial.locator("img").count(), 0);
  await page.evaluate(() => qtTestStream.repeat());
  await live;
  await checkActivity(false);
  assert.equal(await page.locator(".ai-notice").count(), 1);
  assert.equal(await page.evaluate(() => qtTestStream.warned && qtTestStream.cancelled === 1), true);
  assert.equal(await partial.count(), 0);
  assert.match(await page.innerText("#aiStream"), /Recovered answer/);
  const stopped = ask("Stop stream");
  await partial.waitFor();
  await page.click("#aiSend");
  await stopped;
  await checkActivity(false);
  assert.equal(await partial.count(), 0);
  assert.equal(await page.evaluate(() => qtTestStream.count), 3);
  assert.equal(await prompt.inputValue(), "Stop stream");
  await page.evaluate(() => {
    window.fetch = qtTestStream.original;
    delete window.qtTestStream;
  });
  // Exercise an actual chat turn with a saved OAuth provider, without credentials.
  await page.route("**/__chatgpt/status", route => route.fulfill({ json: { connected: true, email: "test@example.org" } }));
  await page.route("**/__llm/chatgpt/models", route => route.fulfill({ json: { models: [
    { slug: "oauth-fixture", context_window: 500000, max_context_window: 872000,
      default_reasoning_level: "low", supported_reasoning_levels: [{ effort: "low" }, { effort: "ultra" }, { effort: "persistent" }],
      input_modalities: ["text", "image"], base_instructions: "fixture-private-instructions" },
    { slug: "text-fixture", context_window: 272000, default_reasoning_level: "medium",
      supported_reasoning_levels: [{ effort: "medium" }], input_modalities: ["text"] },
  ] } }));
  const oauthRequests = [];
  await page.route("**/__llm/chatgpt/responses", route => {
    oauthRequests.push(route.request());
    const response = { status: "completed", output: [
      { type: "message", content: [{ type: "output_text", text: "OAuth test reply [Guide](#howto-en-1)" }] },
    ] };
    // The local proxy may relay SSE under a JSON content type.
    return route.fulfill({ contentType: "application/json",
      body: 'event: response.created\ndata: {"type":"response.created"}\n\n' +
        "event: response.completed\ndata: " + JSON.stringify({ type: "response.completed", response }) + "\n\n" });
  });
  await page.click("#aiSetup");
  await expand("model");
  await provider.selectOption("chatgpt");
  await page.click("#aiTest");
  await page.waitForFunction(() => document.getElementById("ai-model").value === "oauth-fixture");
  assert.equal(await page.inputValue("#ai-supportsImages"), "auto");
  assert.match(await page.textContent("#ai-reasoning option:checked"), /Auto \(low\)/);
  const effortValues = () => page.locator("#ai-reasoning option").evaluateAll(items => items.map(o => o.value));
  assert.deepEqual(await effortValues(), ["server", "low", "ultra", "persistent"]);
  await modelList.getByText("text-fixture", { exact: true }).click();
  assert.deepEqual(await effortValues(), ["server", "medium"]);
  assert.equal(await page.isDisabled('#ai-supportsImages option[value=true]'), true);
  assert.equal(await page.isDisabled('#aiChatContext option[value=maximum]'), true);
  await page.click("#aiModelToggle");
  await modelList.getByText("oauth-fixture", { exact: true }).click();
  await expand("output");
  const context = page.locator("#aiChatContext");
  assert.equal(await context.inputValue(), "default");
  assert.equal(await page.isHidden("#ai-contextK"), true);
  assert.match((await context.locator("option:checked").textContent()).replace(/\D/g, ""), /^272000$/);
  await context.selectOption("auto");
  assert.match((await context.locator("option:checked").textContent()).replace(/\D/g, ""), /^500000$/);
  await context.selectOption("custom");
  await page.fill("#aiChatTokens", "872001");
  await page.click("#aiSave");
  assert.ok(await page.isVisible("#aiChatTokens:invalid"));
  await context.selectOption("maximum");
  assert.ok(await page.isVisible("#aiChatContextNote"));
  await page.selectOption("#ai-reasoning", "ultra");
  await page.click("#aiSetup");
  await page.click("#aiReviewProvider");
  await page.click("#aiSave");
  assert.ok(await page.isHidden("#aiPendingProvider"));
  assert.match(await page.innerText("#aiIntro"), /ChatGPT .*oauth-fixture/);
  assert.equal(await page.textContent("#aiActiveModel"), "oauth-fixture");
  assert.equal(await page.getAttribute("#aiActiveModel", "title"), "oauth-fixture");
  assert.match((await page.innerText("#aiUsage")).replace(/\D/g, ""), /872000/);
  const savedOAuth = await page.evaluate(() => JSON.parse(localStorage.getItem("qt-ai-local-v1")));
  assert.equal(savedOAuth.chatgpt.mode, "maximum");
  assert.ok(!("contextK" in savedOAuth));
  assert.equal(savedOAuth.supportsImages, true);
  assert.ok(!JSON.stringify(savedOAuth).includes("fixture-private-instructions"));
  await ask("/reasoning persistent");
  const beforeOAuth = modelRequests.length;
  await ask("OAuth route check");
  assert.equal(modelRequests.length, beforeOAuth);
  assert.equal(oauthRequests.length, 1);
  assert.equal(oauthRequests[0].headers().authorization, undefined);
  const payload = oauthRequests[0].postDataJSON();
  assert.equal(payload.model, "oauth-fixture");
  assert.equal(payload.reasoning.effort, "persistent");
  assert.ok(Array.isArray(payload.input) && payload.stream && !payload.store);
  assert.match(await page.innerText("#aiStream"), /OAuth test reply/);
  await page.click('#aiStream a[href="#howto-en-1"]');
  await page.waitForSelector('.guide article[lang="en"] #guide-quick-start');
  await page.waitForFunction(() => document.querySelector(".guide article").scrollTop > 0);
  await page.keyboard.press("Escape");
  await page.locator(".guide").waitFor({ state: "hidden" });
  // The drawing example must expose write tools without posting or granting approval.
  await page.click("#aiNew");
  await page.selectOption("#aiMode", "analyst");
  const actions = await openExamples("actions");
  await actions.first().click();
  assert.equal(await page.inputValue("#aiMode"), "agent");
  assert.match(await input.inputValue(), /draw_horizontal_line/);
  assert.equal(oauthRequests.length, 1);
  const previous = await page.evaluate(() => app.active.drawings.items);
  const price = await page.evaluate(() => app.active.shown.at(-1).close);
  const drawCalls = [];
  await page.route("**/__llm/chatgpt/responses", route => {
    drawCalls.push(route.request().postDataJSON());
    const output = drawCalls.length === 1
      ? [price - 1, price + 1].map((price, i) => ({
          type: "function_call", namespace: "quant_terminal", name: "draw_horizontal_line",
          arguments: JSON.stringify({ price, kind: i ? "resistance" : "support", width: 2,
            label: i ? "R1" : "S1", opacity: 90, style: i ? "dashed" : "solid" }), call_id: "line" + i, status: "completed",
        }))
      : [{ type: "message", content: [{ type: "output_text", text: "Levels added" }] }];
    return route.fulfill({ json: { status: "completed", output } });
  });
  await page.click("#aiSend");
  await page.locator(".ai-confirm pre").filter({ hasText: String(price - 1) }).waitFor();
  assert.equal(await page.evaluate(() => app.active.drawings.items.length), previous.length);
  await page.click(".ai-confirm .ai-allow-session");
  await page.locator("#aiStream").getByText("Levels added").waitFor();
  assert.equal(await page.locator(".ai-confirm").count(), 0);
  await page.click('#aiDrawAccess button[data-origin="AI"]');
  assert.equal(await page.locator("#aiDrawAccess button").count(), 0);
  assert.equal(drawCalls.length, 2);
  for (const name of ["draw_horizontal_line", "draw_trendline", "draw_zone"])
    assert.ok(drawCalls[0].tools[0].tools.some(t => t.name === name));
  const drawings = await page.evaluate(() => app.active.drawings.items);
  assert.deepEqual(drawings.slice(0, -2), previous);
  assert.deepEqual(drawings.slice(-2).map(d => [d.type, d.points[0].price]),
    [["hline", price - 1], ["hline", price + 1]]);
  assert.deepEqual(await page.evaluate(() => app.getDrawings(app.active.cfg.symbol).slice(-2).map(d => d.id)),
    drawings.slice(-2).map(d => d.id));
  const styles = await page.evaluate(() => {
    const saved = app.getDrawings(app.active.cfg.symbol).slice(-2);
    const layer = app.active.drawings;
    const ctx = document.createElement("canvas").getContext("2d");
    const result = [];
    ctx.fillText = text => {
      if (text === "S1" || text === "R1")
        result.push([text, ctx.strokeStyle, ctx.lineWidth, ctx.globalAlpha, ctx.getLineDash()]);
    };
    for (const item of saved) layer.drawOne(ctx, { width: 300, height: 150 }, item, false);
    return result;
  });
  assert.deepEqual(styles, [["S1", "#22c55e", 2, 0.9, []], ["R1", "#ef4444", 2, 0.9, [8, 6]]]);
  await page.evaluate(items => {
    app.active.drawings.setItems(items);
    app.saveDrawings(app.active.cfg.symbol, items);
  }, previous);
  await page.unroute("**/__chatgpt/status");
  await page.unroute("**/__llm/chatgpt/models");
  await page.unroute("**/__llm/chatgpt/responses");
  await page.click('[data-tab="watchlist"]');
  await page.unroute(pattern);
  await page.evaluate(() => {
    delete document.modelContext;
    delete window.testCalls;
    localStorage.removeItem("qt-ai-local-v1");
  });
  console.log(
    "Passed: local model, WebMCP opt-in, revocation and approval, tool loop, safe chat rendering",
  );
}
