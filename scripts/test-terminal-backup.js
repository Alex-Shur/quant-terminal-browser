import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function checkTerminalBackup(browser, url) {
  const errors = [];
  async function fresh() {
    const page = await browser.newPage({ locale: "ru-RU", viewport: { width: 1450, height: 900 } });
    page.setDefaultTimeout(7500);
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.goto(url);
    await page.waitForFunction(() => window.app?.panels);
    return page;
  }
  async function getFile(page, selector) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.click(selector)]);
    return JSON.parse(await readFile(await download.path(), "utf8"));
  }
  const source = await fresh();
  await source.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const {syncDirectory,change,saveProposal}=await import("./js/ai/bonds.js");
    const {updateBonds}=await import("./browser/bond-store.js");
    await updateBonds(state=>state.accounts.push("VTB", "Finam"));
    await change("positions","add",{secid:"LQDT",asset:"fund",averageUnitPrice:2.1051,quantity:1000,account:"VTB"},{secid:"LQDT",board:"TQBR",name:"LQDT ETF"});
    await updateBonds(state=>state.filterPresets.push({name:"Liquid",filters:{minTrades:"30",tradeDays:"5"}}));
    await saveProposal({name:"Plan A",positions:[{secid:"TEST",board:"TQCB",quantity:7}]});
    await syncDirectory([["TEST",{issuer:"Issuer",inn:"1234567890",issuerId:123}]]);
    await change("issuers","save",{inn:"1234567890",name:"Manual",rating:"AAA"});
    localStorage.setItem("qt-ai-local-v1", JSON.stringify({
      model: "fixture-model", key: "secret-key", jsNetwork: true, rolePrompts: { chat: "Test role" },
      profiles: { local: { key: "profile-secret", model: "fixture-model" } },
    }));
    const csv = "time,open,high,low,close,volume\n" + Array.from({ length: 60 }, (_, i) =>
      [1704067200 + i * 3600, 10, 12, 8, 11, 100].join(",")).join("\n");
    await api.importBars("backup.csv", csv);
    app.active.tabs.open("CSV:BACKUP");
    const { id } = await api.custom.save("fixture", "export default { name:'Fixture', calc(bars) { return {value: bars.map(b=>b.close)}; } };");
    app.active.addIndicator(id);
    app.state.strategies.fixture = app.panels.readStrategy();
    app.state.paper = { initial: 1000, cash: 925, feePct: 0, positions: {}, orders: [], history: [] };
    const a = api.alerts.add({ symbol: "CSV:BACKUP", tf: "1h", left: "close", op: ">", right: 12,
      webhook: "https://example.org/hook-secret" });
    api.alerts.update(a.id, { active: false });
    app.panels.openIndicatorDraft("Draft", "/* work in progress */");
  });
  await source.waitForFunction(() => app.active.bars.length === 60);
  await source.click('[data-tab="ai"]');
  const ask = async code => {
    await source.fill("#aiPrompt", code);
    await source.click("#aiSend");
    await source.waitForSelector("#aiSessions:enabled");
  };
  await ask("/js return 37");
  await source.click("#aiSessions");
  await source.click('.ai-session [aria-pressed="false"]');
  await source.waitForSelector('.ai-session [aria-pressed="true"]');
  await source.click("#aiSessionsNew");
  await ask("/js return 42");
  await source.click("#aiSessions");
  assert.match(await source.locator(".ai-session strong").first().innerText(),/37/);
  await source.click("#aiTemporaryNew");
  assert.ok(await source.isVisible("#aiTemporaryBadge"));
  await ask("/js return 51");
  await source.fill("#aiPrompt", "private-draft");
  await source.click("#exportBtn");
  await source.click(".menu [data-index='3']");
  const archive = await getFile(source, "#downloadTerminal");
  const text = JSON.stringify(archive);
  assert.doesNotMatch(text, /secret-key|profile-secret|hook-secret|private-draft/);
  assert.equal(archive.bonds.proposals[0].name,"Plan A");
  assert.equal(archive.bonds.directory.TEST.inn,"1234567890");
  assert.equal(archive.chats.saved.length, 2);
  assert.equal(archive.chats.saved.filter(c => c.favorite).length, 1);
  assert.equal(archive.chats.temporary.length, 1);
  assert.equal(archive.panels.editor.name, "Draft");
  await source.close();

  const target = await fresh();
  await target.evaluate(async () => {
    app.state.watchlists.Previous = ["MOEX:SBER"];
    app.persist();
    app.flushSave();
    const { api } = await import("./js/api.js");
    await api.custom.save("old", "export default { name:'Old', calc(bars){ return {value: bars.map(b=>b.open)}; } };");
    const { parseBackup, snapshot } = await import("./js/terminal-backup.js");
    const data = await snapshot(app);
    for (const bad of [{ version: 123 }, { imports: [{}] }, { chats: {} }, { state: {} },
        { custom: [{ file: '../a.js', code: 'not valid' }] }]) {
      let rejected = false;
      try { parseBackup(JSON.stringify({ ...data, ...bad })); } catch { rejected = true; }
      if (!rejected) throw new Error("Malformed backup accepted");
    }
  });
  const [picker] = await Promise.all([target.waitForEvent("filechooser"), target.click("#importBtn")]);
  await picker.setFiles({ name: "full.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await target.waitForSelector("#beforeImport");
  assert.ok(await target.isDisabled("#replaceTerminal"));
  const old = await getFile(target, "#beforeImport");
  assert.deepEqual(old.state.watchlists.Previous, ["MOEX:SBER"]);
  assert.ok(await target.isDisabled("#replaceTerminal"));
  await target.check("#trustIndicators");
  // Fail the last write after both IndexedDB databases have been replaced.
  await target.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "qt-ai-local-v1") {
        Storage.prototype.setItem = write;
        throw new Error("Simulated storage quota");
      }
      return write.call(this, key, value);
    };
  });
  await target.click("#replaceTerminal");
  await target.getByText("Simulated storage quota").waitFor();
  assert.deepEqual(await target.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const { exportChats } = await import("./js/ai/chat-sessions.js");
    return [api.store.read("state").watchlists.Previous, (await api.custom.list()).map(s => s.file),
      (await api.store.all("imports")).length, (await exportChats()).saved.length];
  }), [["MOEX:SBER"], ["old.js"], 0, 0]);
  await getFile(target, "#beforeImport");
  await Promise.all([target.waitForNavigation(), target.click("#replaceTerminal")]);
  await target.waitForFunction(() => window.app?.active?.bars.length === 60);
  await target.waitForSelector("#aiSessions");
  assert.equal(await target.evaluate(async () => {
    const {issuerList,readBonds}=await import("./js/ai/bonds.js");
    const state = await readBonds();
    if (state.accounts.join(",") !== "VTB,Finam") throw Error("Account directory restore");
    if (state.filterPresets[0].filters.tradeDays !== "5") throw Error("Filter preset restore");
    if (state.proposals[0].positions[0].quantity !== 7 || state.positions.length !== 1) throw Error("Proposal restore");
    const fund = state.positions[0];
    if (fund.asset !== "fund" || fund.averageUnitPrice !== 2.1051 || fund.account !== "VTB") throw Error("Fund restore");
    const row=issuerList(state)[0];
    return row.name+" "+row.rating;
  }),"Manual AAA");
  assert.match(await target.textContent(".ai-js-output"), /51/);
  assert.equal(await target.inputValue("#edCode"), "/* work in progress */");
  assert.deepEqual(await target.evaluate(async () => {
    const { api } = await import("./js/api.js");
    const { BY_ID } = await import("./lib/indicators.js");
    const ai = JSON.parse(localStorage.getItem("qt-ai-local-v1"));
    return [
      app.active.cfg.symbol, app.active.tabs.items.length, app.active.cfg.indicators.at(-1).id,
      BY_ID["custom:fixture"]?.name, "Previous" in app.state.watchlists, !!app.state.strategies.fixture,
      app.state.paper.cash, api.alerts.list().length, ai.model, ai.rolePrompts.chat, !!ai.jsNetwork,
    ];
  }), ["CSV:BACKUP", 2, "custom:fixture", "Fixture", false, true, 925, 1, "fixture-model", "Test role", false]);
  await target.click("#aiSessions");
  await target.waitForSelector('.ai-session [aria-pressed="true"]');
  assert.equal(await target.locator(".ai-session").count(), 3);
  await target.reload();
  await target.click('[data-tab="ai"]');
  await target.click("#aiSessions");
  await target.waitForSelector('.ai-session [aria-pressed="true"]');
  assert.equal(await target.locator(".ai-session").count(), 2);
  const favorite = target.locator(".ai-session").filter({hasText:"37"});
  await favorite.locator('[aria-pressed="true"]').click();
  await favorite.locator('[aria-pressed="false"]').waitFor();
  await target.reload();
  await target.click('[data-tab="ai"]');
  await target.click("#aiSessions");
  await favorite.locator('[aria-pressed="false"]').click();
  await favorite.locator('[aria-pressed="true"]').waitFor();
  await target.click("#aiClearHistory");
  await target.click(".ai-confirm .primary");
  await target.waitForFunction(()=>document.querySelectorAll(".ai-session").length===1);
  assert.ok(await favorite.isVisible());
  await target.click("#aiSessionsClose");
  await target.click("#aiSetup");
  await target.click('#aiSections [data-group="compact"] summary');
  assert.equal(await target.inputValue('[name="saveHistory"]'),"true");
  await target.selectOption('[name="saveHistory"]',"false");
  await target.click("#aiSave");
  await target.click("#aiNew");
  assert.ok(await target.isVisible("#aiTemporaryBadge"));
  await target.fill("#aiPrompt","/js return 123");
  await target.click("#aiSend");
  await target.waitForSelector("#aiSessions:enabled");
  await target.reload();
  await target.click('[data-tab="ai"]');
  await target.waitForSelector("#aiTemporaryBadge");
  await target.click("#aiSessions");
  await favorite.waitFor();
  assert.equal(await target.locator(".ai-session").count(), 1);
  assert.deepEqual(errors, []);
  await target.close();
  console.log("Passed: full backup, mandatory recovery copy, script approval, transfer to a clean profile");
}
