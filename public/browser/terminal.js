import * as data from "./providers.js";
import * as info from "./market-info.js";
import * as alerts from "./alerts.js";
import * as custom from "./custom.js";
import * as store from "./store.js";
import { excludeMoexAuction, marketURL, moexPassport, pageProxy } from "./sources.js";
import { importBars } from "./imports.js";
import { conditionFn } from "../lib/backtest.js";
import { t } from "../js/i18n.js";

// Only full charts can use a saved snapshot. A price poll, scan, alert or paper fill
// must never silently use stale candles when the market-data endpoint is down.
async function candles(symbol, tf, limit = 3000, { signal, onProgress } = {}) {
  const filtered = excludeMoexAuction && /MOEX:/i.test(symbol);
  const key = (filtered ? "chart:regular2:" : "chart:") + JSON.stringify([symbol, tf, limit]);
  const version = store.historyVersion;
  const snapshot = onProgress && !symbol.startsWith("CSV:");
  // Don't mix private MOEX charts (including spreads) with public offline history.
  const canCache = (result) => !moexPassport || !result.symbol.includes("MOEX:");
  signal?.throwIfAborted();
  try {
    if (snapshot && globalThis.navigator?.onLine === false) throw new Error(t("Offline"));
    const result = await data.getCandles(
      symbol,
      tf,
      limit,
      onProgress &&
        ((event) => {
          if (!signal?.aborted) onProgress(event);
        }),
    );
    if (snapshot && version === store.historyVersion && canCache(result) && result.candles.length)
      await store.remember(key, result);
    signal?.throwIfAborted();
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    if (snapshot) {
      const saved = await store.recall(key);
      signal?.throwIfAborted();
      if (saved && canCache(saved.value)) return { ...saved.value, cachedAt: saved.at };
    }
    throw error;
  }
}

async function screener(universe) {
  if (universe === "crypto") return data.cryptoScreener();
  if (universe.startsWith("moex")) return data.moexScreener(universe);
  if (universe === "india") return data.indiaScreener();
  return data.nasdaqScreener(universe === "etf" ? "etf" : "stocks");
}
async function scan({ symbols, tf = "1D", rules = [], indicators = {} }) {
  const items = symbols.slice(0, 150);
  const results = [];
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      const symbol = items[index];
      try {
        const { candles } = await data.getCandles(symbol, tf, 400);
        const make = conditionFn(candles, indicators);
        const passes = rules.map((r) => make(r)(candles.length - 1));
        results[index] = { symbol, pass: passes.every(Boolean), passes, close: candles.at(-1).close };
      } catch (e) {
        results[index] = { symbol, error: e.message };
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, run));
  return results;
}

export const api = {
  searchProxy: marketURL,
  pageProxy,
  candles,
  clearHistory: data.clearHistory,
  screener,
  scan,
  custom,
  alerts,
  store,
  info,
  importBars,
  importSignal: custom.importSignal,
  calendar: data.economicCalendar,
  health: data.health,
  search: data.search,
  resolve: data.resolve,
  symbols: data.browseSymbols,
  quotes: data.getQuotes,
  spread: data.getSpread,
};
