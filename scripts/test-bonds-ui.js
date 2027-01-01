import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
export async function checkBonds(browser, url) {
  const page = await browser.newPage({
    locale: "ru-RU",
    serviceWorkers: "block",
    viewport: { width: 1350, height: 860 },
  });
  const errors = [];
  page.on("dialog", async (dialog) => {
    if (dialog.message().includes("DataTables warning")) errors.push(dialog.message());
    await dialog.dismiss();
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const block = (items) => ({ columns: Object.keys(items[0]), data: items.map(Object.values) });
  let version = 0;
  let yieldRequests = 0;
  let testingCalendar = false;
  let fundLast = 2.1684;
  let calls = 0;
  const bonds = ["TEST1", "TEST2"].map((SECID, i) => ({
    SECID,
    BOARDID: "TQCB",
    SHORTNAME: "Тест " + (i + 1),
    FACEVALUE: 1000,
    FACEUNIT: "RUB",
    CURRENCYID: "SUR",
    ACCRUEDINT: 20,
    COUPONPERCENT: 14,
    SETTLEDATE: "2026-01-01",
    MATDATE: "2027-01-01",
  }));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "iss.moex.com") {
      if (u.pathname.includes("/history/")) {
        const date = u.searchParams.get("date");
        return route.fulfill({
          json: {
            history: block(
              bonds.map((b, i) => ({
                SECID: b.SECID,
                BOARDID: b.BOARDID,
                TRADEDATE: date,
                NUMTRADES: i ? 20 : 35,
              })),
            ),
            "history.cursor": block([{ INDEX: 0, TOTAL: 2, PAGESIZE: 100 }]),
          },
        });
      }
      if (u.pathname.includes("/bondization/")) {
        const secid = u.pathname.split("/").pop().split(".")[0];
        if (u.searchParams.get("iss.only")?.includes("amortizations")) {
          yieldRequests++;
          const paymentDate = testingCalendar ? "2099-01-01" : "2027-01-01";
          return route.fulfill({
            json: {
              coupons: block([
                { secid, coupondate: paymentDate, value: secid === "TEST1" ? 100 : null, faceunit: "RUB" },
              ]),
              "coupons.cursor": block([{ INDEX: 0, TOTAL: 1, PAGESIZE: 20 }]),
              amortizations: block([{ secid, amortdate: paymentDate, value: 1000, faceunit: "RUB" }]),
              "amortizations.cursor": block([{ INDEX: 0, TOTAL: 1, PAGESIZE: 20 }]),
            },
          });
        }
        return route.fulfill({
          json: {
            coupons: block([
              { secid, coupondate: "2099-03-01" },
              { secid, coupondate: "2099-09-01" },
            ]),
            "coupons.cursor": block([{ INDEX: 0, TOTAL: 2, PAGESIZE: 100 }]),
          },
        });
      }
      if (u.pathname === "/iss/securities.json" && ++calls === 1) return route.fulfill({ status: 504 });
      if (u.pathname === "/iss/securities.json" && version === 2)
        return new Promise((resolve) => setTimeout(resolve, 300)).then(() => route.abort());
      if (u.pathname === "/iss/securities.json")
        return route.fulfill({
          json: {
            securities: block(
              bonds.map((b) => ({
                secid: b.SECID,
                emitent_inn: "1234567890",
                emitent_title: `Общество с ограниченной ответственностью «Компания ${version}»`,
                emitent_id: 1,
              })),
            ),
          },
        });
      if (u.pathname.endsWith("/shares/boards/TQBR/securities.json")) {
        const unit = {
          SECID: "LQDT",
          BOARDID: "TQBR",
          INSTRID: "IFTF",
          CURRENCYID: "SUR",
          SHORTNAME: "LQDT ETF",
          SECNAME: "БПИФ Ликвидность",
          PREVPRICE: 2.1676,
        };
        return route.fulfill({
          json: {
            securities: block([
              unit,
              {
                ...unit,
                SECID: "FMMM",
                SHORTNAME: "FMMM ETF",
                SECNAME: "БПИФ Финам Денежный рынок",
                PREVPRICE: 14.382,
              },
              { ...unit, SECID: "SBER", SHORTNAME: "Сбер", INSTRID: "EQIN" },
            ]),
            marketdata: block([{ SECID: "LQDT", BOARDID: "TQBR", LAST: fundLast, NUMTRADES: 123 }]),
          },
        });
      }
      if (u.pathname.endsWith("/bonds/securities.json"))
        return route.fulfill({
          json: {
            securities: block(bonds),
            marketdata: block(
              bonds
                .map((b, i) => ({
                  SECID: b.SECID,
                  BOARDID: b.BOARDID,
                  NUMTRADES: 30 - i,
                  LAST: 99,
                  YIELD: 14 + i,
                  DURATION: 200,
                }))
                .reverse(),
            ),
          },
        });
    }
    return u.href.startsWith(url) ? route.continue() : route.abort();
  });
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.app?.panels);
    const click = (s) => page.click(s);
    const section = (id) => click('.bd [data-section="' + id + '"]');
    const action = (id) => click('.bd [data-action="' + id + '"]');
    await click('[data-tab="bonds"]');
    await page.waitForSelector(".bd-name");
    assert.equal(await page.locator(".bd-yield").first().innerText(), "14");
    const calculator = page.locator(".bd-calculator");
    const yieldOutput = calculator.locator("output");
    const yieldPrice = calculator.locator("input");
    assert.equal(yieldRequests, 0);
    await action("yield");
    await yieldOutput.waitFor();
    assert.match(await yieldOutput.innerText(), /8,91%/);
    await yieldPrice.fill("98,00");
    assert.match(await yieldOutput.innerText(), /10%/);
    assert.match((await calculator.locator("[data-cost]").innerText()).replace(/\s/g, ""), /1000RUB/);
    await yieldPrice.fill("0");
    assert.match(await yieldOutput.innerText(), /больше нуля/);
    await calculator.locator("[data-price]").first().click();
    assert.equal(await yieldPrice.inputValue(), "99");
    assert.equal(yieldRequests, 1);
    await click("#modalCard [data-close]");
    await page.locator(".bd-name").nth(1).click({ button: "right" });
    await page.locator(".popup.menu button").filter({ hasText: "Рассчитать доходность" }).click();
    await yieldOutput.waitFor();
    assert.match(await yieldOutput.innerText(), /Неизвестна сумма/);
    await click("#modalCard [data-close]");
    await page.evaluate(() => {
      const pane = window.app.active;
      pane.bars = Array.from({ length: 60 }, (_, i) => ({
        time: 1728000000 + i * 86400,
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 5,
      }));
      pane.addIndicator("rsi");
      pane.render(true);
    });
    const dividers = page.locator('.chart td[colspan="3"]');
    await dividers.first().waitFor();
    const dividerHits = () =>
      dividers.evaluateAll((cells) =>
        cells.map((cell) => {
          const { x, y, width } = cell.getBoundingClientRect();
          const hit = document.elementFromPoint(x + width / 2, y + 0.5);
          return hit.closest("#side") ? "side" : getComputedStyle(hit).cursor;
        }),
      );
    await action("expand");
    await page.waitForSelector("#side.bonds-wide");
    const checkAlignment = async (view) => {
      // Let the resize observer synchronize both tables after expanding the panel.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      const differences = await page.locator(".bd-grid").evaluate((grid) => {
        const headers = grid.querySelectorAll(".dt-scroll-head th");
        const cells = grid.querySelectorAll(".dt-scroll-body tbody tr:first-child td");
        if (!headers.length || headers.length !== cells.length) throw Error("Missing bond columns");
        return Array.from(
          headers,
          (th, i) => th.getBoundingClientRect().right - cells[i].getBoundingClientRect().right,
        );
      });
      assert.ok(
        differences.every((d) => Math.abs(d) < 1),
        view + " column offsets: " + differences.join(", "),
      );
    };
    await checkAlignment("search");
    const defaults = [
      "Выпуск",
      "Дох. %",
      "Цена %",
      "Дюр., дн.",
      "Погашение",
      "Купон %",
      "Выплата",
      "Месяцы купонов",
      "Купон",
      "НКД",
      "Номинал",
      "Оферта",
      "Эмитент",
      "Тип",
    ];
    const currentColumns = () => page.locator(".dt-scroll-head .dt-column-title").allTextContents();
    assert.deepEqual(await currentColumns(), defaults);
    assert.deepEqual(
      await page
        .locator(".bd-grid tbody tr:first-child .bd-text-column")
        .evaluateAll((cells) => cells.map((c) => getComputedStyle(c).textAlign)),
      ["left", "left"],
    );
    const covered = await dividerHits();
    assert.ok(covered.length && covered.every((hit) => hit === "side"));
    await action("filter");
    const preset = (id) => click(`[data-preset="${id}"]`);
    const presetName = ".bd-presets input",
      presetSelect = ".bd-presets select";
    await page.fill('.bd-form [name="minYield"]', "14");
    await page.fill(presetName, "Доходность");
    await preset("create");
    await page.waitForSelector(".bd-presets option:nth-child(2)", { state: "attached" });
    await preset("create");
    await page.locator(".bd-presets small").filter({ hasText: "уже есть" }).waitFor();
    await page.fill('.bd-form [name="minYield"]', "15");
    await page.fill(presetName, "От 15%");
    await preset("update");
    await page.waitForFunction(() => document.querySelector(".bd-presets select").value === "От 15%");
    await click(".bd-form .primary");
    assert.equal(await page.locator(".bd-name").count(), 1);
    await action("clear");
    await action("filter");
    await page.fill('.bd-form [name="maxPrice"]', "80");
    await page.selectOption(presetSelect, "От 15%");
    assert.equal(await page.inputValue('[name="minYield"]'), "15");
    assert.equal(await page.inputValue('[name="maxPrice"]'), "");
    await page.fill('.bd-form [name="minYield"]', "");
    await page.fill('.bd-form [name="minTrades"]', "30");
    await page.fill('.bd-form [name="tradeDays"]', "3");
    await click(".bd-form .primary");
    await page.waitForSelector(".bd-name");
    assert.equal(await page.locator(".bd-name").count(), 1);
    await action("visibility");
    await click('.bd-visibility [data-field="minDailyTrades"]');
    await page.keyboard.press("Escape");
    assert.match(await page.textContent(".bd-scroll"), /35/);
    await action("months");
    await page.waitForFunction(() => document.querySelector(".bd-scroll").textContent.includes("03 · 09"));
    await action("clear");
    await section("issuers");
    await action("sync");
    await page.waitForSelector(".bd-name");
    assert.match(await page.textContent(".bd-name"), /ООО Компания/);
    assert.match(await page.getAttribute(".bd-name", "title"), /Общество с ограниченной ответственностью/);
    await checkAlignment("issuers");
    await page.fill(".bd-search input", "ооо компания");
    await click(".bd-name");
    assert.match(await page.inputValue('.bd-form [name="name"]'), /Общество с ограниченной ответственностью/);
    await page.fill('.bd-form [name="rating"]', "AAA");
    await page.fill('.bd-form [name="cap"]', "50");
    await page.fill('.bd-form [name="name"]', "Своё имя");
    await click(".bd-form .primary");
    await page.fill(".bd-search input", "");
    version++;
    await action("sync");
    await page.waitForFunction(() => document.querySelector(".bd-status").textContent === "");
    version++;
    await action("sync");
    await action("cancel");
    await page.waitForFunction(() => document.querySelector(".bd-status").textContent === "Остановлено");
    assert.match(await page.textContent(".bd-scroll"), /Своё имя.*AAA/s);
    await section("search");
    await page.fill(".bd-search input", "Своё имя");
    assert.equal(await page.locator(".bd-name").count(), 2);
    await page.context().route("https://www.moex.com/**", (route) => route.fulfill({ body: "MOEX" }));
    await page.locator(".bd-name").nth(1).click({ button: "right" });
    const [issue] = await Promise.all([
      page.context().waitForEvent("page"),
      page.locator(".popup.menu button").filter({ hasText: "Открыть на сайте Мосбиржи" }).click(),
    ]);
    await issue.waitForLoadState();
    assert.equal(issue.url(), "https://www.moex.com/ru/issue.aspx?code=TEST2");
    await issue.close();
    await action("star");
    await section("favorites");
    assert.equal(await page.locator(".bd-name").count(), 1);
    assert.deepEqual(await currentColumns(), defaults);
    await action("visibility");
    await click('.bd-visibility [data-field="rating"]');
    await page.keyboard.press("Escape");
    await checkAlignment("favorites");
    await page.locator(".dt-scroll-body").evaluate((body) => (body.scrollLeft = body.scrollWidth));
    await checkAlignment("favorites scrolled");
    await page.locator(".dt-scroll-body").evaluate((body) => (body.scrollLeft = 0));
    assert.match(await page.textContent(".bd-scroll"), /AAA/);
    await click(".bd-name");
    await click('.bd-detail [data-action="position"]');
    const checkPurchaseForm = async (priceKey) => {
      const fields = await page
        .locator(".bd-form label .in")
        .evaluateAll((nodes) =>
          nodes.map((node) => [node.name, node.offsetLeft, node.getBoundingClientRect().top]),
        );
      assert.deepEqual(
        fields.map(([name]) => name),
        ["account", "quantity", priceKey, "purchased", "comment"],
      );
      assert.ok(fields.every(([, x, y], i) => x === fields[0][1] && (!i || y > fields[i - 1][2])));
    };
    await checkPurchaseForm("averagePricePct");
    await page.fill('.bd-form [name="quantity"]', "3");
    await click(".bd-form .primary");
    await section("positions");
    await page.waitForSelector(".bd-grid .dt-scroll-head");
    assert.match((await page.textContent(".bd-info")).replace(/\s/g, ""), /3030RUB/);
    await checkAlignment("positions");
    await click(".bd-name");
    await click('.bd-detail [data-action="cash"]');
    await yieldOutput.waitFor();
    assert.equal(await calculator.locator("[data-price]").count(), 2);
    await click("#modalCard [data-close]");
    assert.match(await page.textContent(".bd-info"), /НКД 60/);
    const manager = page.locator(".bd-accounts");
    const accountRow = (name) => manager.locator("[data-index]").filter({ hasText: name });
    const accountAction = (name, action) =>
      accountRow(name)
        .locator('[data-action="' + action + '"]')
        .click();
    const commitAccount = () => manager.locator(".primary").click();
    const saveAccount = async (name) => {
      await manager.locator("input").fill(name);
      await commitAccount();
      await accountRow(name).waitFor();
    };
    await action("accounts");
    await saveAccount("ВТБ-счет1");
    await saveAccount("Финам-счет-2");
    await click("#modalCard [data-close]");
    const accountInput = '.bd-form select[name="account"]';
    const accountFilter = ".bd-plans [data-account]";
    assert.match(await page.innerText(".bd-grid tbody"), /Без счёта/);
    await click(".bd-name");
    await click('.bd-detail [data-action="position"]');
    assert.deepEqual(await page.locator(accountInput + " option").allTextContents(), [
      "Без счёта",
      "ВТБ-счет1",
      "Финам-счет-2",
    ]);
    assert.equal(await page.inputValue(accountInput), "");
    await page.selectOption(accountInput, "ВТБ-счет1");
    await click(".bd-form .primary");
    await page.waitForFunction(() =>
      document.querySelector(".bd-grid tbody").textContent.includes("ВТБ-счет1"),
    );
    await action("add");
    await page.locator(".bd-pick button").filter({ hasText: "TEST1" }).click();
    assert.equal(await page.inputValue('.bd-form [name="quantity"]'), "1");
    await page.selectOption(accountInput, "ВТБ-счет1");
    await click(".bd-form .primary");
    await page.locator(".bd-form [role=alert]").filter({ hasText: "уже есть" }).waitFor();
    await page.selectOption(accountInput, "Финам-счет-2");
    await click(".bd-form .primary");
    await page.waitForFunction(() => document.querySelectorAll(".bd-grid .bd-name").length === 2);
    const total = async () => (await page.textContent(".bd-info")).replace(/\s/g, "");
    assert.match(await total(), /4040RUB/);
    const calendar = page.locator(".bd-payments");
    const portfolioChoice = calendar.locator("[data-portfolio]");
    const paymentsTotal = async () => (await calendar.locator("tfoot").innerText()).replace(/\s/g, "");
    const beforeCalendar = yieldRequests;
    testingCalendar = true;
    await action("payments");
    await calendar.locator("tfoot").waitFor();
    assert.match(await paymentsTotal(), /RUB400,004000,004400,00/);
    await calendar.locator("[data-period=day]").click();
    await calendar.locator("[data-expand]").first().click();
    assert.match(await calendar.locator(".bd-pay-details").innerText(), /ВТБ-счет1/);
    assert.match(await calendar.locator(".bd-pay-details").innerText(), /Финам-счет-2/);
    await portfolioChoice.selectOption({ label: "Финам-счет-2" });
    assert.match(await paymentsTotal(), /RUB100,001000,001100,00/);
    assert.equal(yieldRequests, beforeCalendar + 1);
    testingCalendar = false;
    await click("#modalCard [data-close]");
    await action("accounts");
    assert.match((await accountRow("ВТБ-счет1").innerText()).replace(/\s/g, ""), /3030RUB/);
    await saveAccount("Резерв");
    await accountAction("Резерв", "up");
    await manager.locator('[data-index="1"]').filter({ hasText: "Резерв" }).waitFor();
    await accountAction("Финам-счет-2", "rename");
    await saveAccount("Второй");
    await accountAction("Второй", "delete");
    await manager.locator("select").selectOption({ label: "ВТБ-счет1" });
    await commitAccount();
    await manager.locator('[role="alert"]').filter({ hasText: "TEST1" }).waitFor();
    await manager.locator("select").selectOption({ label: "Резерв" });
    await commitAccount();
    await accountRow("Второй").waitFor({ state: "detached" });
    assert.match((await accountRow("Резерв").innerText()).replace(/\s/g, ""), /1010RUB/);
    await accountAction("Резерв", "rename");
    await saveAccount("Финам-счет-2");
    await click("#modalCard [data-close]");
    await page.selectOption(accountFilter, "Финам-счет-2");
    assert.match(await total(), /1010RUB/);
    await action("group");
    assert.match(await total(), /1010RUB/);
    await action("group");
    await click(".bd-name");
    await click('.bd-detail [data-action="position"]');
    assert.equal(await page.inputValue(accountInput), "Финам-счет-2");
    await page.selectOption(accountInput, "ВТБ-счет1");
    await click(".bd-form .primary");
    await page.locator(".bd-form [role=alert]").filter({ hasText: "уже есть" }).waitFor();
    await click("#modalCard [data-close]");
    await action("row");
    await page.locator(".popup.menu button").last().click();
    await click(".bd-form .primary");
    await page.waitForSelector(".bd-name", { state: "detached" });
    assert.equal(await page.inputValue(accountFilter), "Финам-счет-2");
    await page.selectOption(accountFilter, { index: 0 });
    await page.waitForFunction(() =>
      document.querySelector(".bd-info").textContent.replace(/\s/g, "").includes("3030RUB"),
    );
    assert.match(await page.innerText(".bd-grid tbody"), /ВТБ-счет1/);
    await action("add");
    await page.selectOption(".bd-pick select", "funds");
    await page.fill(".bd-pick input", "MOEX:FMMM");
    await page.locator(".bd-pick button").filter({ hasText: "FMMM" }).click();
    await page.selectOption(accountInput, "ВТБ-счет1");
    await page.fill('.bd-form [name="quantity"]', "10");
    await click(".bd-form .primary");
    const finam = page.locator(".bd-grid tbody tr").filter({ hasText: "FMMM" });
    await finam.waitFor();
    assert.equal(
      await page.evaluate(async () => {
        const { readBonds } = await import("./browser/bond-store.js");
        return (await readBonds()).positions.filter((p) => p.secid === "FMMM").length;
      }),
      1,
    );
    assert.deepEqual(errors, []);
    assert.match(await total(), /3173,82RUB/);
    await finam.locator('[data-action="row"]').click();
    await page.locator(".popup.menu button").filter({ hasText: "Удалить позицию" }).click();
    await click(".bd-form .primary");
    await finam.waitFor({ state: "detached" });
    await action("add");
    await page.selectOption(".bd-pick select", "funds");
    await page.fill(".bd-pick input", "MOEX:LQDT");
    await page.locator(".bd-pick button").filter({ hasText: "LQDT" }).click();
    assert.equal(await page.inputValue('[name="averageUnitPrice"]'), "2.1684");
    assert.equal(await page.locator('[name="averagePricePct"]').count(), 0);
    await page.selectOption(accountInput, "ВТБ-счет1");
    await page.fill('[name="averageUnitPrice"]', "2.1051");
    await page.fill('.bd-form [name="quantity"]', "1000");
    await click(".bd-form .primary");
    const fundRow = page.locator(".bd-grid tbody tr").filter({ hasText: "LQDT" });
    await fundRow.waitFor();
    assert.match(await total(), /5198,4RUB/);
    assert.match(await total(), /НКД60/);
    assert.match(await fundRow.innerText(), /2,1684/);
    assert.equal(await fundRow.locator('[data-action="month"], [data-action="yield"]').count(), 0);
    await checkAlignment("funds");
    await fundRow.locator(".bd-name").click();
    await click('.bd-detail [data-action="position"]');
    await checkPurchaseForm("averageUnitPrice");
    assert.equal(await page.inputValue('[name="averageUnitPrice"]'), "2.1051");
    await click("#modalCard [data-close]");
    fundLast = null;
    await action("refresh");
    await page.waitForFunction(() =>
      document.querySelector(".bd-info").textContent.replace(/\s/g, "").includes("5197,6RUB"),
    );
    await page.evaluate(async () => {
      const { registry } = await import("./js/ai/registry.js");
      const { bondTools } = await import("./js/ai/bonds.js");
      const tools = registry({}, async () => true);
      bondTools(tools.add);
      const result = await tools.execute("get_bond_portfolio", { account: "ВТБ-счет1" }, { mode: "bonds" });
      const call = (name, args = {}) => tools.execute(name, args, { mode: "bonds" });
      const accounts = await call("get_bond_accounts");
      if (
        accounts.accounts.length !== 2 ||
        accounts.accounts[0].positionCount !== 2 ||
        accounts.accounts[1].positionCount !== 0 ||
        accounts.totals.RUB !== 5197.6
      )
        throw Error("Account totals");
      const funds = await call("search_funds", { query: "MOEX:LQDT" });
      if (
        funds.total !== 1 ||
        funds.funds[0].unitPrice !== 2.1676 ||
        funds.funds[0].priceSource !== "PREVPRICE"
      )
        throw Error("Search fund quote");
      const perf = await call("get_portfolio_performance", { account: "ВТБ-счет1", secid: "LQDT" });
      if (perf.total !== 1 || perf.totals[0].pnl !== 62.5) throw Error("Account P&L");
      if ((await call("get_portfolio_performance", { account: "" })).total !== 0)
        throw Error("Unassigned filter");
      const fund = result.positions.find((p) => p.asset === "fund");
      if (
        fund.priceSource !== "PREVPRICE" ||
        result.metrics[0].issues !== 1 ||
        result.issuerCount !== 1 ||
        Math.abs(result.totals.RUB - 5197.6) > 0.001
      )
        throw Error("Fund valuation");
    });
    const unavailable = "**/boards/TQBR/securities.json*";
    await page.route(unavailable, (route) => route.fulfill({ status: 502 }));
    await page.evaluate(async () => {
      const { registry } = await import("./js/ai/registry.js");
      const { bondTools } = await import("./js/ai/bonds.js");
      const tools = registry({}, async () => true);
      bondTools(tools.add);
      const result = await tools.execute("get_bond_accounts", {}, { mode: "bonds" });
      if (
        result.unavailableQuotes[0] !== "funds" ||
        result.totals.RUB !== 3030 ||
        result.accounts[0].unpriced[0] !== "LQDT"
      )
        throw Error("Partial valuation");
    });
    await page.unroute(unavailable);
    await fundRow.locator('[data-action="row"]').click();
    await page.locator(".popup.menu button").filter({ hasText: "Удалить позицию" }).click();
    await click(".bd-form .primary");
    await fundRow.waitFor({ state: "detached" });
    await action("add");
    await page.fill(".bd-pick input", "MOEX:FXMM");
    assert.equal(await page.locator(".bd-pick button").count(), 0);
    await click("#modalCard [data-close]");
    assert.match(await total(), /3030RUB/);
    await page.evaluate(async () => {
      const { registry } = await import("./js/ai/registry.js");
      const { bondTools, readBonds } = await import("./js/ai/bonds.js");
      const tools = registry({}, async () => true);
      bondTools(tools.add);
      const call = (name, args = {}) => tools.execute(name, args, { mode: "bonds" });
      const held = await call("get_bond_portfolio", { account: "ВТБ-счет1" });
      const removed = await call("get_bond_allocation", { account: "Финам-счет-2" });
      if (held.positions.length !== 1 || held.totals.RUB !== 3030 || removed.allocation.length)
        throw Error("Account filter");
      const first = { name: "План А", positions: [{ secid: "TEST2", quantity: 5 }] };
      const { id, revision } = await call("save_bond_proposal", first);
      await call("save_bond_proposal", { name: "План Б", positions: [{ secid: "TEST1", quantity: 8 }] });
      if ((await call("list_bond_proposals")).length !== 2) throw Error("Missing proposal");
      const args = { ...first, id, revision, positions: [{ secid: "TEST2", quantity: 6 }] };
      await call("save_bond_proposal", args);
      const a = await call("get_bond_proposal", { id });
      if (a.totals.RUB !== 6060 || a.positions.length !== 1) throw Error("Proposal pricing");
      let stale = false;
      try {
        await call("save_bond_proposal", args);
      } catch (e) {
        stale = /changed/.test(e.message);
      }
      const state = await readBonds();
      if (
        !stale ||
        state.positions.length !== 1 ||
        state.positions[0].quantity !== 3 ||
        state.proposals[1].positions[0].quantity !== 8
      )
        throw Error("Proposal isolation");
    });
    await action("plans");
    await page.waitForSelector(".bd-select select");
    await page.waitForSelector(".bd-grid .dt-scroll-head");
    assert.match((await page.textContent(".bd-info")).replace(/\s/g, ""), /6060RUB/);
    await checkAlignment("proposals");
    testingCalendar = true;
    await page.evaluate(async () => {
      const { registry } = await import("./js/ai/registry.js");
      const { bondTools } = await import("./js/ai/bonds.js");
      const tools = registry({}, async () => true);
      bondTools(tools.add);
      const call = (name, args = {}) => tools.execute(name, args, { mode: "bonds" });
      const proposalId = (await call("list_bond_proposals")).find(p => p.name === "План А").id;
      const plan = await call("get_portfolio_cashflow", { proposalId, groupBy: "quarter" });
      const bought = await call("get_portfolio_cashflow", { account: "ВТБ-счет1", groupBy: "day" });
      if (plan.rows[0].period !== "2099-Q1" || plan.rows[0].unknownCoupons !== 1 ||
          plan.totals[0].principal !== 6000 || bought.rows[0].period !== "2099-01-01" ||
          bought.totals[0].principal !== 3000 || bought.totals[0].coupons !== 300)
        throw Error("Portfolio and proposal cash flows differ from UI");
    });
    await action("payments");
    await calendar.locator("tfoot").waitFor();
    assert.equal(await portfolioChoice.locator("option:checked").textContent(), "План А");
    assert.match(await paymentsTotal(), /RUB\?6000,006000,00\+\?/);
    const unknownPayment = calendar.locator("tbody .bd-pay-unknown").first();
    await unknownPayment.hover();
    assert.match(await unknownPayment.getAttribute("title"), /не включена в итог/);
    assert.match(
      await calendar.locator("tfoot .bd-pay-unknown").last().getAttribute("title"),
      /только известных выплат/,
    );
    await calendar.locator("[data-expand]").first().click();
    assert.match(
      await calendar.locator(".bd-pay-details .bd-pay-unknown").getAttribute("title"),
      /сумму выплаты/,
    );
    await portfolioChoice.selectOption({ label: "План Б" });
    assert.match(await paymentsTotal(), /RUB800,008000,008800,00/);
    await click("#modalCard [data-close]");
    await page.selectOption(".bd-select select", { label: "План Б" });
    await action("plan-new");
    await page.fill('.bd-form [name="name"]', "Ручной");
    await click(".bd-form .primary");
    await page.waitForFunction(
      () => document.querySelector(".bd-select select").selectedOptions[0].textContent === "Ручной",
    );
    await action("add");
    await click(".bd-pick button");
    await page.fill('.bd-form [name="quantity"]', "4");
    await click(".bd-form .primary");
    await page.waitForFunction(() =>
      document.querySelector(".bd-info").textContent.replace(/\s/g, "").includes("4040RUB"),
    );
    await action("plan-delete");
    await click(".bd-form .primary");
    await page.waitForFunction(() => document.querySelector(".bd-select select").options.length === 2);
    await page.selectOption(".bd-select select", { label: "План Б" });
    await action("plan-copy");
    await page.fill('.bd-form [name="name"]', "Копия");
    await click(".bd-form .primary");
    await page.waitForFunction(() => document.querySelector(".bd-select select").options.length === 3);
    await click(".bd-name");
    await click('.bd-detail [data-action="position"]');
    assert.equal(await page.locator('[name="averagePricePct"]').count(), 0);
    await page.fill('.bd-form [name="quantity"]', "9");
    await click(".bd-form .primary");
    await page.waitForFunction(() =>
      document.querySelector(".bd-info").textContent.replace(/\s/g, "").includes("9090RUB"),
    );
    await action("plan-delete");
    await click(".bd-form .primary");
    await page.waitForFunction(() => document.querySelector(".bd-select select").options.length === 2);
    await action("actual");
    assert.match((await page.textContent(".bd-info")).replace(/\s/g, ""), /3030RUB/);
    await section("issuers");
    assert.match(await page.textContent(".bd-grid .bd-over"), /100 RUB/);
    assert.equal(await page.locator('.bd-grid [data-action="star"]').count(), 0);
    await section("positions");
    await action("group");
    await checkAlignment("allocation");
    assert.match(await page.textContent(".bd-grid .bd-over"), /100/);
    await click('[data-tab="ai"]');
    assert.equal(await page.locator("#side.bonds-wide").count(), 0);
    assert.deepEqual(
      await dividerHits(),
      covered.map(() => "row-resize"),
    );
    await page.reload();
    await page.waitForFunction(() => window.app?.panels);
    await click('[data-tab="bonds"]');
    await action("filter");
    await page.selectOption(presetSelect, "От 15%");
    assert.equal(await page.inputValue('[name="minYield"]'), "15");
    await preset("delete");
    await preset("cancel");
    assert.equal(await page.locator(".bd-presets option").count(), 2);
    await preset("delete");
    await preset("confirm");
    await page.waitForFunction(() => document.querySelector(".bd-presets select").options.length === 1);
    assert.equal(await page.inputValue('[name="minYield"]'), "15");
    await click("#modalCard [data-close]");
    await section("issuers");
    await page.waitForSelector(".bd-name");
    assert.match(await page.textContent(".bd-scroll"), /Своё имя.*AAA/s);
    await section("positions");
    await action("plans");
    assert.equal(await page.locator(".bd-select option").count(), 2);
    await action("actual");
    assert.match(await page.innerText(".bd-grid tbody"), /ВТБ-счет1/);
    await action("accounts");
    await accountAction("Финам-счет-2", "delete");
    await commitAccount();
    await accountRow("Финам-счет-2").waitFor({ state: "detached" });
    await accountAction("ВТБ-счет1", "delete");
    await manager.locator("select").selectOption({ label: "Без счёта" });
    await commitAccount();
    await accountRow("Без счёта").waitFor();
    await click("#modalCard [data-close]");
    assert.match(await page.innerText(".bd-grid tbody"), /Без счёта/);
    await action("row");
    await page.locator(".popup.menu button").last().click();
    await click(".bd-form .primary");
    await page.waitForSelector(".bd-name", { state: "detached" });
    // Exercise the real asynchronous approval preview and storage boundary.
    const result = await page.evaluate(async () => {
      const { registry } = await import("./js/ai/registry.js");
      const { bondTools, readBonds, change, syncDirectory } = await import("./js/ai/bonds.js");
      const { panelSettings } = await import("./browser/bond-store.js");
      let allow = false;
      const tools = registry({}, async () => allow);
      bondTools(tools.add);
      const call = (name, args) => tools.execute(name, args, { mode: "bonds" });
      const issuer = { inn: "1234567890", rating: "BBB", risk: "test" };
      let denied = false;
      try {
        await call("update_bond_issuer", issuer);
      } catch (e) {
        denied = /denied/.test(e.message);
      }
      const original = (await readBonds()).issuers[0].rating;
      let privateDenied = false;
      try {
        await call("search_bonds", { rating: "AAA" });
      } catch (e) {
        privateDenied = /denied/.test(e.message);
      }
      if (!privateDenied) throw Error("Manual rating exposed");
      allow = true;
      const screened = await call("search_bonds", {
        rating: "AAA",
        minCoupon: 13,
        minTrades: 30,
        tradeDays: 3,
        includeCouponMonths: true,
        issuer: "Своё имя",
      });
      if (
        screened.total !== 1 ||
        screened.bonds[0].minDailyTrades !== 35 ||
        screened.bonds[0].couponMonths.join() !== "3,9"
      )
        throw Error("Inconsistent bond screen");
      allow = true;
      await call("update_bond_issuer", issuer);
      const edited = await call("get_bond_issuer", { inn: issuer.inn });
      await Promise.all([
        syncDirectory([["LARGE", { issuer: "x".repeat(6 * 1024 * 1024), inn: "1111111111" }]]),
        change("favorites", "update", { secid: "TEST1", comment: "concurrent" }),
      ]);
      const records = await readBonds();
      // Keep the 6 MiB storage fixture out of the subsequent rendering tests.
      await syncDirectory([["LARGE", { issuer: "Альфа", inn: "1111111111" }]]);
      return {
        denied,
        original,
        rating: edited.rating,
        risk: edited.risk,
        query: (await panelSettings()).query,
        comment: records.favorites[0].comment,
        large: records.directory.LARGE.issuer.length,
        legacy: Object.keys(localStorage).some(
          (k) => k.endsWith("qt-bonds-v1") || k.endsWith("bond-panel-v1"),
        ),
      };
    });
    assert.deepEqual(result, {
      denied: true,
      original: "AAA",
      rating: "BBB",
      risk: "test",
      query: "Своё имя",
      comment: "concurrent",
      large: 6 * 1024 * 1024,
      legacy: false,
    });
    // Simulate a list larger than the virtual buffer.
    bonds.push(
      ...Array.from({ length: 300 }, (_, i) => ({
        ...bonds[0],
        SECID: "GRID" + i,
        SHORTNAME: "Выпуск " + i,
      })),
    );
    await section("search");
    await page.fill(".bd-search input", "");
    await action("expand");
    await action("refresh");
    await page.waitForFunction(() => document.querySelector(".bd footer").textContent.includes("/ 302"));
    assert.ok((await page.locator(".bd-grid tbody tr").count()) < 150);
    const viewport = page.locator(".dt-scroll-body");
    await viewport.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForFunction(() => document.querySelector(".dt-scroll-body").innerText.includes("GRID299"));
    const headers = page.locator(".dt-scroll-head th");
    const control = (i) => headers.nth(i).locator("button.dtcc-button_dropdown");
    const popup = page.locator(".bd-grid .dtcc-dropdown");
    assert.equal(await headers.locator(".dtcc-button_dropdown").count(), await headers.count());
    await control(0).click();
    await popup.locator("select").selectOption("starts");
    await popup.locator("input").fill("Выпуск 29");
    await page.waitForFunction(() => document.querySelector(".bd footer span").textContent.endsWith("/ 11"));
    await popup.getByText("Очистить поиск").click();
    await page.waitForFunction(() => document.querySelector(".bd footer").textContent.includes("/ 302"));
    await control(1).click();
    await popup.getByText("По убыванию", { exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".bd-name").textContent.includes("GRID299"));
    await popup.getByText("Сбросить сортировку").click();
    await control(1).click();
    await headers.nth(1).click();
    await headers.nth(2).click({ modifiers: ["Shift"] });
    const from = await headers.nth(1).boundingBox(),
      to = await headers.nth(3).boundingBox();
    await page.mouse.move(from.x + 9, from.y + 13);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width - 7, to.y + 13, { steps: 18 });
    await page.mouse.up();
    const settings = () =>
      page.evaluate(async () => (await (await import("./browser/bond-store.js")).panelSettings()).grid);
    assert.deepEqual((await settings()).columns.slice(0, 4), [
      "name",
      "pricePct",
      "durationDays",
      "yieldPct",
    ]);
    assert.deepEqual((await settings()).sort, [
      ["yieldPct", "asc"],
      ["pricePct", "asc"],
    ]);
    const option = async (pattern) => {
      await action("options");
      await page.locator(".popup.menu button").filter({ hasText: pattern }).click();
    };
    await control(3).click();
    await popup.locator("select").selectOption("greaterOrEqual");
    await popup.locator("input").fill("300");
    await page.waitForFunction(() => document.querySelector(".bd footer span").textContent.endsWith("/ 16"));
    await option(/Страницы/);
    await page.waitForFunction(() => document.querySelector(".bd footer span").textContent.endsWith("/ 16"));
    const csv = page.waitForEvent("download");
    await option(/CSV/);
    const lines = (await readFile(await (await csv).path(), "utf8")).trim().split(/\r?\n/);
    assert.equal(lines.length, 17);
    assert.match(lines[1], /Выпуск 284/);
    assert.match(lines.at(-1), /Выпуск 299/);
    await option(/Сбросить поиск по колонкам/);
    await page.waitForFunction(() => document.querySelector(".bd footer span").textContent.endsWith("/ 302"));
    await action("next");
    assert.match(await page.textContent(".bd footer"), /51–100 \/ 302/);
    assert.equal(await page.locator(".bd-grid tbody tr").count(), 50);
    const picker = page.locator(".bd-visibility");
    const column = (key) => picker.locator('[data-field="' + key + '"]');
    await action("visibility");
    assert.ok(await column("name").isDisabled());
    await column("pricePct").click();
    await column("months").click();
    assert.equal(await column("pricePct").getAttribute("aria-checked"), "false");
    assert.doesNotMatch(await page.innerText(".dt-scroll-head"), /Цена|Месяцы купонов/);
    assert.match(await page.textContent(".bd footer"), /51–100 \/ 302/);
    await page.keyboard.press("Escape");
    assert.equal(await picker.count(), 0);
    assert.ok(
      !(
        await page.evaluate(
          async () => (await (await import("./browser/bond-store.js")).panelSettings()).visible.search,
        )
      ).includes("pricePct"),
    );
    const download = page.waitForEvent("download");
    await option(/Excel/);
    assert.match((await download).suggestedFilename(), /\.xlsx$/);
    await section("favorites");
    await page.waitForSelector(".bd-grid .dts");
    assert.match(await page.innerText(".dt-scroll-head"), /Рейтинг/);
    await action("visibility");
    await picker.getByText("По умолчанию").click();
    assert.deepEqual(await currentColumns(), defaults);
    await page.keyboard.press("Escape");
    await option(/Страницы/);
    await section("issuers");
    await page.waitForSelector(".bd-grid .dts");
    assert.match(await page.innerText(".dt-scroll-head"), /Рейтинг/);
    await headers.first().locator(".dt-column-title").click();
    await page.locator(".bd-grid .bd-name").filter({ hasText: "Альфа" }).click();
    assert.equal(await page.inputValue('.bd-form [name="inn"]'), "1111111111");
    await click("#modalCard [data-close]");
    await section("favorites");
    assert.equal(await page.locator(".bd-grid .dts").count(), 0);
    await checkAlignment("paged favorites");
    assert.doesNotMatch(await page.innerText(".dt-scroll-head"), /Рейтинг/);
    await section("search");
    assert.doesNotMatch(await page.innerText(".dt-scroll-head"), /Цена|Месяцы купонов/);
    await option(/Колонки/);
    await picker.getByText("Показать все").click();
    await action("visibility");
    assert.equal(await picker.count(), 0);
    assert.match(await headers.nth(1).textContent(), /Цена/);
    await action("visibility");
    await picker.getByText("По умолчанию").click();
    assert.deepEqual(await currentColumns(), defaults);
    await option(/Виртуальная/);
    await page.waitForSelector(".bd-grid .dts");
    assert.deepEqual(errors, []);
    console.log("Passed: bond screener, local issuer overrides, favorites, allocation, reload and removal");
  } finally {
    await page.close();
  }
}
