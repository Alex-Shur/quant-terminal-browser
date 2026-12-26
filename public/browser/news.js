import { cached } from "./providers.js";
import { table } from "./moex.js";
import { marketFetch } from "./sources.js";

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function parseRss(xml, source) {
  const items = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const pick = (tag) =>
      decode((new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)</" + tag + ">", "i").exec(block) || [])[1] || "");
    const title = pick("title");
    if (!title) continue;
    items.push({
      title,
      url: pick("link"),
      source,
      time: Date.parse(pick("pubDate")) || null,
      summary: pick("description").slice(0, 280),
    });
  }
  return items;
}

const feeds = [
  ["iss", "MOEX ISS", "https://iss.moex.com/iss/sitenews.json?iss.meta=off", "MOEX ISS"],
  ["finam", "Finam · Company news", "https://www.finam.ru/analysis/conews/rsspoint/", "Финам"],
  ["finmarket", "Finmarket · Top news", "https://www.finmarket.ru/rss/mainnews.asp", "Финмаркет"],
  ...[
    ["100", "MOEX · All news"],
    ["101", "MOEX · Top news"],
    ["102", "MOEX · Trading results"],
    ["104", "MOEX · Listing news"],
    ["122", "MOEX · Risk parameters"],
    ["300", "MOEX · Events"],
  ].map(([id, label]) => [id, label, "https://www.moex.com/export/news.aspx?cat=" + id, "MOEX RSS"]),
];
export const moexNewsFeeds = [["all", "Market overview"], ...feeds.map(([id, label]) => [id, label])];

function issHeadlines(data) {
  if (!data?.sitenews && !data?.[1]?.sitenews) throw new Error("Missing sitenews");
  return table(data, "sitenews")
    .filter(row => /^\d+$/.test(row.id) && typeof row.title === "string" && row.title.trim())
    .map(row => ({
      title: decode(row.title),
      url: "https://www.moex.com/n" + row.id,
      source: "MOEX ISS",
      // ISS publishes Moscow wall time without a zone.
      time: Date.parse(String(row.published_at).replace(" ", "T") + "+03:00") || null,
      summary: "",
    }));
}

// The MOEX archives include full articles and can be several MB long.
// Stop once we have a page of complete items, even if a tag spans two chunks.
async function rssPage(response) {
  const reader = response.body.getReader();
  let decoder, text = "", bytes = 0, count = 0, start = 0;
  try {
    while (count < 50 && bytes < 3 * 1024 * 1024) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (!decoder) {
        const head = new TextDecoder().decode(value.subarray(0, 160));
        const legacy = /(?:windows-|cp)1251/i.test(head + " " + response.headers.get("content-type"));
        decoder = new TextDecoder(legacy ? "windows-1251" : "utf-8");
      }
      text += decoder.decode(value, { stream: true });
      let end;
      while ((end = text.indexOf("</item>", start)) !== -1) {
        start = end + 7;
        if (++count === 50) return text.slice(0, start);
      }
      start = Math.max(start, text.length - 6);
    }
    if (!/<rss\b/i.test(text) || (!count && !/<\/channel>/i.test(text))) throw new Error("Invalid RSS");
    return text;
  } finally {
    reader.cancel().catch(() => {});
  }
}

function articleURL(raw, base) {
  try {
    if (!raw) return;
    const url = new URL(raw, base);
    const domain = new URL(base).hostname.replace(/^www\./, "");
    if (url.hostname.replace(/^www\./, "") !== domain || url.port || url.username || url.password ||
        !["http:", "https:"].includes(url.protocol)) return;
    url.protocol = "https:";
    return url.href;
  } catch { /* Skip malformed links. */ }
}

async function fetchFeed(url) {
  for (const timeout of [6500, 13000]) {
    try {
      const response = await marketFetch(url, { signal: AbortSignal.timeout(timeout), cache: "no-store" });
      if (response.ok || ![502, 503, 504].includes(response.status)) return response;
      response.body?.cancel().catch(() => {});
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    }
  }
  throw new Error("Feed unavailable");
}

function loadFeed(id, refresh) {
  const [, , url, source] = feeds.find(row => row[0] === id);
  return cached("news:moex:" + id, 300000, async () => {
    const res = await fetchFeed(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const unverified = res.headers.get("X-Preview-TLS") === "unverified";
    const items = id === "iss" ? issHeadlines(await res.json()) :
      parseRss(await rssPage(res), source).map(item => ({ ...item, url: articleURL(item.url, url) }))
        .filter(item => item.url);
    return { items, unverified };
  }, undefined, refresh);
}

// Keep each source independent. Filtering or switching tickers reuses the same market data.
export async function moexNews({ feed = "all", refresh = false, onProgress } = {}) {
  if (!moexNewsFeeds.some(([id]) => id === feed)) throw new Error("Unknown news feed");
  const ids = feed === "all" ? ["iss", "finam", "finmarket"] : [feed];
  const failed = [], unverified = [], items = new Map();
  let pending = ids.length;
  const snapshot = () => ({
    items: [...items.values()].sort((a, b) => (b.time || 0) - (a.time || 0)),
    failed: [...failed], unverified: [...unverified], pending,
  });
  async function load(id) {
    try {
      const page = await loadFeed(id, refresh);
      if (page.unverified) unverified.push(id);
      for (const item of page.items) if (!items.has(item.url)) items.set(item.url, item);
      return page.items.length;
    } catch {
      failed.push(id);
      return 0;
    }
  }
  await Promise.all(ids.map(async id => {
    const count = await load(id);
    if (!count && feed === "all" && id === "iss") await load("100");
    if (--pending) onProgress?.(snapshot());
  }));
  return snapshot();
}
