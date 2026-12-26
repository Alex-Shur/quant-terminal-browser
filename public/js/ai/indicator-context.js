import { BY_ID, compute, defaults, periodKey } from "../../lib/indicators.js";
import { parseTf, projectIndicator } from "../../lib/series.js";
import { VolumeProfile, RangeVolumeProfile, SessionVolumeProfile } from "../volume-profile.js";
import { check } from "./registry.js";

function profileValues(bars, result, limit, tf) {
  if (!bars.length) return [];
  const { sessionProfile, rangeProfile } = result;
  const settings = sessionProfile || rangeProfile || result.volumeProfile;
  let ranges;
  if (sessionProfile) {
    const period = SessionVolumeProfile.periodFor(settings.period, parseTf(tf).seconds);
    ranges = SessionVolumeProfile.sessions(bars, period, periodKey).slice(-limit);
  } else {
    const span = rangeProfile
      ? RangeVolumeProfile.span(bars, settings.from, settings.to)
      : { from: 0, to: bars.length - 1 };
    ranges = span ? [span] : [];
  }
  return ranges.map(({ from, to }) => {
    const profile = VolumeProfile.profile(
      bars.slice(from, to + 1), Math.min(200, settings.rows), settings.valueArea,
    );
    const times = { from: bars[from].time, time: bars[to].time };
    if (!profile) return { ...times, error: "No volume or price range" };
    const { lo, step, poc, vaLow, vaHigh } = profile;
    return {
      ...times,
      poc: lo + (poc + 0.5) * step,
      valueAreaLow: lo + vaLow * step,
      valueAreaHigh: lo + (vaHigh + 1) * step,
    };
  });
}

export function values(bars, result, limit, tf) {
  check(result && !result.pending && !result.error, "Indicator not ready");
  if (result.volumeProfile || result.sessionProfile || result.rangeProfile)
    return profileValues(bars, result, limit, tf);
  const start = Math.max(bars.length - limit, 0);
  const fields = Object.entries(result).filter(
    ([k, a]) => Array.isArray(a) && !["markers", "power"].includes(k),
  );
  const markers = new Map();
  for (const marker of result.markers ?? []) {
    if (!markers.has(marker.time)) markers.set(marker.time, []);
    markers.get(marker.time).push(marker);
  }
  return bars.slice(start).map(({ time }, i) => ({
    time,
    ...Object.fromEntries(fields.map(([k, a]) => [k, a[start + i]])),
    ...(result.markers ? { markers: markers.get(time) ?? [] } : {}),
  }));
}

export function activeIndicators(p) {
  return p.cfg.indicators.map((ind) => {
    const def = BY_ID[ind.id];
    return {
      uid: ind.uid,
      id: ind.id,
      name: def?.name ?? ind.id,
      tf: ind.tf || p.cfg.tf,
      shift: ind.shift || 0,
      hidden: !!ind.hidden,
      params: { ...defaults(ind.id), ...(p.indicatorParams?.(ind) ?? ind.params) },
      ...(def?.levels?.length && { levels: def.levels }),
    };
  });
}

// Never substitute a different study or silently treat an empty warm-up as a signal.
function summarize(ind, bars, result, limit, tf) {
  check(result && !result.pending, "Indicator not ready");
  check(!result.error, result.error);
  const rows = values(bars, result, limit, tf);
  const latest = rows.at(-1);
  check(latest, "No values in this range");
  check(!latest.error, latest.error);
  const outputs = BY_ID[ind.id]?.outputs ?? [];
  if (outputs.length && !rows.some((row) => outputs.some(({ key }) => Number.isFinite(row[key]))))
    throw new Error("No values in the requested window. Check history length, source and shift.");
  return rows;
}

export function chartIndicators(p, limit, visible, canRead) {
  return activeIndicators(p).filter((ind) => !ind.hidden).map((ind) => {
    try {
      check(canRead, "get_indicator_values disabled");
      check(!p.loading && p.shown.length, "Chart loading or empty");
      const result = p.indResults?.[ind.uid];
      const bars = result?.volumeProfile ? visible(p) : p.shown;
      return { ...ind, values: summarize(ind, bars, result, limit, p.cfg.tf) };
    } catch (e) {
      return { ...ind, error: e.message };
    }
  });
}

function sourceOf(ind) {
  const src = String(ind.params.source ?? "");
  return src.startsWith("ind:") ? src.split(":").slice(1) : null;
}

// Resolve by instance UID: a chart can contain multiple instances with different inputs.
// A hidden source can supply a visible study, but is never reported as a visible study.
function dependencies(list) {
  const all = new Map(list.map((ind) => [ind.uid, ind]));
  const needed = new Map();
  function visit(ind) {
    if (!ind || needed.has(ind.uid)) return;
    needed.set(ind.uid, ind);
    const source = sourceOf(ind);
    if (source) visit(all.get(source[0]));
  }
  for (const ind of list) if (!ind.hidden) visit(ind);
  return needed;
}

function computeFrame(bars, tf, needed, definitions, approved, limit) {
  const cache = new Map();
  const computing = new Set();
  function calculate(ind) {
    if (cache.has(ind.uid)) return cache.get(ind.uid);
    check(!computing.has(ind.uid), "Circular indicator source");
    computing.add(ind.uid);
    try {
      const { id, params, shift } = ind;
      check(definitions.get(id) && BY_ID[id] === definitions.get(id), "Indicator missing or changed");
      const custom = id.startsWith("custom:");
      check(!custom || approved, "Custom indicator execution not approved");
      let input = bars;
      const source = sourceOf(ind);
      if (source) {
        const parent = needed.get(source[0]);
        check(parent, "Missing source indicator");
        const series = calculate(parent)[source[1]];
        check(Array.isArray(series), "Missing source output");
        input = bars.map((b, i) => {
          const v = series[i];
          return { ...b, open: v, high: v, low: v, close: v };
        });
      } else if (custom) input = bars.map((b) => ({ ...b }));
      const output = compute(id, input, source ? { ...params, source: "close" } : params);
      const result = projectIndicator(output, bars, shift);
      cache.set(ind.uid, result);
      return result;
    } finally {
      computing.delete(ind.uid);
    }
  }
  return [...needed.values()].filter((ind) => !ind.hidden).map((ind) => {
    const info = { ...ind, chartTf: ind.tf, tf };
    try {
      return { ...info, values: summarize(ind, bars, calculate(ind), limit, tf) };
    } catch (e) {
      return { ...info, error: e.message };
    }
  });
}

export async function timeframeIndicators(p, result, args, tools, requestApproval, signal) {
  const needed = dependencies(activeIndicators(p));
  if (!needed.size) return result;
  if (!tools.isEnabled("calculate_indicator"))
    return { ...result, indicatorsError: "calculate_indicator disabled" };
  const definitions = new Map();
  const custom = [];
  for (const ind of needed.values()) {
    definitions.set(ind.id, BY_ID[ind.id]);
    if (ind.id.startsWith("custom:")) custom.push(ind);
  }
  let approved = false;
  if (custom.length && result.series.some((s) => s.candles)) {
    const replay = p.replay;
    approved = (await requestApproval({ ...args, symbol: result.symbol, customIndicators: custom })) === true;
    check(p.replay === replay, "Replay changed during approval");
    check(tools.isEnabled("calculate_indicator") && tools.isEnabled("get_active_indicators"),
      "Indicator tools disabled during approval");
  }
  for (const frame of result.series) {
    signal?.throwIfAborted();
    if (frame.candles)
      frame.indicators = computeFrame(
        frame.candles, frame.tf, needed, definitions, approved, args.indicatorLimit ?? 5,
      );
  }
  return result;
}
