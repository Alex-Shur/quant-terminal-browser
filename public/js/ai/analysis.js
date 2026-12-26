import { ta, BY_ID } from "../../lib/indicators.js";
import { strategyTools } from "./strategies.js";
import { check, integer } from "./registry.js";

export function barsOf(p) {
  check(!p.loading && p.shown.length, "Chart loading or empty. Wait for candles.");
  return p.shown;
}

export function definition(id, installed = false) {
  check(
    typeof id === "string" && Object.hasOwn(BY_ID, id) && (installed || !id.startsWith("custom:")),
    installed
      ? "Use a built-in or installed custom ID from list_indicators"
      : "Use a built-in indicator ID from list_indicators",
  );
  return BY_ID[id];
}

export function parameters(id, params = {}, installed = false) {
  const d = definition(id, installed);
  check(params && typeof params === "object" && !Array.isArray(params), "Expected parameter object");
  for (const [k, v] of Object.entries(params)) {
    const input = d.inputs?.find((i) => i.key === k);
    check(input, "Unknown input " + k + " for " + id);
    const ok =
      input.type === "select"
        ? input.options.includes(v)
        : input.type === "source"
          ? ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "hlcc4"].includes(v)
          : Number.isFinite(v) &&
            (input.type === "float" || Number.isSafeInteger(v)) &&
            v >=
              (input.min ??
                (input.type === "int"
                  ? Math.min(1, input.default)
                  : input.type === "time"
                    ? 0
                    : -500)) &&
            v <= (input.max ?? (input.type === "time" ? 1e10 : 500));
    check(ok, "Invalid " + k + " for " + id);
  }
  return params;
}

export function analysisTools(add, app) {
  const dsp = (name, description, fn) =>
    add(name, description + ". barsAgo selects a historical endpoint (default 0, latest).", { barsAgo: integer(0, 999) }, [], ({ barsAgo = 0 }, p) => {
      const shown = barsOf(p);
      const end = shown.length - barsAgo;
      check(end > 0, "Insufficient history for barsAgo");
      const bars = shown.slice(Math.max(0, end - 1000), end);
      const close = bars.map((b) => b.close);
      return { symbol: p.cfg.symbol, tf: p.cfg.tf, time: bars.at(-1).time, ...fn(close) };
    });
  dsp("get_dominant_cycle", "Latest Hilbert dominant cycle in bars", (c) => ({
    period: ta.dominantCycle(c).at(-1),
  }));
  dsp("get_cycle_phase", "Latest Hilbert phase in degrees and period in bars", (c) => {
    const { phase, period } = ta.hilbertTransform(c);
    return { degrees: phase.at(-1), period: period.at(-1) };
  });
  dsp("get_hurst_coefficient", "Smoothed Hurst coefficient (30,20)", (c) => ({
    hurst: ta.hurstCoefficient(c).at(-1),
  }));
  dsp(
    "get_cycle_spectrum",
    "Autocorrelation periodogram, latest relative power for periods 10 to 48 bars",
    (c) => {
      const { period, power } = ta.autocorrelationPeriodogram(c);
      return {
        period: period.at(-1),
        minPeriod: 10,
        maxPeriod: 48,
        power: power.at(-1) ? Array.from(power.at(-1)) : null,
      };
    },
  );
  dsp("analyze_market_regime", "Heuristic based on Hurst (30,20), not a forecast", (c) => {
    const h = ta.hurstCoefficient(c).at(-1);
    return {
      hurst: h,
      regime: !Number.isFinite(h)
        ? "insufficient history"
        : h > 0.55
          ? "persistent"
          : h < 0.45
            ? "mean reverting"
            : "neutral",
      thresholds: [0.45, 0.55],
      dominantCycle: ta.dominantCycle(c).at(-1),
    };
  });

  strategyTools(add, app, parameters, async (job, p, count, signal) => {
    const bars = barsOf(p).slice(-(count || 3000));
    check(bars.length >= 50, "Need at least 50 bars");
    return {
      symbol: p.cfg.symbol,
      tf: p.cfg.tf,
      type: p.cfg.type,
      bars: bars.length,
      from: bars[0].time,
      to: bars.at(-1).time,
      ...(await computeAsync({ ...job, bars }, signal)),
    };
  });
}

async function computeAsync(job, signal) {
  if (typeof Worker === "undefined") return (await import("./research.js")).calculate(job);
  const worker = new Worker(new URL("./research.js", import.meta.url), { type: "module" });
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }) =>
        data.error ? reject(new Error(data.error)) : resolve(data.result);
      worker.onerror = (e) => reject(new Error(e.message || "Research worker unavailable"));
      worker.postMessage(job);
    });
  } finally {
    worker.terminate();
    signal?.removeEventListener("abort", abort);
  }
}
