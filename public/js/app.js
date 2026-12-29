import { askConfirmation } from "./components/confirmation.js";
import { sourceSettingsHtml, bindSourceSettings } from "./components/connections.js";
import { openSymbolBrowser } from "./symbol-browser.js";
import { openHowTo } from "./components/howto.js";
import { plotSettings, bindPlotPreviews, savePlotSettings } from "./components/indicator-style.js";
import { chartColorField, bindColorPickers, validateColors } from "./components/color-picker.js";
import { mountInstrumentTabs } from "./components/instrument-tabs.js";
import { buildToolbar, chartMenu } from "./components/toolbar.js";
import { icon } from "./components/ui.js";
import { setLanguage, t, translatePage } from "./i18n.js";
import { api, download, esc, ticker, exchange } from "./api.js";
import { ChartPane, CHART_TYPES, newUid } from "./chart.js";
import { TOOLS } from "./drawings.js";
import { INDICATORS, BY_ID, compute } from "../lib/indicators.js";
import { parseTf, toCsv, MAX_BARS } from "../lib/series.js";
import { LOOK_DEFAULTS } from "../lib/look.js";
import { initPanels } from "./panels.js";
import { takeRestoredSession } from "./ai/chat-sessions.js";

const $ = (s, el = document) => el.querySelector(s);
const LAYOUTS = { 1: 1, "2v": 2, "2h": 2, 3: 3, 4: 4, 6: 6, 8: 8, 16: 16 };
const DEFAULT_WATCHLISTS = {
  Main: [
    "BINANCE:BTCUSDT",
    "BINANCE:ETHUSDT",
    "BINANCE:SOLUSDT",
    "US:AAPL",
    "US:NVDA",
    "US:SPY",
    "US:QQQ",
    "FX:EURUSD",
  ],
  MOEX: ["MOEX:SBER", "MOEX:GAZP", "MOEX:LKOH", "MOEX:GMKN", "MOEX:IMOEX"],
};

class App {
  constructor() {
    this.panes = [];
    this.active = null;
    this.tool = "cursor";
    this.prices = {};
    this.priceListeners = new Set();
    this.saveTimer = null;
  }

  async init() {
    const state = api.store.read("state", {});
    let restored;
    if (state.resumeBackup) {
      restored = await takeRestoredSession();
      delete state.resumeBackup;
      api.store.write("state", state);
    }
    this.state = {
      layout: "1",
      panes: [
        {
          symbol: "MOEX:SBER",
          tf: "1h",
          type: "candles",
          indicators: [
            { uid: newUid(), id: "ema", params: { length: 21 } },
            { uid: newUid(), id: "rsi", params: {} },
          ],
        },
      ],
      watchlists: DEFAULT_WATCHLISTS,
      activeWatchlist: "MOEX",
      drawings: {},
      settings: {},
      paper: null,
      strategies: {},
      ...state,
    };
    this.settings = {
      theme: "dark",
      volume: true,
      bars: 3000,
      utc: false,
      stayInDrawMode: false,
      syncCrosshair: false,
      ...this.state.settings,
    };
    this.settings.zone ||= this.settings.utc ? "UTC" : "Local";
    this.settings.language ||= navigator.language.startsWith("ru") ? "ru" : "en";
    setLanguage(this.settings.language);
    translatePage();
    document.documentElement.dataset.density = this.settings.density || "normal";
    this.state.settings = this.settings;
    document.documentElement.dataset.theme = this.settings.theme;
    await this.loadCustomIndicators();
    this.tabStrip = mountInstrumentTabs(this);
    this.buildToolbar();
    this.buildDrawbar();
    this.setLayout(this.state.layout, false, restored?.panels.views);
    this.panels = initPanels(this, restored);
    window.addEventListener("pagehide", () => this.flushSave());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.flushSave(); });
    window.addEventListener("online", () => {
      this.checkHealth();
      for (const pane of this.panes) if (pane.cachedAt || !pane.bars.length) pane.load();
    });
    window.addEventListener("offline", () => this.checkHealth());
    this.bindKeys();
    this.listenAlerts();
    this.checkHealth();
    setInterval(() => this.checkHealth(), 60000);
  }

  // ---------- persistence ----------
  persist() {
    if (this.restoring) return;
    this.state.panes = this.panes.map((p) => p.tabs.config());
    this.state.active = this.panes.indexOf(this.active);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSave(), 400);
  }
  flushSave() {
    if (this.restoring || this.saveTimer === null) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      api.store.write("state", this.state);
    } catch (e) {
      this.toast(t("Could not save settings") + " · " + e.message, "err");
    }
  }
  getDrawings(symbol) {
    return structuredClone(this.state.drawings[symbol] || []);
  }
  saveDrawings(symbol, items) {
    this.state.drawings[symbol] = items.map(({ id, type, points, text, color, rr, width, style, opacity, label }) => ({
      id,
      type,
      points,
      text,
      color,
      rr,
      width,
      style,
      opacity,
      label,
    }));
    for (const p of this.panes)
      if (p.cfg.symbol === symbol && p.drawings.items !== items)
        p.drawings.setItems(this.getDrawings(symbol));
    this.persist();
  }

  // ---------- custom indicators ----------
  async loadCustomIndicators() {
    try {
      const list = await api.custom.list();
      for (const c of list) await this.importCustom(c.file);
    } catch {
      /* none */
    }
  }
  async importCustom(file) {
    try {
      return await api.custom.load(file);
    } catch (e) {
      this.toast(`Custom indicator ${file} failed to load: ${e.message}`, "err");
      return null;
    }
  }

  // ---------- layout ----------
  setLayout(layout, save = true, views) {
    const count = LAYOUTS[layout] || 1;
    this.state.layout = String(layout);
    const grid = $("#grid");
    grid.dataset.count = count;
    const cols = {
      1: "1fr",
      2: layout === "2h" ? "1fr" : "1fr 1fr",
      3: "2fr 1fr",
      4: "1fr 1fr",
      6: "1fr 1fr 1fr",
      8: "1fr 1fr 1fr 1fr",
      16: "repeat(4, 1fr)",
    }[count];
    const rows = {
      1: "1fr",
      2: layout === "2h" ? "1fr 1fr" : "1fr",
      3: "1fr 1fr",
      4: "1fr 1fr",
      6: "1fr 1fr",
      8: "1fr 1fr",
      16: "repeat(4, 1fr)",
    }[count];
    grid.style.gridTemplateColumns = cols;
    grid.style.gridTemplateRows = rows;
    const cfgs = this.panes.length ? this.panes.map((p) => p.cfg) : this.state.panes;
    while (this.panes.length > count) this.panes.pop().destroy();
    const tfs = ["1D", "4h", "1h", "15m", "1W", "5m", "30m", "2h"];
    for (let i = 0; i < count; i++) {
      if (this.panes[i]) continue;
      const el = document.createElement("div");
      el.className = "pane";
      grid.appendChild(el);
      const base = cfgs[i] || {
        ...structuredClone(cfgs[0] || {}),
        tf: tfs[i % tfs.length],
        indicators: [],
      };
      const pane = new ChartPane(this, el, base);
      this.panes.push(pane);
      const view = pane.tabs.restoreViews(views?.[i]);
      pane.load(view ? { tab: { view } } : undefined);
    }
    [...grid.children].forEach((el) => {
      if (!this.panes.some((p) => p.el === el)) el.remove();
    });
    if (count === 3) this.panes[0].el.style.gridRow = "span 2";
    else if (this.panes[0]) this.panes[0].el.style.gridRow = "";
    this.setActive(this.panes[Math.min(this.state.active ?? 0, count - 1)] || this.panes[0]);
    this.syncToolbar();
    if (save) this.persist();
  }

  setActive(pane) {
    if (!pane || this.active === pane) return;
    this.active?.el.classList.remove("active");
    this.active = pane;
    pane.el.classList.add("active");
    this.syncToolbar();
    this.panels?.onActiveChange?.();
  }

  onPaneLoaded(pane) {
    if (pane === this.active) {
      this.syncToolbar();
      this.panels?.onActiveChange?.();
    }
  }

  // ---------- toolbar ----------
  buildToolbar() {
    this.updateToolbar = buildToolbar(this, CHART_TYPES);
    $("#howToBtn").onclick = () => openHowTo(this);
    $("#symbolBtn").onclick = () => this.openSymbolSearch();
    $("#indicatorsBtn").onclick = () => this.openIndicatorPicker();
    $("#compareBtn").onclick = () =>
      this.openSymbolSearch(
        "",
        (sym) => {
          this.active.cfg.compare.push(sym);
          this.persist();
          this.active.load({ keepView: true });
        },
        "Compare with…",
      );
    $("#replayBtn").onclick = () => {
      if (this.active.replay) return this.active.stopReplay();
      this.setTool("replay-pick");
      this.toast("Click the bar you want replay to start from.");
    };
    $("#alertBtn").onclick = () => this.panels.openAlertDialog();
    $("#logBtn").onclick = () => {
      this.active.cfg.log = !this.active.cfg.log;
      this.active.render(false);
      this.syncToolbar();
      this.persist();
    };
    $("#themeBtn").onclick = () => {
      this.settings.theme = this.settings.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = this.settings.theme;
      this.panes.forEach((p) => p.applyTheme());
      this.panels.onTheme?.();
      this.persist();
    };
    $("#settingsBtn").onclick = () => this.openSettings();
  }

  saveImage(blob) {
    if (blob) download(`${ticker(this.active.cfg.symbol)}-${this.active.cfg.tf}.png`, blob);
  }
  chartMenu(e) {
    chartMenu(this, e);
  }
  syncToolbar() {
    const p = this.active;
    if (!p) return;
    this.updateToolbar();
    this.tabStrip.update();
    $("#logBtn").classList.toggle("on", !!p.cfg.log);
    $("#replayBtn").classList.toggle("on", !!p.replay);
  }

  setTf(tf) {
    this.active.cfg.tf = tf;
    this.active.load();
    this.syncToolbar();
    this.persist();
  }

  replaceSymbol(pane, sym) {
    pane.cfg.symbol = sym;
    pane.cfg.compare = pane.cfg.compare.filter((s) => s !== sym);
    pane.load();
  }

  setSymbol(sym, pane = this.active) {
    const targets = this.settings.syncSymbol ? this.panes : [pane];
    for (const p of targets) this.replaceSymbol(p, sym);
    this.syncToolbar();
    this.persist();
  }

  buildDrawbar() {
    const bar = $("#drawbar");
    bar.innerHTML =
      TOOLS.map(
        (tool, i) =>
          `${i === 1 ? "<hr>" : ""}<button data-tool="${tool.id}" title="${esc(tool.label)}"><svg viewBox="0 0 24 24">${tool.icon}</svg></button>`,
      ).join("") +
      `<hr><button data-act="alert" title="Alert when price crosses the selected line"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20h4"/></svg></button>` +
      `<button data-act="delete" title="Delete selected drawing (Delete key)"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>` +
      `<button data-act="clear" title="Remove all drawings on this symbol"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></svg></button>`;
    bar.querySelectorAll("button").forEach((b) => (b.title = t(b.title)));
    bar.onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.tool) this.setTool(this.tool === b.dataset.tool ? "cursor" : b.dataset.tool);
      if (b.dataset.act === "alert") this.alertOnSelectedDrawing();
      if (b.dataset.act === "delete" && !this.active.deleteSelectedDrawing())
        this.toast("Click a drawing first to select it.");
      if (b.dataset.act === "clear") {
        const pane = this.active, symbol = pane.cfg.symbol;
        if (await askConfirmation(`${t("Remove every drawing on")} ${ticker(symbol)}?`) &&
            pane === this.active && pane.cfg.symbol === symbol) pane.clearDrawings();
      }
    };
    this.setTool("cursor");
  }

  setTool(tool) {
    this.tool = tool;
    document
      .querySelectorAll("#drawbar [data-tool]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
    for (const p of this.panes) p.setInteractive(tool === "cursor");
    document.body.style.cursor = tool === "cursor" ? "" : "crosshair";
  }

  // ---------- modals ----------
  modal(title, bodyHtml, { foot = "", wide = false, nested = false } = {}) {
    let card = $("#modalCard");
    if (nested) {
      // Keep the original form and its handlers while picking a symbol for an alert.
      const parent = card;
      const focus = document.activeElement;
      const body = parent.querySelector(".modal-body");
      const scroll = body.scrollTop;
      card = parent.cloneNode(false);
      parent.replaceWith(card);
      this.restoreModal = () => {
        card.replaceWith(parent);
        body.scrollTop = scroll;
        focus?.focus({ preventScroll: true });
      };
    }
    card.style.width = wide ? "min(780px, 96vw)" : "";
    card.innerHTML = `<div class="modal-head"><span id="modalHeading">${esc(t(title))}</span><button data-close title="${t("Close")}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="modal-body">${bodyHtml}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}`;
    if ($("#modal").classList.contains("hidden")) this.lastFocus = document.activeElement;
    $("#modal").classList.remove("hidden");
    card.querySelector("input,select,textarea,[data-close]")?.focus({ preventScroll: true });
    card.querySelector("[data-close]").onclick = () => this.closeModal();
    $("#modal").onmousedown = (e) => {
      if (e.target.id === "modal") this.closeModal();
    };
    return card;
  }
  closeModal() {
    if (this.restoring) return;
    if (this.restoreModal) {
      this.restoreModal();
      this.restoreModal = null;
      return;
    }
    this.tabStrip.cancelPending();
    $("#modal").classList.add("hidden");
    $("#modalCard").innerHTML = "";
    this.lastFocus?.focus?.({ preventScroll: true });
  }

  openSymbolSearch(initial = "", onPick = null, title = "Symbol search") {
    openSymbolBrowser(this, {
      initial,
      title,
      action: onPick ? "Compare" : "Open",
      onPick: onPick || ((symbol) => this.setSymbol(symbol)),
    });
  }

  openIndicatorPicker() {
    const card = this.modal(
      "Indicators",
      `<input class="search-in" id="indQ" placeholder="${t("Search")} · ${INDICATORS.length}" autocomplete="off"><div class="list" id="indList"></div>`,
      {
        foot: `<span class="hint-text" style="margin-right:auto">${t("No limit per chart. Write your own in the Indicator editor tab.")}</span><button class="btn" data-new>${t("New custom indicator")}</button>`,
      },
    );
    const q = card.querySelector("#indQ"),
      list = card.querySelector("#indList");
    const draw = () => {
      const term = q.value.trim().toLowerCase();
      const groups = Object.create(null);
      const stars = this.settings.favorites || [];
      for (const d of INDICATORS) {
        const aliases = d.id === "acp" ? "cycle spectrogram спектрограмма циклов" : "";
        if (term && !`${d.name} ${d.id} ${d.group} ${aliases}`.toLowerCase().includes(term)) continue;
        const g = stars.includes(d.id)
          ? "Favorites"
          : d.group === "Quant (bonus)"
            ? "Quant"
            : d.group || "Other";
        (groups[g] ||= []).push(d);
      }
      list.innerHTML = Object.entries(groups)
        .sort(([a], [b]) => Number(b === "Favorites") - Number(a === "Favorites"))
        .map(
          ([g, ds]) =>
            `<div class="group">${esc(t(g))}</div>${ds.map((d) => `<div class="item" data-id="${esc(d.id)}"><button title="${t("Favorites")}" aria-pressed="${stars.includes(d.id)}" class="favorite">${icon("star")}</button><span class="grow">${esc(d.name)}</span><span class="meta">${t(d.id === "acp" ? "Cycle spectrogram" : d.overlay ? "on price" : "own pane")}</span></div>`).join("")}`,
        )
        .join("");
    };
    q.oninput = draw;
    list.onclick = (e) => {
      const it = e.target.closest("[data-id]");
      if (!it) return;
      if (e.target.closest(".favorite")) {
        const id = it.dataset.id;
        const fav = this.settings.favorites || [];
        this.settings.favorites = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id];
        this.persist();
        draw();
        return;
      }
      const uid = this.active.addIndicator(it.dataset.id);
      const anchor = (BY_ID[it.dataset.id].inputs || []).find((i) => i.type === "time");
      if (anchor) {
        this.closeModal();
        this.pickAnchor(this.active, uid, anchor.key);
      } else this.toast(`${t("Added")} ${BY_ID[it.dataset.id].name}`);
    };
    card.querySelector("[data-new]").onclick = () => {
      this.closeModal();
      this.panels.showBottom("editor");
    };
    draw();
    q.focus();
  }

  /** Wait for a click on the chart and anchor indicator `uid` there (Anchored VWAP). Escape keeps the current anchor. */
  pickAnchor(pane, uid, key) {
    this.pendingAnchor = { pane, uid, key };
    this.setTool("anchor-pick");
    this.toast("Click the bar to anchor it to.");
  }

  openIndicatorSettings(pane, ind) {
    const def = BY_ID[ind.id];
    const params = pane.indicatorParams(ind);
    const dsp = def.group === "Ehlers DSP";
    const fields = (def.inputs || [])
      .map((i) => {
        const v = params[i.key] ?? i.default;
        if (i.type === "source") {
          // Indicators on indicators: any output of another indicator on this chart can be the source.
          const others = pane.cfg.indicators
            .filter(
              (x) =>
                x.uid !== ind.uid &&
                !String(x.params?.source || "").includes(ind.uid) &&
                BY_ID[x.id]?.outputs.length,
            )
            .flatMap((x) =>
              BY_ID[x.id].outputs.map((o) => [
                `ind:${x.uid}:${o.key}`,
                `${/\(([^)]+)\)$/.exec(BY_ID[x.id].name)?.[1].split(" / ")[0] || BY_ID[x.id].name} ${pane.indicatorParamsLabel(x)}: ${o.label}`,
              ]),
            );
          const price = ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4", "hlcc4"]
            .map((s) => `<option ${s === v ? "selected" : ""}>${s}</option>`)
            .join("");
          const inds = others
            .map(
              ([val, label]) =>
                `<option value="${esc(val)}" ${val === v ? "selected" : ""}>${esc(t(label))}</option>`,
            )
            .join("");
          return `<label class="field">${esc(i.label)}<select data-k="${i.key}"><optgroup label="${t("Price")}">${price}</optgroup>${inds ? `<optgroup label="${t("Another indicator")}">${inds}</optgroup>` : ""}</select></label>`;
        }
        if (i.type === "select")
          return `<label class="field">${esc(dsp ? t(i.label) : i.label)}<select data-k="${i.key}">${i.options.map((s) => `<option value="${esc(s)}" ${s === v ? "selected" : ""}>${esc(dsp ? t(s) : s)}</option>`).join("")}</select></label>`;
        if (i.type === "time") {
          const local = v
            ? new Date((v - new Date(v * 1000).getTimezoneOffset() * 60) * 1000)
                .toISOString()
                .slice(0, 16)
            : "";
          return `<label class="field">${esc(i.label)}<input data-k="${i.key}" data-type="time" type="datetime-local" value="${local}"><button class="btn small" type="button" data-pick="${i.key}">${t("Pick on chart")}</button></label>`;
        }
        const bounds = dsp ? `required min="${i.min}" ${i.max == null ? "" : `max="${i.max}"`}` : "";
        const step = i.type === "int" ? (dsp ? i.step ?? 1 : 1) : "any";
        return `<label class="field">${esc(dsp ? t(i.label) : i.label)}<input data-k="${i.key}" data-type="${i.type}" type="number" step="${step}" ${bounds} value="${v}"></label>`;
      })
      .join("");
    const canShift = !["vpvr", "svp", "frvp"].includes(ind.id);
    const intervals = ["", "5m", "15m", "1h", "4h", "1D", "1W", "1M"].map((tf) =>
      `<option value="${tf}" ${(ind.tf || "") === tf ? "selected" : ""}>${tf || `${t("Same as chart")} (${pane.cfg.tf})`}</option>`).join("");
    const card = this.modal(
      def.name,
      `<div class="form-grid">
        ${fields}
        <label class="field">${t("Timeframe")}<select data-tf>${intervals}</select></label>
        ${canShift ? `<label class="field">${t("Shift (bars)")}<input data-shift type="number" step="1" min="-${MAX_BARS}" max="${MAX_BARS}" required value="${Number.isSafeInteger(ind.shift) ? ind.shift : 0}"></label>` : ""}
      </div>
      ${ind.id === "zigzag" ? `<p class="hint-text">${t("Deviation is the minimum price move in percent. If no line appears, try a lower value such as 0.2 or load more bars. Depth sets the minimum bars between confirmed pivots.")}</p>` : ""}
      ${ind.id === "acp" ? `<p class="hint-text">${t("The spectrogram shows relative power from blue to gold. The line tracks periods with at least 50% power. Hover to inspect a cell.")}</p>` : ""}
      ${canShift ? `<p class="hint-text" data-shift-hint></p>` : ""}
      <p class="hint-text" data-higher-hint>${t("Each higher-timeframe value covers its entire candle. It updates until the candle closes. Replay uses only bars shown so far.")}</p>
      ${plotSettings(def.outputs, ind)}`,
      {
        foot: `<button class="btn" data-reset>${t("Defaults")}</button><button class="btn primary" data-ok>${t("Apply")}</button>`,
      },
    );
    bindColorPickers(card);
    bindPlotPreviews(card);
    const shift = card.querySelector("[data-shift]");
    const timeframe = card.querySelector("[data-tf]");
    const deviation = ind.id === "zigzag" && card.querySelector('[data-k="deviation"]');
    let autoDeviation = deviation && ind.params?.deviation == null;
    if (autoDeviation) {
      deviation.oninput = () => { autoDeviation = false; };
      timeframe.addEventListener("change", () => {
        if (autoDeviation) deviation.value = pane.indicatorParams({ ...ind, tf: timeframe.value }).deviation;
      });
    }
    const updateHint = () => {
      if (shift) card.querySelector("[data-shift-hint]").textContent = shift.valueAsNumber < 0
        ? t("A left shift shows later values on earlier bars. The last points remain blank.")
        : t("+1 shows the previous bar of the indicator timeframe. −1 moves values one bar to the left.");
      card.querySelector("[data-higher-hint]").hidden = !!shift?.valueAsNumber || !timeframe.value ||
        parseTf(timeframe.value).seconds <= parseTf(pane.cfg.tf).seconds;
    };
    timeframe.onchange = updateHint;
    if (shift) shift.oninput = updateHint;
    updateHint();
    card.querySelector("[data-ok]").onclick = () => {
      if (shift && !shift.reportValidity()) return;
      if (!validateColors(card)) return;
      if (dsp && [...card.querySelectorAll("input[data-k]")].some(el => !el.reportValidity())) return;
      const nextParams = {};
      card.querySelectorAll("[data-k]").forEach((el) => {
        if (el === deviation && autoDeviation) return;
        nextParams[el.dataset.k] =
          el.dataset.type === "time"
            ? el.value
              ? Math.floor(new Date(el.value).getTime() / 1000)
              : 0
            : el.dataset.type
              ? Number(el.value)
              : el.value;
      });
      if (dsp) {
        // The filters check related bounds (e.g. short < long) before processing samples.
        try { def.calc([], nextParams); } catch (error) { return this.toast(t(error.message)); }
      }
      if (!savePlotSettings(card, ind)) return;
      ind.params = nextParams;
      ind.tf = timeframe.value || undefined;
      ind.shift = shift?.valueAsNumber || 0;
      this.closeModal();
      pane.render(false);
      this.persist();
    };
    card.querySelectorAll("[data-pick]").forEach((b) => {
      b.onclick = () => {
        this.closeModal();
        this.pickAnchor(pane, ind.uid, b.dataset.pick);
      };
    });
    card.querySelector("[data-reset]").onclick = () => {
      ind.params = {};
      ind.colors = {};
      ind.lineStyles = {};
      ind.lineWidths = {};
      ind.opacities = {};
      ind.plots = {};
      ind.shift = 0;
      this.closeModal();
      pane.render(false);
      this.persist();
    };
  }

  openSettings() {
    const s = this.settings;
    const look = { ...LOOK_DEFAULTS, ...s.look };
    const card = this.modal(
      "Settings",
      `<h4>${t("Interface")}</h4><div class="form-grid">
      <label class="field">${t("Language")}<select id="sLang"><option value="ru">Русский</option><option value="en">English</option></select></label>
      <label class="field">${t("Density")}<select id="sDensity"><option value="compact">${t("Compact")}</option><option value="normal">${t("Normal")}</option><option value="comfortable">${t("Comfortable")}</option></select></label>
      </div><h4>${t("Chart")}</h4><div class="form-grid">
      <label class="field">${t("Bars to load per chart")}<input id="sBars" type="number" min="200" max="${MAX_BARS}" step="100" value="${s.bars}"></label>
      <label class="field">${t("Time axis")}<select id="sUtc"><option value="Local">${t("My local time")}</option><option value="UTC">UTC</option><option value="MSK">${t("Moscow (MSK)")}</option></select></label>
      <label class="field">${t("Volume on the price chart")}<select id="sVol"><option value="1" ${s.volume ? "selected" : ""}>${t("Show")}</option><option value="0" ${!s.volume ? "selected" : ""}>${t("Hide")}</option></select></label>
      <label class="field">${t("After placing a drawing")}<select id="sStay"><option value="0" ${!s.stayInDrawMode ? "selected" : ""}>${t("Back to cursor")}</option><option value="1" ${s.stayInDrawMode ? "selected" : ""}>${t("Keep the tool")}</option></select></label>
      <label class="field">${t("Crosshair across charts")}<select id="sSync"><option value="0" ${!s.syncCrosshair ? "selected" : ""}>${t("Independent")}</option><option value="1" ${s.syncCrosshair ? "selected" : ""}>${t("Synced")}</option></select></label>
    </div><h4>${t("Chart look")}</h4><div class="form-grid">
      ${chartColorField("lUp", "Up candles", look.up, "#16b99a")}
      ${chartColorField("lDown", "Down candles", look.down, "#f05260")}
      <label class="field">${t("Background")}<select id="lBgOn"><option value="0" ${!look.bg ? "selected" : ""}>${t("Follow the theme")}</option><option value="1" ${look.bg ? "selected" : ""}>${t("My colour")}</option></select></label>
      ${chartColorField("lBg", "Background colour", look.bg, "#10141c")}
      <label class="field">${t("Grid lines")}<select id="lGrid">${[
        ["both", "Both"],
        ["vert", "Vertical only"],
        ["horz", "Horizontal only"],
        ["none", "None"],
      ]
        .map(
          ([v, label]) =>
            `<option value="${v}" ${look.grid === v ? "selected" : ""}>${t(label)}</option>`,
        )
        .join("")}</select></label>
      <label class="field">${t("Candle borders")}<select id="lBorders"><option value="0" ${!look.borders ? "selected" : ""}>${t("Hide")}</option><option value="1" ${look.borders ? "selected" : ""}>${t("Show")}</option></select></label>
      <label class="field">${t("Wicks")}<select id="lWicks"><option value="1" ${look.wicks ? "selected" : ""}>${t("Show")}</option><option value="0" ${!look.wicks ? "selected" : ""}>${t("Hide")}</option></select></label>
      <label class="field">${t("Last price line")}<select id="lLine"><option value="1" ${look.priceLine ? "selected" : ""}>${t("Show")}</option><option value="0" ${!look.priceLine ? "selected" : ""}>${t("Hide")}</option></select></label>
    </div>
    ${sourceSettingsHtml()}
    <h4>${t("Browser storage")}</h4>
    <p class="hint-text">${t("Settings and history stay in this browser. Backups exclude CSV files, scripts, alerts and market data.")}</p>
    <div class="row-flex">
      <button class="btn" id="backup">${t("Export settings")}</button>
      <button class="btn" id="restore">${t("Import settings")}</button>
      <input type="file" id="backupFile" accept=".json,application/json" hidden>
      <button class="btn" id="clearHistory">${t("Clear history cache")}</button>
    </div>`,
      {
        foot: `<button class="btn" data-reset>${t("Default look")}</button><button class="btn primary" data-ok>${t("Save")}</button>`,
      },
    );
    const saveConnections = bindSourceSettings(card);
    $("#backup").onclick = () => {
      this.flushSave();
      download("quant-terminal-settings.json", JSON.stringify(this.state, null, 2), "application/json");
    };
    $("#restore").onclick = () => $("#backupFile").click();
    $("#backupFile").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const state = JSON.parse(await file.text());
        if (!Object.hasOwn(LAYOUTS, state.layout) || !Array.isArray(state.panes) || !state.panes.length ||
          !state.panes.every((p) => typeof p?.symbol === "string" && parseTf(p.tf)) ||
          !state.watchlists || !Object.values(state.watchlists).every((list) => Array.isArray(list) && list.every((s) => typeof s === "string")) ||
          !Object.hasOwn(state.watchlists, state.activeWatchlist) || !state.settings)
          throw new Error(t("Invalid settings file"));
        if (!await askConfirmation(t("Replace local settings and paper account with this trusted backup?"), "Replace")) return;
        this.flushSave();
        api.store.write("state", state);
        location.reload();
      } catch (error) { this.toast(error.message, "err"); }
    };
    $("#clearHistory").onclick = async () => {
      const shared = document.querySelector('meta[name="qt-ohlcv-cache"]')?.content === "1";
      if (!await askConfirmation(t(shared ? "Clear candle history in this browser and the shared SQLite cache?" : "Delete downloaded candle history?"), "Clear")) return;
      try { await api.clearHistory(); this.toast(t("History cleared")); }
      catch (error) { this.toast(error.message, "err"); }
    };
    bindColorPickers(card);
    $("#sLang").value = s.language;
    $("#sDensity").value = s.density || "normal";
    $("#sUtc").value = s.zone;
    card.querySelector("[data-reset]").onclick = () => {
      delete s.look;
      this.closeModal();
      this.persist();
      this.panes.forEach((p) => p.applyTheme());
    };
    card.querySelector("[data-ok]").onclick = () => {
      if (!validateColors(card)) return;
      const connectionChanged = saveConnections();
      if (connectionChanged === null) return;
      const languageChanged = s.language !== $("#sLang").value;
      const reloadBars = s.bars !== Number($("#sBars").value);
      const lookChanged = (v, def) => (v.toLowerCase() === def ? "" : v);
      s.look = {
        up: lookChanged($("#lUp").value, "#16b99a"),
        down: lookChanged($("#lDown").value, "#f05260"),
        bg: $("#lBgOn").value === "1" ? $("#lBg").value : "",
        grid: $("#lGrid").value,
        borders: $("#lBorders").value === "1",
        wicks: $("#lWicks").value === "1",
        priceLine: $("#lLine").value === "1",
      };
      Object.assign(s, {
        bars: Math.max(200, Math.min(MAX_BARS, Number($("#sBars").value) || 3000)),
        zone: $("#sUtc").value,
        utc: $("#sUtc").value === "UTC",
        density: $("#sDensity").value,
        language: $("#sLang").value,
        volume: $("#sVol").value === "1",
        stayInDrawMode: $("#sStay").value === "1",
        syncCrosshair: $("#sSync").value === "1",
      });
      this.closeModal();
      document.documentElement.dataset.density = s.density;
      this.persist();
      if (connectionChanged) { this.flushSave(); location.reload(); return; }
      if (languageChanged) {
        setLanguage(s.language);
        translatePage();
        this.buildDrawbar();
        for (const pane of this.panes) {
          pane.translateMessage?.();
          pane.translateReplay();
        }
        this.panels.translate();
        this.checkHealth();
      }
      this.panes.forEach((p) => {
        p.applyTheme();
        if (reloadBars) p.load({ keepView: true });
      });
      this.syncToolbar();
    };
  }

  syncCrosshair(src, p) {
    const utc = src.timeOfLogical(p.logical);
    for (const pane of this.panes) {
      if (pane === src || !pane.shown.length) continue;
      const l = pane.logicalOf(utc);
      const i = Math.max(0, Math.min(pane.shown.length - 1, Math.round(l)));
      const b = pane.shown[i];
      if (b) pane.chart.setCrosshairPosition(b.close, pane.times[i], pane.main);
    }
  }

  exportCsv() {
    const p = this.active;
    const extra = {};
    for (const ind of p.cfg.indicators) {
      const def = BY_ID[ind.id];
      const res = p.indResults[ind.uid] || {};
      for (const o of def?.outputs || [])
        if (Array.isArray(res[o.key])) extra[`${ind.id}_${o.key}`] = res[o.key];
    }
    const f = {
      time: "unix+iso",
      pattern: "YYYY-MM-DD HH:mm:ss",
      utc: true,
      delimiter: ",",
      decimals: null,
      decimalComma: false,
      header: true,
      off: [],
      ...this.settings.csv,
    };
    const cols = ["open", "high", "low", "close", "volume", ...Object.keys(extra)];
    const opt = (v, label, cur) =>
      `<option value="${esc(v)}" ${String(cur) === v ? "selected" : ""}>${esc(t(label))}</option>`;
    const card = this.modal(
      "Export chart data (CSV)",
      `<div class="form-grid">
      <label class="field">${t("Time")}<select id="cTime">${opt("unix+iso", "Unix seconds and ISO", f.time)}${opt("unix", "Unix seconds", f.time)}${opt("unixms", "Unix milliseconds", f.time)}${opt("iso", "ISO (2026-11-24T14:30:00Z)", f.time)}${opt("custom", "My own pattern", f.time)}</select></label>
      <label class="field">${t("Pattern")}<input id="cPat" value="${esc(f.pattern)}" placeholder="DD/MM/YYYY HH:mm"></label>
      <label class="field">${t("Pattern time zone")}<select id="cUtc">${opt("1", "UTC", f.utc ? "1" : "0")}${opt("0", "My local time", f.utc ? "1" : "0")}</select></label>
      <label class="field">${t("Separator")}<select id="cDelim">${opt(",", "Comma ,", f.delimiter)}${opt(";", "Semicolon ;", f.delimiter)}${opt("\t", "Tab", f.delimiter)}${opt("|", "Pipe |", f.delimiter)}</select></label>
      <label class="field">${t("Decimals")}<input id="cDec" type="number" min="0" max="12" value="${f.decimals ?? ""}" placeholder="${t("As is")}"></label>
      <label class="field">${t("Decimal mark")}<select id="cComma">${opt("0", "Point 1234.5", f.decimalComma ? "1" : "0")}${opt("1", "Comma 1234,5", f.decimalComma ? "1" : "0")}</select></label>
      <label class="field">${t("Header row")}<select id="cHead">${opt("1", "Yes", f.header ? "1" : "0")}${opt("0", "No", f.header ? "1" : "0")}</select></label>
    </div><h4>${t("Columns")}</h4><div class="row-flex" style="flex-wrap:wrap;gap:6px 16px">${cols.map((k) => `<label class="hint-text"><input type="checkbox" data-col="${esc(k)}" ${f.off.includes(k) ? "" : "checked"}> ${esc(k)}</label>`).join("")}</div>
    <p class="hint-text">Pattern tokens: YYYY YY MM DD HH mm ss. Put the separator inside the pattern (YYYY.MM.DD,HH:mm) to get separate date and time columns, the way MetaTrader writes them. Your choices are remembered.</p>`,
      {
        foot: `<button class="btn" data-reset>${t("Defaults")}</button><button class="btn primary" data-ok>${t("Download")}</button>`,
      },
    );
    card.querySelector("[data-reset]").onclick = () => {
      delete this.settings.csv;
      this.persist();
      this.closeModal();
      this.exportCsv();
    };
    card.querySelector("[data-ok]").onclick = () => {
      const dec = $("#cDec").value;
      const off = [...card.querySelectorAll("[data-col]")]
        .filter((el) => !el.checked)
        .map((el) => el.dataset.col);
      this.settings.csv = {
        time: $("#cTime").value,
        pattern: $("#cPat").value || "YYYY-MM-DD HH:mm:ss",
        utc: $("#cUtc").value === "1",
        delimiter: $("#cDelim").value,
        decimals: dec === "" ? null : Math.max(0, Math.min(12, Number(dec))),
        decimalComma: $("#cComma").value === "1",
        header: $("#cHead").value === "1",
        off,
      };
      this.persist();
      const ext = this.settings.csv.delimiter === "\t" ? "tsv" : "csv";
      download(
        `${ticker(p.cfg.symbol)}-${p.cfg.tf}.${ext}`,
        toCsv(p.shown, extra, { ...this.settings.csv, columns: cols.filter((k) => !off.includes(k)) }),
      );
      this.closeModal();
    };
  }

  // ---------- keys ----------
  bindKeys() {
    document.addEventListener("keydown", (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
      if (e.key === "Tab" && !$("#modal").classList.contains("hidden")) {
        const focusable = [
          ...$("#modalCard").querySelectorAll('button,input,textarea,select,a[href],[tabindex="0"]'),
        ].filter((el) => !el.disabled && el.offsetWidth);
        if (e.shiftKey && document.activeElement === focusable[0]) {
          e.preventDefault();
          focusable.at(-1)?.focus();
        }
        if (!e.shiftKey && document.activeElement === focusable.at(-1)) {
          e.preventDefault();
          focusable[0]?.focus();
        }
      }
      if (e.key === "Escape") {
        if (!$("#modal").classList.contains("hidden")) return this.closeModal();
        if (this.tool !== "cursor") return this.setTool("cursor");
        if (this.active?.drawings.selected) {
          this.active.drawings.selected = null;
          this.active.drawings.update();
        }
        return;
      }
      if (e.isComposing || typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!$("#modal").classList.contains("hidden")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && this.active?.deleteSelectedDrawing()) {
        e.preventDefault();
        return;
      }
      if (/^[a-zа-яё0-9^]$/i.test(e.key)) {
        e.preventDefault();
        this.openSymbolSearch(e.key.toUpperCase());
      }
    });
  }

  // A drawn line as an alert condition: trend lines and rays are checked at the line's price on
  // each bar while this tab is open.
  lineOperandFor(d) {
    const [a, b] = d.points;
    const line = (extend, label) => ({
      kind: "line",
      label,
      line: { t1: a.time, p1: a.price, t2: b.time, p2: b.price, extend },
    });
    switch (d.type) {
      case "hline":
        return { kind: "value", v: Number(a.price.toPrecision(8)) };
      case "hray":
        return {
          kind: "line",
          label: "Horizontal ray",
          line: { t1: a.time, p1: a.price, t2: a.time + 1, p2: a.price, extend: "right" },
        };
      case "trend":
        return line("none", "Trend line (between its two points)");
      case "ray":
        return line("right", "Ray");
      case "extended":
        return line("both", "Extended line");
      case "channel":
        return line("none", "Channel's first line");
      default:
        return null;
    }
  }

  alertOnSelectedDrawing() {
    const d = this.active?.drawings.selected;
    if (!d) return this.toast("Click a line on the chart first to select it.");
    const right = this.lineOperandFor(d);
    if (!right) return this.toast("Alerts work on trend lines, rays, extended and horizontal lines.");
    this.panels.openAlertDialog({
      rules: [{ left: { kind: "price", field: "close" }, op: "crosses", right }],
    });
  }

  // ---------- replay across charts ----------
  syncReplayFrom(pane, bar) {
    if (!bar) return;
    const end = bar.time + parseTf(pane.cfg.tf).seconds;
    for (const p of this.panes)
      if (p !== pane && p.bars.length && !(p.replay && !p.replay.follower)) p.replayTo(end);
  }
  onReplayStart(pane) {
    if (this.settings.syncReplay && !pane.replay?.follower)
      this.syncReplayFrom(pane, pane.bars[pane.replay.index]);
    this.syncToolbar();
    this.panels?.onReplayChange?.();
  }
  onReplayBar(pane, bar) {
    if (this.settings.syncReplay && !pane.replay?.follower) this.syncReplayFrom(pane, bar);
    this.panels?.onReplayBar?.(pane, bar);
  }
  onReplayStop(pane) {
    for (const p of this.panes) if (p !== pane && p.replay?.follower) p.stopReplay();
    this.syncToolbar();
    this.panels?.onReplayChange?.();
  }

  // ---------- prices, alerts, status ----------
  onPrice(symbol, price) {
    this.prices[symbol] = price;
    for (const fn of this.priceListeners) fn(symbol, price);
  }

  listenAlerts() {
    api.alerts.start();
    api.alerts.onFire((e) => {
      this.toast(`${t("Alert")} · ${e.text}`, "alert", 12000);
      this.beep();
      if ("Notification" in window && Notification.permission === "granted")
        new Notification("Quant Terminal alert", { body: e.text });
      this.panels?.onAlertFired?.(e);
    });
  }

  beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.08;
      o.start();
      o.stop(ctx.currentTime + 0.25);
    } catch {
      /* no audio */
    }
  }

  checkHealth() {
    if (!navigator.onLine) return this.setStatus("warn", t("Offline"));
    const failing = Object.entries(api.health).filter(([, v]) => !v.ok).map(([k]) => k);
    this.setStatus(failing.length ? "warn" : "ok", failing.length
      ? t("Unavailable sources") + " · " + failing.join(", ") : t("Browser mode"));
  }
  setStatus(level, title) {
    const el = $("#status");
    el.className = `status ${level}`;
    if (title) el.title = t(title);
  }

  toast(text, kind = "", ms = 3500) {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    text = t(text);
    el.textContent = text;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
}

const app = new App();
window.app = app;
app.init().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="toast err" style="position:fixed;left:20px;bottom:20px">Startup failed: ${esc(e.message)}</div>`,
  );
});
