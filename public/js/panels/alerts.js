import { api, esc, fmtPrice, ticker } from "../api.js";
import { BY_ID } from "../../lib/indicators.js";
import {
  PRICE,
  OP_LABEL,
  outputsOf,
  ruleHtml,
  bindRules,
  readRules,
  compileRules,
} from "../components/rules.js";
import { $, icon } from "../components/ui.js";
import { openSymbolBrowser } from "../symbol-browser.js";
import { t } from "../i18n.js";
export function alertsPanel(app, side, showSide) {
  // ======================= ALERTS =======================
  async function renderAlerts() {
    side.innerHTML = `<div class="pad row-flex"><button class="btn primary" id="alNew">${t("New alert")}</button><button class="btn" id="alPerm">${t("Desktop notifications")}</button></div><div id="alList"></div><h4 class="pad" style="margin:0;padding-bottom:0">${t("Recent")}</h4><div id="alLog"></div>`;
    $("#alNew").onclick = () => openAlertDialog();
    const perm = $("#alPerm");
    if (!("Notification" in window) || Notification.permission === "granted") perm.remove();
    else perm.onclick = () => Notification.requestPermission().then(() => renderAlerts());
    let list = [],
      log = [];
    try {
      [list, log] = await Promise.all([api.alerts.list(), api.alerts.history()]);
    } catch {
      /* storage unavailable */
    }
    if (!$("#alList")) return;
    $("#alList").innerHTML =
      list
        .map(
          (a) =>
            `<div class="card" data-id="${a.id}"><div class="top"><div><b>${a.watchlist ? `Watchlist: ${esc(a.watchlist)}` : esc(ticker(a.symbol))}</b> <span class="muted">${esc(a.tf)}</span><div>${esc(describeAlert(a))}</div><div class="sub">${t(a.active ? "Active" : "Stopped")} · ${t({ once: "only once", oncePerBar: "once per bar", oncePerBarClose: "once per bar close" }[a.trigger] || a.trigger)}${a.webhook ? " · webhook" : ""}${a.fired ? ` · fired ${a.fired}x` : ""}</div></div><div class="row-flex" style="flex-wrap:nowrap"><button class="btn small" data-act="toggle">${t(a.active ? "Stop alert" : "Restart")}</button><button class="btn small danger" data-act="del">${t("Delete")}</button></div></div></div>`,
        )
        .join("") ||
      `<div class="pad hint-text">${t("No alerts yet. Keep this tab open to check conditions.")}</div>`;
    $("#alLog").innerHTML =
      log
        .slice(0, 30)
        .map(
          (e) =>
            `<div class="card"><div>${esc(e.text)}</div><div class="sub">${new Date(e.at).toLocaleString(document.documentElement.lang)}${e.webhook ? ` · webhook ${esc(e.webhook)}` : ""}</div></div>`,
        )
        .join("") || `<div class="pad hint-text">${t("Nothing has fired yet.")}</div>`;
    $("#alList").onclick = async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const id = btn.closest("[data-id]").dataset.id;
      const a = list.find((x) => x.id === id);
      if (btn.dataset.act === "del") await api.alerts.remove(id);
      if (btn.dataset.act === "toggle")
        await api.alerts.update(id, {
          active: !a.active,
          lastBar: null,
          lastBars: {},
        });
      renderAlerts();
    };
  }
  function describeAlert(a) {
    if (a.message) return a.message;
    const name = (x) => {
      if (typeof x === "number") return fmtPrice(x);
      if (PRICE.includes(x)) return x === "close" ? "Price" : x;
      const [k, out] = String(x).split(".");
      const s = a.indicators?.[k];
      const def = BY_ID[s?.id];
      return def
        ? `${def.name.replace(/ \(.*\)$/, "")} ${Object.values(s.params || {}).join(" ")}${out && outputsOf(def).length > 1 ? ` ${out}` : ""}`
        : x;
    };
    const conds = a.conditions?.length ? a.conditions : [{ left: a.left, op: a.op, right: a.right }];
    const nm = (x) => (x && typeof x === "object" && x.line ? "your drawn line" : name(x));
    return conds
      .map((c) => `${nm(c.left)} ${OP_LABEL[c.op] || c.op} ${nm(c.right)}`)
      .join(a.match === "any" ? " or " : " and ");
  }
  function openAlertDialog(preset = {}) {
    const p = app.active;
    const price = preset.price ?? p?.shown.at(-1)?.close ?? 0;
    const rules = preset.rules || [
      preset.rule || {
        left: { kind: "price", field: "close" },
        op: "crossesAbove",
        right: { kind: "value", v: Number(price.toPrecision(6)) },
      },
    ];
    const card = app.modal(
      "Create alert",
      `<div class="form-grid">
        <div class="field">
          <label for="aSym">${t("Symbol")}</label>
          <div class="alert-symbol">
            <input id="aSym" value="${esc(preset.symbol || p?.cfg.symbol || "")}">
            <button type="button" class="btn" id="aBrowse" aria-haspopup="dialog"
              title="${t("Symbol search")}" aria-label="${t("Symbol search")}">${icon("search")}</button>
          </div>
        </div>
        <label class="field">${t("Check")}<select id="aScope"><option value="">${t("Just this symbol")}</option>${Object.keys(
        app.state.watchlists || {},
      )
        .map((n) => `<option value="${esc(n)}">${t("Every symbol on")} ${esc(n)}</option>`)
        .join(
          "",
        )}</select></label><label class="field">${t("Timeframe")}<input id="aTf" value="${esc(p?.cfg.tf || "1h")}"></label></div>
      <h4>${t("Conditions")}</h4><div class="rules" id="aRule">${rules.map(ruleHtml).join("")}</div>
      <div class="row-flex"><button class="btn small" id="aAdd">${t("+ Condition")}</button><label class="field" style="flex-direction:row;align-items:center;gap:6px">${t("Fire when")}<select id="aMatch"><option value="all">${t("all are true")}</option><option value="any">${t("any is true")}</option></select></label><span class="hint-text">${t("Up to 5.")}</span></div>
      <div class="form-grid"><label class="field">${t("Trigger")}<select id="aTrig"><option value="once">${t("Only once")}</option><option value="oncePerBar">${t("Once per bar")}</option><option value="oncePerBarClose">${t("Once per bar close")}</option></select></label><label class="field">${t("Message (optional)")}<input id="aMsg" placeholder="BTC broke out"></label></div>
      <h4>${t("Also send to (optional)")}</h4><div class="row-flex"><input class="in" id="aHook" placeholder="https://…" style="flex:1"><button class="btn" id="aTest">${t("Test")}</button></div>
      <p class="hint-text">${t("Keep this tab open for alerts. Background timers may slow down. Webhooks require HTTPS and CORS.")}</p>`,
      {
        foot: `<button class="btn primary" id="aOk">${t("Create alert")}</button>`,
        wide: true,
      },
    );
    card.querySelector("#aBrowse").onclick = () =>
      openSymbolBrowser(app, {
        nested: true,
        action: "Select",
        onPick: (symbol) => {
          card.querySelector("#aSym").value = symbol;
        },
      });
    bindRules(card.querySelector("#aRule"));
    card.querySelector("#aAdd").onclick = () => {
      const box = card.querySelector("#aRule");
      if (box.querySelectorAll(".rule").length >= 5)
        return app.toast("An alert can have up to 5 conditions.");
      box.insertAdjacentHTML(
        "beforeend",
        ruleHtml({
          left: { kind: "price", field: "close" },
          op: ">",
          right: { kind: "value", v: Number(price.toPrecision(6)) },
        }),
      );
    };
    card.querySelector("#aTest").onclick = async () => {
      try {
        await api.alerts.sendWebhook(card.querySelector("#aHook").value.trim(), "Quant Terminal test", {});
        app.toast("Test message sent.");
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
    card.querySelector("#aOk").onclick = async () => {
      const rs = readRules(card.querySelector("#aRule"));
      if (!rs.length) return app.toast("Add a condition.", "err");
      const c = compileRules({ rules: rs });
      try {
        const watchlist = card.querySelector("#aScope").value;
        await api.alerts.add({
          symbol: card.querySelector("#aSym").value.trim(),
          watchlist: watchlist || undefined,
          tf: card.querySelector("#aTf").value.trim(),
          left: c.rules[0].left,
          op: c.rules[0].op,
          right: c.rules[0].right,
          conditions: c.rules,
          match: card.querySelector("#aMatch").value,
          indicators: c.indicators,
          trigger: card.querySelector("#aTrig").value,
          message: card.querySelector("#aMsg").value.trim(),
          webhook: card.querySelector("#aHook").value.trim(),
        });
        app.closeModal();
        app.toast("Alert created.");
        if ("Notification" in window && Notification.permission === "default")
          Notification.requestPermission();
        showSide("alerts");
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
  }

  return { renderAlerts, openAlertDialog };
}
