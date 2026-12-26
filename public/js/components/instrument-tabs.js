import { $, icon, menu } from "./ui.js";
import { t } from "../i18n.js";
import { esc, ticker } from "../api.js";
import { openSymbolBrowser } from "../symbol-browser.js";

function captureView(pane) {
  const range = pane.chart.timeScale().getVisibleLogicalRange();
  if (!range || !pane.shown.length) return null;
  const anchor = Math.max(0, Math.min(Math.floor(range.from), pane.shown.length - 1));
  return {
    range,
    anchor,
    time: pane.shown[anchor].time,
    length: pane.shown.length,
    scales: pane.chart.panes().map((part, i) => {
      const scale = pane.chart.priceScale("right", i);
      return {
        stretch: part.getStretchFactor(),
        price: scale.options().autoScale ? null : scale.getVisibleRange(),
      };
    }),
  };
}

export function restoreTabView(pane, view) {
  if (!view || !pane.shown.length) return;
  const { range, anchor, time, length, scales } = view;
  // Follow the latest candle only when the user had it in view. For an older
  // window use its first visible timestamp, even if the history limit changed.
  const index = pane.shown.findIndex((b) => b.time === time);
  const shift = range.to >= length - 1 ? pane.shown.length - length : index < 0 ? 0 : index - anchor;
  pane.chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
  pane.chart.panes().forEach((part, i) => {
    const saved = scales[i];
    if (!saved) return;
    if (saved.stretch > 0) part.setStretchFactor(saved.stretch);
    const scale = pane.chart.priceScale("right", i);
    if (saved.price) scale.setVisibleRange(saved.price);
    else scale.applyOptions({ autoScale: true });
  });
}

// A grid cell has one chart, one live connection and several independent configurations.
// Only the configurations are serialized into the workspace or settings backup.
export class InstrumentTabs {
  constructor(pane, saved) {
    this.pane = pane;
    this.items = Array.isArray(saved?.others) ? saved.others.filter((cfg) =>
      typeof cfg?.symbol === "string" && typeof cfg.tf === "string" &&
      Array.isArray(cfg.indicators) && Array.isArray(cfg.compare)
    ) : [];
    this.items.splice(saved?.index ?? 0, 0, pane.cfg);
    this.views = new WeakMap();
    this.previews = new Map();
  }

  config() {
    const { cfg } = this.pane;
    if (this.items.length === 1) return cfg;
    const index = this.items.indexOf(cfg);
    return { ...cfg, instrumentTabs: { index, others: this.items.filter((item) => item !== cfg) } };
  }

  snapshotViews() {
    return this.items.map(cfg => cfg === this.pane.cfg
      ? (this.pane.loading ? null : captureView(this.pane))
      : this.views.get(cfg) ?? null);
  }

  restoreViews(views) {
    this.items.forEach((cfg, i) => {
      if (views?.[i]) this.views.set(cfg, views[i]);
    });
    return this.views.get(this.pane.cfg);
  }

  forget(cfg) {
    this.previews.delete(cfg);
    this.views.delete(cfg);
  }

  open(symbol) {
    const cfg = structuredClone(this.pane.cfg);
    cfg.symbol = symbol;
    cfg.compare = [];
    this.items.push(cfg);
    this.activate(cfg);
  }

  close(cfg) {
    const index = this.items.indexOf(cfg);
    if (index < 0 || this.items.length === 1) return;
    this.items.splice(index, 1);
    this.forget(cfg);
    if (this.pane.cfg === cfg) this.activate(this.items[index] || this.items[index - 1]);
    else {
      this.pane.app.tabStrip.update();
      this.pane.app.persist();
    }
  }

  activate(cfg) {
    const pane = this.pane;
    const { app, cfg: old } = pane;
    if (!cfg || cfg === old || !this.items.includes(cfg)) return;
    if (pane.replay) pane.stopReplay();
    if (app.tool !== "cursor") app.setTool("cursor");
    if (this.items.includes(old) && !pane.loading && pane.bars.length) {
      this.forget(old);
      this.views.set(old, captureView(pane));
      // Paint recent tabs immediately while fresh prices are requested. Never
      // retain a second chart, timers, or sockets for a background tab.
      if (!pane.cachedAt && !pane.moexAccess) {
        this.previews.set(old, { bars: pane.bars, compareData: pane.compareData, notes: pane.notes });
        if (this.previews.size > 4) this.previews.delete(this.previews.keys().next().value);
      }
    }
    pane.cfg = cfg;
    pane.load({ tab: { view: this.views.get(cfg), preview: this.previews.get(cfg) } });
    if (app.settings.syncSymbol) {
      for (const other of app.panes) {
        if (other !== pane && other.cfg.symbol !== cfg.symbol) app.replaceSymbol(other, cfg.symbol);
      }
    }
    app.syncToolbar();
    app.persist();
  }
}

export function mountInstrumentTabs(app) {
  const strip = $("#instrumentTabs");
  const list = $("#instrumentList");
  const more = $("#instrumentMenu");
  const add = $("#newInstrument");
  more.innerHTML = icon("chevron-down");
  add.innerHTML = icon("plus");
  let pending = false;
  let previous;
  const selected = () => list.querySelector('[aria-selected="true"]');
  function update() {
    const pane = app.active;
    if (!pane) return;
    const items = pane.tabs.items;
    const labels = items.map((cfg) => [cfg.symbol, cfg.tf]);
    const signature = JSON.stringify([labels, items.indexOf(pane.cfg), pending, document.documentElement.lang]);
    if (signature === previous) return;
    previous = signature;
    const focused = list.contains(document.activeElement);
    const name = t("New tab");
    list.setAttribute("aria-label", t("Instrument tabs"));
    more.setAttribute("aria-label", more.title = t("All tabs"));
    add.setAttribute("aria-label", add.title = name);
    more.hidden = items.length < 2;
    list.innerHTML = items.map((cfg, i) => {
      const active = !pending && cfg === pane.cfg;
      const title = esc(cfg.symbol + " · " + cfg.tf);
      return `<div class="instrument-tab" role="presentation">
        <button role="tab" data-instrument="${i}" aria-controls="grid" aria-selected="${active}"
          tabindex="${active ? 0 : -1}" title="${title}">${esc(ticker(cfg.symbol))}</button>
        ${items.length > 1 ? `<button data-close-instrument="${i}" tabindex="-1"
          title="${t("Close tab")}" aria-label="${t("Close tab")} · ${title}">${icon("x")}</button>` : ""}
      </div>`;
    }).join("") + (pending ? `<div class="instrument-tab" role="presentation">
       <button role="tab" aria-selected="true" tabindex="-1" disabled>${name}</button></div>` : "");
    const current = selected();
    current?.parentElement.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focused && !pending) current?.focus({ preventScroll: true });
  }

  add.onclick = () => {
    const tabs = app.active.tabs;
    pending = true;
    update();
    openSymbolBrowser(app, { title: "New tab", onPick: (symbol) => tabs.open(symbol) });
  };
  more.onclick = () => {
    const { cfg, tabs } = app.active;
    menu(more, tabs.items.map((item) => [
      item.symbol + " · " + item.tf,
      () => tabs.activate(item),
      item === cfg ? "check" : null,
    ]));
  };
  list.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const tabs = app.active.tabs;
    const { instrument, closeInstrument } = button.dataset;
    if (closeInstrument != null) tabs.close(tabs.items[closeInstrument]);
    else tabs.activate(tabs.items[instrument]);
  };
  list.onkeydown = (event) => {
    const { cfg, tabs } = app.active;
    const index = tabs.items.indexOf(cfg);
    const n = tabs.items.length;
    const next = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 };
    if (event.key !== "Delete" && !Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Delete") tabs.close(cfg);
    else tabs.activate(tabs.items[next[event.key]]);
  };
  strip.addEventListener("wheel", (event) => {
    if (event.ctrlKey || !event.deltaY || list.scrollWidth <= list.clientWidth) return;
    event.preventDefault();
    list.scrollLeft += event.deltaY;
  }, { passive: false });

  return {
    update,
    cancelPending() {
      if (!pending) return;
      pending = false;
      update();
    },
  };
}
