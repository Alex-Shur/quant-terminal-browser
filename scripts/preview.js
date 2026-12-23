// Optional preview tool, outside the folder published on GitHub Pages.
// Only the explicit --moex-proxy mode enables the loopback test endpoint.
import http from "node:http";
import https from "node:https";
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
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const routes = {
  "iss.moex.com": /^\/iss\/(?:securities|engines|index)(?:\/[A-Za-z0-9._-]+)*\.json$/,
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
let compatibility = false;
function forward(target, res) {
  const moex = target.hostname === "iss.moex.com";
  const relaxed = moex && compatibility;
  const request = https.get(
    target,
    {
      headers: {
        Accept: "application/json, application/rss+xml, */*",
        "Accept-Encoding": "gzip",
        "User-Agent": "Mozilla/5.0",
      },
      rejectUnauthorized: !relaxed,
      signal: AbortSignal.timeout(10500),
    },
    (upstream) => {
      const headers = {
        "Content-Type": target.pathname === "/rss" ? "application/xml" : "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      if (upstream.headers["content-encoding"])
        headers["Content-Encoding"] = upstream.headers["content-encoding"];
      if (relaxed) headers["X-Preview-TLS"] = "unverified";
      res.writeHead(upstream.statusCode, headers);
      upstream.on("error", () => res.destroy());
      upstream.pipe(res);
    },
  );
  res.once("close", () => request.destroy());
  request.on("error", (e) => {
    if (res.destroyed || res.headersSent) return;
    if (moex && !relaxed && certErrors.has(e.code)) {
      if (!compatibility)
        console.warn("Preview only: ISS certificate chain not trusted. MOEX public data is unverified.");
      compatibility = true;
      return forward(target, res);
    }
    res.writeHead(502, { "Content-Type": "text/plain" }).end("Source unavailable");
  });
}

export async function preview({ port = 0, mount = "/", proxy = false } = {}) {
  const server = http.createServer(async (req, res) => {
    const reject = (status) => res.writeHead(status).end();
    const host = "127.0.0.1:" + server.address().port;
    if (req.headers.host !== host || !["GET", "HEAD"].includes(req.method)) return reject(403);
    try {
      const url = new URL(req.url, "http://" + host);
      if (url.host !== host || !url.pathname.startsWith(mount)) return reject(404);
      const relative = decodeURIComponent(url.pathname.slice(mount.length)) || "index.html";
      if (proxy && relative === "__preview") {
        if (
          req.method !== "GET" ||
          (req.headers.origin && req.headers.origin !== url.origin) ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
        )
          return reject(403);
        const target = new URL(url.searchParams.get("url"));
        if (!permitted(target)) return reject(403);
        return forward(target, res);
      }
      const filename = path.resolve(root, relative);
      if (!filename.startsWith(root) || !(await fs.realpath(filename)).startsWith(root))
        return reject(404);
      let body = await fs.readFile(filename);
      if (proxy && relative === "index.html")
        body = body.toString().replace("<head>", '<head><meta name="qt-local-preview" content="moex">');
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
