import { quantChecks } from "../lib/quant.js";

self.onmessage = ({ data: { bars, strat, subBars } }) => {
  try {
    self.postMessage({ checks: quantChecks(bars, strat, { subBars }) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
