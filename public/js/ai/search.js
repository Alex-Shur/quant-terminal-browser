import { enabled, bridgeURL, bridgeHeaders } from "../../browser/pages.js";
import { createWebClient, tr, webError } from "./web-client.js";

export const queryLimit = 300;
export const ranges = ["all", "day", "week", "month", "year"];
export const safeModes = ["moderate", "strict", "off"];
export const languages = ["auto", "ru", "en", "de", "fr", "es", "it", "zh", "ja"];
export const regions = [
  "auto",
  "wt-wt",
  "ru-ru",
  "us-en",
  "uk-en",
  "ca-en",
  "de-de",
  "fr-fr",
  "es-es",
  "it-it",
  "cn-zh",
  "jp-jp",
  "au-en",
  "in-en",
];
const safe = { strict: "1", moderate: "-1", off: "-2" };
const dates = { day: "d", week: "w", month: "m", year: "y" };

export function domainList(input) {
  const values = Array.isArray(input)
    ? input
    : String(input || "")
        .split(/[,\s]+/)
        .filter(Boolean);
  const domains = [...new Set(values.map((value) => value.toLowerCase().trim()))];
  if (
    domains.length > 5 ||
    domains.some(
      (d) =>
        d.length > 100 ||
        !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(d) ||
        d
          .split(".")
          .some((part) => !part || part.length > 63 || part.startsWith("-") || part.endsWith("-")),
    )
  )
    throw webError(
      "invalid_domains",
      tr(
        "Use up to five domains, e.g. moex.com, cbr.ru",
        "Укажите до 5 доменов, например moex.com, cbr.ru",
      ),
    );
  return domains;
}

export function searchParams(query, options = {}, cursor) {
  const domains = domainList(options.domains);
  const sites = domains.map((d) => "site:" + d).join(" OR ");
  const q = query + (sites ? " " + (domains.length > 1 ? "(" + sites + ")" : sites) : "");
  const p = new URLSearchParams({ q });
  if (options.region && options.region !== "auto") p.set("kl", options.region);
  if (options.safeSearch) p.set("kp", safe[options.safeSearch]);
  if (dates[options.timeRange]) p.set("df", dates[options.timeRange]);
  if (cursor) {
    p.set("s", String(cursor.s));
    p.set("dc", String(cursor.s + 1));
    if (cursor.vqd) p.set("vqd", cursor.vqd);
  }
  return p;
}
export const searchTarget = (query) =>
  "https://html.duckduckgo.com/html/?" +
  (query instanceof URLSearchParams ? query : new URLSearchParams({ q: query }));

export function validSearchParams(p) {
  const allowed = {
    q: /^[\s\S]{1,300}$/,
    domains: /^[a-z0-9.,-]{1,504}$/,
    kl: /^[a-z]{2}-[a-z]{2}$/,
    kp: /^(1|-1|-2)$/,
    df: /^[dwmy]$/,
    s: /^\d{1,4}$/,
    dc: /^\d{1,4}$/,
    vqd: /^[\w.-]{1,256}$/,
    lang: /^[a-z]{2}$/,
  };
  return (
    !!p.get("q")?.trim() &&
    [...p].every(
      ([key, value]) =>
        Object.hasOwn(allowed, key) && allowed[key].test(value) && p.getAll(key).length === 1,
    )
  );
}
const blocked = () =>
  tr(
    "DuckDuckGo limited this search. Try again later.",
    "DuckDuckGo ограничил поиск. Попробуйте позже.",
  );

export async function readPage(
  response,
  byteLimit = 1024 * 1024,
  sizeError = "DuckDuckGo response too large",
) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
    size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return html + decoder.decode();
    size += value.byteLength;
    if (size > byteLimit) {
      await reader.cancel();
      throw new Error(sizeError);
    }
    html += decoder.decode(value, { stream: true });
  }
}

export function resultURL(raw) {
  if (!raw) return;
  try {
    let url = new URL(raw, "https://html.duckduckgo.com/");
    if (/(^|\.)duckduckgo\.com$/.test(url.hostname)) {
      if (url.pathname !== "/l/" || !url.searchParams.has("uddg")) return;
      url = new URL(url.searchParams.get("uddg"));
    }
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
    )
      return url.href;
  } catch {
    // Skip malformed links.
  }
}

function parseBatch(html, start) {
  // Template contents are inert. Never attach upstream markup or load its resources.
  const template = document.createElement("template");
  template.innerHTML = html;
  const page = template.content;
  if (page.querySelector("#challenge-form, .anomaly-modal")) throw webError("challenge", blocked());
  const clean = (node, max) => (node?.textContent || "").replace(/\s+/g, " ").trim().slice(0, max);
  const results = [];
  for (const row of page.querySelectorAll(".result:not(.result--ad)")) {
    if (row.querySelector(".badge--ad, .result__badge--ad")) continue;
    const link = row.querySelector("a.result__a");
    const url = resultURL(link?.getAttribute("href"));
    const title = clean(link, 180);
    if (!title || !url || results.some((item) => item.url === url)) continue;
    results.push({ title, url, snippet: clean(row.querySelector(".result__snippet"), 450) });
    if (results.length >= 50) break;
  }
  if (!results.length && !page.querySelector(".no-results, .result--no-result, .no-results__message"))
    throw new Error(tr("Unable to read DuckDuckGo results.", "Не удалось прочитать выдачу DuckDuckGo."));
  let cursor;
  for (const form of page.querySelectorAll("form")) {
    const s = Number(form.querySelector('input[name="s"]')?.value);
    const vqd = form.querySelector('input[name="vqd"]')?.value;
    if (Number.isInteger(s) && s > start && s < 1000) {
      cursor = { s, vqd: /^[\w.-]{1,256}$/.test(vqd || "") ? vqd : undefined };
      break;
    }
  }
  return { results, cursor };
}

export function parseResults(html, limit = 10) {
  return parseBatch(html, 0).results.slice(0, limit);
}

function searchStatus(status) {
  if ([202, 403, 429].includes(status)) return blocked();
  if (status === 504) return tr("Search timed out.", "Время поиска истекло.");
  return "DuckDuckGo · HTTP " + status;
}

export async function webSearch(api, args, signal, client = createWebClient()) {
  const cfg = client.settings();
  const {
    query: raw,
    page = 1,
    limit = cfg.webLimit,
    region = cfg.region,
    language = cfg.language,
    timeRange = cfg.timeRange,
    safeSearch = cfg.safeSearch,
  } = args;
  const query = raw.trim();
  if (!query || query.length > queryLimit)
    throw webError("invalid_query", tr("Use 1–300 characters.", "Введите от 1 до 300 символов."));
  const domains = domainList(args.domains ?? cfg.webDomains);
  const filters = { region, language, timeRange, safeSearch, domains };
  const link = "https://duckduckgo.com/?" + searchParams(query, filters);
  const results = [],
    seen = new Set();
  const end = page * limit;
  let cursor,
    warning,
    cached = true,
    timestamp = Date.now();
  // A UI page can be smaller than a provider page. Only use the provider's
  // next form and never use its action URL. Stop on repeated batches.
  for (let batch = 0; batch < 5; batch++) {
    const params = searchParams(query, filters, cursor);
    const target = searchTarget(params);
    let url = enabled("search") ? target : api.searchProxy?.(target) ?? target;
    const headers = {};
    if (language !== "auto") headers["Accept-Language"] = language;
    if (url === target) {
      if (!enabled("search") && (
        !globalThis.document?.querySelector('meta[name="qt-local-model"]') ||
        !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname))
      )
        throw webError(
          "proxy_required",
          tr(
            "Enable DuckDuckGo in Data sources and proxy or run locally.",
            "Включите DuckDuckGo в разделе «Источники данных и прокси» или запустите терминал локально.",
          ),
        );
      if (language !== "auto") params.set("lang", language);
      if (domains.length) {
        params.set("q", query);
        params.set("domains", domains.join(","));
      }
      url = bridgeURL("search", "./__search?") + params;
      Object.assign(headers, bridgeHeaders(url));
      headers["x-qt"] = "1";
    }
    let hit;
    try {
      hit = await client.load({
        provider: "DuckDuckGo",
        key: JSON.stringify([url, language]),
        url,
        headers,
        signal,
        refresh: args.refresh,
        timeout: 15000,
        statusMessage: searchStatus,
        parse: async (response) => parseBatch(await readPage(response), cursor?.s ?? 0),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (results.length <= end - limit || !error.web) throw error;
      // Preserve usable results if a later provider batch fails.
      warning = error.web;
      cursor = undefined;
      break;
    }
    cached &&= hit.cached;
    timestamp = hit.timestamp;
    const before = seen.size;
    for (const result of hit.data.results) {
      const parsed = new URL(result.url);
      parsed.hash = "";
      if (seen.has(parsed.href)) continue;
      seen.add(parsed.href);
      if (
        !domains.length ||
        domains.some((d) => parsed.hostname === d || parsed.hostname.endsWith("." + d))
      )
        results.push(result);
    }
    cursor = seen.size === before || batch === 4 ? undefined : hit.data.cursor;
    if (!cursor || results.length >= end) break;
  }
  const slice = results.slice(end - limit, end);
  return {
    provider: "DuckDuckGo",
    query,
    filters,
    link,
    limit,
    page,
    count: slice.length,
    results: slice,
    warning,
    cached,
    timestamp,
    nextPage: page < 5 && (results.length > end || cursor) ? page + 1 : null,
  };
}
