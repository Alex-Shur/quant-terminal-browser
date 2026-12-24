// The same plot vocabulary is used by the script validator, settings and renderer.
export const plotKinds = {
  line: "Line", linemarkers: "Line with markers", step: "Step line", curved: "Curved line",
  dots: "Dots", histogram: "Histogram", area: "Area", baseline: "Baseline",
  candles: "Candles", bars: "Bars", band: "Band", cloud: "Cloud",
};
export const colorModes = {
  auto: "Automatic", fixed: "Single colour", value: "By value", direction: "By direction",
};
export const isOHLC = kind => kind === "candles" || kind === "bars";
export const isBand = kind => kind === "band" || kind === "cloud";
export const hasStroke = kind => !isOHLC(kind) && !["histogram", "dots"].includes(kind);
export const hasFill = kind => isBand(kind) || kind === "area" || kind === "baseline";

export function checkPlot(o, outputs, at, problems) {
  const check = (key, valid, rule) => {
    if (o[key] !== undefined && !valid(o[key])) problems.push(at + ": `" + key + "` must be " + rule);
  };
  check("kind", v => typeof v === "string" && Object.hasOwn(plotKinds, v), "one of " + Object.keys(plotKinds).join(", "));
  check("colorBy", v => typeof v === "string" && Object.hasOwn(colorModes, v), "auto, fixed, value or direction");
  check("downColor", v => typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v), "a colour like #ef5350");
  check("baseValue", Number.isFinite, "a number");
  check("fillOpacity", v => Number.isInteger(v) && v >= 0 && v <= 100, "an integer from 0 to 100");
  check("gradient", v => typeof v === "boolean", "true or false");
  if (isBand(o.kind) && (typeof o.fillTo !== "string" || o.fillTo === o.key ||
      !outputs.some(other => other?.key === o.fillTo)))
    problems.push(at + ": `fillTo` must name another output of this indicator");
}

export function plotConfig(ind, out) {
  const saved = ind.plots?.[out.key];
  const kind = saved?.kind ?? (out.dots ? "dots" : out.kind ?? "line");
  return {
    kind: Object.hasOwn(plotKinds, kind) ? kind : "line",
    colorBy: saved?.colorBy ?? out.colorBy ?? "auto",
    downColor: saved?.downColor ?? out.downColor ?? "#ef5350",
    baseValue: saved?.baseValue ?? out.baseValue ?? 0,
    fillTo: saved?.fillTo ?? out.fillTo,
    fillOpacity: saved?.fillOpacity ?? out.fillOpacity ?? 25,
    gradient: saved?.gradient ?? out.gradient ?? false,
  };
}

export function validCandle(v) {
  return v && [v.open, v.high, v.low, v.close].every(Number.isFinite) &&
    v.high >= Math.max(v.open, v.close) && v.low <= Math.min(v.open, v.close);
}

// Prepare geometry and direction on the source interval, before projection.
// Private arrays follow the same shift/replay mapping as numeric series.
// The public output remains numeric (close) for rules, scripts and exports.
export function preparePlots(result, outputs, ind) {
  let res = result;
  for (const out of outputs) {
    const key = out.key, raw = result[key];
    if (!Array.isArray(raw)) continue;
    const native = isOHLC(out.kind);
    const config = ind && plotConfig(ind, out);
    const candles = config && isOHLC(config.kind);
    const direction = config?.colorBy === "direction";
    if (!native && !candles && !direction) continue;
    if (res === result) res = { ...result };
    const values = native ? raw.map(v => v && typeof v === "object" ? (validCandle(v) ? v.close : NaN) : v) : raw;
    res[key] = values;
    if (candles) res["@ohlc:" + key] = values.map((close, i) => {
      if (!Number.isFinite(close)) return null;
      if (native && typeof raw[i] === "object") return raw[i];
      const open = Number.isFinite(values[i - 1]) && !result.breaks?.[i] ? values[i - 1] : close;
      return { open, high: Math.max(open, close), low: Math.min(open, close), close };
    });
    if (direction) res["@down:" + key] = values.map((v, i) =>
      !result.breaks?.[i] && Number.isFinite(values[i - 1]) && v < values[i - 1]);
  }
  return res;
}
