import { lookup } from "node:dns";
import { get } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { localRequest } from "./local-model.js";
import { pageLimit, pageType, pageURL } from "../public/js/ai/web-fetch.js";

const reserved = new BlockList();
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
  "168.63.129.16/32",
]) {
  const [address, bits] = range.split("/");
  reserved.addSubnet(address, Number(bits));
}
export function publicAddress(address) {
  return isIPv4(address) && !reserved.check(address);
}

// Check the addresses in the socket's own lookup. There is no second resolution
// between validation and connection. The original host is still used for TLS.
function publicLookup(host, options, done) {
  lookup(host, { family: 4, all: true }, (error, records) => {
    if (error) return done(error);
    if (!records.length || records.some(({ address }) => !publicAddress(address)))
      return done(Object.assign(new Error("Blocked address"), { code: "QT_BLOCKED" }));
    done(null, records[0].address, 4);
  });
}

function download(url, signal) {
  return new Promise((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        family: 4,
        lookup: publicLookup,
        rejectUnauthorized: true,
        signal,
        headers: {
          Accept: "text/html, text/plain, text/markdown, application/json, text/csv, application/xml",
          "Accept-Encoding": "identity",
          "User-Agent": "QuantTerminal/1.0",
        },
      },
      resolve,
    ).on("error", reject);
  });
}

export async function fetchRelay(req, res, params, send = download) {
  function reply(status, body = "", type = "text/plain") {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "X-QT-Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "no-store",
      ...(status >= 400 &&
        upstream?.headers?.["retry-after"] && { "Retry-After": upstream.headers["retry-after"] }),
    });
    res.end(body);
  }
  let upstream;
  if (!localRequest(req) || req.method !== "GET") return reply(403);
  const target = pageURL(params.get("url"));
  if (!target || Array.from(params).length !== 1) return reply(400);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  res.once("close", () => ctrl.abort());
  try {
    upstream = await send(target, ctrl.signal);
    const status = upstream.statusCode;
    if (status >= 300 && status < 400) return reply(409);
    if (status !== 200) return reply(status >= 400 ? status : 502);
    const type = upstream.headers["content-type"] || "";
    const kind = pageType(type);
    if (!kind || (upstream.headers["content-encoding"] || "identity") !== "identity") return reply(415);
    if (Number(upstream.headers["content-length"]) > pageLimit) return reply(413);
    const chunks = [];
    let size = 0;
    for await (const chunk of upstream) {
      size += chunk.length;
      if (size > pageLimit) return reply(413);
      chunks.push(chunk);
    }
    const charset = type.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] || "utf-8";
    let decoder;
    try {
      decoder = new TextDecoder(charset);
    } catch {
      return reply(415);
    }
    const text = decoder.decode(Buffer.concat(chunks));
    if (Buffer.byteLength(text) > pageLimit) return reply(413);
    reply(200, text, kind === "html" ? "text/html" : "text/plain");
  } catch (error) {
    if (ctrl.signal.aborted) return reply(504);
    if (error.code === "QT_BLOCKED") return reply(403);
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY_LEAF/.test(error.code)) return reply(526);
    reply(502);
  } finally {
    clearTimeout(timer);
    upstream?.destroy();
  }
}
