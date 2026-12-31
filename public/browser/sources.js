import { enabled, bridgeURL, bridgeHeaders } from "./pages.js";
import { read } from "./store.js";

// Only public data and web search are eligible. Webhooks, local files and sockets never
// go through this route. The user must explicitly select every proxied source.
export const sources = [
  ["yahoo", "Yahoo Finance", ["query1.finance.yahoo.com"]],
  ["nasdaq", "Nasdaq", ["api.nasdaq.com"]],
  ["calendar", "Fair Economy", ["nfs.faireconomy.media"]],
  ["cointelegraph", "Cointelegraph RSS", ["cointelegraph.com"]],
  ["moex", "MOEX ISS", ["iss.moex.com"]],
  ["moexrss", "MOEX RSS", ["www.moex.com"]],
  ["finam", "Finam RSS", ["www.finam.ru"]],
  ["finmarket", "Finmarket RSS", ["www.finmarket.ru"]],
  [
    "binance",
    "Binance",
    ["api.binance.com", "data-api.binance.vision", "api.binance.us", "fapi.binance.com"],
  ],
  ["bybit", "Bybit", ["api.bybit.com"]],
  ["blofin", "BloFin", ["openapi.blofin.com"]],
  ["coinbase", "Coinbase", ["api.exchange.coinbase.com"]],
  ["kraken", "Kraken", ["api.kraken.com"]],
  ["coingecko", "CoinGecko", ["api.coingecko.com"]],
  ["duckduckgo", "DuckDuckGo", ["html.duckduckgo.com"]],
  ["webfetch", "Web Fetch", []],
];

const localPreview =
  typeof document !== "undefined" &&
  location.hostname === "127.0.0.1" &&
  document.querySelector('meta[name="qt-local-preview"]')?.content === "moex";
export const localURL = localPreview ? new URL("../__preview", import.meta.url).href : "";
export const pagesPreview = enabled("markets") || enabled("news") ? bridgeURL(enabled("markets") ? "markets" : "news", "./__preview") : "";
const newsSources = ["moexrss", "finam", "finmarket"];
export const previewSources = new Set(["moex", ...newsSources, "yahoo", "nasdaq", "calendar", "cointelegraph"]);
export let unverifiedMOEX = false;
export const proxyKey = localPreview ? "preview-proxy" : "proxy";
export function validateProxy(value) {
  const pattern = value.trim();
  if (!pattern || pattern === localURL) return pattern;
  const endpoint = new URL(pattern);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash)
    throw new Error("Use an HTTPS proxy URL without usernames, passwords or fragments.");
  if (
    pattern.includes("{url}") &&
    (pattern.split("{url}").length !== 2 || !endpoint.search.includes("{url}"))
  )
    throw new Error("Place {url} once in the proxy query string.");
  return pattern;
}

export const proxy = read(proxyKey, { address: localURL, selected: localPreview ? ["moex", ...newsSources] : [] });
// Ignore retired providers in settings saved by earlier versions.
proxy.selected = proxy.selected.filter((id) => sources.some(([key]) => key === id));
export const excludeMoexAuction = proxy.excludeMoexAuction !== false;
export const moexPassport = proxy.moexPassport === true;

function isISS(target) {
  return (
    target.origin === "https://iss.moex.com" &&
    target.pathname.startsWith("/iss/") &&
    !target.username &&
    !target.password
  );
}

export function marketURL(input, config = proxy) {
  const target = new URL(input);
  if (config.moexPassport === true && isISS(target)) return target.href;
  const source = sources.find(([, , domains]) => domains.includes(target.hostname));
  if (config === proxy && pagesPreview && previewSources.has(source?.[0]) &&
      target.protocol === "https:" && !target.port && !target.username && !target.password) {
    const news = newsSources.includes(source[0]) || source[0] === "cointelegraph" ||
      target.pathname === "/iss/sitenews.json" || target.pathname.startsWith("/api/news/");
    if (enabled(news ? "news" : "markets")) return pagesPreview + "?" + new URLSearchParams({url:target.href});
  }
  if (
    !source ||
    target.protocol !== "https:" ||
    target.port ||
    !config.address ||
    !config.selected.includes(source[0])
  )
    return target.href;
  return proxyURL(target, config);
}

// Keep page reads separate from market proxy choices and Passport credentials.
export function pageProxy(input, config = proxy) {
  if (!config.address || config.address === localURL || !config.selected.includes("webfetch")) return;
  return proxyURL(new URL(input), config);
}

function proxyURL(target, config) {
  const pattern = validateProxy(config.address);
  if (pattern.includes("{url}")) return pattern.replace("{url}", encodeURIComponent(target.href));
  const endpoint = new URL(pattern);
  endpoint.searchParams.set("url", target.href);
  return endpoint.href;
}

export async function marketFetch(url, options = {}, config = proxy) {
  const target = new URL(url);
  // Decide using the original URL, never a user-supplied proxy address.
  // Only the browser handles the session cookie. Do not follow redirects with it.
  if (config.moexPassport === true && isISS(target) && (options.method ?? "GET") === "GET") {
    return fetch(target.href, {
      ...options,
      credentials: "include",
      mode: "cors",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
  }
  const request = marketURL(target, config);
  const paired = pagesPreview && request.startsWith(pagesPreview + "?");
  const response = await fetch(request, {
    ...options,
    ...(paired ? {headers: {...options.headers, ...bridgeHeaders(request)}, redirect:"error"} : {}),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (
    (paired || (localURL && request.startsWith(localURL + "?"))) &&
    isISS(target) &&
    response.headers.get("X-Preview-TLS") === "unverified"
  )
    unverifiedMOEX = true;
  return response;
}

export function passportAccess(response) {
  if (response.status === 401 || response.status === 403) return "forbidden";
  if (response.status !== 200) return "unavailable";
  switch (response.headers.get("X-MicexPassport-Marker")?.trim().toLowerCase()) {
    case "granted":
      return "granted";
    case "denied":
      return "delayed";
    default:
      return "unknown";
  }
}

// Check the equity subscription explicitly, independently of saved settings,
// the chart cache and any simultaneous requests to other markets.
export async function checkPassport() {
  try {
    const response = await marketFetch(
      "https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities/SBER.json?iss.only=marketdata&iss.meta=off&marketdata.columns=SECID,LAST",
      { signal: AbortSignal.timeout(10000) },
      { moexPassport: true },
    );
    const access = passportAccess(response);
    if (!response.ok) return access;
    const data = await response.json();
    return data?.marketdata?.data?.some((row) => row[0] === "SBER") ? access : "unknown";
  } catch {
    return "unavailable";
  }
}
