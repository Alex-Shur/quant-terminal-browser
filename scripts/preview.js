import { pagesBridge } from "./pages.js";
// Optional preview tool, outside the folder published on GitHub Pages.
// The optional market-data endpoint is separate from the loopback-only model bridge.
import { openCandleCache, maxBody, pageKey } from "./ohlcv-cache.js";
import { localModel } from "./local-model.js";
import { ChatGPT, chatGPTAuth, authFailure } from "./chatgpt.js";
import { searchRelay } from "./web-search.js";
import { fetchRelay } from "./web-fetch.js";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const routes = {
  "iss.moex.com": /^\/iss\/(?:history\/engines\/stock\/markets\/bonds\/(?:securities|boards\/[A-Za-z0-9_-]+\/securities\/[A-Za-z0-9_-]+)|statistics\/engines\/stock\/markets\/bonds\/bondization\/[A-Za-z0-9_-]+|sitenews|(?:securities|engines|index)(?:\/[A-Za-z0-9._-]+)*)\.json$/,
  "www.moex.com": /^\/export\/news\.aspx$/,
  "www.finam.ru": /^\/analysis\/conews\/rsspoint\/$/,
  "www.finmarket.ru": /^\/rss\/mainnews\.asp$/,
  "query1.finance.yahoo.com": /^\/v[178]\/finance\/(?:chart\/[^/]+|spark|search)$/,
  "api.nasdaq.com": /^\/api\/(?:calendar|news|company|quote|screener|autocomplete|analyst)\//,
  "nfs.faireconomy.media": /^\/ff_calendar_thisweek\.json$/,
  "cointelegraph.com": /^\/rss$/,
};
export function permitted(target) {
  return (
    target.protocol === "https:" &&
    !target.port &&
    !target.username &&
    !target.password &&
    !target.hash &&
    target.href.length <= 8192 &&
    Object.hasOwn(routes, target.hostname) &&
    (target.hostname !== "www.moex.com" || /^\?cat=(100|101|102|104|122|300)$/.test(target.search)) &&
    (!["www.finam.ru", "www.finmarket.ru"].includes(target.hostname) || !target.search) &&
    routes[target.hostname].test(target.pathname)
  );
}
const certErrors = new Set([
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
]);
const moexCA = [
  ...(tls.getCACertificates?.() ?? tls.rootCertificates),
  await fs.readFile(new URL("../certs/moex-root.pem", import.meta.url), "utf8"),
  await fs.readFile(new URL("../certs/moex-sub-2024.pem", import.meta.url), "utf8"),
];
function forward(target, res, relaxed = false, cache, page) {
  const moex = target.hostname === "iss.moex.com" || target.hostname === "www.moex.com";
  const rss = ["www.moex.com", "www.finam.ru", "www.finmarket.ru"].includes(target.hostname);
  const request = https.get(
    target,
    {
      headers: {
        Accept: "application/json, application/rss+xml, */*",
        "Accept-Encoding": rss ? "identity" : "gzip",
        "User-Agent": "Mozilla/5.0",
      },
      rejectUnauthorized: !relaxed,
      ...(moex && { ca: moexCA }),
      autoSelectFamilyAttemptTimeout: 2000,
      signal: AbortSignal.timeout(10500),
    },
    (upstream) => {
      const headers = {
        "Content-Type": rss ? "application/rss+xml" :
          target.pathname === "/rss" ? "application/xml" : "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      // Finam sends "Content-Encoding: utf-8" for plain XML.
      if (upstream.headers["content-encoding"] && (!rss || upstream.headers["content-encoding"] === "gzip"))
        headers["Content-Encoding"] = upstream.headers["content-encoding"];
      if (relaxed) headers["X-Preview-TLS"] = "unverified";
      if (page && !relaxed && upstream.statusCode === 200 && [undefined, "gzip"].includes(headers["Content-Encoding"])) {
        headers["X-QT-Cache"] = "MISS";
        const chunks = [];
        let size = 0;
        upstream.on("data", chunk => {
          size += chunk.length;
          if (size <= maxBody) chunks.push(chunk);
        });
        upstream.on("end", () => {
          if (upstream.complete && size <= maxBody)
            cache.putPage(page, Buffer.concat(chunks), headers["Content-Encoding"] === "gzip");
        });
      }
      res.writeHead(upstream.statusCode, headers);
      upstream.on("error", () => res.destroy());
      upstream.pipe(res);
    },
  );
  res.once("close", () => request.destroy());
  request.on("error", (e) => {
    if (res.destroyed || res.headersSent) return;
    if (moex && !relaxed && certErrors.has(e.code) && !process.argv.includes("--verify-moex")) {
      console.warn("Preview only: unverified public MOEX data from " + target.hostname);
      return forward(target, res, true);
    }
    res.writeHead(502, { "Content-Type": "text/plain" }).end("Source unavailable");
  });
}

export async function preview({ port = 0, mount = "/", proxy = false, chatgpt = new ChatGPT(),
    cacheFile, live = !process.argv.includes("--fresh-ohlcv") } = {}) {
  const cache = proxy && cacheFile !== null && !process.argv.includes("--no-ohlcv-cache") &&
    await openCandleCache(cacheFile);
  const pages = pagesBridge(proxy, cache);
  const server = http.createServer(async (req, res) => {
    const reject = (status) => res.writeHead(status).end();
    const host = "127.0.0.1:" + server.address().port;
    if (req.headers.host !== host) return reject(403);
    try {
      const url = new URL(req.url, "http://" + host);
      if (url.origin !== "http://" + host) return reject(403);
      if (mount === "/" && pages(req, res, url)) return;
      if (url.pathname === "/auth/callback" || url.pathname.startsWith("/__chatgpt/"))
        return chatGPTAuth(chatgpt, req, res, url);
      if (url.host !== host || !url.pathname.startsWith(mount)) return reject(404);
      const relative = decodeURIComponent(url.pathname.slice(mount.length)) || "index.html";
      if (relative === "__ohlcv" || relative === "__ohlcv/clear") {
        if (!cache) return reject(404);
        try { return await cache.archive(req, res, url, relative); }
        catch { return reject(503); }
      }
      if (relative === "__search") return searchRelay(req, res, url.searchParams);
      if (relative === "__fetch") return fetchRelay(req, res, url.searchParams);
      if (relative.startsWith("__llm/")) return localModel(req, res, relative.slice("__llm/".length),
        () => chatgpt.access().catch(error => { throw new Error(authFailure(error)); }));
      if (!["GET", "HEAD"].includes(req.method)) return reject(403);
      if (proxy && relative === "__preview") {
        if (
          req.method !== "GET" ||
          !req.pagesScopes && (req.headers.origin && req.headers.origin !== url.origin) ||
          !req.pagesScopes && (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
        )
          return reject(403);
        const target = new URL(url.searchParams.get("url"));
        if (!permitted(target)) return reject(403);
        const page = cache && (!req.pagesScopes || req.pagesScopes.includes("cache")) && pageKey(target, live);
        const hit = page && cache.get(page.key);
        if (hit) return res.writeHead(200, {
          "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
          "X-QT-Cache": "HIT", ...(hit.gzip && { "Content-Encoding": "gzip" }),
        }).end(hit.body);
        return forward(target, res, false, cache, page);
      }
      const filename = path.resolve(root, relative);
      if (!filename.startsWith(root) || !(await fs.realpath(filename)).startsWith(root))
        return reject(404);
      let body = await fs.readFile(filename);
      if (relative === "index.html")
        body = body.toString().replace("<head>", '<head><meta name="qt-local-model" content="__llm/">');
      if (proxy && relative === "index.html")
        body = body.toString().replace("<head>", '<head><meta name="qt-local-preview" content="moex">');
      if (cache && relative === "index.html")
        body = body.toString().replace("<head>", '<head><meta name="qt-ohlcv-cache" content="1">');
      // Opt in for the terminal because isolation affects external resources and popups.
      const sandbox = ["js/ai/artifact-frame.html", "js/ai/sandbox-frame.html",
        "js/ai/python-frame.html", "js/strategy-frame.html"].includes(relative);
      if (sandbox) res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      if (sandbox || relative === "gemma.html" || relative === "gemma/worker.js" ||
          relative === "js/ai/minicpm-worker.js" ||
          (relative === "index.html" && url.searchParams.get("webgpu") === "1")) {
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      }
      res.writeHead(200, {
        "Content-Type": mime[path.extname(filename)] || "text/plain",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(body);
    } catch {
      reject(404);
    }
  });
  if (cache) server.once("close", () => cache.close());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return { server, url: "http://127.0.0.1:" + server.address().port + mount };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const proxy = process.argv.includes("--moex-proxy");
  const { url } = await preview({ port: Number(process.env.PORT) || 4173, proxy });
  console.log("Quant Terminal Browser", url, proxy ? "(local MOEX proxy)" : "(static)");
  if (process.argv.includes("--open")) {
    const cmd =
      process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    spawn(cmd, cmd === "cmd" ? ["/c", "start", "", url] : [url], {
      stdio: "ignore",
      detached: true,
    }).unref();
  }
}
