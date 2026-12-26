import { hasStroke, isOHLC } from "../../lib/plots.js";
import { plotOptions, plotOpacity, withOpacity } from "./indicator-style.js";

const CLEAR = "rgba(0,0,0,0)";

export function seriesType(lw, kind) {
  switch (kind) {
    case "area": return lw.AreaSeries;
    case "baseline": return lw.BaselineSeries;
    case "histogram": return lw.HistogramSeries;
    case "candles": return lw.CandlestickSeries;
    case "bars": return lw.BarSeries;
    default: return lw.LineSeries;
  }
}

// Line, area and baseline series use different keys for point overrides.
// A transparent gap must suppress both the stroke and every fill stop.
function paint(config, color, other = color) {
  const { kind, gradient, fillOpacity } = config;
  if (kind === "area") {
    const topColor = withOpacity(color, fillOpacity);
    return { lineColor: color, topColor, bottomColor: gradient ? CLEAR : topColor };
  }
  if (kind === "baseline") {
    const top = withOpacity(color, fillOpacity), bottom = withOpacity(other, fillOpacity);
    return {
      topLineColor: color, bottomLineColor: other,
      topFillColor1: top, topFillColor2: gradient ? CLEAR : top,
      bottomFillColor1: gradient ? CLEAR : bottom, bottomFillColor2: bottom,
    };
  }
  if (kind === "candles") return { color, borderColor: color, wickColor: color };
  return { color };
}

export function seriesStyle(ind, out, config) {
  const { kind, baseValue, colorBy } = config;
  const { color, lineStyle, lineWidth } = plotOptions(ind, out);
  const down = colorBy === "fixed" ? color : withOpacity(config.downColor, plotOpacity(ind, out));
  if (kind === "candles") return {
    upColor: color, downColor: down, borderUpColor: color, borderDownColor: down,
    wickUpColor: color, wickDownColor: down,
  };
  if (kind === "bars") return { upColor: color, downColor: down };
  if (kind === "histogram") return { color, base: baseValue };
  if (kind === "dots") return { color, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 };
  const stroke = { lineStyle, lineWidth };
  if (kind === "area") return { ...stroke, ...paint(config, color), relativeGradient: true };
  if (kind === "baseline") return {
    ...stroke, ...paint(config, color, down), baseValue: { type: "price", price: baseValue }, relativeGradient: true,
  };
  return {
    ...stroke, color, lineType: kind === "step" ? 1 : kind === "curved" ? 2 : 0,
    pointMarkersVisible: kind === "linemarkers",
  };
}

export function seriesData(ind, out, config, result, timeAt, n, spectrum) {
  const { key } = out, { kind, colorBy, baseValue } = config;
  const values = result[key], data = [], gaps = hasStroke(kind);
  const bars = result["@ohlc:" + key], down = result["@down:" + key];
  const opacity = plotOpacity(ind, out);
  const primary = plotOptions(ind, out).color, secondary = withOpacity(config.downColor, opacity);
  const upPaint = paint(config, primary), downPaint = paint(config, secondary);
  const clear = paint(config, CLEAR), shades = new Map();
  const colors = kind === "histogram" && colorBy === "auto" && result.colors;
  let previous = false, end = values.length;
  // Keep the index mapping across gaps in forward-shifted plots (Ichimoku).
  while (end > n && !Number.isFinite(values[end - 1])) end--;
  for (let i = 0; i < end; i++) {
    const v = values[i], time = timeAt(i);
    if (!Number.isFinite(v)) {
      if (spectrum && result.power[i]) {
        // Keep the spectrum axis even when no dominant period was found.
        const blank = isOHLC(kind) ? { open: result.minPeriod, high: result.minPeriod, low: result.minPeriod, close: result.minPeriod }
          : { value: result.minPeriod };
        data.push({ time, ...blank, ...clear });
      } else data.push({ time });
      continue;
    }
    const point = isOHLC(kind)
      ? { time, open: bars[i].open, high: bars[i].high, low: bars[i].low, close: v }
      : { time, value: v };
    if (gaps && previous && !Number.isFinite(values[i - 1])) {
      // Whitespace alone is bridged by Lightweight Charts. Insert invisible
      // segments using the first value after the gap, never a zero price.
      for (let j = i - 1; j >= 0 && !Number.isFinite(values[j]); j--)
        Object.assign(data[j], { value: v }, clear);
    }
    previous = true;
    if (gaps && i + 1 < end && (!Number.isFinite(values[i + 1]) || result.breaks?.[i + 1]))
      Object.assign(point, clear);
    else if (colorBy === "value") Object.assign(point, v < baseValue ? downPaint : upPaint);
    else if (colorBy === "direction") {
      // LW colours a segment from its left endpoint. Use the change ending
      // at its right endpoint so falling segments get the falling colour.
      const segment = gaps && kind !== "step" && i + 1 < end;
      Object.assign(point, down[segment ? i + 1 : i] ? downPaint : upPaint);
    }
    else if (colors?.[i]) {
      const c = colors[i];
      if (!shades.has(c)) shades.set(c, withOpacity(c, opacity));
      point.color = shades.get(c);
    }
    data.push(point);
  }
  return data;
}
