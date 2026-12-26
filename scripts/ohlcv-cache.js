import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzip, gunzipSync } from "node:zlib";
import { promisify } from "node:util";

const compress = promisify(gzip);
const defaultFile = fileURLToPath(new URL("../data/ohlcv.sqlite3", import.meta.url));
const day = 86400000;
const historyTTL = 7 * day;
export const maxBody = 2 * 1024 * 1024;

export function pageKey(target, live = true) {
  const { hostname, pathname } = target;
  const params = new URLSearchParams(target.search);
  const fields = [...params.keys()];
  if (new Set(fields).size !== fields.length || !params.get("interval")) return;
  let ttl = live ? 5000 : 0;
  if (hostname === "iss.moex.com" && pathname.endsWith("/candles.json")) {
    if (fields.some(k => !["from","till","interval","start","iss.meta","iss.json","iss.only","candles.columns"].includes(k))) return;
    const till = params.get("till");
    const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(till) && till < today) ttl = historyTTL;
  } else if (hostname !== "query1.finance.yahoo.com" || !pathname.startsWith("/v8/finance/chart/") ||
      !params.get("range") || fields.some(k => !["interval","range","includePrePost"].includes(k))) return;
  if (!ttl) return;
  params.sort();
  const key = createHash("sha256").update(hostname + pathname + "?" + params).digest("hex");
  return { key, ttl };
}

function validPage(body, compressed) {
  const data = JSON.parse((compressed ? gunzipSync(body, { maxOutputLength: 4 * maxBody }) : body).toString());
  const obj = Array.isArray(data) ? data[1] : data;
  if (!obj || obj.error) return false;
  const fields = ["open", "high", "low", "close"];
  if (obj.chart) {
    const result = obj.chart.result?.[0], q = result?.indicators?.quote?.[0];
    return !obj.chart.error && result?.timestamp?.length &&
      [...fields, "volume"].every(k => Array.isArray(q?.[k]) && q[k].length === result.timestamp.length);
  }
  const rows = obj.candles;
  fields.push("begin");
  if (Array.isArray(rows)) return rows.length && rows.every(r => fields.every(k => r?.[k] != null));
  return rows?.data?.length && fields.every(k => rows.columns.includes(k)) &&
    rows.data.every(row => Array.isArray(row) && row.length === rows.columns.length);
}

function validArchive(record) {
  const { bars, since, from, until } = record;
  if (!Number.isSafeInteger(since) || since > Date.now() || Date.now() - since >= 30 * day ||
      !Array.isArray(bars) || !bars.length || bars.length > 120000) return false;
  const dated = from !== undefined || until !== undefined;
  if (Object.keys(record).length !== (dated ? 4 : 2) ||
      (dated && !(Number.isSafeInteger(from) && Number.isSafeInteger(until) &&
        from < until && !(from % 86400) && !(until % 86400)))) return false;
  const fields = ["open", "high", "low", "close", "volume"];
  return bars.every((b, i) => b && Object.keys(b).length === 6 && Number.isSafeInteger(b.time) &&
    Math.abs(b.time) < 8e12 && (!i || b.time > bars[i - 1].time) && fields.every(k => Number.isFinite(b[k])));
}

export async function openCandleCache(file = defaultFile) {
  let db;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    await mkdir(dirname(file), { recursive: true });
    db = new DatabaseSync(file);
    db.exec(await readFile(new URL("../ohlcv-cache.sql", import.meta.url), "utf8"));
    const read = db.prepare("SELECT body,gzip FROM ohlcv_pages WHERE cache_key=? AND stored<=? AND expires>?");
    const write = db.prepare("INSERT OR REPLACE INTO ohlcv_pages VALUES (?,?,?,?,?)");
    const store = (key, ttl, body, compressed) => {
      const now = Date.now();
      write.run(key, now, now + ttl, Number(compressed), body);
    };
    return {
      close: () => db.close(),
      get(key) {
        try { const now = Date.now(); return read.get(key, now, now); }
        catch { return undefined; }
      },
      putPage({key, ttl}, body, compressed) {
        try {
          if (body.length <= maxBody && validPage(body, compressed)) store(key, ttl, body, compressed);
        } catch { /* Invalid responses and cache errors never interrupt a chart. */ }
      },
      async archive(req, res, url, relative) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        const end = status => res.writeHead(status).end();
        if (!req.pagesScopes && (req.headers["x-qt"] !== "1" || (req.headers.origin && req.headers.origin !== url.origin) ||
            (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))) return end(403);
        if (relative === "__ohlcv/clear" && req.method === "POST" && !url.search) {
          db.exec("DELETE FROM ohlcv_pages");
          return end(204);
        }
        if (relative !== "__ohlcv" || !/^\?key=[0-9a-f]{64}$/.test(url.search)) return end(400);
        const key = "series:" + url.searchParams.get("key");
        if (req.method === "GET") {
          const hit = this.get(key);
          if (!hit) { res.setHeader("X-QT-Cache", "MISS"); return end(204); }
          return res.writeHead(200, {"Content-Type":"application/json","Content-Encoding":"gzip","X-QT-Cache":"HIT"}).end(hit.body);
        }
        if (req.method !== "POST" || req.headers["content-type"]?.split(";")[0] !== "application/json") return end(400);
        const size = Number(req.headers["content-length"]);
        if (!(size > 0 && size <= 24 * 1024 * 1024)) return end(413);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        try { if (!validArchive(JSON.parse(body.toString()))) return end(400); }
        catch { return end(400); }
        store(key, historyTTL, await compress(body, { level: 1 }), true);
        res.setHeader("X-QT-Cache", "STORED");
        return end(204);
      },
    };
  } catch (error) {
    db?.close();
    console.warn("SQLite OHLCV cache disabled:", error.message);
  }
}
