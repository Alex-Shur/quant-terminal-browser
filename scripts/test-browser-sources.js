// Optional live diagnostics. The synthetic page is intercepted locally. No credentials or proxy.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const kline = "/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=5";
const iss = "https://iss.moex.com/iss/";
const tqbr = iss + "engines/stock/markets/shares/boards/TQBR/securities";
const tests = [
  ["MOEX board", iss + "securities/SBER.json?iss.meta=off", "boards.data"],
  ["MOEX search", iss + "securities.json?q=SBER&iss.meta=off", "securities.data"],
  [
    "MOEX candles",
    tqbr + "/SBER/candles.json?interval=60&from=2026-10-12&till=2026-10-12&iss.meta=off",
    "candles.data",
  ],
  [
    "MOEX quotes",
    tqbr + ".json?iss.meta=off&marketdata.columns=SECID,LAST&iss.only=marketdata",
    "marketdata.data",
  ],
  ["Binance", "https://api.binance.com" + kline],
  ["Binance Data", "https://data-api.binance.vision" + kline],
  [
    "Binance Data quote",
    "https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT",
    "lastPrice",
  ],
  [
    "Binance Data symbols",
    "https://data-api.binance.vision/api/v3/exchangeInfo?symbol=BTCUSDT",
    "symbols",
  ],
  ["Binance US quote", "https://api.binance.us/api/v3/ticker/24hr?symbol=BTCUSDT", "lastPrice"],
  ["Binance US", "https://api.binance.us" + kline],
  ["Binance quotes", "https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT", "lastPrice"],
  ["Binance futures", "https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=5"],
  [
    "Bybit",
    "https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=60&limit=5",
    "result.list",
  ],
  [
    "Bybit quotes",
    "https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT",
    "result.list",
  ],
  ["BloFin", "https://openapi.blofin.com/api/v1/market/candles?instId=BTC-USDT&bar=1H&limit=5", "data"],
  ["BloFin quotes", "https://openapi.blofin.com/api/v1/market/tickers?instId=BTC-USDT", "data"],
  ["Coinbase", "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600"],
  ["Coinbase quote", "https://api.exchange.coinbase.com/products/BTC-USD/ticker", "price"],
  ["Kraken", "https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=60", "result.XXBTZUSD"],
  ["Kraken quote", "https://api.kraken.com/0/public/Ticker?pair=XBTUSD", "result.XXBTZUSD.c"],
  ["Deriv", "wss://api.derivws.com/trading/v1/options/ws/public", "candles"],
  [
    "Nasdaq",
    "https://api.nasdaq.com/api/quote/AAPL/historical?assetclass=stocks&limit=5",
    "data.tradesTable.rows",
  ],
  [
    "Nasdaq quote",
    "https://api.nasdaq.com/api/quote/AAPL/info?assetclass=stocks",
    "data.primaryData.lastSalePrice",
  ],
  [
    "Nasdaq screener",
    "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=5&offset=0&download=true",
    "data.rows",
  ],
  [
    "Yahoo",
    "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1mo",
    "chart.result.0.timestamp",
  ],
  [
    "Yahoo search",
    "https://query1.finance.yahoo.com/v1/finance/search?q=AAPL&quotesCount=8&newsCount=0",
    "quotes",
  ],
  ["Calendar", "https://nfs.faireconomy.media/ff_calendar_thisweek.json"],
  ["CoinGecko", "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=btc"],
  ["Cointelegraph", "https://cointelegraph.com/rss", "rss"],
];
const browser = await chromium.launch({ executablePath: process.env.QT_TEST_CHROMIUM || undefined });
const origin = "https://qt-static-preview.github.io/quant-terminal-browser/";
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route(origin, (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Test</title>" }),
  );
  page.on("console", (m) => {
    if (m.text().includes("CORS policy"))
      console.log("CORS", m.text().split(" from origin")[0].slice(0, 89));
  });
  page.on("requestfailed", (r) => errors.set(r.url(), r.failure()?.errorText));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  const urls = new Map(),
    errors = new Map();
  cdp.on("Network.requestWillBeSent", (e) => urls.set(e.requestId, e.request.url));
  cdp.on("Network.loadingFailed", (e) =>
    errors.set(urls.get(e.requestId), e.corsErrorStatus?.corsError || e.errorText),
  );
  await page.goto(origin);
  const items = tests.filter(([name]) => new RegExp(process.argv[2] || ".", "i").test(name));
  async function check() {
    while (items.length) {
      const [name, url, path] = items.shift();
      const status = await page.evaluate(
        async ({ url, path }) => {
          try {
            let data;
            if (url.startsWith("wss:")) {
              data = await new Promise((resolve, reject) => {
                const ws = new WebSocket(url);
                const timeout = setTimeout(() => {
                  ws.close();
                  reject(Error("timeout"));
                }, 14000);
                ws.onopen = () =>
                  ws.send(
                    JSON.stringify({
                      ticks_history: "R_75",
                      style: "candles",
                      granularity: 3600,
                      count: 5,
                      end: "latest",
                    }),
                  );
                ws.onerror = () => {
                  clearTimeout(timeout);
                  reject(Error("socket error"));
                };
                ws.onmessage = (e) => {
                  clearTimeout(timeout);
                  ws.close();
                  resolve(JSON.parse(e.data));
                };
              });
            } else {
              const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(14000) });
              if (!r.ok) return "HTTP " + r.status;
              if (path === "rss") return /<item[ >]/i.test(await r.text()) ? "OK" : "No RSS";
              data = await r.json();
            }
            const result = path ? path.split(".").reduce((o, k) => o?.[k], data) : data;
            return Array.isArray(result) && result.length
              ? "OK " + result.length
              : typeof result === "string" && result
                ? "OK"
                : "No data " +
                  Object.keys(data || {})
                    .slice(0, 6)
                    .join(",");
          } catch (e) {
            return e.message;
          }
        },
        { url, path },
      );
      if (status === "Failed to fetch") await new Promise((r) => setTimeout(r, 200));
      console.log(name, status === "Failed to fetch" ? errors.get(url) || status : status);
    }
  }
  await Promise.all(Array.from({ length: 5 }, check));
} finally {
  await browser.close();
}
