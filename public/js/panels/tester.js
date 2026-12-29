import { askText } from "../components/confirmation.js";
import { runJS } from "../strategy-runner.js";
import { strategyEditor, exampleJS } from "../components/strategy-editor.js";
import { sameRun, drawdown } from "../components/metrics.js";
import { api, download, esc, fmtPrice, fmtNum, fmtPct, ticker } from "../api.js";
import {
  ruleHtml,
  bindRules,
  readRules,
  compileRules,
  toOperand,
  defaultRule,
} from "../components/rules.js";
import { backtest, tradesCsv, EXAMPLE_STRATEGIES, STRATEGY_DEFAULTS, magnifierTf } from "../../lib/backtest.js";
import { parseTf } from "../../lib/series.js";
import { mountQuantChecks } from "../quantui.js";
import { $, css, icon } from "../components/ui.js";
import { t } from "../i18n.js";
const LW = window.LightweightCharts;
export function testerPanel(app, bottom, restored) {
  let lastResult = null,
    equityChart = null;
  function timings(r) {
    const { feePct, slippagePct, spreadPct, intrabar } = r.strat;
    const { intrabarCovered, fills, feesAndSlippage } = r.stats;
    if (document.documentElement.lang !== "ru") return feesAndSlippage + " · " + fills;
    const mode =
      intrabar === "magnifier"
        ? `Младшие интервалы — ${intrabarCovered} из ${r.bars.length}`
        : intrabar === "ohlc"
          ? "По траектории OHLC"
          : "Стоп исполняется первым";
    return `Комиссия ${feePct}% · Проскальзывание ${slippagePct}% · Спред ${spreadPct}% · ${mode}`;
  }
  const views = [
    "Strategy",
    "Properties",
    "Overview",
    "Equity",
    "Drawdown",
    "Trades",
    "Statistics",
    "Quant checks",
  ];
  let view = "Strategy",
    revision = 0;
  let scripting = false, draft = {code:exampleJS,inputs:{}}, pending;
  function cleanup() {
    if ($("#tRun")) readTester();
    equityChart?.remove();
    equityChart = null;
  }
  function invalidate() {
    pending?.abort();
    revision++;
    if (lastResult) {
      const p = lastResult.pane;
      lastResult = null;
      p.extraMarkers = [];
      p.strategyVisuals = null;
      if (app.panes.includes(p) && !p.loading) p.render(false);
    }
    if (views.indexOf(view) > 1) view = "Strategy";
    if ($("#tRun")) updateView();
  }
  function changedPane() {
    if (lastResult && !sameRun(lastResult, app.active)) invalidate();
  }
  function updateView() {
    const root = $("#strategyLab");
    if (!root) return;
    const editing = views.indexOf(view) < 2;
    root.querySelectorAll("[data-view]").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === view);
      b.disabled = !lastResult && views.indexOf(b.dataset.view) > 1;
    });
    $("#tRules").hidden = view !== "Strategy";
    $("#tProps").hidden = view !== "Properties";
    $("#tOut").hidden = editing;

    equityChart?.remove();
    equityChart = null;
    $("#strategyLab .subtabs .active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (editing) $("#tOut").replaceChildren();
    else if (lastResult) showResult(lastResult);
  }
  const tState = {
    preset: "ex:EMA cross (9/21)",
    groups: null,
    settings: { ...STRATEGY_DEFAULTS },
  };
  // Imported strategies are text from anywhere: settings come back as plain numbers or a known option.
  const cleanSetting = (k, v) =>
    k === "intrabar" ? (["worst", "ohlc", "magnifier"].includes(v) ? v : "worst") : Number(v) || 0;
  function strategyToUi(s) {
    const ind = s.indicators || {};
    const g = (k) =>
      (s[k] || []).map((r) => ({
        left: toOperand(r.left, ind),
        op: r.op,
        right: toOperand(r.right, ind),
      }));
    tState.groups = {
      entryLong: g("entryLong"),
      exitLong: g("exitLong"),
      entryShort: g("entryShort"),
      exitShort: g("exitShort"),
    };
    for (const k of ["stopLossPct", "takeProfitPct", "trailingStopPct", "maxBarsInTrade"])
      tState.settings[k] = cleanSetting(k, s[k] || 0);
    tState.settings.exitMatch = s.exitMatch === "any" ? "any" : "all";
  }
  if (restored) loadStrategy(restored.strategy, restored.preset);
  else strategyToUi(EXAMPLE_STRATEGIES["EMA cross (9/21)"]);

  function readTester() {
    const script = () => ({...tState.settings,kind:"js",code:draft.code,inputs:{...draft.inputs}});
    if (!bottom.querySelector("#tRun"))
      return scripting ? script() : { ...compileRules(tState.groups), ...tState.settings };
    const groups = {};
    for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"])
      groups[k] = readRules(bottom.querySelector(`[data-g="${k}"]`));
    tState.groups = groups;
    bottom.querySelectorAll("[data-s]").forEach((el) => {
      tState.settings[el.dataset.s] = el.type === "number" ? Number(el.value) : el.value;
    });
    return scripting ? script() : { ...compileRules(groups), ...tState.settings };
  }

  function loadStrategy(strategy, preset = "") {
    tState.preset = preset;
    scripting = strategy.kind === "js";
    if (scripting) draft = {code:String(strategy.code),inputs:{...strategy.inputs}};
    strategyToUi(strategy);
    for (const key of ["initialCapital", "positionPct", "feePct", "slippagePct", "spreadPct", "intrabar"])
      if (strategy[key] != null) tState.settings[key] = cleanSetting(key, strategy[key]);
  }
  function applyStrategy(strategy, preset = "") {
    invalidate();
    view = "Strategy";
    loadStrategy(strategy, preset);
    renderTester();
  }

  function saveStrategy(name, strategy) {
    app.state.strategies = { ...app.state.strategies, [name]: strategy };
    tState.preset = "sv:" + name;
    app.persist();
    renderTester();
    app.toast(t("Saved") + " · " + name);
  }

  function renderTester() {
    const group = (k, title) =>
      `<h4>${t(title)}</h4><div class="rules" data-g="${k}">${(tState.groups[k] || []).map(ruleHtml).join("")}</div><button class="btn small" data-add="${k}">${t("+ Condition")}</button>`;
    const num = (k, label, step = "any") =>
      `<label class="field">${t(label)}<input data-s="${k}" type="number" step="${step}" value="${esc(tState.settings[k])}"></label>`;
    const saved = Object.keys(app.state.strategies || {});
    if (!document.querySelector('#bottomTabs [data-tab="tester"].active')) return;
    bottom.innerHTML = `<div id="strategyLab">
      <div class="lab-header">
      <div class="subtabs">${views.map((v) => `<button data-view="${v}">${t(v)}</button>`).join("")}</div>
      <div class="row-flex"><select class="in" id="tPreset"><option value="">${t("Load a strategy…")}</option><optgroup label="${t("Examples")}">${Object.keys(
        EXAMPLE_STRATEGIES,
      )
        .map((n) => `<option value="ex:${esc(n)}">${esc(n)}</option>`)
        .join(
          "",
        )}</optgroup>${saved.length ? `<optgroup label="${t("Saved")}">${saved.map((n) => `<option value="sv:${esc(n)}">${esc(n)}</option>`).join("")}</optgroup>` : ""}</select><button class="btn primary" id="tRun">${t("Run on chart")}</button></div></div>
      <div id="tRules" class="lab-body">
        <div class="subtabs"><button id="tBuilder" class="${scripting ? "" : "active"}">${t("Rule builder")}</button><button id="tJS" class="${scripting ? "active" : ""}">JavaScript</button></div>
        <div id="jsEditor"></div>
        <div class="rule-grid" ${scripting ? 'style="display:none"' : ""}>${[
          ["entryLong", "Buy (enter long) when"],
          ["exitLong", "Sell (exit long) when"],
          ["entryShort", "Enter short when"],
          ["exitShort", "Exit short when"],
        ]
          .map(([key, title]) => `<section>${group(key, title)}</section>`)
          .join("")}</div>
        <div class="row-flex"><button class="btn" id="tSave">${t("Save strategy")}</button><button class="btn" id="tJson">${t("Edit as JSON")}</button>
        <span class="hint-text">${t("Signals use the close and fill at the next open.")}</span></div>
      </div>
      <div id="tProps" class="lab-body"><div class="property-grid"><section>
      <h4>${t("Exits")}</h4><div class="row-flex"><label class="field">${t("Exit when")}<select class="in" data-s="exitMatch"><option value="all"${tState.settings.exitMatch === "any" ? "" : " selected"}>${t("all exit conditions are true")}</option><option value="any"${tState.settings.exitMatch === "any" ? " selected" : ""}>${t("any one exit condition is true")}</option></select></label>${num("maxBarsInTrade", "Exit after this many bars (0 = off)", 1)}</div>
      </section><section><h4>${t("Risk")}</h4><div class="row-flex">${num("stopLossPct", "Stop loss %")}${num("takeProfitPct", "Take profit %")}${num("trailingStopPct", "Trailing stop %")}</div>
      </section><section><h4>${t("Money")}</h4><div class="row-flex">${num("initialCapital", "Starting capital")}${num("positionPct", "Position size %")}${num("feePct", "Fee % per side")}${num("slippagePct", "Slippage % per side")}${num("spreadPct", "Spread % (bid to ask)")}<button class="btn small" id="tSpread" title="${t("Read bid and ask from crypto exchanges or MOEX ISS")}">${t("Read spread")}</button></div>
      </section><section><h4>${t("Fills inside a bar")}</h4><div class="row-flex"><label class="field">${t("Stops and targets")}<select class="in" data-s="intrabar">${[
        ["worst", "Stop first when a bar touches both (cautious)"],
        ["ohlc", "TradingView's path: open, nearer extreme, far extreme, close"],
        ["magnifier", "Bar magnifier: real lower-timeframe bars inside each bar"],
      ]
        .map(
          ([v, label]) =>
            `<option value="${v}"${tState.settings.intrabar === v ? " selected" : ""}>${t(label)}</option>`,
        )
        .join("")}</select></label></div>
      </section><section><h4>${t("Your own data")}</h4><div class="row-flex"><button class="btn small" id="tImpBars">${t("Import bars (CSV)")}</button><button class="btn small" id="tImpSig">${t("Import signal (CSV)")}</button><input type="file" id="tImpFile" accept=".csv,.txt,text/csv" hidden></div>
      <p class="hint-text">${t("Bars: time, open, high, low, close, volume. Signals: time, position (1, 0, −1).")}</p>
      </section></div></div><div class="lab-body" id="tOut"></div></div>`;
    $("#strategyLab .subtabs").onclick = (e) => {
      const next = e.target.dataset.view;
      if (!next || next === view) return;
      view = next;
      updateView();
    };
    for (const id of ["#tRules", "#tProps"]) {
      $(id).oninput = invalidate;
      $(id).onchange = invalidate;
      $(id).onclick = (e) => {
        if (e.target.closest("[data-add],.x")) invalidate();
      };
    }
    if (tState.preset) $("#tPreset").value = tState.preset;
    for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"])
      bindRules(bottom.querySelector(`[data-g="${k}"]`));
    bottom.querySelectorAll("[data-add]").forEach((b) => {
      b.onclick = () => {
        bottom
          .querySelector(`[data-g="${b.dataset.add}"]`)
          .insertAdjacentHTML("beforeend", ruleHtml(defaultRule()));
      };
    });
    $("#tPreset").onchange = (e) => {
      const v = e.target.value;
      if (!v) return;
      const s = v.startsWith("ex:") ? EXAMPLE_STRATEGIES[v.slice(3)] : app.state.strategies[v.slice(3)];
      applyStrategy(s, v);
    };
    $("#tRun").onclick = runTester;
    $("#tJson").hidden = scripting;
    if (scripting) strategyEditor($("#jsEditor"),draft);
    for (const id of ["#tBuilder","#tJS"]) $(id).onclick = () => {
      if (scripting === (id === "#tJS")) return;
      readTester();
      invalidate();
      scripting = !scripting;
      tState.preset = "";
      renderTester();
    };
    let impKind = "bars";
    const pickFile = (kind) => {
      impKind = kind;
      $("#tImpFile").value = "";
      $("#tImpFile").click();
    };
    $("#tImpBars").onclick = () => pickFile("bars");
    $("#tImpSig").onclick = () => pickFile("signal");
    $("#tImpFile").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        app.toast(`${t("Reading file")} ${f.name}…`);
        const text = await f.text();
        const r = await (impKind === "bars" ? api.importBars(f.name, text) : api.importSignal(f.name, text));
        if (impKind === "bars") {
          const pane = app.active;
          if (pane && parseTf(pane.cfg.tf).seconds < parseTf(r.tf).seconds) pane.cfg.tf = r.tf;
          app.setSymbol(r.symbol);
          app.toast(
            `Imported ${r.bars.toLocaleString()} ${r.tf} bars as ${r.symbol}${r.skipped ? ` (skipped ${r.skipped} rows with no price)` : ""}. Pick any timeframe from ${r.tf} up.`,
          );
        } else {
          if (!(await app.importCustom(r.file))) return;
          invalidate();
          tState.preset = "";
          strategyToUi(r.strategy);
          tState.name = `Signal ${r.name}`;
          renderTester();
          app.toast(
            `Loaded your signal ${r.name}: ${r.changes.toLocaleString()} position changes. Open the bars it was made on, then press Run on chart.`,
          );
        }
      } catch (err) {
        app.toast(err.message, "err");
      }
    };
    $("#tSpread").onclick = async () => {
      const sym = app.active?.cfg.symbol;
      try {
        const r = await api.spread(sym);
        if (sym !== app.active?.cfg.symbol || !$("#tSpread")) return;
        invalidate();
        bottom.querySelector('[data-s="spreadPct"]').value = Number(r.spreadPct.toPrecision(2));
        app.toast(
          `${ticker(r.symbol)} on ${r.source}: bid ${fmtPrice(r.bid)}, ask ${fmtPrice(r.ask)}. Spread set to ${Number(r.spreadPct.toPrecision(2))}%.`,
        );
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
    $("#tSave").onclick = async () => {
      const name = await askText(t("Save strategy"));
      if (!name) return;
      saveStrategy(name, readTester());
    };
    $("#tJson").onclick = () => {
      const card = app.modal(
        "Strategy JSON",
        `<p class="hint-text">The same format your AI agent can write. Operands: numbers, price fields, indicator keys, or key.output.</p><textarea class="in" id="tJ" rows="22">${esc(JSON.stringify(readTester(), null, 2))}</textarea>`,
        {
          foot: `<button class="btn primary" id="tJOk">${t("Apply")}</button>`,
          wide: true,
        },
      );
      card.querySelector("#tJOk").onclick = () => {
        try {
          const s = JSON.parse(card.querySelector("#tJ").value);
          applyStrategy(s);
          app.closeModal();
        } catch (e) {
          app.toast(`${t("Invalid JSON")} · ${e.message}`, "err");
        }
      };
    };
    updateView();
  }

  async function runTester() {
    const p = app.active;
    if (!p?.bars.length || p.loading) return app.toast("The active chart has no data yet.", "err");
    const run = { pane: p, symbol: p.cfg.symbol, tf: p.cfg.tf, token: p.loadToken };
    const request = ++revision;
    let strat;
    try {
      if (scripting) $("#jsCheck").click();
      strat = readTester();
    } catch (e) {
      return app.toast(e.message, "err");
    }
    if (strat.kind !== "js" && !strat.entryLong.length && !strat.entryShort.length)
      return app.toast("Add at least one entry condition.", "err");
    try {
      const bars = p.bars.slice(0, p.replay ? p.replay.index + 1 : p.bars.length);
      let subBars = null;
      if (strat.intrabar === "magnifier") {
        const sec = parseTf(p.cfg.tf).seconds;
        const m = magnifierTf(sec, bars.at(-1).time - bars[0].time + sec);
        if (!m)
          app.toast(
            "This chart is already as fine as the bar magnifier goes, so it uses the OHLC path.",
          );
        else {
          app.toast(`${t("Loading bars for the bar magnifier")} · ${m.tf}…`);
          const span = bars.at(-1).time - bars[0].time + sec;
          const r = await api.candles(p.cfg.symbol, m.tf, Math.ceil(span / m.seconds) + 10);
          subBars = r.candles.filter((c) => c.time >= bars[0].time && c.time < bars.at(-1).time + sec);
        }
      }
      if (request !== revision || !sameRun(run, app.active)) return;
      pending?.abort();
      pending = new AbortController();
      if (strat.kind === "js") $("#jsStatus").textContent = t("Running…");
      const r = strat.kind === "js" ? await runJS({bars,strat,subBars,tf:run.tf,symbol:run.symbol},pending.signal)
        : backtest(bars, strat, { subBars });
      if (request !== revision || !sameRun(run, app.active) || !$("#tRun")) return;
      if ($("#jsStatus")) $("#jsStatus").textContent = t("Done");
      p.strategyVisuals = r.visuals ? {...r.visuals,bars} : null;
      lastResult = { ...r, ...run, bars: bars.slice(), strat, subBars };
      p.extraMarkers = r.trades.flatMap((t) => [
        {
          time: t.entryTime,
          position: t.side === "long" ? "belowBar" : "aboveBar",
          shape: t.side === "long" ? "arrowUp" : "arrowDown",
          color: t.side === "long" ? "#2962ff" : "#ff6d00",
          text: t.side === "long" ? "Buy" : "Short",
        },
        {
          time: t.exitTime,
          position: t.side === "long" ? "aboveBar" : "belowBar",
          shape: "circle",
          color: t.pnl >= 0 ? "#089981" : "#f23645",
          text: `${t.pnlPct >= 0 ? "+" : ""}${t.pnlPct.toFixed(1)}%`,
        },
      ]);
      p.render(false);
      view = "Overview";
      updateView();
    } catch (e) {
      if (request !== revision) return;
      if ($("#jsStatus")) {
        $("#jsStatus").className = "down";
        $("#jsStatus").textContent = e.message;
      }
      app.toast(e.message, "err");
    }
  }

  function showResult(r) {
    const out = $("#tOut");
    if (!out) return;
    const s = r.stats;
    const locale = document.documentElement.lang;
    const zone = app.settings.zone;
    const options = { timeZone: zone === "MSK" ? "Europe/Moscow" : zone === "UTC" ? "UTC" : undefined };
    const stamp = (time) => new Date(time * 1000).toLocaleString(locale, options);
    const date = (time) =>
      new Date(time * 1000).toLocaleDateString(
        locale,
        parseTf(r.tf).seconds >= 86400 ? { timeZone: "UTC" } : options,
      );
    const stat = (k, v, cls = "") =>
      `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${esc(v ?? "—")}</div></div>`;
    const pc = (v) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v}%`);
    out.scrollTop = 0;
    out.innerHTML = `<div class="result-head">
    <strong>${esc(ticker(r.symbol))} · ${esc(r.tf)}</strong>
    <span class="hint-text">${r.bars.length} ${t("bars")} · ${date(r.bars[0].time)} – ${date(r.bars.at(-1).time)}</span>
    <span class="spacer"></span><button class="btn small" id="tCsv">${t("Export trades (CSV)")}</button><button class="btn small" id="tClear">${t("Clear chart marks")}</button></div>`;
    $("#tCsv").onclick = () => download(`${ticker(r.symbol)}-${r.tf}-trades.csv`, tradesCsv(r.trades));
    $("#tClear").onclick = () => {
      r.pane.extraMarkers = [];
      r.pane.strategyVisuals = null;
      r.pane.render(false);
    };
    if (view === "Overview" && r.logs?.length)
      out.insertAdjacentHTML("beforeend", `<details><summary>${t("Strategy log")} (${r.logs.length})</summary><pre>${esc(r.logs.join("\n"))}</pre></details>`);
    if (view === "Quant checks") {
      out.insertAdjacentHTML("beforeend", `<div id="tQuant"></div>`);
      mountQuantChecks($("#tQuant"), r);
      return;
    }
    if (view === "Trades") {
      out.insertAdjacentHTML(
        "beforeend",
        `<table class="t"><thead><tr>${["Side", "Entry", "Exit", "Entry price", "Exit price", "P&L %", "Bars", "Exit reason"].map((h) => `<th>${t(h)}</th>`).join("")}</tr></thead><tbody></tbody></table>`,
      );
      let offset = 0;
      const more = document.createElement("button");
      more.className = "btn small";
      more.textContent = t("Show more");
      out.append(more);
      more.onclick = () => {
        const rows = r.trades
          .slice(Math.max(0, r.trades.length - offset - 300), r.trades.length - offset)
          .reverse();
        $("tbody", out).insertAdjacentHTML(
          "beforeend",
          rows
            .map(
              (tr) =>
                `<tr><td>${esc(t(tr.side))}</td><td>${stamp(tr.entryTime)}</td><td>${stamp(tr.exitTime)}</td><td>${fmtPrice(tr.entryPrice)}</td><td>${fmtPrice(tr.exitPrice)}</td><td class="${tr.pnl >= 0 ? "up" : "down"}">${fmtPct(tr.pnlPct)}</td><td>${esc(tr.bars)}</td><td>${esc(t(tr.exitReason))}</td></tr>`,
            )
            .join(""),
        );
        offset += rows.length;
        more.hidden = offset >= r.trades.length;
      };
      more.click();
      return;
    }
    if (view === "Overview" || view === "Statistics") {
      const metrics = [
        ["Net profit", pc(s.netProfitPct), s.netProfitPct >= 0 ? "up" : "down"],
        ["Buy and hold", pc(s.buyHoldPct)],
        ["Max drawdown", pc(-s.maxDrawdownPct), "down"],
        ["Trades", s.totalTrades],
        ["Win rate", s.winRatePct == null ? "—" : s.winRatePct + "%"],
        ["Sharpe", s.sharpe],
        ["Profit factor", s.profitFactor],
        ["Sortino", s.sortino],
        ["Avg trade", pc(s.avgTradePct)],
        ["Time in market", s.exposurePct + "%"],
        ["CAGR", pc(s.cagrPct)],
        ["Avg win", pc(s.avgWinPct)],
        ["Avg loss", pc(s.avgLossPct)],
        ["Largest win", fmtPrice(s.largestWin)],
        ["Largest loss", fmtPrice(s.largestLoss)],
        ["Profit", fmtPrice(s.netProfit)],
      ];
      out.insertAdjacentHTML(
        "beforeend",
        `<div class="stats">${metrics
          .slice(0, view === "Overview" ? 6 : metrics.length)
          .map(([k, v, c]) => stat(t(k), v, c))
          .join("")}</div>`,
      );
      if (view === "Statistics") {
        out.insertAdjacentHTML("beforeend", `<p class="hint-text">${esc(timings(r))}</p>`);
        return;
      }
    }
    const dd = view === "Drawdown";
    out.insertAdjacentHTML(
      "beforeend",
      `<div class="equity ${view === "Overview" ? "summary" : ""}" id="tEq"></div>`,
    );
    const el = $("#tEq");
    equityChart = LW.createChart(el, {
      autoSize: true,
      layout: {
        background: { type: "solid", color: css("--bg") },
        textColor: css("--text"),
        fontSize: 10,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: css("--grid") },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: parseTf(r.tf).seconds < 86400 },
    });
    const eq = equityChart.addSeries(LW.AreaSeries, {
      lineColor: css(dd ? "--down" : "--accent"),
      priceFormat: dd ? { type: "percent" } : { type: "price", precision: 2, minMove: 0.01 },
      topColor: dd ? "rgba(240,82,96,.25)" : "rgba(59,130,246,.25)",
      bottomColor: "rgba(41,98,255,0)",
      lineWidth: 2,
      title: t(dd ? "Drawdown" : "Strategy"),
    });
    const points = dd ? drawdown(r.equity) : r.equity;
    eq.setData(points.map(({ time, value }) => ({ time: r.pane.toChart(time), value })));
    if (!dd) {
      const bh = equityChart.addSeries(LW.LineSeries, {
        color: "#787b86",
        lineWidth: 1,
        title: t("Buy and hold"),
        priceLineVisible: false,
      });
      const c0 = r.bars[0].close;
      bh.setData(
        r.bars.map((b) => ({
          time: r.pane.toChart(b.time),
          value: (r.strat.initialCapital * b.close) / c0,
        })),
      );
    }
    equityChart.timeScale().fitContent();
  }

  const snapshot = () => ({ preset: tState.preset, strategy: readTester() });
  return { renderTester, cleanup, changedPane, readTester, applyStrategy, saveStrategy, snapshot };
}
