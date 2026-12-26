import { barsOf } from "./analysis.js";
import { check } from "./registry.js";
import { parseTf } from "../../lib/series.js";

// Resolve all defaults once. Never mix a new chart or a live feed into replay.
export function candleReader(app, api) {
  return async (p, args, limit, signal, partial = false) => {
    const { cfg, loadToken, replay } = p;
    const { symbol: active, tf: current } = cfg;
    const { symbol = active, tf = args.timeframes?.[0] ?? current } = args;
    const frames = [...new Set([tf, ...(args.timeframes ?? [])])];
    check(frames.length <= 6, "At most six distinct timeframes");
    const local = (frame) => symbol === active && frame === current;
    if (replay) check(frames.every(local), "Live sources unavailable in replay");
    const verify = () => {
      signal?.throwIfAborted();
      check(
        app.active === p && p.cfg === cfg && p.loadToken === loadToken &&
          cfg.symbol === active && cfg.tf === current && p.replay === replay,
        "Chart changed during candle request",
      );
    };
    verify();
    const series = await Promise.all(frames.map(async (frame) => {
      try {
        const bars = local(frame)
          ? barsOf(p)
          : (await api.candles(symbol, frame, Math.max(100, limit), { signal })).candles;
        check(bars?.length, "No candles for " + symbol + " " + frame);
        return { tf: frame, candles: bars.slice(-limit) };
      } catch (error) {
        if (!partial) throw error;
        return { tf: frame, error: error.message };
      }
    }));
    verify();
    return { symbol, series };
  };
}

function jpeg(src) {
  const scale = Math.min(1, 1200 / src.width, 800 / src.height);
  const out = document.createElement("canvas");
  out.width = Math.round(src.width * scale);
  out.height = Math.round(src.height * scale);
  out.getContext("2d").drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.85);
}

export async function captureChart(read, p, args, signal) {
  const { symbol = p.cfg.symbol, tf = p.cfg.tf, limit } = args;
  if (symbol === p.cfg.symbol && tf === p.cfg.tf && limit === undefined) {
    barsOf(p);
    return { symbol, tf, image: jpeg(p.chart.takeScreenshot()) };
  }
  const { series } = await read(p, args, limit ?? 150, signal);
  const bars = series[0].candles;
  const lw = globalThis.LightweightCharts;
  const { up, down, bg } = p.look();
  const theme = p.themeOptions();
  // A detached fixed-size chart has no subscriptions, persisted settings or visible tab.
  const chart = lw.createChart(document.createElement("div"), {
    ...theme,
    width: 1200,
    height: 660,
    timeScale: {
      ...theme.timeScale,
      timeVisible: parseTf(tf).seconds < 86400,
      secondsVisible: tf.endsWith("s"),
    },
  });
  try {
    const last = bars.at(-1).close;
    const precision = last >= 100 ? 2 : last >= 1 ? 4 : last >= 0.01 ? 6 : 8;
    const price = chart.addSeries(lw.CandlestickSeries, {
      upColor: up, downColor: down, wickUpColor: up, wickDownColor: down,
      borderVisible: false,
      priceFormat: { type: "price", precision, minMove: 10 ** -precision },
    });
    price.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });
    price.setData(bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    const volume = chart.addSeries(lw.HistogramSeries, {
      priceScaleId: "volume", priceFormat: { type: "volume" },
      lastValueVisible: false, priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volume.setData(bars.map((b) => ({
      time: b.time, value: b.volume ?? 0, color: b.close >= b.open ? up : down,
    })));
    chart.timeScale().fitContent();
    const src = chart.takeScreenshot();
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 704;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1200, 704);
    ctx.fillStyle = theme.layout.textColor;
    ctx.font = "600 19px sans-serif";
    ctx.fillText(symbol + "   ·   " + tf + "   ·   UTC", 16, 29);
    ctx.drawImage(src, 0, 44, 1200, 660);
    return { symbol, tf, bars: bars.length, image: canvas.toDataURL("image/jpeg", 0.85) };
  } finally {
    chart.remove();
  }
}
