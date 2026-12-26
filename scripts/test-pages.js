// Run from the repository root with Playwright and the proxy virtual environment.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "./preview.js";
const { chromium } = createRequire(import.meta.url)("playwright");
const origin = "https://alex-shur.github.io";
const site = origin + "/quant-terminal-browser/";
const dir = await mkdtemp(join(tmpdir(),"qt-pair-"));
const browser = await chromium.launch({executablePath:process.env.QT_TEST_CHROMIUM});
const model = createServer((req,res) => {
  assert.equal(req.headers["x-qt-token"], undefined);
  res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({data:[{id:"fixture"}]}));
});
model.listen(0,"127.0.0.1");
await once(model, "listening");
const node = await preview({proxy:true,cacheFile:join(dir,"node.sqlite")});
const python = spawn(process.env.QT_PYTHON || "proxy/.venv/bin/python", ["-B","-c",
  "from proxy.proxy import create_server; import sys; s=create_server(0,True,cache_file=sys.argv[1]); print(s.server_port,flush=True); s.serve_forever()",
  join(dir,"py.sqlite")], {stdio:["ignore","pipe","inherit"]});
try {
  const [port] = await once(python.stdout,"data");
  for (const [runtime, base] of [["Node.js",new URL(node.url).origin],["Python","http://127.0.0.1:"+String(port).trim()]]) {
    const context = await browser.newContext({serviceWorkers:"block"});
    const page = await context.newPage();
    await context.grantPermissions(["local-network-access"],{origin});
    page.setDefaultTimeout(7500);
    page.on("pageerror", e=>console.error(e.message));
    await context.route("**/*",route=>{
      const url = route.request().url();
      if (url.startsWith(site)) return route.fulfill({path:"public/"+(new URL(url).pathname.slice(new URL(site).pathname.length)||"index.html")});
      if (url.startsWith(base+"/__preview")) return route.abort();
      if (url.startsWith(base+"/")) return route.continue();
      return route.abort();
    });
    await page.goto(site);
    await page.click("#settingsBtn");
    await page.click(".proxy-settings summary");
    await page.check("#pagesEnabled");
    await page.fill("#pagesAddress",base);
    await page.uncheck('[data-scope="oauth"]');
    const opened = context.waitForEvent("page");
    await page.click("#pagesCheck");
    const popup = await opened;
    await popup.click("#allow",{timeout:5000});
    await page.waitForFunction(()=>!document.querySelector("#pagesCheck").disabled);
    assert.match(await page.innerText("#pagesStatus"),new RegExp(runtime));
    await Promise.all([page.waitForEvent("load"),page.click("[data-ok]")]);
    await page.waitForSelector("#settingsBtn");
    const result = await page.evaluate(async () => {
      const {grant, bridgeHeaders} = await import("./browser/pages.js");
      const {marketURL} = await import("./browser/sources.js");
      const address = grant.address;
      const status = async (path, auth=true) => (await fetch(address+path,{
        headers:auth?bridgeHeaders(address+path):{"x-qt":"1"}
      })).status;
      return [grant.runtime, await status("/__ohlcv?key="+"a".repeat(64)),
        await status("/__chatgpt/status"),await status("/__status",false),
        marketURL("https://iss.moex.com/iss/sitenews.json").startsWith(address+"/__preview?"),
        marketURL("https://iss.moex.com/iss/index.json").startsWith(address+"/__preview?")];
    });
    assert.deepEqual(result,[runtime,204,403,403,true,true]);
    const models = await page.evaluate(async port=>{
      const {request} = await import("./js/ai/agent.js");
      return request({base:"http://127.0.0.1:"+port+"/v1",connection:"proxy",provider:"local"});
    },model.address().port);
    assert.equal(models.data[0].id,"fixture");
    const foreign = await fetch(base+"/__status",{method:"OPTIONS",headers:{Origin:"https://other.github.io"}});
    assert.equal(foreign.headers.get("access-control-allow-origin"),null);
    const disconnected = page.waitForResponse(r => r.url() === base + "/__disconnect" && r.request().method() === "POST");
    await page.evaluate(async () => (await import("./browser/pages.js")).saveGrant(null));
    assert.equal((await disconnected).status(),204);
    assert.equal(await page.evaluate(async () => {
      const {grant, bridgeHeaders} = await import("./browser/pages.js");
      const url = grant.address + "/__status";
      return (await fetch(url, {headers:bridgeHeaders(url)})).status;
    }),403);
    await context.close();
    console.log("Passed Pages pairing, reload, market routing, SQLite, AI and denied access ·",runtime);
  }
} finally {
  python.kill();
  model.close();
  node.server.close();
  await browser.close();
  await rm(dir,{recursive:true,force:true});
}
