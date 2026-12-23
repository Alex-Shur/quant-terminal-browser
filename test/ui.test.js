import { test } from "node:test";
import assert from "node:assert/strict";
import { sameRun, drawdown, timeLeft, sparkPoints } from "../public/js/components/metrics.js";
import { t, setLanguage } from "../public/js/i18n.js";

test("tester results require the same pane, data load, symbol and interval", () => {
  const pane = { cfg: { symbol: "MOEX:SBER", tf: "1h" }, loadToken: {} };
  const run = { pane, token: pane.loadToken, ...pane.cfg };
  assert.ok(sameRun(run, pane));
  assert.equal(sameRun(run, { ...pane }), false);
  assert.equal(sameRun(run, null), false);
  pane.cfg.symbol = "MOEX:GAZP";
  assert.equal(sameRun(run, pane), false);
  pane.cfg.symbol = run.symbol;
  pane.cfg.tf = "1D";
  assert.equal(sameRun(run, pane), false);
  pane.cfg.tf = run.tf;
  pane.loadToken = {};
  assert.equal(sameRun(run, pane), false);
});

test("drawdown uses the running high and preserves time and original equity", () => {
  const equity = [100, 80, 120, 60, 130].map((value, time) => ({ value, time }));
  const result = drawdown(equity);
  assert.deepEqual(
    result.map((p) => p.value),
    [0, -20, 0, -50, 0],
  );
  assert.deepEqual(
    result.map((p) => p.time),
    [0, 1, 2, 3, 4],
  );
  assert.equal(equity[3].value, 60);
  assert.deepEqual(drawdown([]), []);
});

test("countdown is limited to the currently forming interval", () => {
  assert.equal(timeLeft(1000, 3600, 1000), "01:00:00");
  assert.equal(timeLeft(1000, 3600, 4599.4), "00:01");
  assert.equal(timeLeft(1000, 3600, 4600), "");
  assert.equal(timeLeft(1000, 3600, 999), "");
  assert.equal(timeLeft(undefined, 300, 1), "");
});

test("sparklines support unchanged prices", () => {
  assert.equal(sparkPoints([5, 5, 5]), "0,10 32,10 64,10");
  assert.equal(sparkPoints([1, 5, 3]), "0,18 32,2 64,10");
});

test("language switches are reversible and unknown labels pass through", () => {
  setLanguage("ru");
  assert.equal(t("Drawdown"), "Просадка");
  assert.equal(t("MOEX:SBER"), "MOEX:SBER");
  setLanguage("en");
  assert.equal(t("Drawdown"), "Drawdown");
});
