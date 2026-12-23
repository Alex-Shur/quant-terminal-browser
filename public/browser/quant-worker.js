import { quantChecks } from "../lib/strategy-checks.js";

self.onmessage = ({ data: { bars, strat, subBars } }) => {
  try {
    self.postMessage({ checks: quantChecks(bars, strat, { subBars }) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
