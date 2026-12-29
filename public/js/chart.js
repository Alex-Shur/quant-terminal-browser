import { askText } from "./components/confirmation.js";
import { strategyLayer } from "./components/strategy-layer.js";
import { InstrumentTabs, restoreTabView } from "./components/instrument-tabs.js";
import { legendColor, plotOptions, plotOpacity } from "./components/indicator-style.js";
import { plotConfig, isBand } from "../lib/plots.js";
import { seriesType, seriesStyle, seriesData } from "./components/plot-series.js";
import { PlotBand } from "./components/plot-band.js";
import { CycleSpectrum } from "./cycle-spectrum.js";
import {t} from "./i18n.js";
import { chartLoader } from "./components/chart-loading.js";
import { moexPassport } from "../browser/sources.js";
import { passportHint } from "./components/connections.js";
// One chart: candles + volume + any number of indicators, drawings, compare symbols, replay and live data.
import { api, fmtPrice, fmtPct, esc, ticker, exchange } from "./api.js";
import { BY_ID, compute, defaults, periodKey, appendIndicator } from "../lib/indicators.js";
import {
  parseTf,
  barEnd,
  bucketStart,
  higherBarIndices,
  projectIndicator,
  replayPartialBar,
  isIntraday,
  heikinAshi,
  renko,
  lineBreak,
  rangeBars,
  kagi,
  pointFigure,
} from "../lib/series.js";
import { DrawingLayer, segmentDistance, TOOL_BY_ID, constrain45, snapToOHLC } from "./drawings.js";
import { VolumeProfile, SessionVolumeProfile, RangeVolumeProfile } from "./volume-profile.js";
import { chartLook } from "../lib/look.js";

const LW = window.LightweightCharts;
const passportError = (error) => [401, 403].includes(error.status) ? "forbidden" : "unavailable";

export const CHART_TYPES = [
  ["candles", "Candles"],
  ["hollow", "Hollow candles"],
  ["bars", "Bars"],
  ["heikin", "Heikin Ashi"],
  ["line", "Line"],
  ["linemarkers", "Line with markers"],
  ["step", "Step line"],
  ["area", "Area"],
  ["baseline", "Baseline"],
  ["columns", "Columns"],
  ["renko", "Renko"],
  ["linebreak", "Line break"],
  ["range", "Range bars"],
  ["kagi", "Kagi"],
  ["pnf", "Point & figure"],
];
// Chart types built from price alone, with no meaningful volume per bar.
const PRICE_ONLY = ["renko", "linebreak", "kagi", "pnf"];
const BINANCE_WS_TF = {
  "1s": "1s",
  "1m": "1m",
  "3m": "3m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "1h",
  "2h": "2h",
  "4h": "4h",
  "6h": "6h",
  "8h": "8h",
  "12h": "12h",
  "1D": "1d",
  "3D": "3d",
  "1W": "1w",
  "1M": "1M",
};
const ICON = {
  gear: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>`,
  eye: `<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  x: `<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
};
const css = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let uidSeq = 0;
export const newUid = () =>
  `i${Date.now().toString(36)}${(uidSeq++).toString(36)}`;

// A chart line can't skip a blank point: it joins the neighbours. A segment takes the colour of
// the point it starts from, so hiding a gap means making the point before it transparent and
// parking the gap's points (invisibly) at the next real value.
export class ChartPane {
  constructor(app, el, cfg) {
    this.app = app;
    this.el = el;
    const { instrumentTabs, ...current } = cfg;
    this.cfg = {
      symbol: "BINANCE:BTCUSDT",
      tf: "1D",
      type: "candles",
      indicators: [],
      compare: [],
      log: false,
      ...current,
    };
    this.tabs = new InstrumentTabs(this, instrumentTabs);
    this.bars = [];
    this.shown = [];
    this.times = [];
    this.indSeries = new Map();
    this.indResults = {};
    this.compareSeries = new Map();
    this.extraMarkers = [];
    this.replay = null;
    el.innerHTML =
      `<div class="chart"></div><div class="legend"></div><div class="pane-msg hidden"></div>`;
    this.chartEl = el.querySelector(".chart");
    this.legendEl = el.querySelector(".legend");
    this.msgEl = el.querySelector(".pane-msg");
    this.createChart();
    el.addEventListener("pointerdown", () => app.setActive(this), true);
    el.addEventListener("contextmenu",e=>{
      e.preventDefault();
      app.setActive(this);
      app.chartMenu(e);
    });
  }

  // ---------- setup ----------
  look() {
    return chartLook(this.app.settings.look, { up: css("--up"), down: css("--down"), bg: css("--bg") });
  }

  themeOptions() {
    const L = this.look();
    return {
      localization: { locale: document.documentElement.lang, priceFormatter: (p) => fmtPrice(p) },
      layout: {
        background: { type: "solid", color: L.bg },
        textColor: css("--text"),
        fontFamily: "Inter, sans-serif",
        fontSize: 11,
        panes: {
          separatorColor: css("--chart-divider"),
          separatorHoverColor: css("--accent-soft"),
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: css("--grid"), visible: L.vertGrid },
        horzLines: { color: css("--grid"), visible: L.horzGrid },
      },
      // Reserve enough room for changing price and RSI labels without shifting the plot.
      rightPriceScale: { borderColor: css("--border"), minimumWidth: 72 },
      timeScale: { borderColor: css("--border") },
    };
  }

  createChart() {
    this.chart = LW.createChart(this.chartEl, {
      autoSize: true,
      ...this.themeOptions(),
      crosshair: { mode: LW.CrosshairMode.Normal },
      timeScale: {
        borderColor: css("--border"),
        rightOffset: 8,
        timeVisible: true,
        secondsVisible: false,
      },
    });
    this.chart.subscribeCrosshairMove((p) => this.onCrosshair(p));
    this.chart.subscribeClick((p) => {
      if (this.app.tool === "cursor") this.onClick(p);
    });
    // Lightweight Charts drops a second click that lands within 500ms of the first (it waits for a
    // double-click), so drawing tools read native clicks instead.
    this.chartEl.addEventListener("click", (e) => {
      if (this.app.tool === "cursor") return;
      const r = this.chartEl.getBoundingClientRect();
      const x = e.clientX - r.left,
        y = e.clientY - r.top;
      const inPlot = this.inPricePlot(x, y);
      this.onClick({
        point: inPlot ? { x, y } : undefined,
        logical: inPlot ? this.chart.timeScale().coordinateToLogical(x) : null,
        paneIndex: 0,
        mods: e,
      });
    });
    this.chartEl.addEventListener("mousemove", (e) => (this.mods = e), true);
    this.chartEl.addEventListener("mousedown", (e) => this.startDrag(e), true);
    // Double-clicking an axis resets it to the currently visible data.
    this.chartEl.addEventListener("dblclick", () => { this.liveView = null; }, true);
    this.drawings = new DrawingLayer(this);
    this.makeMainSeries();
    this.setupLatestButton();
  }

  setupLatestButton() {
    const ts = this.chart.timeScale();
    const button = this.latestButton = document.createElement("button");
    button.type = "button";
    button.className = "chart-latest";
    button.hidden = true;
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 6 6 6-6 6m8-12 6 6-6 6"/></svg>';
    this.el.append(button);
    const position = () => {
      button.style.right = this.chart.priceScale("right").width() + 10 + "px";
      button.style.bottom = ts.height() + 10 + "px";
    };
    ts.subscribeSizeChange(position);
    ts.subscribeVisibleLogicalRangeChange((range) => this.updateLatestButton(range));
    button.onclick = () => {
      const range = ts.getVisibleLogicalRange();
      const last = this.lastCandleIndex();
      if (!range || last == null) return;
      this.app.setActive(this);
      this.liveView = null;
      // Shift only the time axis. Leave some room after the candle even at high zoom.
      const margin = Math.min(ts.options().rightOffset, (range.to - range.from) / 4);
      ts.scrollToPosition(ts.scrollPosition() + (last - range.to) + margin, false);
    };
  }

  lastCandleIndex() {
    // Compare series and projections can extend the time axis past the replay cursor.
    const time = this.times.at(-1);
    return this.loading || time == null ? null : this.chart.timeScale().timeToIndex(time, false);
  }

  updateLatestButton(range = this.chart.timeScale().getVisibleLogicalRange()) {
    const last = this.lastCandleIndex();
    this.latestButton.hidden = !range || last == null || range.to >= last;
  }

  applyTheme() {
    this.chart.applyOptions(this.themeOptions());
    this.mainType = null;
    this.render(false);
  }

  makeMainSeries() {
    for (const vp of this.vpPrims || []) { try { this.main?.detachPrimitive(vp); } catch { /* gone */ } }
    this.vpPrims = [];
    if (this.main) {
      this.main.detachPrimitive(this.drawings);
      this.chart.removeSeries(this.main);
    }
    if (this.volume) {
      this.chart.removeSeries(this.volume);
      this.volume = null;
    }
    const L = this.look();
    const { up, down } = L,
      accent = css("--accent");
    const t = this.cfg.type;
    const common = {
      priceLineVisible: L.priceLine,
      lastValueVisible: true,
      autoscaleInfoProvider: (base) => this.liveAutoscale(base()),
    };
    if (t === "bars")
      this.main = this.chart.addSeries(LW.BarSeries, {
        ...common,
        upColor: up,
        downColor: down,
      });
    else if (["line", "linemarkers", "step", "kagi"].includes(t))
      this.main = this.chart.addSeries(LW.LineSeries, {
        ...common,
        color: accent,
        lineWidth: 2,
        lineType: t === "step" || t === "kagi" ? 1 : 0,
        pointMarkersVisible: t === "linemarkers",
      });
    else if (t === "area")
      this.main = this.chart.addSeries(LW.AreaSeries, {
        ...common,
        lineColor: accent,
        topColor: "rgba(41,98,255,0.35)",
        bottomColor: "rgba(41,98,255,0.02)",
        lineWidth: 2,
      });
    else if (t === "baseline")
      this.main = this.chart.addSeries(LW.BaselineSeries, {
        ...common,
        topLineColor: up,
        bottomLineColor: down,
        topFillColor1: "rgba(8,153,129,0.25)",
        topFillColor2: "rgba(8,153,129,0.02)",
        bottomFillColor1: "rgba(242,54,69,0.02)",
        bottomFillColor2: "rgba(242,54,69,0.25)",
      });
    else if (t === "columns")
      this.main = this.chart.addSeries(LW.HistogramSeries, { ...common });
    else if (t === "hollow")
      this.main = this.chart.addSeries(LW.CandlestickSeries, {
        ...common,
        upColor: "rgba(0,0,0,0)",
        downColor: down,
        borderUpColor: up,
        borderDownColor: down,
        wickUpColor: up,
        wickDownColor: down,
        borderVisible: true,
      });
    else
      this.main = this.chart.addSeries(LW.CandlestickSeries, {
        ...common,
        upColor: up,
        downColor: down,
        borderVisible: L.borders,
        borderUpColor: up,
        borderDownColor: down,
        wickVisible: L.wicks,
        wickUpColor: up,
        wickDownColor: down,
      });
    this.main.attachPrimitive(this.drawings);
    this.main.attachPrimitive(strategyLayer(this));
    this.markers = LW.createSeriesMarkers(this.main, []);
    this.mainType = t;
    if (
      !PRICE_ONLY.includes(t) &&
      this.app.settings.volume !== false
    ) {
      this.volume = this.chart.addSeries(LW.HistogramSeries, {
        priceScaleId: "vol",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      this.chart
        .priceScale("vol")
        .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
  }

  // ---------- time helpers (drawings, legend, markers all go through these) ----------
  get shift() {
    if(!isIntraday(this.cfg.tf))return 0;
    const {zone,utc}=this.app.settings;
    if(zone==="MSK")return 10800;
    return utc || zone==="UTC"?0:-new Date().getTimezoneOffset()*60;
  }
  get step() {
    return this.times.length > 1
      ? this.times.at(-1) - this.times.at(-2)
      : parseTf(this.cfg.tf).seconds;
  }
  toChart(t) {
    return t + this.shift;
  }

  logicalOf(utc) {
    const T = this.times,
      t = utc + this.shift,
      n = T.length;
    if (!n) return null;
    if (t <= T[0]) return (t - T[0]) / this.step;
    if (t >= T[n - 1]) return n - 1 + (t - T[n - 1]) / this.step;
    let lo = 0,
      hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (T[m] <= t) lo = m;
      else hi = m;
    }
    return lo + (t - T[lo]) / (T[hi] - T[lo]);
  }

  timeOfLogical(l) {
    const T = this.times,
      n = T.length;
    if (!n) return null;
    let t;
    if (l <= 0) t = T[0] + l * this.step;
    else if (l >= n - 1) t = T[n - 1] + (l - (n - 1)) * this.step;
    else {
      const i = Math.floor(l);
      t = T[i] + (l - i) * (T[i + 1] - T[i]);
    }
    return t - this.shift;
  }

  timeToX(utc) {
    const l = this.logicalOf(utc);
    return l == null ? null : this.chart.timeScale().logicalToCoordinate(l);
  }

  formatPrice(v) {
    return fmtPrice(v);
  }

  // ---------- data ----------
  async load({ keepView = false, tab } = {}) {
    // A symbol or timeframe change in this tab invalidates its old preview.
    if (!tab) this.tabs.forget(this.cfg);
    this.loadToken?.abort();
    const token = (this.loadToken = new AbortController());
    this.loading=true;
    this.latestButton.hidden = true;
    this.updatedAt=null;
    this.cachedAt = null;
    this.moexAccess = null;
    this.extraMarkers=[];
    this.strategyVisuals = null;
    clearInterval(this.replayTimer);
    this.markers?.setMarkers([]);
    this.app.panels?.onPaneLoading?.();
    this.stopLive();
    this.msgEl.classList.remove("load-error", "tab-loading");
    const loader = chartLoader(this.msgEl, this.cfg, token.signal);
    this.translateMessage = loader.translate;
    try {
      if (tab) {
        this.mtf = {};
        this.mtfLoading = {};
        this.drawings.setItems(this.app.getDrawings(this.cfg.symbol));
        this.bars = tab.preview?.bars || [];
        this.compareData = tab.preview?.compareData || {};
        this.notes = tab.preview?.notes || [];
        if (tab.preview) {
          this.render(true);
          restoreTabView(this, tab.view);
          this.msgEl.classList.add("hidden");
        } else {
          // No quotes from the previous symbol should be visible under a new tab.
          this.legendEl.replaceChildren();
          this.msgEl.classList.add("tab-loading");
        }
      }
      const limit = this.app.settings.bars || 3000;
      let progress;
      const r = await api.candles(this.cfg.symbol, this.cfg.tf, limit, {
        signal: token.signal,
        onProgress: (update) => {
          progress = update;
          loader.update(update);
        },
      });
      if (token !== this.loadToken) return;
      this.cfg.symbol = r.symbol;
      this.provider = r.provider;
      this.moexAccess = r.moexAccess;
      this.cachedAt = r.cachedAt;
      this.notes = (r.notes || []).filter((note) => !note.startsWith("Public MOEX ISS data may be delayed."));
      this.bars = r.candles;
      this.mtfLoading={};
      this.mtf = {};
      this.replay = null;
      this.el.querySelector(".replay-bar")?.remove();
      this.drawings.setItems(this.app.getDrawings(r.symbol));
      if (this.cfg.compare.length) {
        loader.update({ received: r.candles.length, ...progress, provider: r.provider, stage: "compare" });
      }
      await this.loadCompare(token.signal);
      if (token !== this.loadToken) return;
      loader.close();
      this.translateMessage = this.bars.length ? null : () => this.showMsg(t("No data for this symbol and timeframe."));
      this.showMsg("");
      this.translateMessage?.();
      this.loading=false;
      this.updatedAt = this.cachedAt || Date.now();
      this.render(!keepView);
      restoreTabView(this, tab?.view);
      this.startLive();
      this.app.onPaneLoaded(this);
    } catch (e) {
      if (token !== this.loadToken) return;
      loader.close();
      this.loading=false;
      this.bars = [];
      this.render(true);
      const upstream = this.cfg.symbol.startsWith("MOEX:") && (e.upstream || !navigator.onLine);
      const access = upstream && moexPassport ? passportError(e) : null;
      if (access) this.moexAccess = access;
      const error = e.message;
      this.translateMessage = () => {
        const message = access ? passportHint(access) : upstream
          ? t("MOEX did not respond. Check the connection and certificate trust in this browser.")
          : t(error);
        this.showMsg(t("Could not load chart") + " " + this.cfg.symbol + " · " + this.cfg.tf + "\n" + message);
        const retry = document.createElement("button");
        retry.className = "btn primary";
        retry.textContent = t("Retry");
        retry.onclick = () => this.load();
        this.msgEl.appendChild(retry);
        this.msgEl.classList.add("load-error");
      };
      this.translateMessage();
      this.app.checkHealth();
    }
  }

  async loadCompare(signal) {
    const data=this.compareData = {};
    await Promise.all(
      this.cfg.compare.map(async (sym) => {
        try {
          data[sym] = (
            await api.candles(sym, this.cfg.tf, this.app.settings.bars || 3000, { signal })
          ).candles;
        } catch {
          data[sym] = [];
        }
      }),
    );
  }

  showMsg(text) {
    this.msgEl.classList.toggle("hidden", !text);
    this.msgEl.innerHTML = esc(text).replace(/\n/g, "<br>");
  }

  visibleBars() {
    const raw = this.replay
      ? this.bars.slice(0, this.replay.index + 1)
      : this.bars;
    switch (this.cfg.type) {
      case "heikin":
        return heikinAshi(raw);
      case "renko":
        return renko(raw);
      case "linebreak":
        return lineBreak(raw);
      case "range":
        return rangeBars(raw);
      case "kagi":
        return kagi(raw);
      case "pnf":
        return pointFigure(raw);
      default:
        return raw;
    }
  }

  pointFor(b) {
    const time = this.toChart(b.time);
    switch (this.mainType) {
      case "line":
      case "linemarkers":
      case "step":
      case "area":
      case "baseline":
        return { time, value: b.close };
      case "kagi":
        return { time, value: b.close, color: b.color };
      case "columns":
        return {
          time,
          value: b.close,
          color: b.close >= b.open ? this.lookNow.up : this.lookNow.down,
        };
      default: {
        const c = this.barColorAt?.get(b.time);
        return { time, open: b.open, high: b.high, low: b.low, close: b.close, ...(c ? (this.mainType === "bars" ? { color: c } : { color: c, borderColor: c, wickColor: c }) : {}) };
      }
    }
  }

  volPoint(b) {
    return {
      time: this.toChart(b.time),
      value: b.volume || 0,
      color: (b.close >= b.open ? this.lookNow.up : this.lookNow.down) + "73",
    };
  }

  render(resetView, { live = false } = {}) {
    if (!live) this.liveView = null;
    this.lookNow = this.look();
    const prevRange = this.replay && this.chart.timeScale().getVisibleLogicalRange();
    if (
      this.mainType !== this.cfg.type ||
      !!this.volume !==
        (!PRICE_ONLY.includes(this.cfg.type) &&
          this.app.settings.volume !== false)
    )
      this.makeMainSeries();
    this.shown = this.visibleBars();
    this.times = this.shown.map((b) => this.toChart(b.time));
    const last = this.shown.at(-1)?.close || 1;
    const precision = last >= 100 ? 2 : last >= 1 ? 4 : last >= 0.01 ? 6 : 8;
    this.main.applyOptions({
      priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision },
    });
    if (this.cfg.type === "baseline" && this.shown.length)
      this.main.applyOptions({
        baseValue: {
          type: "price",
          price: this.shown[Math.max(0, this.shown.length - 150)].close,
        },
      });
    this.main.setData(this.shown.map((b) => this.pointFor(b)));
    this.volume?.setData(this.shown.map((b) => this.volPoint(b)));
    this.chart.applyOptions({
      timeScale: {
        timeVisible: isIntraday(this.cfg.tf),
        secondsVisible: parseTf(this.cfg.tf).seconds < 60,
      },
    });
    this.chart.priceScale("right").applyOptions({
      ...(resetView ? { autoScale: true } : {}),
      mode: this.cfg.compare.length
        ? LW.PriceScaleMode.Percentage
        : this.cfg.log
          ? LW.PriceScaleMode.Logarithmic
          : LW.PriceScaleMode.Normal,
    });
    this.renderCompare();
    this.renderIndicators();
    this.drawings.update();
    if (resetView && this.shown.length)
      this.chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, this.shown.length - 160),
        to: this.shown.length + 8,
      });
    // Live data follows the library's scroll position, including a custom right
    // margin or a view of older bars. Only replay explicitly follows its cursor.
    if (!resetView && this.shown.length && this.replay) {
      const w = prevRange ? Math.max(20, prevRange.to - prevRange.from) : 160;
      const n = this.shown.length;
      this.chart
        .timeScale()
        .setVisibleLogicalRange({ from: n - w + 8, to: n + 8 });
    }
    this.latestButton.title = t("Go to latest candle");
    this.latestButton.setAttribute("aria-label", this.latestButton.title);
    this.updateLatestButton();
    this.updateLegend();
  }

  renderCompare() {
    for (const s of this.compareSeries.values()) this.chart.removeSeries(s);
    this.compareSeries.clear();
    const palette = ["#ff9800", "#e91e63", "#00bcd4", "#8bc34a", "#9c27b0"];
    this.cfg.compare.forEach((sym, k) => {
      const data = (this.compareData?.[sym] || []).filter(
        (b) => !this.replay || b.time <= this.shown.at(-1)?.time,
      );
      const s = this.chart.addSeries(LW.LineSeries, {
        color: palette[k % palette.length],
        lineWidth: 2,
        priceLineVisible: false,
        title: ticker(sym),
      });
      s.setData(
        data.map((b) => ({ time: this.toChart(b.time), value: b.close })),
      );
      this.compareSeries.set(sym, s);
    });
  }

  // Keep the 5% default in ta.compute and strategy rules. On the chart,
  // use the indicator's own interval until the user sets a deviation.
  indicatorParams(ind) {
    if (ind.id === "zigzag" && ind.params?.deviation == null) {
      const deviation = isIntraday(ind.tf || this.cfg.tf) ? 0.5 : defaults(ind.id).deviation;
      return { ...ind.params, deviation };
    }
    return ind.params || {};
  }

  // Indicator values for one instance: on the chart's bars, on another indicator's output
  // (source "ind:<uid>:<output>"), or on the higher candle containing each chart bar.
  computeIndicator(ind, bars) {
    const params = this.indicatorParams(ind);
    const src = String(params.source || "");
    // Validate here: a synchronous failure in loadMtf must not start another
    // render while the current pass is still rebuilding the series map.
    const intervalDiff = ind.tf ? parseTf(ind.tf).seconds - parseTf(this.cfg.tf).seconds : 0;
    if (intervalDiff < 0)
      return { error: t("Indicator timeframe is below chart timeframe") + " (" + this.cfg.tf + ")" };
    if (intervalDiff > 0) {
      const h = this.mtf[ind.tf];
      if (!h) { this.loadMtf(ind.tf); return { pending: true }; }
      if (h.error) return { error: h.error };
      const idx = higherBarIndices(bars, h.bars);
      const count = (idx.at(-1) ?? -1) + 1;
      if (!count) return {};
      // Exclude future candles from the calculation during replay.
      const hb = h.bars.slice(0, count);
      if (this.replay) {
        const { index } = this.replay;
        const start = hb[count - 1].time;
        const until = barEnd(this.bars[index].time, this.cfg.tf);
        if (until < barEnd(start, ind.tf))
          hb[count - 1] = replayPartialBar(this.bars, index, start);
      }
      const res = compute(ind.id, hb, src.startsWith("ind:") ? { ...params, source: "close" } : params, ind);
      // The first lower bar may arrive before the feed opens the next higher
      // candle. With +1 the last completed candle already belongs here.
      if (ind.shift > 0) {
        const end = barEnd(hb.at(-1).time, ind.tf);
        for (let i = bars.length - 1; i >= 0 && bars[i].time >= end; i--) idx[i] = count;
      }
      return projectIndicator(res, hb, ind.shift, idx);
    }
    if (src.startsWith("ind:")) {
      const [, uid, key] = src.split(":");
      const vals = this.indResults[uid]?.[key];
      if (!Array.isArray(vals)) return { error: "Its source indicator is missing" };
      const synth = bars.map((x, i) => { const v = vals[i]; return { ...x, open: v, high: v, low: v, close: v }; });
      return projectIndicator(compute(ind.id, synth, { ...params, source: "close" }, ind), bars, ind.shift);
    }
    return projectIndicator(compute(ind.id, bars, params, ind), bars, ind.shift);
  }

  async loadMtf(tf) {
    const token = this.loadToken;
    const loading = (this.mtfLoading ||= {});
    const through = this.bars.at(-1)?.time;
    if (loading[tf] || through == null) return;
    loading[tf] = true;
    let result;
    try {
      const r = await api.candles(this.cfg.symbol, tf, 2000, { signal: token?.signal });
      const tail = r.candles.at(-1);
      const end = tail && barEnd(tail.time, tf);
      const nextClose = end > through ? end : barEnd(bucketStart(through, tf), tf);
      result = { bars: r.candles, nextClose };
    } catch (e) {
      // A provider can throw before returning a promise. Finish the current render first.
      await Promise.resolve();
      result = { error: e.message };
    }
    // A tab preview and the final data can share a load token but have different caches.
    if (token !== this.loadToken || loading !== this.mtfLoading) return;
    delete loading[tf];
    this.mtf[tf] = { ...result, at: Date.now() };
    this.renderIndicators();
    this.updateLegend();
  }

  renderIndicators() {
    // Removing the last series destroys its pane, including the user's divider
    // position and price scale. Update matching plots in place on every tick.
    const previous = this.indSeries;
    this.indSeries = new Map();
    const firstNewPane = this.chart.panes().length;
    for (const vp of this.vpPrims || []) { try { this.main.detachPrimitive(vp); } catch { /* gone with the series */ } }
    this.vpPrims = [];
    this.indResults = {};
    this.mtf ||= {};
    const bars = this.shown, n = bars.length;
    const timeAt = (i) => (i < n ? this.times[i] : this.times[n - 1] + (i - n + 1) * this.step);
    // indicators built on another indicator's output go after their source
    const byUid = new Map(this.cfg.indicators.map((x) => [x.uid, x]));
    const depth = (x, seen = new Set()) => {
      const src = String(x.params?.source || "");
      if (!src.startsWith("ind:") || seen.has(x.uid)) return 0;
      seen.add(x.uid);
      const parent = byUid.get(src.split(":")[1]);
      return parent ? 1 + depth(parent, seen) : 0;
    };
    const ordered = [...this.cfg.indicators].sort((x, y) => depth(x) - depth(y));
    let paneIdx = 0;
    const paneOf = {};
    const markers = [];
    const barColorAt = new Map();
    for (const ind of ordered) {
      const def = BY_ID[ind.id];
      if (!def) continue;
      let res;
      try { res = n ? this.computeIndicator(ind, bars) : {}; } catch (e) { res = { error: e.message }; }
      this.indResults[ind.uid] = res;
      if (ind.hidden || !n) continue;
      if (res.markers && !ind.tf) markers.push(...res.markers);
      if (Array.isArray(res.barColors) && !ind.tf)
        res.barColors.forEach((c, i) => c && i < n && barColorAt.set(bars[i].time, c));
      if (res.volumeProfile) {
        const vp = new VolumeProfile(this, res.volumeProfile);
        this.main.attachPrimitive(vp);
        this.vpPrims.push(vp);
      }
      if (res.rangeProfile) {
        const rp = new RangeVolumeProfile(this, res.rangeProfile);
        this.main.attachPrimitive(rp);
        this.vpPrims.push(rp);
      }
      if (res.sessionProfile) {
        const sp = new SessionVolumeProfile(this, res.sessionProfile);
        sp.keyOf = periodKey;
        sp.tfSeconds = parseTf(this.cfg.tf).seconds;
        this.main.attachPrimitive(sp);
        this.vpPrims.push(sp);
      }
      const outs = def.outputs.filter((o) => Array.isArray(res[o.key]));
      if (!outs.length) continue;
      const src = String(ind.params?.source || "");
      const ownScale = ind.id === "acp" || ind.id === "inversefishertransform";
      const parentPane = src.startsWith("ind:") && !ownScale ? paneOf[src.split(":")[1]] : undefined;
      const pane = parentPane !== undefined ? parentPane : def.overlay ? 0 : ++paneIdx;
      paneOf[ind.uid] = pane;
      const levels = parentPane === undefined ? def.levels : undefined;
      const levelColor = levels && css("--muted");
      const configs = outs.map(out => plotConfig(ind, out));
      const old = previous.get(ind.uid);
      const reuse = old && old.def === def && old.pane === pane && old.levels === levels &&
        old.levelColor === levelColor && old.outs.length === outs.length &&
        outs.every((out, i) => old.outs[i] === out && old.configs[i].kind === configs[i].kind);
      if (reuse) previous.delete(ind.uid);
      const spectrum = ind.id === "acp" ? (reuse ? old.spectrum : new CycleSpectrum(this, pane)) : null;
      spectrum?.setData(res);
      const series = outs.map((out, i) => {
        const appearance = {
          ...seriesStyle(ind, out, configs[i]),
          lastValueVisible: pane > 0 && !spectrum && plotOpacity(ind, out) > 0,
        };
        if (reuse) {
          const s = old.series[i];
          const current = s.options();
          if (Object.keys(appearance).some(key => key === "baseValue"
            ? current[key]?.price !== appearance[key].price : current[key] !== appearance[key]))
            s.applyOptions(appearance);
          return s;
        }
        const opts = {
          ...(def.noAutoscale ? { autoscaleInfoProvider: () => null } : {}),
          ...(def.volumeFormat ? { priceFormat: { type: "volume" } } : {}),
          ...appearance,
          priceLineVisible: false,
          ...(spectrum && { autoscaleInfoProvider: () => spectrum.range() }),
          crosshairMarkerVisible: false,
          title: "",
        };
        return this.chart.addSeries(seriesType(LW, configs[i].kind), opts, pane);
      });
      if (spectrum && !reuse) series[0].attachPrimitive(spectrum);
      const bands = reuse ? old.bands : configs.map((config, i) => {
        if (!isBand(config.kind)) return null;
        const band = new PlotBand();
        series[i].attachPrimitive(band);
        return band;
      });
      outs.forEach((out, i) => {
        bands[i]?.setData(res, timeAt, out.key, configs[i], plotOptions(ind, out).color, plotOpacity(ind, out));
        series[i].setData(seriesData(ind, out, configs[i], res, timeAt, n, spectrum));
      });
      if (!reuse && levels)
        for (const lv of levels)
          series[0].createPriceLine({ price: lv, color: levelColor, lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false });
      // Check once per render, not on every crosshair move. A trailing blank
      // after the latest extreme is normal and does not mean the line is empty.
      const noLeg = ind.id === "zigzag" &&
        !res.value.some((v, i, a) => Number.isFinite(v) && Number.isFinite(a[i - 1]));
      this.indSeries.set(ind.uid, { def, pane, outs, levels, levelColor, configs, series, bands, noLeg, spectrum });
    }
    for (const { series, spectrum, bands } of previous.values()) {
      bands.forEach((band, i) => { if (band) series[i].detachPrimitive(band); });
      if (spectrum) series[0].detachPrimitive(spectrum);
      for (const s of series) this.chart.removeSeries(s);
    }
    const panes = this.chart.panes();
    for (let i = firstNewPane; i < panes.length; i++) {
      const heatmap = [...this.indSeries.values()].some(plot => plot.pane === i && plot.spectrum);
      panes[i].setStretchFactor(panes[0].getStretchFactor() * (heatmap ? 0.45 : 0.28));
    }
    // candle colours from indicators (Pine's barcolor), only on charts drawn from the real bars
    const recolor = ["candles", "hollow", "bars"].includes(this.cfg.type) ? barColorAt : new Map();
    if (recolor.size || this.barColorAt?.size) {
      this.barColorAt = recolor;
      this.main.setData(bars.map((b) => this.pointFor(b)));
    }
    const all = [...markers, ...this.extraMarkers]
      .map((m) => ({ ...m, time: this.toChart(m.time) }))
      .filter((m) => !this.replay || m.time <= this.times.at(-1));
    all.sort((x, y) => x.time - y.time);
    this.markers.setMarkers(all);
  }

  // "14 on RSI 14 (1D)": the numeric inputs, what it's built on, and its timeframe.
  indicatorParamsLabel(ind) {
    const def = BY_ID[ind.id];
    if (!def) return "";
    const params = this.indicatorParams(ind);
    const nums = (def.inputs || [])
      .filter((x) => x.type !== "source")
      .map((x) => {
        const v = params[x.key] ?? x.default;
        if (ind.id === "zigzag" && x.key === "deviation") return v + "%";
        if (x.type !== "time") return v;
        return v ? new Date(v * 1000).toLocaleDateString(document.documentElement.lang, { day: "numeric", month: "short", year: "numeric" }) : x.key === "to" ? t("latest") : t("pick a bar");
      })
      .join(" ");
    const src = String(ind.params?.source || "");
    let on = "";
    if (src.startsWith("ind:")) {
      const parent = this.cfg.indicators.find((x) => x.uid === src.split(":")[1]);
      const pd = parent && BY_ID[parent.id];
      on = pd ? ` ${t("on")} ${(/\(([^)]+)\)$/.exec(pd.name)?.[1].split(" / ")[0] || pd.name)} ${this.indicatorParamsLabel(parent)}` : " " + t("on (missing)");
    }
    const shift = Number.isSafeInteger(ind.shift) && ind.shift ? ` ${t("Shift")} ${ind.shift > 0 ? "+" : ""}${ind.shift}` : "";
    return `${nums}${on}${ind.tf && ind.tf !== this.cfg.tf ? ` (${ind.tf})` : ""}${shift}`;
  }

  indicatorLabel(ind) {
    const name = BY_ID[ind.id]?.name || ind.id;
    const short = /\(([^)]+)\)$/.exec(name)?.[1].split(" / ")[0] || name;
    return (short + " " + this.indicatorParamsLabel(ind)).trim();
  }

  // Resolve the actual instance, including repeated studies with different inputs.
  indicatorAt(event) {
    const row = event.target.closest(".legend .ind[data-uid]");
    if (row && this.legendEl.contains(row))
      return this.cfg.indicators.find(ind => ind.uid === row.dataset.uid);
    if (!this.chartEl.contains(event.target)) return;
    const panes = this.chart.panes();
    const index = panes.findIndex(p => p.getHTMLElement()?.contains(event.target));
    if (index < 0) return;
    const rect = panes[index].getHTMLElement().getBoundingClientRect();
    const ts = this.chart.timeScale(), x = event.clientX - rect.left, y = event.clientY - rect.top;
    if (x < 0 || x > ts.width() || y < 0 || y > panes[index].getHeight()) return;
    const plots = [...this.indSeries].filter(([, plot]) => plot.pane === index);
    if (!plots.length) return;
    const find = uid => this.cfg.indicators.find(ind => ind.uid === uid);
    if (index > 0 && plots.length === 1) return find(plots[0][0]);
    const logical = ts.coordinateToLogical(x);
    if (logical == null) return;
    const center = Math.round(logical);
    const hover = this.hoveredPlot;
    let closest, nativeHit, distance = 6;
    for (const [uid, plot] of plots) {
      const ind = find(uid);
      if (!ind) continue;
      plot.series.forEach((series, i) => {
        if (!plotOpacity(ind, plot.outs[i])) return;
        if (hover?.series === series && Math.abs(hover.x - event.clientX) <= 1 &&
            Math.abs(hover.y - event.clientY) <= 1) nativeHit = ind;
        const { kind, baseValue } = plot.configs[i];
        const test = (a, b) => {
          const d = segmentDistance(x, y, a, b);
          if (d < distance) { distance = d; closest = ind; }
        };
        // The native hover can miss a line between bars or behind a candle.
        let prev;
        for (let j = center - 1; j <= center + 1; j++) {
          const data = series.dataByIndex(j);
          const px = ts.logicalToCoordinate(j);
          const low = kind === "histogram" ? baseValue : data?.low ?? data?.value;
          const high = data?.high ?? data?.value;
          if (px == null || !Number.isFinite(low) || !Number.isFinite(high)) { prev = null; continue; }
          const pt = { x: px, y: series.priceToCoordinate(high) };
          if (pt.y == null) { prev = null; continue; }
          if (["histogram", "candles", "bars"].includes(kind)) {
            const bottom = series.priceToCoordinate(low);
            if (bottom != null) test(pt, { x: px, y: bottom });
          } else if (prev && kind !== "dots") {
            if (kind === "step") {
              const corner = { x: px, y: prev.y };
              test(prev, corner);
              test(corner, pt);
            } else test(prev, pt);
          } else test(pt, pt);
          prev = pt;
        }
      });
    }
    return closest || nativeHit;
  }

  // ---------- legend ----------
  onCrosshair(p) {
    this.hoveredPlot = p.hoveredSeries && p.sourceEvent
      ? { series: p.hoveredSeries, x: p.sourceEvent.clientX, y: p.sourceEvent.clientY } : null;
    for (const plot of this.indSeries.values()) plot.spectrum?.pointer(p);
    if (this.app.tool !== "cursor" && this.drawings.temp && p.point) {
      const pts = this.drawings.temp.points;
      const pt = this.adjustPoint(this.pointAt(p), pts.at(-2), this.mods);
      if (pt) {
        pts[pts.length - 1] = pt;
        this.drawings.update();
      }
    }
    const i =
      p.logical != null && p.point
        ? Math.max(0, Math.min(this.shown.length - 1, Math.round(p.logical)))
        : null;
    this.updateLegend(i);
    if (this.app.settings.syncCrosshair && p.time && p.point)
      this.app.syncCrosshair(this, p);
  }

  updateLegend(index = null) {
    const n = this.shown.length;
    const i = index ?? n - 1;
    const b = this.shown[i],
      prev = this.shown[i - 1];
    const chg = b && prev ? ((b.close - prev.close) / prev.close) * 100 : null;
    const cls = chg == null ? "" : chg >= 0 ? "up" : "down";
    const name = `${ticker(this.cfg.symbol)} · ${this.cfg.tf} · ${this.provider || exchange(this.cfg.symbol)}`;
    let html = `<div class="row"><span class="title" data-act="symbol">${esc(name)}</span>`;
    if (b)
      html += `<span class="ohlc ${cls}"><span><b>O</b>${fmtPrice(b.open)}</span><span><b>H</b>${fmtPrice(b.high)}</span><span><b>L</b>${fmtPrice(b.low)}</span><span><b>C</b>${fmtPrice(b.close)}</span><span>${fmtPct(chg)}</span></span>`;
    html += "</div>";
    for (const sym of this.cfg.compare) {
      html += `<div class="row ind" data-compare="${esc(sym)}"><span class="name">${esc(ticker(sym))} (${t("compare")})</span><span class="acts"><button data-act="rmcompare" title="${t("Remove")}">${ICON.x}</button></span></div>`;
    }
    for (const ind of this.cfg.indicators) {
      const def = BY_ID[ind.id];
      if (!def) continue;
      const res = this.indResults[ind.uid] || {};
      let vals;
      if (res.error) vals = `<span class="down">${esc(res.error)}</span>`;
      else if (res.pending) vals = `<span class="muted">${t("Loading…")}</span>`;
      else if (this.indSeries.get(ind.uid)?.noLeg)
        vals = `<span class="link" data-act="settings" title="${t("Settings")}">${t("No legs · Settings")}</span>`;
      else vals = def.outputs.map((o) => {
        const v = res[o.key]?.[i];
        return Number.isFinite(v)
          ? `<span style="color:${ind.id === "acp" ? "var(--text)" : esc(legendColor(ind, o, res, i))}">${fmtPrice(v)}</span>`
          : "";
      }).join(" ");
      html += `<div class="row ind" data-uid="${ind.uid}" style="${ind.hidden ? "opacity:.45" : ""}"><span class="name">${esc(this.indicatorLabel(ind))}</span><span class="vals">${vals}</span><span class="acts"><button data-act="settings" title="${t("Settings")}">${ICON.gear}</button><button data-act="hide" title="${t("Show/hide")}">${ICON.eye}</button><button data-act="remove" title="${t("Remove")}">${ICON.x}</button></span></div>`;
    }
    if (this.cachedAt)
      html += `<div class="row note">${t("Saved history")} · ${new Date(this.cachedAt).toLocaleString(document.documentElement.lang)}</div>`;
    for (const note of this.notes || [])
      html += `<div class="row note">${esc(note)}</div>`;
    this.legendEl.innerHTML = html;
    this.legendEl.onclick = (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === "symbol") return this.app.openSymbolSearch();
      if (act === "rmcompare") {
        this.cfg.compare = this.cfg.compare.filter(
          (s) => s !== btn.closest("[data-compare]").dataset.compare,
        );
        this.app.persist();
        return this.load({ keepView: true });
      }
      const uid = btn.closest("[data-uid]")?.dataset.uid;
      const ind = this.cfg.indicators.find((x) => x.uid === uid);
      if (!ind) return;
      if (act === "remove") this.removeIndicator(uid);
      if (act === "hide") {
        ind.hidden = !ind.hidden;
        this.render(false);
        this.app.persist();
      }
      if (act === "settings") this.app.openIndicatorSettings(this, ind);
    };
  }

  // ---------- indicators ----------
  addIndicator(id, params = {}) {
    const uid = newUid();
    appendIndicator(this.cfg, { uid, id, params });
    this.render(false);
    this.app.persist();
    return uid;
  }
  removeIndicator(uid) {
    this.cfg.indicators = this.cfg.indicators.filter((x) => x.uid !== uid);
    this.render(false);
    this.app.persist();
  }

  // ---------- drawing tools ----------
  // Horizontal drawings match by price alone. Leave both axes to the chart.
  inPricePlot(x, y) {
    return x >= 0 && x < this.chart.timeScale().width() &&
      y >= 0 && y < this.chart.panes()[0].getHeight();
  }

  pointAt(p) {
    if (p.paneIndex) return null; // drawings live on the price pane only
    if (!p.point || p.logical == null) return null;
    const logical =
      this.chart.timeScale().coordinateToLogical(p.point.x) ?? p.logical;
    const price = this.main.coordinateToPrice(p.point.y);
    const time = this.timeOfLogical(logical);
    return price == null || time == null ? null : { time, price };
  }

  async onClick(p) {
    const tool = this.app.tool;
    if (tool === "anchor-pick") {
      const pick = this.app.pendingAnchor;
      const ind = pick?.pane === this && this.cfg.indicators.find((x) => x.uid === pick.uid);
      const pt = this.pointAt(p);
      if (!ind || !pt) return;
      // Snap to the raw bar under the click (works on Renko/Heikin Ashi too).
      let i = this.bars.findIndex((b) => b.time > pt.time) - 1;
      if (i < 0) i = this.bars.length - 1;
      ind.params = { ...ind.params, [pick.key]: this.bars[i].time };
      this.app.pendingAnchor = null;
      this.app.setTool("cursor");
      this.render(false);
      this.app.persist();
      this.app.toast(t("Anchored."));
      return;
    }
    if (tool === "replay-pick") {
      const pt = this.pointAt(p);
      if (!pt) return;
      // map the clicked time back to the raw bars (works for Renko/Heikin Ashi too)
      let i = this.bars.findIndex((b) => b.time > pt.time) - 1;
      if (i < 0) i = this.bars.length - 1;
      this.app.setTool("cursor");
      this.startReplay(Math.max(1, i));
      return;
    }
    if (tool === "cursor") {
      if (p.paneIndex || !p.point || !this.inPricePlot(p.point.x, p.point.y)) return;
      this.drawings.selected = this.drawings.hitTest(p.point.x, p.point.y);
      this.drawings.update();
      return;
    }
    const def = TOOL_BY_ID[tool];
    const d = this.drawings;
    const pt = this.adjustPoint(this.pointAt(p), d.temp?.points.at(-2), p.mods);
    if (!def || !pt) return;
    if (!d.temp) {
      d.temp = { id: newUid(), type: tool, points: [pt] };
      if (def.points > 1) d.temp.points.push({ ...pt });
    } else {
      d.temp.points[d.temp.points.length - 1] = pt;
      if (d.temp.points.length < def.points) d.temp.points.push({ ...pt });
      else d.temp.done = true;
    }
    if (def.points === 1) d.temp.done = true;
    if (d.temp.done) {
      const item = d.temp;
      delete item.done;
      d.temp = null;
      if (item.type === "text") {
        const symbol = this.cfg.symbol;
        const text = await askText(t("Note text"), "", "Add");
        if (this.cfg.symbol !== symbol || this.drawings !== d) return;
        if (!text) {
          d.update();
          this.app.setTool("cursor");
          return;
        }
        item.text = text;
      }
      d.items.push(item);
      d.selected = item;
      this.app.saveDrawings(this.cfg.symbol, d.items);
      if (!this.app.settings.stayInDrawMode) this.app.setTool("cursor");
    }
    d.update();
  }

  // Shift locks the line to 45° steps from `anchor`; Ctrl (Cmd on Mac) snaps to the bar's open, high, low or close.
  adjustPoint(pt, anchor, mods) {
    if (!pt || !mods) return pt;
    let { time, price } = pt;
    if (mods.shiftKey && anchor) {
      const a = { x: this.timeToX(anchor.time), y: this.main.priceToCoordinate(anchor.price) };
      const b = { x: this.timeToX(time), y: this.main.priceToCoordinate(price) };
      if (a.x != null && a.y != null && b.x != null && b.y != null) {
        const c = constrain45(a, b);
        const t = this.timeOfLogical(this.chart.timeScale().coordinateToLogical(c.x));
        const pr = this.main.coordinateToPrice(c.y);
        if (t != null) time = c.axis === "v" ? anchor.time : t;
        if (pr != null) price = c.axis === "h" ? anchor.price : pr;
      }
    }
    if ((mods.ctrlKey || mods.metaKey) && this.shown.length) {
      const l = this.logicalOf(time);
      const bar = this.shown[Math.max(0, Math.min(this.shown.length - 1, Math.round(l)))];
      time = bar.time;
      price = snapToOHLC(bar, price);
    }
    return { ...pt, time, price };
  }

  // Cursor tool: drag a drawing to move it, or drag one of its points to resize it.
  startDrag(e) {
    if (this.app.tool !== "cursor" || e.button !== 0) return;
    const r = this.chartEl.getBoundingClientRect();
    const x0 = e.clientX - r.left,
      y0 = e.clientY - r.top;
    if (!this.inPricePlot(x0, y0)) return;
    const d = this.drawings;
    const handle = d.selected ? d.handleAt(d.selected, x0, y0) : -1;
    const item = handle >= 0 ? d.selected : d.hitTest(x0, y0);
    if (!item) return;
    e.stopPropagation(); // keeps the chart from panning while the drawing moves
    e.preventDefault();
    d.selected = item;
    d.update();
    const orig = item.points.map((p) => ({ ...p }));
    const ts = this.chart.timeScale();
    const move = (ev) => {
      const x = ev.clientX - r.left,
        y = ev.clientY - r.top;
      if (handle >= 0) {
        const pt = this.pointAt({ point: { x, y }, logical: ts.coordinateToLogical(x) });
        const anchor = orig[handle === 0 ? 1 : 0];
        if (pt) item.points[handle] = this.adjustPoint(pt, anchor, ev);
      } else {
        item.points = orig.map((p) => {
          const time = this.timeOfLogical(ts.coordinateToLogical(this.timeToX(p.time) + x - x0));
          const price = this.main.coordinateToPrice(this.main.priceToCoordinate(p.price) + y - y0);
          return time == null || price == null ? p : { ...p, time, price };
        });
      }
      d.update();
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (item.points.some((p, i) => p.time !== orig[i].time || p.price !== orig[i].price))
        this.app.saveDrawings(this.cfg.symbol, d.items);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  deleteSelectedDrawing() {
    const d = this.drawings;
    if (!d.selected) return false;
    d.items = d.items.filter((x) => x !== d.selected);
    d.selected = null;
    d.update();
    this.app.saveDrawings(this.cfg.symbol, d.items);
    return true;
  }

  clearDrawings() {
    this.drawings.items = [];
    this.drawings.selected = null;
    this.drawings.temp = null;
    this.drawings.update();
    this.app.saveDrawings(this.cfg.symbol, []);
  }

  setInteractive(on) {
    this.chart.applyOptions({ handleScroll: on, handleScale: on });
    if (on && this.drawings.temp) {
      this.drawings.temp = null;
      this.drawings.update();
    }
  }

  // ---------- live updates ----------
  captureLiveView() {
    const ts = this.chart.timeScale();
    const view = ts.getVisibleLogicalRange();
    const last = this.times.length - 1;
    if (!view || last < 0 || last < view.from || last > view.to || this.cfg.compare.length) return null;
    const scale = this.main.priceScale();
    const price = scale.options().autoScale ? scale.getVisibleRange() : null;
    return { price, offset: ts.scrollPosition(), spacing: ts.options().barSpacing };
  }

  liveAutoscale(info) {
    const saved = this.liveView;
    if (!saved?.price || !info?.priceRange) return info;
    const ts = this.chart.timeScale();
    // Scrolling and zooming by hand should fit the newly selected bars.
    if (ts.scrollPosition() !== saved.offset || ts.options().barSpacing !== saved.spacing) return info;
    // An extreme rolling off the left edge shouldn't zoom the candles in.
    // Slide the old range just enough to include new prices, widening if needed.
    const { from, to } = saved.price;
    const { minValue: low, maxValue: high } = info.priceRange;
    const log = this.cfg.log && from > 0 && low > 0;
    let minValue = from, maxValue = to;
    if (high > to) {
      maxValue = high;
      minValue = Math.min(low, log ? high * (from / to) : from + (high - to));
    } else if (low < from) {
      minValue = low;
      maxValue = Math.max(high, log ? low * (to / from) : to + (low - from));
    }
    return { ...info, priceRange: { minValue, maxValue } };
  }

  startLive() {
    this.stopLive();
    if (this.replay || this.cachedAt || !this.bars.length || exchange(this.cfg.symbol) === "CSV") return;
    const ex = exchange(this.cfg.symbol);
    const wsTf = BINANCE_WS_TF[this.cfg.tf];
    if (ex === "BINANCE" && this.provider === "Binance" && wsTf)
      this.openSocket(ticker(this.cfg.symbol).toLowerCase(), wsTf, 0);
    else if (ex === "BINANCE" && this.provider === "Binance futures" && wsTf && wsTf !== "1s")
      this.openSocket(ticker(this.cfg.symbol).toLowerCase().replace(/\.p$/, ""), wsTf, 0, ["wss://fstream.binance.com/ws/"]);
    else this.poll();
  }

  openSocket(sym, interval, hostIdx, hosts = [
    "wss://stream.binance.com:9443/ws/",
    "wss://data-stream.binance.vision/ws/",
  ]) {
    if (hostIdx >= hosts.length) return this.poll();
    let opened = false;
    const ws = new WebSocket(`${hosts[hostIdx]}${sym}@kline_${interval}`);
    this.ws = ws;
    ws.onopen = () => {
      opened = true;
      this.app.setStatus("ok");
    };
    ws.onmessage = (m) => {
      if(this.ws!==ws)return;
      const k = JSON.parse(m.data).k;
      if (k)
        this.merge([
          {
            time: k.t / 1000,
            open: +k.o,
            high: +k.h,
            low: +k.l,
            close: +k.c,
            volume: +k.v,
          },
        ]);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!opened) this.openSocket(sym, interval, hostIdx + 1, hosts);
      else this.liveTimer = setTimeout(() => this.startLive(), 3000);
    };
  }

  poll() {
    const kind = ["BINANCE", "COINBASE", "KRAKEN", "BYBIT", "BLOFIN"].includes(
      exchange(this.cfg.symbol),
    )
      ? 3000
      : 10000;
    const token=this.loadToken;
    const tick = async () => {
      try {
        const r = await api.candles(this.cfg.symbol, this.cfg.tf, 5);
        if(token!==this.loadToken || this.replay)return;
        // A 15-minute jump can leave missing bars or newer, now inaccessible
        // prices on the chart. Replace the series when the access level changes.
        if (r.moexAccess && r.moexAccess !== this.moexAccess &&
            (r.moexAccess === "granted" || this.moexAccess === "granted")) {
          return this.load({ keepView: true });
        }
        this.moexAccess = r.moexAccess;
        this.merge(r.candles);
      } catch (error) {
        if (token === this.loadToken && moexPassport && this.provider === "MOEX ISS")
          this.moexAccess = passportError(error);
      }
      if(token===this.loadToken && !this.replay)this.liveTimer = setTimeout(tick, kind);
    };
    this.liveTimer = setTimeout(tick, kind);
  }

  stopLive() {
    clearTimeout(this.liveTimer);
    this.liveTimer = null;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close();
    }
  }

  merge(newBars) {
    if(newBars.length)this.updatedAt=Date.now();
    if (!this.bars.length || this.replay || this.loading) return;
    const previousLength = this.bars.length;
    let firstChanged = previousLength;
    for (const b of newBars) {
      const last = this.bars.at(-1);
      if (b.time === last.time) {
        firstChanged = Math.min(firstChanged, this.bars.length - 1);
        this.bars[this.bars.length - 1] = b;
      } else if (b.time > last.time) {
        this.bars.push(b);
      }
    }
    if (firstChanged === this.bars.length) return;
    const appended = this.bars.length > previousLength;
    this.liveView = this.captureLiveView();
    const last = this.bars.at(-1);
    this.app.onPrice(this.cfg.symbol, last.close);
    const simple = [
      "candles",
      "hollow",
      "bars",
      "line",
      "linemarkers",
      "step",
      "area",
      "baseline",
      "columns",
    ].includes(this.cfg.type);
    if (simple) {
      this.shown = this.bars;
      // Polling can finalize the previous candle and deliver several new ones.
      for (let i = firstChanged; i < this.bars.length; i++) {
        const bar = this.bars[i];
        this.times[i] = this.toChart(bar.time);
        this.main.update(this.pointFor(bar));
        this.volume?.update(this.volPoint(bar));
      }
    }
    const now = Date.now();
    // Refresh on the first tick of the next interval, including delayed feeds.
    for (const [tf, h] of Object.entries(this.mtf || {}))
      if (last.time >= h.nextClose || now - h.at > 60000) this.loadMtf(tf);
    if (appended || !simple || now - (this.lastFull || 0) > 1500) {
      this.lastFull = now;
      if (simple) {
        this.renderIndicators();
        this.updateLegend();
      } else this.render(false, { live: true });
    }
    // With projections (e.g. Ichimoku) the newest candle can be visible even
    // though the last point of the indicator is offscreen. Follow the candle.
    const offset = this.liveView?.offset;
    const ts = this.chart.timeScale();
    if (offset < 0 && ts.scrollPosition() !== offset) ts.scrollToPosition(offset, false);
    if (appended) this.updateLatestButton();
  }

  // ---------- bar replay ----------
  translateReplay(bar = this.el.querySelector(".replay-bar")) {
    if (!bar) return;
    const follower = bar.classList.contains("follower");
    bar.querySelector(".hint").textContent = t(follower ? "Synced replay" : "Replay");
    if (follower) return;
    const actions = { back: "Step back", play: "Play / pause", fwd: "Step forward",
      speed: "Speed", pick: "Pick a new start bar", exit: "Back to live" };
    for (const [action, title] of Object.entries(actions))
      bar.querySelector(`[data-r="${action}"]`).title = t(title);
    bar.querySelector('[data-r="pick"]').textContent = t("Jump to…");
    bar.querySelector('[data-r="exit"]').textContent = t("Exit");
    const sync = bar.querySelector("label");
    if (sync) {
      sync.title = t("Replay every chart in the layout to the same moment");
      sync.querySelector("span").textContent = t("All charts");
    }
  }

  startReplay(index) {
    this.stopLive();
    this.replay = {
      index: Math.max(1, Math.min(index, this.bars.length - 1)),
      playing: false,
      speed: 2,
    };
    let bar = this.el.querySelector(".replay-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "replay-bar";
      bar.innerHTML = `<span class="hint"></span>
        <button data-r="back">&#9664;&#9664;</button>
        <button data-r="play">&#9654;</button>
        <button data-r="fwd">&#9654;&#9654;</button>
        <select data-r="speed"><option value="0.5">0.5x</option><option value="1">1x</option><option value="2" selected>2x</option><option value="5">5x</option><option value="10">10x</option></select>
        <button data-r="pick"></button>
        ${this.app.panes.length > 1 ? `<label class="hint"><input type="checkbox" data-r="sync" ${this.app.settings.syncReplay ? "checked" : ""}> <span></span></label>` : ""}
        <button data-r="exit"></button>`;
      this.translateReplay(bar);
      this.el.appendChild(bar);
      bar.addEventListener("click", (e) => {
        const r = e.target.closest("[data-r]")?.dataset.r;
        if (r === "back") this.replayStep(-1);
        if (r === "fwd") this.replayStep(1);
        if (r === "play") this.toggleReplay();
        if (r === "pick") this.app.setTool("replay-pick");
        if (r === "exit") this.stopReplay();
      });
      const sync = bar.querySelector('[data-r="sync"]');
      if (sync)
        sync.onchange = (e) => {
          this.app.settings.syncReplay = e.target.checked;
          this.app.persist();
          if (e.target.checked) this.app.onReplayStart?.(this);
          else this.app.onReplayStop?.(this, { keepSelf: true });
        };
      bar.querySelector('[data-r="speed"]').onchange = (e) => {
        this.replay.speed = Number(e.target.value);
        if (this.replay.playing) {
          this.toggleReplay();
          this.toggleReplay();
        }
      };
    }
    this.render(false);
    this.app.onReplayStart?.(this);
  }

  // Follow another chart's replay: show only the bars that had finished by `endTime`.
  replayTo(endTime) {
    const sec = parseTf(this.cfg.tf).seconds;
    let i = this.bars.length - 1;
    while (i > 0 && this.bars[i].time + sec > endTime) i--;
    if (!this.replay) {
      this.stopLive();
      this.replay = { index: i, playing: false, speed: 2, follower: true };
      this.el.querySelector(".replay-bar")?.remove();
      const tag = document.createElement("div");
      tag.className = "replay-bar follower";
      tag.innerHTML = `<span class="hint">${t("Synced replay")}</span>`;
      this.el.appendChild(tag);
    } else this.replay.index = i;
    this.render(false);
  }

  replayStep(dir) {
    if (!this.replay) return;
    const next = this.replay.index + dir;
    if (next < 1 || next >= this.bars.length) {
      if (this.replay.playing) this.toggleReplay();
      return;
    }
    this.replay.index = next;
    this.render(false);
    this.app.onReplayBar?.(this, this.bars[next]);
  }

  toggleReplay() {
    if (!this.replay) return;
    this.replay.playing = !this.replay.playing;
    clearInterval(this.replayTimer);
    if (this.replay.playing)
      this.replayTimer = setInterval(
        () => this.replayStep(1),
        1000 / this.replay.speed,
      );
    const btn = this.el.querySelector('[data-r="play"]');
    if (btn)
      btn.innerHTML = this.replay.playing ? "&#10074;&#10074;" : "&#9654;";
  }

  stopReplay() {
    clearInterval(this.replayTimer);
    const wasFollower = this.replay?.follower;
    this.replay = null;
    this.el.querySelector(".replay-bar")?.remove();
    this.render(true);
    this.startLive();
    if (!wasFollower) this.app.onReplayStop?.(this);
  }

  // ---------- export ----------
  screenshot() {
    const canvas = this.chart.takeScreenshot(true);
    const ctx = canvas.getContext("2d");
    ctx.font = "600 14px -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = css("--text");
    ctx.fillText(`${ticker(this.cfg.symbol)} · ${this.cfg.tf}`, 12, 22);
    return canvas;
  }

  destroy() {
    this.loadToken?.abort();
    this.loadToken=null;
    this.stopLive();
    clearInterval(this.replayTimer);
    this.chart.remove();
  }
}
