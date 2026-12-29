import assert from "node:assert/strict";

// Inspect the actual outgoing messages after a full reload and drawer selection.
export async function checkChatResume(browser, url) {
  const page = await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(8000);
  const requests = [];
  const task = "Analyze the previous trading session";
  const answer = "Reference level SBER 287.45";
  const interrupted = "Calculate the range for yesterday";
  await page.route("**/*", route => {
    const request = route.request();
    if (!request.url().startsWith(url)) return route.abort();
    if (!request.url().includes("/__llm/")) return route.continue();
    const {messages} = request.postDataJSON();
    requests.push(messages);
    const last = messages.at(-1);
    if (last.role === "tool") return route.fulfill({
      status:400, json:{error:{message:"Tool limit reached or tools disabled"}},
    });
    const message = last.content.endsWith(interrupted)
      ? {tool_calls:[{id:"first",type:"function",function:{name:"get_active_chart",arguments:"{}"}}]}
      : {content:last.content.endsWith(task) ? answer : "Resumed"};
    return route.fulfill({json:{choices:[{message}]}});
  });
  const ask = async text => {
    await page.fill("#aiPrompt",text);
    await page.click("#aiSend");
    await page.waitForFunction(()=>!document.querySelector("#aiPrompt").disabled);
  };
  const reopen = async title => {
    await page.reload();
    await page.click('[data-tab="ai"]');
    await page.click("#aiSessions");
    await page.locator(".ai-session-open").filter({hasText:title}).click();
    await page.locator("#aiStream .ai-user").filter({hasText:title}).waitFor();
    await ask("продолжи");
    return requests.at(-1);
  };
  try {
    await page.goto(url);
    await page.click('[data-tab="ai"]');
    await ask(task);
    await page.click("#aiNew");
    await ask(interrupted);
    await page.getByText(/Tool limit reached/).waitFor();
    const resumed = await reopen(interrupted);
    assert.ok(resumed.some(m=>m.role==="user" && m.content===interrupted));
    assert.match(resumed.at(-1).content,/get_active_chart/);
    assert.ok(!JSON.stringify(resumed).includes(answer));
    assert.ok(!resumed.some(m=>m.role==="tool" || m.tool_calls));
    const completed = await reopen(task);
    assert.deepEqual(completed.slice(1,3),[{role:"user",content:task},{role:"assistant",content:answer}]);
    assert.ok(!JSON.stringify(completed).includes(interrupted));
    console.log("Passed: completed and interrupted chat context after reload");
    await ask("discard this request");
    await page.fill("#aiPrompt", "draft");
    const user = page.locator("#aiStream .ai-user").nth(1);
    const edit = user.locator(".ai-message-action").first();
    const area = user.locator("textarea");
    await edit.click();
    assert.equal(await area.inputValue(), "продолжи");
    await area.press("Escape");
    await edit.click();
    await area.fill("revised");
    await area.press("Control+Enter");
    await page.waitForSelector(".ai-confirm[open]");
    await page.keyboard.press("Escape");
    assert.equal(await area.inputValue(), "revised");
    assert.equal(await page.locator(".ai-user").count(), 3);
    await user.locator(".ai-message-editor .primary").click();
    await page.click(".ai-confirm .primary");
    const ready = () => page.waitForFunction(() => !document.querySelector("#aiPrompt").disabled);
    await ready();
    assert.equal(await page.inputValue("#aiPrompt"), "draft");
    assert.equal(await page.locator(".ai-user").count(), 2);
    assert.deepEqual(requests.at(-1).slice(1,3), completed.slice(1,3));
    assert.match(requests.at(-1).at(-1).content, /revised$/);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /discard this request|продолжи/);
    const previous = requests.at(-1);
    await user.locator(".ai-message-action").last().click();
    await page.click(".ai-confirm .primary");
    await ready();
    assert.deepEqual(requests.at(-1).slice(1, -1), previous.slice(1, -1));
    assert.match(requests.at(-1).at(-1).content, /revised$/);
    const after = await reopen(task);
    assert.ok(after.some(m => m.content === "revised"));
    assert.doesNotMatch(JSON.stringify(after), /discard this request/);
    await ask(interrupted);
    await page.getByText(/Tool limit reached/).waitFor();
    assert.equal(await page.inputValue("#aiPrompt"), interrupted);
    await page.locator(".ai-user").last().locator(".ai-message-action").last().click();
    await page.click(".ai-confirm .primary");
    await ready();
    assert.equal(await page.locator(".ai-user").filter({hasText:interrupted}).count(), 1);
    assert.equal(await page.getByText(/Tool limit reached/).count(), 1);
    assert.equal(await page.inputValue("#aiPrompt"), "");
    await ask("/js return 1");
    const js = page.locator(".ai-sandbox").last();
    await js.locator(".ai-message-action").first().click();
    await js.locator("textarea").fill("/js return 42");
    await js.locator("textarea").press("Control+Enter");
    await page.click(".ai-confirm .primary");
    await ready();
    assert.equal(await page.locator(".ai-sandbox").count(), 1);
    assert.match(await js.locator(".ai-js-output").first().textContent(), /42/);
    console.log("Passed: edit, resend, cancel, draft, history after reload and direct JS replay");
  } finally { await page.context().close(); }
}
