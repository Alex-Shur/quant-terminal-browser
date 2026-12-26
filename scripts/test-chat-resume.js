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
  } finally { await page.context().close(); }
}
