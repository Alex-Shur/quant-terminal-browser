import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./pair.html", import.meta.url), "utf8");
const secret = () => randomBytes(32).toString("hex");
const features = ["markets", "news", "cache", "ai", "search", "fetch", "oauth"];
const routes = new Map([
  ["/__search", "search"], ["/__fetch", "fetch"], ["/__ohlcv", "cache"],
  ["/__ohlcv/clear", "cache"], ["/__status", "status"], ["/__disconnect", "disconnect"],
]);

function capability(url) {
  const path = url.pathname;
  if (path.startsWith("/__chatgpt/") || path.startsWith("/__llm/chatgpt/")) return "oauth";
  if (path.startsWith("/__llm/")) return "ai";
  if (path === "/__preview") {
    const target = new URL(url.searchParams.get("url"));
    return /^(www\.moex\.com|www\.finam\.ru|www\.finmarket\.ru|cointelegraph\.com)$/.test(target.hostname)
      || target.pathname === "/iss/sitenews.json" || target.pathname.startsWith("/api/news/") ? "news" : "markets";
  }
  return routes.get(path);
}

// Per-process grants. Only a same-origin confirmation page can issue one.
export function pagesBridge(markets, cache) {
  const origin = process.env.QT_PAGES_ORIGIN ?? "https://alex-shur.github.io";
  const grants = new Map();
  return (req, res, url) => {
    if (!/^https:\/\/[a-z0-9-]+\.github\.io$/.test(origin)) return false;
    const h = req.headers;
    const end = (status, data) => {
      res.writeHead(status, {"Cache-Control":"no-store", "Content-Type":"application/json"}).end(JSON.stringify(data));
      return true;
    };
    if (url.pathname === "/__pair") {
      if (req.method === "GET") {
        const nonce = secret();
        res.writeHead(200, {
          "Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store",
          "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
        }).end(page.replace("{{origin}}", origin).replace("{{nonce}}", nonce));
        return true;
      }
      if (req.method !== "POST" || h.origin !== url.origin || h["x-qt"] !== "1" ||
          h["sec-fetch-site"] !== "same-origin") return end(403);
      const scopes = (url.searchParams.get("features") || "").split(",").filter(f => features.includes(f));
      if (!scopes.length) return end(400);
      if (grants.size >= 64) grants.delete(grants.keys().next().value);
      const token = secret();
      grants.set(token, scopes);
      return end(200, {token});
    }
    if (h.origin !== origin || !url.pathname.startsWith("/__")) return false;
    if (url.pathname.includes("%")) return end(403);
    const feature = capability(url);
    if (!feature) return end(403);
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Expose-Headers", "X-QT-Cache, X-QT-Content-Type, X-Preview-TLS, Retry-After");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, POST");
      res.setHeader("Access-Control-Allow-Headers", "X-QT, X-QT-Token, X-QT-Model-Origin, X-QT-Model-Base, Authorization, Content-Type, X-API-Key, Anthropic-Version");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      res.setHeader("Access-Control-Max-Age", "600");
      return end(204);
    }
    const scopes = grants.get(h["x-qt-token"]);
    if (!scopes) return end(403, {error:"Proxy access expired. Reconnect under Data sources and proxy."});
    // Cached Pages builds combined X-QT and x-qt for OAuth and SQLite.
    if (["oauth", "cache"].includes(feature) && h["x-qt"] === "1, 1") h["x-qt"] = "1";
    if (h["x-qt"] !== "1") return end(403, {error:"Invalid X-QT header. Reload the terminal."});
    if (feature === "disconnect" && req.method === "POST") {
      grants.delete(h["x-qt-token"]);
      return end(204);
    }
    if (feature === "status") return end(200, {runtime:"Node.js", markets, cache:!!cache, scopes});
    if (!scopes.includes(feature)) return end(403, {error:"Enable " + feature + " under Data sources and proxy."});
    req.pagesScopes = scopes;
    return false;
  };
}
