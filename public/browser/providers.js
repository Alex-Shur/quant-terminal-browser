import { marketFetch, marketURL, moexPassport } from "./sources.js";
// Public data sources accessed directly with the browser's CORS and TLS checks.
import { parseTf, resample, nativeBase, isIntraday, MAX_BARS } from "../lib/series.js";
import * as imports from "./imports.js";
import * as moex from "./moex.js";
import { pagedHistory, clearArchive } from "./history.js";
import { clearHistory as clearStoredHistory } from "./store.js";

const YAHOO = {};
const TIMEOUT_MS = 12000;
const FIAT = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"];

// Spot metals, quoted like forex (XAUUSD). Yahoo's futures first; gold falls back to PAXG, a token
// backed one-to-one by gold, so the chart still loads when Yahoo is rate limiting.
const METALS = {
  XAUUSD: { name: "Gold / USD", word: "GOLD", yahoo: "GC=F", token: "PAXG" },
  XAGUSD: { name: "Silver / USD", word: "SILVER", yahoo: "SI=F" },
};
// CME equity index futures as continuous front-month charts, TradingView-style (NQ1!). The public
// chart is Yahoo's, about 10 minutes behind; when available in this browser.
export const FUTURES = {
  NQ: { name: "E-mini Nasdaq-100 futures", yahoo: "NQ=F" },
  MNQ: { name: "Micro E-mini Nasdaq-100 futures", yahoo: "MNQ=F" },
  ES: { name: "E-mini S&P 500 futures", yahoo: "ES=F" },
  MES: { name: "Micro E-mini S&P 500 futures", yahoo: "MES=F" },
};
// ---------- plumbing ----------
export const health = {};
function mark(name, ok, err) {
  health[name] = {
    ok,
    at: new Date().toISOString(),
    ...(err ? { error: String(err.message || err).slice(0, 200) } : {}),
  };
}

// Back off after transport failures so every open chart doesn't pay the same timeout.
const hostDownUntil = new Map();
const transientErrors = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const upstreamError = (message, status) => Object.assign(new Error(message), { status, upstream: true });

async function getJson(
  url,
  headers = {},
  transport = marketFetch,
  { retryNetwork = false, retryGateway = retryNetwork, cooldownMs = 60000, onRetry, onResponse } = {},
) {
  const host = new URL(url).host;
  const remaining = (hostDownUntil.get(host) || 0) - Date.now();
  if (remaining > 0)
    throw upstreamError(`${host} isn't reachable from here (retry in ${Math.ceil(remaining / 1000)}s)`);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetchJson(url, headers, transport);
    } catch (e) {
      const code = e.cause?.code || e.code;
      const timeout = e.name === "TimeoutError";
      if (
        retryNetwork &&
        attempt === 0 &&
        (timeout || e instanceof TypeError || transientErrors.has(code))
      ) {
        onRetry?.();
        continue;
      }
      hostDownUntil.set(host, Date.now() + cooldownMs);
      throw upstreamError(`${host} couldn't be reached (${timeout ? "timed out" : code || e.message})`);
    }
    hostDownUntil.delete(host);
    if (retryGateway && attempt === 0 && [502, 503, 504].includes(res.status)) {
      onRetry?.();
      await new Promise((resolve) => setTimeout(resolve, 350));
      continue;
    }
    if (!res.ok) throw upstreamError(`${host} returned HTTP ${res.status}`, res.status);
    onResponse?.(res);
    return res.json();
  }
}

function fetchJson(url, headers, transport) {
  return transport(url, {
    headers: { Accept: "application/json, text/plain, */*", ...headers },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const cache = new Map();
const CACHE_MAX = 400;

export function clearHistory() {
  for (const key of cache.keys()) {
    if (/^(candles:|moex:history:|moex:borders:)/.test(key)) cache.delete(key);
  }
  return Promise.all([clearStoredHistory(), clearArchive()]);
}

// Cache with in-flight de-duplication, so ten charts asking for the same thing make one request.
// Bounded: the oldest entries go first, so a long session can't grow memory without limit.
function cached(key, ttlMs, fn, onProgress, refresh = false) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit?.pending) {
    // A second pane can join a download started by a chart or a background task.
    if (onProgress) {
      hit.listeners.add(onProgress);
      if (hit.latest !== undefined) onProgress(hit.latest);
    }
    return hit.promise;
  }
  if (!refresh && hit && now - hit.at < ttlMs) {
    if (onProgress && key.startsWith("candles:")) {
      return hit.promise.then((chart) => {
        onProgress({ stage: "prepare", provider: chart.provider, received: 0, fromCache: chart.candles.length });
        return chart;
      });
    }
    return hit.promise;
  }
  if (cache.size >= CACHE_MAX)
    for (const [k, v] of cache) {
      if (cache.size < CACHE_MAX * 0.9) break;
      if (!v.pending) cache.delete(k);
    }
  const pending = { at: now, pending: true, listeners: new Set() };
  if (onProgress) pending.listeners.add(onProgress);
  const report = (update) => {
    pending.latest = update;
    for (const listener of pending.listeners) listener(update);
  };
  const promise = fn(report).then(
    (v) => {
      if (cache.get(key) === pending) {
        if (ttlMs === 0) cache.delete(key);
        else cache.set(key, { at: Date.now(), promise: Promise.resolve(v) });
      }
      return v;
    },
    (e) => {
      if (cache.get(key) === pending) cache.delete(key);
      throw e;
    },
  );
  pending.promise = promise;
  cache.set(key, pending);
  return promise;
}

const ttlFor = (tf) => {
  const s = parseTf(tf).seconds;
  return s < 60 ? 1500 : s < 3600 ? 4000 : s < 86400 ? 15000 : 60000;
};

const MAJOR_CRYPTO = [
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "BNB",
  "DOGE",
  "ADA",
  "AVAX",
  "LINK",
  "DOT",
  "LTC",
  "BCH",
  "TRX",
  "XLM",
  "ATOM",
  "UNI",
  "NEAR",
  "APT",
  "ARB",
  "OP",
  "SUI",
  "PEPE",
  "SHIB",
  "AAVE",
  "ETC",
  "FIL",
  "HBAR",
  "ICP",
  "INJ",
  "TON",
  "XMR",
  "ZEC",
  "HYPE",
];
const badInput = (message) => Object.assign(new Error(message), { status: 400 });

// ---------- symbol resolution ----------
let binanceSymbols = null; // Map ticker -> { base, quote }
export async function binanceSymbolMap() {
  return cached("binance:symbols", 6 * 3600e3, async () => {
    const info = await binanceGet("/api/v3/exchangeInfo");
    binanceSymbols = new Map(
      info.symbols
        .filter((s) => s.status === "TRADING")
        .map((s) => [s.symbol, { base: s.baseAsset, quote: s.quoteAsset }]),
    );
    return binanceSymbols;
  }).catch(() => binanceSymbols || new Map());
}

let usTickers = null;
async function usTickerSet() {
  if (usTickers) return usTickers;
  try {
    const rows = await nasdaqScreener("stocks");
    usTickers = new Set(rows.map((r) => r.ticker));
  } catch {
    usTickers = new Set();
  }
  return usTickers;
}

// Spreads and ratios, like TradingView's BTCUSDT/ETHUSDT or AAPL - MSFT: one operator between two
// symbols (or a symbol and a number). Canonical id: "SPREAD:<id> <op> <id>", spaces around op.
const OP_SPLIT = [/^(.+?)\s*([/*])\s*(.+)$/, /^(.+?)\s+([+-])\s+(.+)$/];
const isNumStr = (x) => /^-?\d+(\.\d+)?$/.test(String(x).trim());
export function parseSpread(raw) {
  const s = String(raw || "")
    .trim()
    .toUpperCase();
  if (s.startsWith("SPREAD:")) {
    const m = /^SPREAD:(.+?) ([/*+-]) (.+)$/.exec(s);
    return m ? { a: m[1], op: m[2], b: m[3] } : null;
  }
  const fx = /^([A-Z]{3})\/([A-Z]{3})$/.exec(s);
  if (fx && FIAT.includes(fx[1]) && FIAT.includes(fx[2])) return null; // EUR/USD is a pair, not a ratio
  // SOL/USDT, BTC/USD: a quote currency on the right means a trading pair, not a ratio.
  if (/^[A-Z0-9]{2,12}\/(USDT|USDC|FDUSD|BUSD|USD)$/.test(s)) return null;
  for (const re of OP_SPLIT) {
    const m = re.exec(s);
    if (m && m[1].trim() && m[3].trim()) return { a: m[1].trim(), op: m[2], b: m[3].trim() };
  }
  return null;
}

export async function resolve(raw) {
  let sp = parseSpread(raw);
  // ETH/BTC is Binance's ETHBTC pair when Binance lists it; otherwise it's a ratio.
  if (
    sp &&
    sp.op === "/" &&
    /^[A-Z0-9]{2,12}$/.test(sp.a) &&
    /^[A-Z0-9]{2,6}$/.test(sp.b) &&
    (await binanceSymbolMap()).has(sp.a + sp.b)
  )
    sp = null;
  if (sp) {
    if ([sp.a, sp.b].some((x) => parseSpread(x)))
      throw badInput("Use one operator per spread, like BTCUSDT/ETHUSDT");
    if (isNumStr(sp.a) && isNumStr(sp.b)) throw badInput("A spread needs at least one symbol");
    const side = async (x) => (isNumStr(x) ? String(Number(x)) : (await resolve(x)).id);
    const [a, b] = await Promise.all([side(sp.a), side(sp.b)]);
    const id = `SPREAD:${a} ${sp.op} ${b}`;
    return { id, exchange: "SPREAD", ticker: `${a} ${sp.op} ${b}` };
  }
  const input = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!input) throw badInput("Empty symbol");
  if (input.startsWith("MOEX:")) {
    const { secid, board } = moex.parseSymbol(input.slice(5));
    const ticker = `${secid}${board ? `@${board}` : ""}`;
    return { id: `MOEX:${ticker}`, exchange: "MOEX", ticker };
  }
  // NQ1!, CME_MINI:NQ1!, MNQ: futures. A bare root that is also a US stock ticker (ES) stays the stock.
  const fut = /^(CME(?:_MINI)?:)?([A-Z]{2,3})(1!)?$/.exec(input);
  if (fut && FUTURES[fut[2]] && (fut[1] || fut[3] || !(await usTickerSet()).has(fut[2])))
    return { id: `CME:${fut[2]}1!`, exchange: "CME", ticker: `${fut[2]}1!` };
  // BTCUSDT.P, BTC.P, BTCPERP, BINANCE:ETHUSDT.P: crypto perpetual futures, TradingView's ".P".
  // BYBIT: and BLOFIN: pick that exchange's own perpetual.
  const perp = /^(?:(BINANCE|BYBIT|BLOFIN):)?([A-Z0-9]{2,15}?)(USDT|USDC)?[-/]?(?:\.P|PERP)$/.exec(
    input,
  );
  if (perp) {
    const exchange = perp[1] || "BINANCE";
    const t = `${perp[2]}${perp[3] || "USDT"}.P`;
    return { id: `${exchange}:${t}`, exchange, ticker: t };
  }
  // Tickers go into upstream URLs, so only the characters real tickers use are allowed. "&" is
  // allowed only on Indian listings (M&M.NS), which go to Yahoo, and Yahoo URL-encodes the ticker.
  const indian = /\.(NS|BO)$/.test(input);
  if (
    !/^([A-Z0-9_]{1,20}:)?[A-Z0-9][A-Z0-9.\-_^=/]{0,29}$/.test(
      input.replace(/(^|:)\^/, "$1A").replace(/&/g, indian ? "A" : "&"),
    )
  )
    throw badInput(`"${String(raw).slice(0, 40)}" isn't a symbol`);
  if (DERIV_BARE.test(input)) return { id: `DERIV:${input}`, exchange: "DERIV", ticker: input };
  if (input.includes(":")) {
    const [exchange, ticker] = input.split(":");
    return { id: `${exchange}:${ticker}`, exchange, ticker };
  }
  if (
    /^[A-Z0-9_-]{2,20}$/.test(input) &&
    !MAJOR_CRYPTO.includes(input) &&
    !input.endsWith("USDT") &&
    (await moex.hasSymbol(input).catch(() => false))
  )
    return { id: "MOEX:" + input, exchange: "MOEX", ticker: input };
  const fx = input.replace("/", "");
  if (/^[A-Z]{6}$/.test(fx) && FIAT.includes(fx.slice(0, 3)) && FIAT.includes(fx.slice(3)))
    return { id: `FX:${fx}`, exchange: "FX", ticker: fx };
  if (METALS[fx]) return { id: `FX:${fx}`, exchange: "FX", ticker: fx };
  if (/[=^.]/.test(input)) return { id: `YAHOO:${input}`, exchange: "YAHOO", ticker: input };
  const bin = await binanceSymbolMap();
  if (!bin.size) {
    // Binance unreachable (blocked country, firewall): recognise crypto without its symbol list,
    // so the Coinbase and Kraken fallbacks still get the request.
    const pair = /^([A-Z0-9]{2,12})[-/]?(USDT|USDC|FDUSD)$/.exec(input);
    if (pair)
      return {
        id: `BINANCE:${pair[1]}${pair[2]}`,
        exchange: "BINANCE",
        ticker: `${pair[1]}${pair[2]}`,
      };
    const base = input.replace(/[-/]?USD$/, "");
    if (MAJOR_CRYPTO.includes(base))
      return {
        id: `BINANCE:${base}USDT`,
        exchange: "BINANCE",
        ticker: `${base}USDT`,
      };
  }
  const slashPair = /^([A-Z0-9]{2,12})\/([A-Z0-9]{2,6})$/.exec(input);
  if (slashPair && bin.has(slashPair[1] + slashPair[2]))
    return {
      id: `BINANCE:${slashPair[1]}${slashPair[2]}`,
      exchange: "BINANCE",
      ticker: `${slashPair[1]}${slashPair[2]}`,
    };
  if (bin.has(input)) return { id: `BINANCE:${input}`, exchange: "BINANCE", ticker: input };
  const crypto = input.replace(/[-/]/g, "");
  if (bin.has(`${crypto}USDT`) && !(await usTickerSet()).has(input))
    return {
      id: `BINANCE:${crypto}USDT`,
      exchange: "BINANCE",
      ticker: `${crypto}USDT`,
    };
  if (/^[A-Z]{2,10}-USD$/.test(input))
    return { id: `COINBASE:${input}`, exchange: "COINBASE", ticker: input };

  return { id: `US:${input}`, exchange: "US", ticker: input };
}

export const CRYPTO_EXCHANGES = ["BINANCE", "COINBASE", "KRAKEN", "BYBIT", "BLOFIN"];

export function kindOf(id) {
  const ex = id.split(":")[0];
  return CRYPTO_EXCHANGES.includes(ex)
    ? "crypto"
    : ex === "FX"
      ? "fx"
      : ex === "US"
        ? "stock"
        : "global";
}

// ---------- Binance ----------
const BINANCE_HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
  "https://api.binance.us",
];
let binanceHostIdx = 0;
let binanceKnownGood = false;
async function binanceGet(p, onHost) {
  const order = BINANCE_HOSTS.map((_, k) => (binanceHostIdx + k) % BINANCE_HOSTS.length);
  // Until a host has answered, ask all of them at once but still prefer them in order
  // (binance.us is a separate exchange with its own prices, so it is the last resort).
  // A firewall that silently drops Binance then costs one timeout, not three.
  const early = binanceKnownGood ? null : order.map((idx) => getJson(BINANCE_HOSTS[idx] + p));
  early?.forEach((pr) => pr.catch(() => {}));
  let lastErr;
  for (let k = 0; k < order.length; k++) {
    const idx = order[k];
    try {
      const out = await (early ? early[k] : getJson(BINANCE_HOSTS[idx] + p));
      onHost?.(BINANCE_HOSTS[idx]);
      binanceHostIdx = idx;
      binanceKnownGood = true;
      mark("binance", true);
      return out;
    } catch (e) {
      lastErr = e;
      // 451/403 = blocked in your country; 400 = bad symbol (don't hop hosts for that).
      if (e.status === 400) throw e;
    }
  }
  binanceKnownGood = false;
  mark("binance", false, lastErr);
  throw lastErr;
}

const BINANCE_NATIVE = [
  "1s",
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "6h",
  "8h",
  "12h",
  "1D",
  "3D",
  "1W",
  "1M",
];
const binanceInterval = (tf) => ({ "1D": "1d", "3D": "3d", "1W": "1w" })[tf] || tf;

// Binance, Bybit and BloFin all return klines, with volume in different columns.
function kline(k, volume = 5) {
  return { time: +k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[volume] };
}

async function binanceCandles(ticker, tf, limit, onPage, futures = false) {
  const base = nativeBase(tf, futures ? BINANCE_NATIVE.slice(1) : BINANCE_NATIVE);
  if (!base) throw new Error(`Binance can't build a ${tf} chart`);
  const ratio = Math.max(1, Math.round(parseTf(tf).seconds / parseTf(base).seconds));
  const want = Math.min(limit * ratio + ratio, MAX_BARS);
  // Binance.US has its own prices. Keep it separate from the two global mirrors.
  let host = futures ? "https://fapi.binance.com" : BINANCE_HOSTS[binanceHostIdx];
  const source = () => marketURL(host === BINANCE_HOSTS[1] ? BINANCE_HOSTS[0] : host);
  const out = await pagedHistory(
    { source, ticker, base, seconds: parseTf(base).seconds, want, pageSize: 1000, onPage },
    async (n, before) => {
      const endTime = before && before * 1000 - 1;
      const q = `/klines?symbol=${encodeURIComponent(ticker)}&interval=${binanceInterval(base)}&limit=${n}${endTime ? `&endTime=${endTime}` : ""}`;
      const rows = futures
        ? await binanceFuturesGet(`/fapi/v1${q}`)
        : await binanceGet(`/api/v3${q}`, (url) => { host = url; });
      return rows.map((k) => kline(k));
    },
  );
  return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

// ---------- Crypto perpetual futures ----------
// Binance USD-M futures, then Bybit's linear perpetuals (Binance futures is blocked in some countries).
async function binanceFuturesGet(p) {
  try {
    const out = await getJson(`https://fapi.binance.com${p}`);
    mark("binance-futures", true);
    return out;
  } catch (e) {
    mark("binance-futures", false, e);
    throw e;
  }
}
export async function perpSymbols() {
  return cached("binance:perps", 6 * 3600e3, async () => {
    const info = await binanceFuturesGet("/fapi/v1/exchangeInfo");
    return new Set(
      info.symbols
        .filter((s) => s.contractType === "PERPETUAL" && s.status === "TRADING")
        .map((s) => s.symbol),
    );
  }).catch(() => new Set());
}
const BYBIT_NATIVE = {
  "1m": "1",
  "3m": "3",
  "5m": "5",
  "15m": "15",
  "30m": "30",
  "1h": "60",
  "2h": "120",
  "4h": "240",
  "6h": "360",
  "12h": "720",
  "1D": "D",
  "1W": "W",
};
async function bybitCandles(ticker, tf, limit, onPage) {
  const base = nativeBase(tf, Object.keys(BYBIT_NATIVE));
  if (!base) throw new Error(`Bybit can't build a ${tf} chart`);
  const ratio = Math.max(1, Math.round(parseTf(tf).seconds / parseTf(base).seconds));
  const want = Math.min(limit * ratio + ratio, MAX_BARS);
  const source = () => marketURL("https://api.bybit.com");
  const out = await pagedHistory(
    { source, ticker, base, seconds: parseTf(base).seconds, want, pageSize: 1000, onPage },
    async (n, before) => {
      const end = before && before * 1000 - 1;
      const j = await getJson(
        `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(ticker)}&interval=${BYBIT_NATIVE[base]}&limit=${n}${end ? `&end=${end}` : ""}`,
      );
      if (j.retCode) throw new Error(`Bybit: ${j.retMsg}`);
      return (j.result?.list || []).map((k) => kline(k));
    },
  );
  return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

// BloFin's public market data. Pairs are written BTC-USDT; volume is taken in coins, not contracts.
const BLOFIN_NATIVE = {
  "1m": "1m",
  "3m": "3m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "1H",
  "2h": "2H",
  "4h": "4H",
  "6h": "6H",
  "8h": "8H",
  "12h": "12H",
  "1D": "1D",
  "3D": "3D",
  "1W": "1W",
  "1M": "1M",
};
const blofinInst = (pair) => pair.replace(/(USDT|USDC)$/, "-$1");
async function blofinCandles(pair, tf, limit, onPage) {
  const base = nativeBase(tf, Object.keys(BLOFIN_NATIVE));
  if (!base) throw new Error(`BloFin can't build a ${tf} chart`);
  const ratio = Math.max(1, Math.round(parseTf(tf).seconds / parseTf(base).seconds));
  const want = Math.min(limit * ratio + ratio, MAX_BARS);
  const source = () => marketURL("https://openapi.blofin.com");
  // BloFin sometimes returns one row less than requested. Only an empty page ends history.
  const out = await pagedHistory(
    { source, ticker: pair, base, seconds: parseTf(base).seconds, want, pageSize: 1440, onPage, shortPageEnds: false },
    async (n, before) => {
      const after = before && before * 1000;
      const j = await getJson(
        `https://openapi.blofin.com/api/v1/market/candles?instId=${encodeURIComponent(blofinInst(pair))}&bar=${BLOFIN_NATIVE[base]}&limit=${n}${after ? `&after=${after}` : ""}`,
      );
      if (j.code !== "0") throw new Error(`BloFin: ${j.msg}`);
      return (j.data || []).map((k) => kline(k, 6));
    },
  );
  return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

// ---------- Coinbase ----------
const COINBASE_NATIVE = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "6h": 21600,
  "1D": 86400,
};
async function coinbaseCandles(product, tf, limit, onPage) {
  const base = nativeBase(tf, Object.keys(COINBASE_NATIVE));
  if (!base) throw new Error(`Coinbase can't build a ${tf} chart`);
  const g = COINBASE_NATIVE[base];
  const ratio = Math.max(1, Math.round(parseTf(tf).seconds / g));
  const want = Math.min(limit * ratio, 1500);
  const source = () => marketURL("https://api.exchange.coinbase.com");
  let out;
  try {
    out = await pagedHistory(
      { source, ticker: product, base, seconds: g, want, pageSize: 300, onPage, shortPageEnds: false },
      async (n, before, checkingCache) => {
        const end = before ? before - 1 : Math.floor(Date.now() / 1000);
        // Coinbase omits idle intervals, so use full time windows when paging back.
        const start = end - (checkingCache ? n : 300) * g;
        const rows = await getJson(
          `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/candles?granularity=${g}&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`,
        );
        return rows.map((r) => ({
          time: r[0], low: r[1], high: r[2], open: r[3], close: r[4], volume: r[5],
        }));
      },
    );
    mark("coinbase", true);
  } catch (e) {
    mark("coinbase", false, e);
    throw e;
  }
  return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

// ---------- Kraken ----------
const KRAKEN_NATIVE = {
  "1m": 1,
  "5m": 5,
  "15m": 15,
  "30m": 30,
  "1h": 60,
  "4h": 240,
  "1D": 1440,
};
const krakenAsset = (a) => (a === "BTC" ? "XBT" : a);

// Product lists for search. An exchange that doesn't answer just drops out of the results.
const coinbaseProducts = () =>
  cached(
    "coinbase:products",
    6 * 3600e3,
    async () =>
      new Set(
        (await getJson("https://api.exchange.coinbase.com/products"))
          .filter((p) => p.status === "online")
          .map((p) => p.id),
      ),
  ).catch(() => new Set());
// "BTCUSD" -> "XBTUSD": Kraken's own name for the pair, keyed by the names everyone else uses.
export const krakenPairMap = (result) =>
  new Map(
    Object.values(result)
      .filter((p) => p.wsname && p.status !== "delisted")
      .map((p) => {
        const [b, q] = p.wsname.split("/");
        return [`${{ XBT: "BTC", XDG: "DOGE" }[b] || b}${q}`, p.altname];
      }),
  );
const krakenPairs = () =>
  cached("kraken:pairs", 6 * 3600e3, async () => {
    const j = await getJson("https://api.kraken.com/0/public/AssetPairs");
    if (j.error?.length) throw new Error(j.error.join(", "));
    return krakenPairMap(j.result);
  }).catch(() => new Map());
async function krakenCandles(pair, tf, limit) {
  const base = nativeBase(tf, Object.keys(KRAKEN_NATIVE));
  if (!base) throw new Error(`Kraken can't build a ${tf} chart`);
  try {
    const j = await getJson(
      `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${KRAKEN_NATIVE[base]}`,
    );
    if (j.error?.length) throw new Error(`Kraken: ${j.error.join(", ")}`);
    const key = Object.keys(j.result).find((k) => k !== "last");
    const out = j.result[key].map((r) => ({
      time: r[0],
      open: +r[1],
      high: +r[2],
      low: +r[3],
      close: +r[4],
      volume: +r[6],
    }));
    mark("kraken", true);
    return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
  } catch (e) {
    mark("kraken", false, e);
    throw e;
  }
}

// ---------- Deriv (synthetic indices like Volatility 75, Boom, Crash, Jump, Step) ----------
// Deriv's public market-data socket. No key or account; uses the browser WebSocket.
const DERIV_WS = "wss://api.derivws.com/trading/v1/options/ws/public";
const DERIV_NATIVE = {
  "1m": 60,
  "2m": 120,
  "3m": 180,
  "5m": 300,
  "10m": 600,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "2h": 7200,
  "4h": 14400,
  "8h": 28800,
  "1D": 86400,
};
// Bare Deriv tickers people type (R_75, 1HZ100V, BOOM1000, CRASH500N, JD25, STPRNG, WLDEUR).
export const DERIV_BARE =
  /^(R_\d+|1HZ\d+V|BOOM\d+N?|CRASH\d+N?|JD\d+|STPRNG\d?|RDBEAR|RDBULL|RB\d+|WLD[A-Z]{3})$/;

// One socket for a run of requests (a long chart is several 2,000-bar pages). ask() resolves with
// the reply to each message in turn; close() ends it.
function derivSocket() {
  const WS = globalThis.WebSocket;
  if (!WS) throw new Error("Deriv needs WebSocket support");
  const ws = new WS(DERIV_WS);
  const opened = new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error("Deriv couldn't be reached"));
  });
  opened.catch(() => {});
  const ask = async (msg) => {
    await opened;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Deriv timed out")), TIMEOUT_MS);
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Deriv dropped the connection"));
      };
      ws.onmessage = (m) => {
        clearTimeout(timer);
        let j;
        try {
          j = JSON.parse(m.data);
        } catch {
          return reject(new Error("Deriv sent something unreadable"));
        }
        if (j.error) return reject(new Error(`Deriv: ${j.error.message}`));
        resolve(j);
      };
      ws.send(JSON.stringify(msg));
    });
  };
  return {
    ask,
    close: () => {
      try {
        ws.close();
      } catch {}
    },
  };
}
async function derivRequest(msg) {
  const sock = derivSocket();
  try {
    return await sock.ask(msg);
  } finally {
    sock.close();
  }
}

// "R_75" -> { symbol: "R_75", name: "Volatility 75 Index", market }; keys are upper case because
// symbols are upper-cased on the way in and Deriv's own are mixed (frxEURUSD, stpRNG).
const derivSymbols = () =>
  cached("deriv:symbols", 6 * 3600e3, async () => {
    const j = await derivRequest({ active_symbols: "brief" });
    return new Map(
      (j.active_symbols || []).map((s) => {
        const symbol = s.underlying_symbol || s.symbol;
        return [
          symbol.toUpperCase(),
          { symbol, name: s.underlying_symbol_name || s.display_name, market: s.market },
        ];
      }),
    );
  }).catch(() => new Map());

export const parseDeriv = (j) =>
  (j.candles || []).map((c) => ({
    time: c.epoch,
    open: +c.open,
    high: +c.high,
    low: +c.low,
    close: +c.close,
    volume: 0,
  }));

async function derivCandles(ticker, tf, limit, onPage) {
  const base = nativeBase(tf, Object.keys(DERIV_NATIVE));
  if (!base) throw new Error(`Deriv can't build a ${tf} chart`);
  try {
    const symbol = (await derivSymbols()).get(ticker)?.symbol || ticker;
    const per = base === tf ? 1 : Math.ceil(parseTf(tf).seconds / DERIV_NATIVE[base]);
    const want = Math.min(limit * per, MAX_BARS);
    const sock = derivSocket();
    let out;
    try {
      out = await pagedHistory(
        { source: () => "deriv", ticker: symbol, base, seconds: DERIV_NATIVE[base], want, pageSize: 2000, onPage },
        async (count, before) => parseDeriv(await sock.ask({
          ticks_history: symbol, style: "candles", granularity: DERIV_NATIVE[base],
          count, end: before ? before - 1 : "latest",
        })),
      );
    } finally {
      sock.close();
    }
    mark("deriv", true);
    return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
  } catch (e) {
    mark("deriv", false, e);
    throw e;
  }
}

// ---------- Yahoo ----------
let yahooDownUntil = 0;
const YAHOO_NATIVE = {
  "1m": ["1m", "7d"],
  "2m": ["2m", "60d"],
  "5m": ["5m", "60d"],
  "15m": ["15m", "60d"],
  "30m": ["30m", "60d"],
  "1h": ["60m", "730d"],
  "1D": ["1d", "20y"],
  "1W": ["1wk", "max"],
  "1M": ["1mo", "max"],
};
export const yahooAvailable = () => Date.now() > yahooDownUntil;

async function yahooCandles(symbol, tf, limit, { fresh = false } = {}) {
  if (!yahooAvailable())
    throw new Error("Yahoo is rate limiting this connection (retrying in a few minutes)");
  const base = nativeBase(tf, Object.keys(YAHOO_NATIVE));
  if (!base) throw new Error(`Yahoo can't build a ${tf} chart`);
  const [interval, defaultRange] = YAHOO_NATIVE[base];
  // Small daily quotes and refreshes don't need 20 years of history.
  const range = base === "1D" && tf === base && limit <= 40 ? "3mo" : defaultRange;
  let j;
  try {
    j = await getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=false`,
      YAHOO,
      undefined,
      { retryGateway: true },
    );
  } catch (e) {
    if (e.status === 429) yahooDownUntil = Date.now() + 10 * 60e3;
    mark("yahoo", false, e);
    throw e;
  }
  const out = parseYahoo(j, base);
  mark("yahoo", true);
  // On US Thanksgiving 2026 Yahoo's GC=F bars stopped at 04:58 UTC while its last trade kept
  // moving, so gold sat 9 hours behind. A closed market has its last trade inside its last bar.
  const traded = j.chart.result[0].meta?.regularMarketTime;
  const lastBar = j.chart.result[0].timestamp?.at(-1);
  if (fresh && isIntraday(tf) && traded && lastBar && traded - lastBar > 3600)
    throw new Error("Yahoo's chart stopped updating while the price kept moving");
  return base === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

export function parseYahoo(j, tf) {
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(j?.chart?.error?.description || "Yahoo returned no data for that symbol");
  const q = r.indicators?.quote?.[0] || {};
  const off = r.meta?.gmtoffset || 0;
  const daily = !isIntraday(tf);
  // Yahoo stamps the forming intraday bar with the latest trade time; snap it to its bar's open,
  // on the grid of the session start (US hourly bars open at :30).
  const secs = parseTf(tf).seconds;
  const anchor = r.meta?.currentTradingPeriod?.regular?.start ?? 0;
  const out = [];
  (r.timestamp || []).forEach((t, i) => {
    if (q.close?.[i] == null || q.open?.[i] == null) return;
    const time = daily
      ? Math.floor((t + off) / 86400) * 86400
      : t - ((((t - anchor) % secs) + secs) % secs);
    out.push({
      time,
      open: q.open[i],
      high: q.high[i],
      low: q.low[i],
      close: q.close[i],
      volume: q.volume?.[i] || 0,
    });
  });
  return dedupe(out);
}

// ---------- India: NSE large caps (Nifty 100) through Yahoo ----------
// Yahoo's spark endpoint answers without a login cookie and takes 20 symbols per request.
// The list is the Nifty 50 and Nifty Next 50 (both Tata Motors halves after the demerger), checked
// against Yahoo on 25 Nov 2026.
const NSE_SECTORS = {
  Energy: "RELIANCE ONGC COALINDIA IOC BPCL GAIL",
  Technology: "TCS INFY HCLTECH WIPRO TECHM LTM NAUKRI",
  Financials:
    "HDFCBANK ICICIBANK SBIN BAJFINANCE KOTAKBANK AXISBANK BAJAJFINSV INDUSINDBK SBILIFE HDFCLIFE SHRIRAMFIN JIOFIN LICI PFC RECLTD BANKBARODA PNB CANBK CHOLAFIN BAJAJHLDNG ICICIGI ICICIPRULI IRFC",
  Telecom: "BHARTIARTL",
  Consumer:
    "ITC HINDUNILVR TITAN NESTLEIND BRITANNIA TATACONSUM TRENT ETERNAL DMART GODREJCP DABUR MARICO COLPAL UNITDSPR VBL INDHOTEL",
  Industrials: "LT ADANIENT ADANIPORTS BEL HAL SIEMENS ABB INDIGO IRCTC HAVELLS CGPOWER",
  Autos: "MARUTI M&M TMPV TMCV EICHERMOT BAJAJ-AUTO HEROMOTOCO TVSMOTOR BOSCHLTD MOTHERSON HYUNDAI",
  Healthcare: "SUNPHARMA CIPLA DRREDDY APOLLOHOSP DIVISLAB TORNTPHARM ZYDUSLIFE LUPIN",
  Materials:
    "ULTRACEMCO ASIANPAINT JSWSTEEL TATASTEEL GRASIM HINDALCO VEDL PIDILITIND AMBUJACEM SHREECEM JINDALSTEL",
  Utilities: "NTPC POWERGRID ADANIPOWER ADANIGREEN TATAPOWER",
  "Real estate": "DLF LODHA",
};
export const NSE_TICKERS = Object.entries(NSE_SECTORS).flatMap(([sector, t]) =>
  t.split(" ").map((ticker) => ({ ticker, sector })),
);

export function parseSpark(j) {
  return (j?.spark?.result || []).flatMap((r) => {
    const m = r.response?.[0]?.meta;
    if (!m?.regularMarketPrice) return [];
    return [
      {
        yahoo: r.symbol,
        name: m.longName || m.shortName || "",
        price: m.regularMarketPrice,
        changePct: m.regularMarketChangePercent ?? 0,
        volume: m.regularMarketVolume || 0,
      },
    ];
  });
}

export async function indiaScreener() {
  if (!yahooAvailable())
    throw new Error(
      "Yahoo is rate limiting this connection, so Indian stocks are back in a few minutes",
    );
  return cached("screener:india", 60e3, async () => {
    const sector = new Map(NSE_TICKERS.map((r) => [`${r.ticker}.NS`, r.sector]));
    const syms = [...sector.keys()];
    const chunks = [];
    for (let i = 0; i < syms.length; i += 20) chunks.push(syms.slice(i, i + 20));
    let parts;
    try {
      parts = await Promise.all(
        chunks.map((c) =>
          getJson(
            `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${c.map(encodeURIComponent).join(",")}&range=1d&interval=1d`,
            YAHOO,
          ),
        ),
      );
    } catch (e) {
      if (e.status === 429) yahooDownUntil = Date.now() + 10 * 60e3;
      mark("yahoo", false, e);
      throw e;
    }
    mark("yahoo", true);
    return parts.flatMap(parseSpark).map((r) => ({
      ticker: r.yahoo.replace(/\.NS$/, ""),
      symbol: `YAHOO:${r.yahoo}`,
      name: r.name,
      price: r.price,
      changePct: r.changePct,
      volume: r.volume,
      sector: sector.get(r.yahoo) || "",
      live: true,
    }));
  });
}

// ---------- Nasdaq (US stocks, ETFs, NDX/COMP) ----------
const NQ = {};
const nqClass = new Map();
const num = (s) => {
  if (s == null) return 0;
  const v = parseFloat(String(s).replace(/[$,%\s]/g, ""));
  return Number.isFinite(v) ? v : 0;
};

async function nasdaqQuery(ticker, pathFn) {
  const classes = [nqClass.get(ticker), "stocks", "etf", "index"].filter(
    (c, i, a) => c && a.indexOf(c) === i,
  );
  let lastErr;
  for (const cls of classes) {
    try {
      const j = await getJson(pathFn(cls), NQ);
      if (j?.data) {
        nqClass.set(ticker, cls);
        mark("nasdaq", true);
        return { j, cls };
      }
      lastErr = new Error(
        j?.status?.bCodeMessage?.[0]?.errorMessage || `Nasdaq has no data for ${ticker}`,
      );
    } catch (e) {
      lastErr = e;
    }
  }
  mark("nasdaq", lastErr?.status ? false : true, lastErr?.status ? lastErr : null);
  throw lastErr;
}

// Nasdaq stamps intraday points with New York wall-clock time written as if it were UTC.
export function nyWallToUtc(ms) {
  const wallHour = new Date(ms).getUTCHours();
  for (const h of [4, 5]) {
    const utc = ms + h * 3600e3;
    const nyHour = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        hourCycle: "h23",
      }).format(new Date(utc)),
    );
    if (nyHour === wallHour) return utc;
  }
  return ms + 5 * 3600e3;
}

async function nasdaqToday(ticker) {
  const { j } = await nasdaqQuery(
    ticker,
    (cls) => `https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/chart?assetclass=${cls}`,
  );
  const pts = (j.data.chart || []).filter((p) => {
    const d = new Date(p.x);
    const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    return mins >= 570 && mins < 960; // 09:30-16:00 New York
  });
  return { pts, volume: num(j.data.volume) };
}

async function nasdaqCandles(ticker, tf, limit) {
  if (isIntraday(tf)) {
    const { pts } = await nasdaqToday(ticker);
    const minute = pts.map((p) => {
      const t = Math.floor(nyWallToUtc(p.x) / 1000 / 60) * 60;
      return { time: t, open: p.y, high: p.y, low: p.y, close: p.y, volume: 0 };
    });
    return resample(dedupe(minute), tf).slice(-limit);
  }
  const to = new Date();
  const from = new Date(Date.now() - 3653 * 86400e3); // Nasdaq serves up to ~10 years
  const fmt = (d) => d.toISOString().slice(0, 10);
  const { j } = await nasdaqQuery(
    ticker,
    (cls) =>
      `https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/historical?assetclass=${cls}&fromdate=${fmt(from)}&limit=9999&todate=${fmt(to)}`,
  );
  const rows = j.data.tradesTable?.rows || [];
  let daily = rows
    .map((r) => {
      const [m, d, y] = r.date.split("/").map(Number);
      return {
        time: Date.UTC(y, m - 1, d) / 1000,
        open: num(r.open),
        high: num(r.high),
        low: num(r.low),
        close: num(r.close),
        volume: num(r.volume),
      };
    })
    .filter((b) => b.close > 0)
    .reverse();
  daily = daily.map((b) =>
    b.open ? b : { ...b, open: b.close, high: b.high || b.close, low: b.low || b.close },
  );
  // Today's session isn't in the history table until the close, so build it from the intraday feed.
  try {
    const { pts, volume } = await nasdaqToday(ticker);
    if (pts.length) {
      const day = Math.floor(pts[0].x / 86400e3) * 86400;
      if (!daily.length || daily.at(-1).time < day) {
        const ys = pts.map((p) => p.y);
        daily.push({
          time: day,
          open: ys[0],
          high: Math.max(...ys),
          low: Math.min(...ys),
          close: ys.at(-1),
          volume,
        });
      }
    }
  } catch {
    /* history alone is fine */
  }
  return tf === "1D" ? daily.slice(-limit) : resample(daily, tf).slice(-limit);
}

// The symbol browser only needs the directory, without the live quote overlay.
async function nasdaqDirectory(kind) {
  const full = await cached(`nq:screener-full:${kind}`, 6 * 3600e3, () =>
    getJson(
      `https://api.nasdaq.com/api/screener/${kind}?tableonly=true&limit=25&offset=0&download=true`,
      NQ,
    ),
  );
  const raw = full?.data?.rows || full?.data?.data?.rows || [];
  mark("nasdaq", true);
  return raw
    .map((r) => ({
      ticker: r.symbol?.trim(),
      symbol: `US:${r.symbol?.trim()}`,
      name: r.name || r.companyName || "",
      price: num(r.lastsale ?? r.lastSalePrice),
      changePct: num(r.pctchange ?? r.percentageChange),
      volume: num(r.volume),
      marketCap: num(r.marketCap),
      sector: r.sector || (kind === "etf" ? "ETF" : ""),
      industry: r.industry || "",
      country: r.country || "",
      live: false,
    }))
    .filter((r) => r.ticker && !/[\^/]/.test(r.ticker));
}

export async function nasdaqScreener(kind = "stocks") {
  return cached(`nq:screener:${kind}`, 60e3, async () => {
    // The full list (with sectors) is last-close data, so overlay live quotes on the 200 biggest.
    const rows = await nasdaqDirectory(kind);
    const top = [...rows].sort((x, y) => y.marketCap - x.marketCap).slice(0, 200);
    try {
      const live = await nasdaqLiveQuotes(
        top.map((r) => r.ticker),
        kind === "etf" ? "etf" : "stocks",
      );
      for (const r of top) {
        const l = live[r.ticker];
        if (l?.price)
          Object.assign(r, {
            price: l.price,
            changePct: l.changePct,
            volume: l.volume || r.volume,
            live: true,
          });
      }
    } catch {
      /* last-close data is still useful */
    }
    return rows;
  });
}

// Live quotes for US symbols, 20 per request.
async function nasdaqLiveQuotes(tickers, defaultClass) {
  const etfs = defaultClass
    ? new Set()
    : new Set((await nasdaqScreener("etf").catch(() => [])).map((r) => r.ticker));
  const out = {};
  const chunks = [];
  for (let i = 0; i < tickers.length; i += 20) chunks.push(tickers.slice(i, i + 20));
  await Promise.all(
    chunks.map(async (chunk) => {
      const qs = chunk
        .map((t) => {
          const cls =
            nqClass.get(t) ||
            defaultClass ||
            (etfs.has(t) ? "etf" : ["NDX", "COMP", "RUT", "DJI"].includes(t) ? "index" : "stocks");
          return `symbol=${encodeURIComponent(`${t.toLowerCase()}|${cls}`)}`;
        })
        .join("&");
      const j = await cached(`nq:wl:${qs}`, 5000, () =>
        getJson(`https://api.nasdaq.com/api/quote/watchlist?${qs}`, NQ),
      );
      for (const r of j?.data || [])
        out[r.symbol] = {
          price: num(r.lastSalePrice),
          changePct: num(r.percentageChange),
          volume: num(r.volume),
          status: r.marketStatus,
        };
    }),
  );
  return out;
}

// ---------- public API ----------
const dedupe = (bars) => {
  const out = [];
  for (const b of bars) {
    if (out.length && b.time <= out.at(-1).time) {
      if (b.time === out.at(-1).time) out[out.length - 1] = b;
      continue;
    }
    out.push(b);
  }
  return out;
};

async function tryChain(chain, report) {
  const errors = [];
  for (const [provider, fn] of chain) {
    try {
      report?.({ stage: "source", provider });
      const candles = await fn((received, base, fromCache) =>
        report?.({ stage: "history", provider, received, base, fromCache }),
      );
      if (candles.length) return { candles, provider, fallbacks: errors };
      errors.push(`${provider}: no data`);
    } catch (e) {
      errors.push(`${provider}: ${e.message}`);
    }
  }
  const err = new Error(`No source could load this chart. ${errors.join(" | ")}`);
  err.status = 502;
  throw err;
}

function cryptoParts(ticker) {
  const m = /^(.+?)(USDT|USDC|FDUSD|USD|BTC|ETH|EUR|BNB)$/.exec(ticker);
  return m ? { base: m[1], quote: m[2] } : { base: ticker, quote: "USDT" };
}

async function spreadCandles(sym, tf, limit) {
  const { a, op, b } = parseSpread(sym.id);
  const side = async (x) => (isNumStr(x) ? { constant: Number(x) } : getCandles(x, tf, limit));
  const [ra, rb] = await Promise.all([side(a), side(b)]);
  const f = (x, y) => (op === "/" ? x / y : op === "*" ? x * y : op === "+" ? x + y : x - y);
  const combine = (ba, bb) => {
    const o = f(ba.open, bb.open),
      c = f(ba.close, bb.close);
    const pts = [o, c, f(ba.high, bb.high), f(ba.low, bb.low)].filter(Number.isFinite);
    return {
      time: ba.time ?? bb.time,
      open: o,
      high: Math.max(...pts),
      low: Math.min(...pts),
      close: c,
      volume: 0,
    };
  };
  const k = (v) => ({ time: undefined, open: v, high: v, low: v, close: v });
  let candles;
  if (ra.constant !== undefined) candles = rb.candles.map((x) => combine(k(ra.constant), x));
  else if (rb.constant !== undefined) candles = ra.candles.map((x) => combine(x, k(rb.constant)));
  else {
    const byTime = new Map(rb.candles.map((x) => [x.time, x]));
    candles = ra.candles.filter((x) => byTime.has(x.time)).map((x) => combine(x, byTime.get(x.time)));
  }
  candles = candles.filter((x) => Number.isFinite(x.open) && Number.isFinite(x.close));
  if (!candles.length)
    throw Object.assign(new Error("The two symbols have no bars at the same times"), { status: 422 });
  const from = [ra.provider, rb.provider].filter(Boolean).join(" + ") || "constant";
  return {
    symbol: sym.id,
    tf,
    provider: from,
    candles: candles.slice(-limit),
    notes: ["Spread built from both symbols' bars at matching times."],
  };
}

export async function getCandles(rawSymbol, tf = "1D", limit = 1500, onProgress) {
  try {
    parseTf(tf);
  } catch (e) {
    throw badInput(e.message);
  }
  limit = Math.max(10, Math.min(Number(limit) || 1500, MAX_BARS));
  onProgress?.({ stage: "resolve" });
  const sym = await resolve(rawSymbol);
  if (sym.exchange === "SPREAD") return spreadCandles(sym, tf, limit);
  // Your own imported bars (IndexedDB).
  if (sym.exchange === "CSV") return imports.csvCandles(sym.ticker, tf, limit);
  if (sym.exchange === "MOEX") {
    // A user can sign in or out in another tab. Refresh the access marker
    // when the chart is explicitly reloaded, even within the usual cache TTL.
    const ttl = moexPassport ? (onProgress ? 0 : Math.min(5000, ttlFor(tf))) : ttlFor(tf);
    return cached(
      `candles:${sym.id}:${tf}:${limit}`,
      ttl,
      async (report) => ({
        symbol: sym.id,
        tf,
        provider: "MOEX ISS",
        ...(await moex.candles(sym.ticker, tf, Math.floor(limit), report)),
        notes: ["Public MOEX ISS data may be delayed. Prices are in the instrument's quote units."],
      }),
      onProgress,
    );
  }
  return cached(
    `candles:${sym.id}:${tf}:${limit}`,
    ttlFor(tf),
    async (report) => {
      const t = sym.ticker;
      const notes = [];
      let chain;
      if (sym.exchange === "BINANCE" && t.endsWith(".P")) {
        const pair = t.slice(0, -2);
        chain = [
          ["Binance futures", (onPage) => binanceCandles(pair, tf, limit, onPage, true)],
          ["Bybit", (onPage) => bybitCandles(pair, tf, limit, onPage)],
        ];
      } else if (sym.exchange === "BYBIT" && t.endsWith(".P")) {
        chain = [["Bybit", (onPage) => bybitCandles(t.slice(0, -2), tf, limit, onPage)]];
      } else if (sym.exchange === "BLOFIN" && t.endsWith(".P")) {
        chain = [["BloFin", (onPage) => blofinCandles(t.slice(0, -2), tf, limit, onPage)]];
      } else if (sym.exchange === "BINANCE") {
        const { base, quote } = cryptoParts(t);
        const usdQuote = ["USDT", "USDC", "FDUSD", "USD"].includes(quote);
        chain = [["Binance", (onPage) => binanceCandles(t, tf, limit, onPage)]];
        if (usdQuote) {
          chain.push(["Coinbase", (onPage) => coinbaseCandles(`${base}-USD`, tf, limit, onPage)]);
          chain.push(["Kraken", () => krakenCandles(`${krakenAsset(base)}USD`, tf, limit)]);
        }
      } else if (sym.exchange === "COINBASE") {
        chain = [["Coinbase", (onPage) => coinbaseCandles(t, tf, limit, onPage)]];
      } else if (sym.exchange === "KRAKEN") {
        chain = [["Kraken", () => krakenCandles(t, tf, limit)]];
      } else if (sym.exchange === "DERIV") {
        chain = [["Deriv", (onPage) => derivCandles(t, tf, limit, onPage)]];
      } else if (sym.exchange === "FX" && METALS[t]) {
        const m = METALS[t];
        chain = [["Yahoo", () => yahooCandles(m.yahoo, tf, limit, { fresh: true })]];
        if (m.token)
          chain.push(
            ["Binance", (onPage) => binanceCandles(`${m.token}USDT`, tf, limit, onPage)],
            ["Coinbase", (onPage) => coinbaseCandles(`${m.token}-USD`, tf, limit, onPage)],
          );
      } else if (sym.exchange === "FX") {
        chain = [
          ["Yahoo", () => yahooCandles(`${t}=X`, tf, limit)],
          ["Kraken", () => krakenCandles(t, tf, limit)],
        ];
      } else if (sym.exchange === "OANDA") {
        throw badInput("Private data feeds are unavailable in this browser edition.");
      } else if (sym.exchange === "CME" && FUTURES[t.replace(/1!$/, "")]) {
        const root = t.replace(/1!$/, "");
        chain = [["Yahoo (delayed)", () => yahooCandles(FUTURES[root].yahoo, tf, limit)]];
      } else if (sym.exchange === "US") {
        chain = isIntraday(tf)
          ? [
              ["Yahoo", () => yahooCandles(t, tf, limit)],
              ["Nasdaq", () => nasdaqCandles(t, tf, limit)],
            ]
          : [
              ["Nasdaq", () => nasdaqCandles(t, tf, limit)],
              ["Yahoo", () => yahooCandles(t, tf, limit)],
            ];
      } else {
        chain = [["Yahoo", () => yahooCandles(t, tf, limit)]];
      }
      const res = await tryChain(chain, report);
      const publicFails = res.fallbacks;
      if (publicFails.length) {
        const busy = [...new Set(publicFails.map((f) => String(f).split(":")[0].trim()))].join(" and ");
        notes.push(`${busy} isn't answering right now, so this chart uses ${res.provider}.`);
      }
      if (res.provider === "Yahoo (delayed)")
        notes.push("Delayed about 10 minutes, because CME charges for live futures data.");
      if (METALS[t] && res.provider !== "Yahoo")
        notes.push(
          `This chart follows ${METALS[t].token}, a token backed by real gold, until Yahoo's gold feed is back.`,
        );
      if (sym.exchange === "US" && res.provider === "Nasdaq" && isIntraday(tf))
        notes.push(
          "Free intraday stock data covers today only and has no volume per bar. Older bars and volume appear when Yahoo is back.",
        );
      if (res.provider === "Kraken") notes.push("Kraken's free feed shows the last 720 bars.");
      return {
        symbol: sym.id,
        tf,
        provider: res.provider,
        candles: res.candles,
        notes,
      };
    },
    onProgress,
  );
}

// Latest price and day change for a list of symbols (watchlists, paper trading, heatmaps).
export async function getQuotes(symbols) {
  const out = {};
  const resolved = await Promise.all(symbols.map((s) => resolve(s).catch(() => null)));
  const binance = resolved
    .filter((r) => r?.exchange === "BINANCE" && !r.ticker.endsWith(".P"))
    .map((r) => r.ticker);
  if (binance.length) {
    try {
      const rows = await cached(`binance:24h:${binance.sort().join(",")}`, 3000, () =>
        binanceGet(`/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(binance))}`),
      );
      for (const r of rows)
        out[`BINANCE:${r.symbol}`] = {
          price: +r.lastPrice,
          changePct: +r.priceChangePercent,
          volume: +r.quoteVolume,
        };
    } catch {
      /* fall through to candles */
    }
  }
  const us = resolved.filter((r) => r?.exchange === "US");
  if (us.length) {
    try {
      const live = await nasdaqLiveQuotes(us.map((r) => r.ticker));
      for (const r of us) if (live[r.ticker]) out[r.id] = live[r.ticker];
    } catch {
      /* fall through to candles */
    }
  }
  {
    await Promise.all(
      resolved
        .filter((r) => r?.exchange === "MOEX")
        .map(async (r) => {
          try {
            const quote = await moex.quote(r.ticker);
            if (quote?.price != null) out[r.id] = quote;
          } catch {
            /* fall through to candles */
          }
        }),
    );
  }
  await Promise.all(
    resolved.map(async (r) => {
      if (!r || out[r.id]) return;
      try {
        const { candles } = await getCandles(r.id, "1D", 3);
        const last = candles.at(-1),
          prev = candles.at(-2);
        out[r.id] = {
          price: last.close,
          changePct: prev ? ((last.close - prev.close) / prev.close) * 100 : 0,
          volume: last.volume,
        };
      } catch (e) {
        out[r.id] = { error: e.message };
      }
    }),
  );
  return out;
}

// Bid and ask for the tester's spread setting. Public MOEX quotes may be delayed.
export async function getSpread(rawSymbol) {
  const sym = await resolve(rawSymbol);
  let bid, ask, source;
  if (sym.exchange === "MOEX") {
    const r = await moex.quote(sym.ticker);
    [bid, ask, source] = [r?.bid, r?.ask, "MOEX ISS (may be delayed)"];
  } else if (sym.exchange === "BINANCE" && sym.ticker.endsWith(".P")) {
    const r = await binanceFuturesGet(
      `/fapi/v1/ticker/bookTicker?symbol=${encodeURIComponent(sym.ticker.slice(0, -2))}`,
    );
    [bid, ask, source] = [+r.bidPrice, +r.askPrice, "Binance futures"];
  } else if (sym.exchange === "BYBIT") {
    const j = await getJson(
      `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${encodeURIComponent(sym.ticker.slice(0, -2))}`,
    );
    if (j.retCode) throw new Error(`Bybit: ${j.retMsg}`);
    const r = j.result.list[0];
    [bid, ask, source] = [+r.bid1Price, +r.ask1Price, "Bybit"];
  } else if (sym.exchange === "BLOFIN") {
    const j = await getJson(
      `https://openapi.blofin.com/api/v1/market/tickers?instId=${encodeURIComponent(blofinInst(sym.ticker.slice(0, -2)))}`,
    );
    if (j.code !== "0") throw new Error(`BloFin: ${j.msg}`);
    [bid, ask, source] = [+j.data[0].bidPrice, +j.data[0].askPrice, "BloFin"];
  } else if (sym.exchange === "BINANCE") {
    const r = await binanceGet(`/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(sym.ticker)}`);
    [bid, ask, source] = [+r.bidPrice, +r.askPrice, "Binance"];
  } else if (sym.exchange === "COINBASE") {
    const r = await getJson(
      `https://api.exchange.coinbase.com/products/${encodeURIComponent(sym.ticker)}/ticker`,
    );
    [bid, ask, source] = [+r.bid, +r.ask, "Coinbase"];
  } else if (sym.exchange === "KRAKEN") {
    const j = await getJson(
      `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(sym.ticker)}`,
    );
    if (j.error?.length) throw new Error(`Kraken: ${j.error.join(", ")}`);
    const r = Object.values(j.result)[0];
    [bid, ask, source] = [+r.b[0], +r.a[0], "Kraken"];
  } else
    throw badInput(
      "A spread is available from crypto exchanges and MOEX ISS. Enter one by hand for this market.",
    );
  if (!(bid > 0 && ask >= bid)) throw new Error(`${source} sent no usable bid and ask`);
  return { symbol: sym.id, bid, ask, spreadPct: (200 * (ask - bid)) / (ask + bid), source };
}

// Only the selected branch is fetched. Keep exchange-qualified IDs, including
// the exact MOEX board for bonds and the .P suffix for perpetual contracts.
async function directory(group) {
  if (Object.hasOwn(moex.MOEX_UNIVERSES, group)) return moex.marketSymbols(group);
  switch (group) {
    case "binance-spot":
      return [...(await binanceSymbolMap())].map(([ticker, { base, quote }]) => ({
        symbol: `BINANCE:${ticker}`,
        name: `${base} / ${quote}`,
      }));
    case "binance-perps":
      return [...(await perpSymbols())].map((t) => ({ symbol: `BINANCE:${t}.P` }));
    case "us-stocks":
    case "us-etf":
      return nasdaqDirectory(group === "us-stocks" ? "stocks" : "etf");
    case "india":
      return NSE_TICKERS.map(({ ticker, sector }) => ({ symbol: `YAHOO:${ticker}.NS`, name: sector }));
    case "fx":
      return FIAT.flatMap((a) =>
        FIAT.filter((b) => b !== a).map((b) => ({ symbol: `FX:${a}${b}`, name: `${a} / ${b}` })),
      );
    case "metals":
      return Object.entries(METALS).map(([t, m]) => ({ symbol: `FX:${t}`, name: m.name }));
    case "cme":
      return Object.entries(FUTURES).map(([t, f]) => ({ symbol: `CME:${t}1!`, name: f.name }));
    case "csv":
      return (await imports.listImports())
        .filter((f) => !f.error)
        .map((f) => ({ symbol: f.symbol, name: `${f.tf} · ${f.bars} bars` }));
    case "coinbase":
      return [...(await coinbaseProducts())].map((t) => ({ symbol: `COINBASE:${t}` }));
    case "kraken":
      return [...(await krakenPairs())].map(([name, t]) => ({ symbol: `KRAKEN:${t}`, name }));
    case "deriv":
      return [...(await derivSymbols())].map(([t, d]) => ({ symbol: `DERIV:${t}`, name: d.name }));
    case "bybit":
    case "blofin": {
      const bybit = group === "bybit";
      const data = await getJson(
        bybit
          ? "https://api.bybit.com/v5/market/tickers?category=linear"
          : "https://openapi.blofin.com/api/v1/market/tickers",
      );
      if (bybit ? data.retCode !== 0 : data.code !== "0")
        throw new Error(data.retMsg || data.msg || "Could not load perpetual contracts");
      return (bybit ? data.result.list : data.data)
        .map((r) => (bybit ? r.symbol : r.instId?.replace("-", "")))
        .filter((t) => /^[A-Z0-9]{2,15}(USDT|USDC)$/.test(t))
        .map((t) => ({ symbol: `${group.toUpperCase()}:${t}.P` }));
    }
    default:
      throw badInput("Unknown symbol group");
  }
}

export async function browseSymbols(group) {
  const load = async () => {
    const rows = await directory(group);
    const symbols = new Map();
    for (const { symbol, name } of rows) {
      if (symbol) symbols.set(symbol, { symbol, name: name || "" });
    }
    if (!symbols.size && group !== "csv") throw new Error("No instruments returned. Try again shortly.");
    return [...symbols.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
  };
  return group === "csv" ? load() : cached(`directory:${group}`, 5 * 60e3, load);
}

export async function search(q) {
  const query = String(q || "")
    .trim()
    .toUpperCase();
  if (!query) return [];
  if (query.startsWith("MOEX:") || /[А-ЯЁ]/.test(query)) return moex.search(query.replace(/^MOEX:/, ""));
  const results = [];
  const moexHits = /^[A-Z0-9._-]+$/.test(query) ? await moex.search(query).catch(() => []) : [];
  if (moexHits.some((r) => r.symbol === "MOEX:" + query && r.traded)) return moexHits;
  for (const f of await imports.listImports().catch(() => []))
    if (!f.error && (f.name.includes(query.replace(/^CSV:/, "")) || query === "CSV"))
      results.push({
        symbol: f.symbol,
        name: `Your file, ${f.bars.toLocaleString()} ${f.tf} bars`,
        type: "your data",
        exchange: "CSV",
      });
  if (query.startsWith("CSV:") || query === "CSV") return results;
  const root = query.replace(/^CME(_MINI)?:/, "").replace(/1!?$/, "");
  for (const [t, f] of Object.entries(FUTURES))
    if (
      (root.length >= 2 && t.startsWith(root)) ||
      (query.length >= 4 && f.name.toUpperCase().includes(query))
    )
      results.push({
        symbol: `CME:${t}1!`,
        name: f.name,
        type: "futures",
        exchange: "CME",
      });
  for (const [t, m] of Object.entries(METALS))
    if (query.length >= 2 && (t.startsWith(query.replace("/", "")) || m.word.startsWith(query)))
      results.push({
        symbol: `FX:${t}`,
        name: m.name,
        type: "commodity",
        exchange: "FX",
      });
  // Deriv: its synthetic indices by ticker or name ("vol 75", "boom", "R_75"); everything Deriv lists with DERIV:.
  const dq = query.replace(/^DERIV:?/, "");
  const wantDeriv =
    query.startsWith("DERIV") ||
    DERIV_BARE.test(dq) ||
    /^(VOL|BOOM|CRASH|JUMP|STEP|RANGE|R_|1HZ)/.test(dq);
  if (wantDeriv) {
    const words = dq.replace("VOLATILITY", "VOL");
    const hits = [...(await derivSymbols())]
      .filter(
        ([t, d]) =>
          (query.startsWith("DERIV") || d.market === "synthetic_index") &&
          (!dq || t.startsWith(dq) || d.name.toUpperCase().replace("VOLATILITY", "VOL").includes(words)),
      )
      .slice(0, 12);
    for (const [t, d] of hits)
      results.push({
        symbol: `DERIV:${t}`,
        name: d.name,
        type: d.market === "synthetic_index" ? "synthetic index" : d.market,
        exchange: "Deriv",
      });
  }
  const bin = await binanceSymbolMap();
  const coin = query.replace(/^BINANCE:/, "").replace(/[-/]?(\.P|PERP)$/, "");
  const cryptoHits = [...bin.entries()]
    .filter(([t, s]) => t.startsWith(coin) || s.base === coin)
    .sort(
      (a, b) =>
        (a[1].quote === "USDT" ? -1 : 0) - (b[1].quote === "USDT" ? -1 : 0) || a[0].length - b[0].length,
    )
    .slice(0, 8)
    .map(([t, s]) => ({
      symbol: `BINANCE:${t}`,
      name: `${s.base} / ${s.quote}`,
      type: "crypto",
      exchange: "Binance",
    }));
  // The same coin on Coinbase's and Kraken's own feeds, the way TradingView lists one row per exchange,
  // straight after the main Binance pair.
  const feeds = [];
  const bases = [...new Set(cryptoHits.map((h) => h.name.split(" / ")[0]))].slice(0, 3);
  if (bases.length) {
    const [cb, kr] = await Promise.all([coinbaseProducts(), krakenPairs()]);
    for (const b of bases) {
      if (cb.has(`${b}-USD`))
        feeds.push({
          symbol: `COINBASE:${b}-USD`,
          name: `${b} / USD`,
          type: "crypto",
          exchange: "Coinbase",
        });
      if (kr.has(`${b}USD`))
        feeds.push({
          symbol: `KRAKEN:${kr.get(`${b}USD`)}`,
          name: `${b} / USD`,
          type: "crypto",
          exchange: "Kraken",
        });
    }
  }
  // The perpetual future for the same coin, as TradingView lists BTCUSDT.P under BTCUSDT.
  const perps = bases.length ? await perpSymbols() : new Set();
  for (const b of bases)
    if (perps.has(`${b}USDT`))
      feeds.push({
        symbol: `BINANCE:${b}USDT.P`,
        name: `${b} / USDT perpetual`,
        type: "futures",
        exchange: "Binance",
      });
  const perpFirst = coin !== query.replace(/^BINANCE:/, "");
  const isPerp = (f) => f.symbol.endsWith(".P");
  results.push(
    ...(perpFirst ? feeds.filter(isPerp) : []),
    ...cryptoHits.slice(0, 1),
    ...feeds.filter((f) => !perpFirst || !isPerp(f)),
    ...cryptoHits.slice(1),
  );
  for (const a of FIAT)
    for (const b of FIAT) {
      if (a !== b && `${a}${b}`.startsWith(query.replace("/", "")))
        results.push({
          symbol: `FX:${a}${b}`,
          name: `${a} / ${b}`,
          type: "forex",
          exchange: "FX",
        });
    }
  results.unshift(...moexHits);
  {
    const tasks = [
      getJson(`https://api.nasdaq.com/api/autocomplete/slookup/10?search=${encodeURIComponent(q)}`, NQ)
        .then((j) =>
          (j?.data || []).map((r) => ({
            symbol: `US:${r.symbol}`,
            name: r.name,
            type: (r.asset || r.subCategory || "stock").toLowerCase(),
            exchange: r.exchange || "US",
          })),
        )
        .catch(() => []),
      yahooAvailable()
        ? getJson(
            `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`,
            YAHOO,
          )
            .then((j) =>
              (j?.quotes || [])
                .filter(
                  (r) => r.symbol && !/^[A-Z]+$/.test(r.symbol) && r.quoteType !== "CRYPTOCURRENCY",
                )
                .map((r) => ({
                  symbol: `YAHOO:${r.symbol}`,
                  name: r.shortname || r.longname || r.symbol,
                  type: (r.quoteType || "").toLowerCase(),
                  exchange: r.exchDisp || "Yahoo",
                })),
            )
            .catch((e) => {
              if (e.status === 429) yahooDownUntil = Date.now() + 10 * 60e3;
              return [];
            })
        : Promise.resolve([]),
    ];
    for (const list of await Promise.all(tasks)) results.push(...list);
  }
  const seen = new Set();
  return results.filter((r) => !seen.has(r.symbol) && seen.add(r.symbol)).slice(0, 30);
}

export async function cryptoScreener() {
  return cached("screener:crypto", 20e3, async () => {
    try {
      const bin = await binanceSymbolMap();
      const rows = await binanceGet("/api/v3/ticker/24hr");
      return rows
        .filter(
          (r) =>
            bin.get(r.symbol)?.quote === "USDT" &&
            !/(UP|DOWN|BULL|BEAR)USDT$/.test(r.symbol) &&
            +r.quoteVolume > 0,
        )
        .map((r) => ({
          ticker: r.symbol,
          symbol: `BINANCE:${r.symbol}`,
          name: bin.get(r.symbol).base,
          price: +r.lastPrice,
          changePct: +r.priceChangePercent,
          volume: +r.quoteVolume,
          high: +r.highPrice,
          low: +r.lowPrice,
          sector: "Crypto",
        }));
    } catch {
      // Binance blocked: Kraken's ticker (change measured from today's UTC open)
      const j = await getJson("https://api.kraken.com/0/public/Ticker");
      return Object.entries(j.result || {})
        .filter(([k]) => /USD$/.test(k) && !/USDT?USD$|^Z|EURUSD|GBPUSD/.test(k))
        .map(([k, v]) => ({
          ticker: k,
          symbol: `KRAKEN:${k}`,
          name: k.replace(/USD$/, "").replace(/^X(?=[A-Z]{3}$)/, ""),
          price: +v.c[0],
          changePct: ((+v.c[0] - +v.o) / +v.o) * 100,
          volume: +v.v[1] * +v.p[1],
          sector: "Crypto",
        }));
    }
  });
}

export async function moexScreener(universe = "moex") {
  return moex.screener(universe);
}

export async function economicCalendar() {
  return cached("calendar", 30 * 60e3, async () => {
    const rows = await getJson("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
    mark("calendar", true);
    return rows.map((r) => ({
      title: r.title,
      country: r.country,
      date: r.date,
      impact: r.impact,
      forecast: r.forecast,
      previous: r.previous,
    }));
  });
}

export { getJson, cached, mark, NQ };
