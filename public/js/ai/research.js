import { EXAMPLE_STRATEGIES, backtest } from "../../lib/backtest.js";
import { monteCarlo, quantChecks } from "../../lib/strategy-checks.js";

export function calculate({
  name,
  bars,
  strategy,
  runs = 1000,
  offset = 0,
  limit = 20,
  presets = Object.keys(EXAMPLE_STRATEGIES),
}) {
  if (name === "run_backtest") return { strategy, stats: backtest(bars, strategy).stats };
  if (name === "get_strategy_report") {
    const { stats, trades } = backtest(bars, strategy);
    return {
      strategy,
      stats,
      trades: trades.slice(offset, offset + limit),
      offset,
      nextOffset: offset + limit < trades.length ? offset + limit : null,
    };
  }
  if (name === "compare_strategies")
    return {
      results: presets.map((name) => ({ name, stats: backtest(bars, EXAMPLE_STRATEGIES[name]).stats })),
    };
  if (name === "run_monte_carlo") {
    const trades = backtest(bars, strategy).trades;
    const simulation = monteCarlo(
      trades.map((t) => (t.pnlPct * (strategy.positionPct ?? 100)) / 100),
      runs,
    );
    if (!simulation) throw new Error("Need five or more closed trades");
    return { simulation };
  }
  const { tunables, variants, walkForward } = quantChecks(bars, strategy, { mcRuns: 100 });
  if (name === "optimize_parameters")
    return {
      tunables,
      variants: variants.sort((a, b) => (b.sharpe ?? -Infinity) - (a.sharpe ?? -Infinity)),
    };
  if (!walkForward) throw new Error("Insufficient history or no tunable indicators");
  return { tunables, walkForward };
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    try {
      self.postMessage({ result: calculate(data) });
    } catch (e) {
      self.postMessage({ error: e.message });
    }
  };
}
