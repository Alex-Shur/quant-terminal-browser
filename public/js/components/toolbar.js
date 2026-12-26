import { unverifiedMOEX } from "../../browser/sources.js";
import { passportHint } from "./connections.js";
import { $, icon, menu, popup } from "./ui.js";
import { t } from "../i18n.js";
import { drawingSettings } from "./drawing-settings.js";
import { library } from "./workspaces.js";
import { exportTerminal, importTerminal } from "../terminal-backup.js";
import { esc, ticker } from "../api.js";
import { parseTf } from "../../lib/series.js";
import { timeLeft } from "./metrics.js";

const defaults = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];
const accessLabels = {
  granted: "Real time",
  delayed: "15 min delay",
  unknown: "Access unknown",
  forbidden: "Access denied",
  unavailable: "No connection",
};
const intervals = [
  "1s",
  "5s",
  "15s",
  "30s",
  "1m",
  "3m",
  "5m",
  "10m",
  "15m",
  "30m",
  "45m",
  "1h",
  "2h",
  "3h",
  "4h",
  "6h",
  "12h",
  "1D",
  "1W",
  "1M",
];
const actions = [
  ["chartType", "chart-candlestick", "Chart type"],
  ["indicatorsBtn", "chart-no-axes-combined", "Indicators", true],
  ["alertBtn", "bell", "Alert", true],
  ["layoutSel", "layout-grid", "Layout"],
  ["compareBtn", "circle-plus", "Compare", true],
  ["replayBtn", "history", "Replay", true],
  ["templates", "bookmark", "Chart templates"],
  ["exportBtn", "download", "Export"],
  ["importBtn", "folder-open", "Import full terminal"],
  ["settingsBtn", "settings", "Settings"],
  ["fullscreen", "maximize", "Fullscreen"],
  ["themeBtn", "moon", "Light / dark"],
  ["logBtn", "chart-candlestick", "Logarithmic price scale"],
  ["syncSymbol", "panels-top-left", "Sync symbols"],
];

function timeframes(app) {
  const current = app.active.cfg.tf;
  const fast = app.settings.quick || defaults;
  const all = [...new Set([...intervals, ...fast, current])];
  const { box, close } = popup(
    $("#tfMenu"),
    `
 <div class="tf-choices">${all
   .map(
     (tf) => `<div><button data-tf="${esc(tf)}" class="${current === tf ? "on" : ""}">${esc(tf)}</button>
 <button title="${t("Pin timeframe")}" data-pin="${esc(tf)}" aria-pressed="${fast.includes(tf)}">${icon("star")}</button></div>`,
   )
   .join("")}</div>
 <form class="row-flex"><input id="tfCustom" class="in grow" placeholder="7m, 2h, 3D, 2W, 3M" required><button class="btn primary">${t("Apply")}</button></form>`,
    "tf-popup",
  );
  box.onclick = (e) => {
    const pin = e.target.closest("[data-pin]")?.dataset.pin,
      tf = e.target.dataset.tf;
    if (pin) {
      if (!fast.includes(pin) && fast.length >= 8) return app.toast(t("Pin up to eight intervals."));
      app.settings.quick = fast.includes(pin) ? fast.filter((v) => v !== pin) : [...fast, pin];
      app.persist();
      app.syncToolbar();
      close();
      timeframes(app);
    }
    if (tf) {
      close();
      app.setTf(tf);
    }
  };
  $("form", box).onsubmit = (e) => {
    e.preventDefault();
    const v = $("#tfCustom").value.trim().replace(/d$/, "D").replace(/w$/, "W");
    try {
      const { n, unit, seconds } = parseTf(v);
      if (!Number.isSafeInteger(seconds)) throw Error(t("Invalid interval"));
      close();
      app.setTf(n + unit);
    } catch (err) {
      app.toast(err.message, "err");
    }
  };
}

function layouts(app, parent) {
  const entries = [
    ["1", 1, 1],
    ["2v", 2, 1],
    ["2h", 1, 2],
    ["3", 2, 2],
    ["4", 2, 2],
    ["6", 3, 2],
    ["8", 4, 2],
    ["16", 4, 4],
  ];
  const { box, close } = popup(
    parent,
    entries
      .map(
        ([key, x, y]) =>
          `<button data-layout="${key}" aria-pressed="${app.state.layout === key}" title="${key}"><span style="grid-template-columns:repeat(${x},1fr);grid-template-rows:repeat(${y},1fr)">${"<i></i>".repeat(key === "3" ? 3 : x * y)}</span>${key}</button>`,
      )
      .join(""),
    "layouts",
  );
  box.onclick = (e) => {
    const key = e.target.closest("button")?.dataset.layout;
    if (key) {
      close();
      app.setLayout(key);
    }
  };
}

export function buildToolbar(app, types) {
  const strip = $("#actions"),
    overflow = $("#overflow"),
    more = $("#more");
  const buttons = actions.map(([id, glyph, label, caption]) => {
    const b = document.createElement("button");
    b.id = id;
    b.className = "tb" + (caption ? " caption" : "");
    b.title = t(label);
    b.innerHTML = icon(glyph) + "<span>" + t(label) + "</span>";
    return b;
  });
  function arrange() {
    overflow.classList.add("hidden");
    const available = innerWidth - strip.offsetLeft - 104;
    let width = 0;
    // Use measured widths so translated labels and pinned intervals can share the toolbar.
    strip.replaceChildren(...buttons);
    const widths = buttons.map((b) => b.offsetWidth + 3 + (b.id === "layoutSel" ? 12 : 0));
    buttons.forEach((b, i) => {
      width += widths[i];
      if (width > available || i >= 12) overflow.append(b);
    });
  }
  arrange();
  function pin(id, glyph) {
    $(id).innerHTML = icon(glyph);
  }
  pin("#spaces", "layers-2");
  pin("#sideToggle", "panel-right");
  pin("#more", "ellipsis");
  pin("#closeSide", "x");
  pin("#bottomToggle", "chevron-down");
  pin("#bottomMax", "expand");
  $("#spaces").onclick = () => library(app);
  $("#templates").onclick = () => library(app, true);
  more.onclick = () => overflow.classList.toggle("hidden");
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#more,#overflow")) overflow.classList.add("hidden");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") overflow.classList.add("hidden");
  });
  overflow.onclick = () => overflow.classList.add("hidden");
  const anchor = (b) => (overflow.contains(b) ? more : b);
  $("#tfMenu").onclick = () => timeframes(app);
  $("#tfButtons").onclick = (e) => {
    if (e.target.dataset.tf) app.setTf(e.target.dataset.tf);
  };
  $("#layoutSel").onclick = (e) => layouts(app, anchor(e.currentTarget));
  $("#chartType").onclick = (e) =>
    menu(
      anchor(e.currentTarget),
      types.map(([key, label]) => [
        label,
        () => {
          app.active.cfg.type = key;
          app.active.render(true);
          app.persist();
          app.syncToolbar();
        },
        key === app.active.cfg.type ? "check" : null,
      ]),
    );
  const file = $("#terminalFile");
  $("#importBtn").onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files[0];
    file.value = "";
    importTerminal(app, selected);
  };
  $("#exportBtn").onclick = (e) =>
    menu(anchor(e.currentTarget), [
      [
        "Download chart image",
        () => app.active.screenshot().toBlob((blob) => app.saveImage(blob)),
        "camera",
      ],
      ["Export chart data (CSV)", () => app.exportCsv(), "table-2"],
      [],
      ["Export full terminal", () => exportTerminal(app), "download"],
      ["Import full terminal", () => file.click(), "folder-open"],
    ]);
  $("#syncSymbol").onclick = () => {
    app.settings.syncSymbol = !app.settings.syncSymbol;
    app.persist();
    app.syncToolbar();
  };
  $("#fullscreen").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (err) {
      app.toast(err.message, "err");
    }
  };
  document.addEventListener("fullscreenchange", () =>
    $("#fullscreen").classList.toggle("on", !!document.fullscreenElement),
  );
  $("#zoneBtn").onclick = (e) =>
    menu(
      e.currentTarget,
      ["Local", "UTC", "MSK"].map((zone) => [
        zone,
        () => {
          Object.assign(app.settings, { zone, utc: zone === "UTC" });
          app.panes.forEach((p) => p.render(false));
          app.persist();
          tick();
        },
      ]),
    );
  function tick() {
    const p = app.active;
    if (!p) return;
    const zone = app.settings.zone;
    const date = new Date();
    const clock = (ms) =>
      new Date(ms).toLocaleTimeString("en-GB", {
        timeZone: zone === "MSK" ? "Europe/Moscow" : zone === "UTC" ? "UTC" : undefined,
      });
    const duration = parseTf(p.cfg.tf).seconds;
    const left =
      !p.loading && !p.replay && !p.cachedAt && duration < 86400
        ? timeLeft(p.bars.at(-1)?.time, duration, date / 1000)
        : "";
    $("#countdown").textContent = left ? t("Close in") + " " + left : "";
    $("#feed").textContent = p.replay
      ? t("Replay")
      : p.loading
        ? t("Loading…")
        : !p.bars.length
          ? t("No data")
          : p.cachedAt
            ? t("Saved history")
            : p.provider || "—";
    const unverified =
      unverifiedMOEX &&
      p.provider === "MOEX ISS" &&
      !p.replay &&
      !p.loading &&
      !p.cachedAt &&
      p.bars.length;
    if (unverified) $("#feed").textContent += " ⚠";
    $("#feed").title = unverified
      ? t("Local test proxy. MOEX certificate not verified.") + " · " + t("Refresh chart")
      : t("Refresh chart");
    const access =
      !p.loading && !p.replay && !p.cachedAt && p.moexAccess
        ? navigator.onLine
          ? p.moexAccess
          : "unavailable"
        : "";
    $("#feed").dataset.access = access;
    if (access) {
      $("#feed").textContent = "MOEX · " + t(accessLabels[access]);
      $("#feed").title = "MOEX Passport · " + passportHint(access) + " · " + t("Refresh chart");
    }
    $("#feed").classList.toggle("cached", !!p.cachedAt);
    $("#updated").title =
      p.provider === "MOEX ISS" && !access
        ? t("Time of the last successful refresh. Public MOEX prices may be delayed.")
        : "";
    $("#updated").textContent =
      p.updatedAt && !p.replay
        ? `${p.cachedAt ? new Date(p.cachedAt).toLocaleDateString(document.documentElement.lang) : t("Updated")} ${clock(p.updatedAt)} · ${t("Candles on chart")} ${p.bars.length.toLocaleString(document.documentElement.lang)}`
        : "";
    $("#zoneBtn").textContent = clock(date) + " " + t(zone);
  }
  $("#feed").onclick = () => app.active?.load({ keepView: true });
  setInterval(tick, 1000);
  window.addEventListener("resize", arrange);
  document.fonts.ready.then(arrange);
  return () => {
    buttons.forEach((b, i) => {
      $("span", b).textContent = b.title = t(actions[i][2]);
    });
    const tf = app.active.cfg.tf,
      fast = app.settings.quick || defaults;
    $("#tfButtons").innerHTML = fast
      .map((v) => `<button data-tf="${esc(v)}" class="${v === tf ? "active" : ""}">${esc(v)}</button>`)
      .join("");
    $("#tfMenu").innerHTML =
      `<span class="${fast.includes(tf) ? "tf-selected" : ""}">${esc(tf)}</span>${icon("chevron-down")}`;
    $("#symbolBtn").innerHTML =
      icon("search") + `<span id="symbolLabel">${esc(ticker(app.active.cfg.symbol))}</span>`;
    $("#syncSymbol").classList.toggle("on", !!app.settings.syncSymbol);
    $("#chartType").title = t(types.find(([k]) => k === app.active.cfg.type)?.[1] || "Chart type");
    tick();
    arrange();
  };
}

export function chartMenu(app, e) {
  const pane = app.active;
  const ind = pane.indicatorAt(e);
  const rect = pane.chartEl.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const item = pane.chartEl.contains(e.target) && x >= 0 && x <= pane.chart.timeScale().width() &&
    y >= 0 && y <= pane.chart.panes()[0].getHeight() && pane.drawings.hitTest(x, y);
  if (item) {
    pane.drawings.selected = item;
    pane.drawings.update();
  }
  menu(e, [
    ...(item ? [["Drawing settings", () => drawingSettings(app, pane, item), "sliders-horizontal"]] : []),
    ...(ind ? [[t("Indicator settings") + " · " + pane.indicatorLabel(ind), () => {
        if (pane.cfg.indicators.includes(ind)) app.openIndicatorSettings(pane, ind);
      }, "sliders-horizontal"]] : []),
    ...(item || ind ? [[]] : []),
    ["Symbol search", () => app.openSymbolSearch(), "search"],
    ["Indicators", () => app.openIndicatorPicker(), "chart-no-axes-combined"],
    ["Create alert", () => app.panels.openAlertDialog(), "bell"],
    [
      "Add to watchlist",
      app.panels.watchlistActions(pane.cfg.symbol),
      "list-plus",
    ],
    ["Fit data", () => pane.chart.timeScale().fitContent(), "expand"],
    ["Chart templates", () => library(app, true), "layers-2"],
    [item || ind ? "Terminal settings" : "Settings", () => app.openSettings(), "settings"],
  ]);
}
