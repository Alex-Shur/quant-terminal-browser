import http from "node:http";
import https from "node:https";
import { localBase, modelBase, providers, providerProtocol } from "../public/js/ai/model-url.js";

// Same-origin local clients only. The client can select a private origin, never an arbitrary path.
const methods = new Map([
  ["models", "GET"],
  ["chat/completions", "POST"],
  ["messages", "POST"],
]);
const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const maxBody = 16 * 1024 * 1024;

export function localRequest(req) {
  const headers = req.headers;
  return (
    loopback.has(req.socket.remoteAddress) &&
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(headers.host || "") &&
    headers["x-qt"] === "1" &&
    (!!req.pagesScopes || (!headers.origin || headers.origin === "http://" + headers.host) &&
    (!headers["sec-fetch-site"] || headers["sec-fetch-site"] === "same-origin"))
  );
}

// A client selects a preset, never the URL to which a server key will be sent.
export function cloudTarget(id, route, headers, env = process.env) {
  if (!Object.hasOwn(providers, id) || id === "local" || !methods.has(route) ||
      headers["x-qt-model-origin"] !== undefined) throw new Error("Invalid provider");
  const custom = id === "custom";
  const base = custom ? modelBase(env.QT_CUSTOM_BASE_URL, id) : providers[id].base;
  if (headers["x-qt-model-base"] !== (custom ? base : undefined)) throw new Error("Invalid base");
  const protocol = providerProtocol(id, route === "messages" ||
    (route === "models" && headers["anthropic-version"]) ? "anthropic" : "openai");
  const anthropic = protocol === "anthropic";
  if (route !== "models" && (route === "messages") !== anthropic) throw new Error("Invalid API");
  return { target: new URL(base + "/" + route), anthropic,
    key: env["QT_" + id.toUpperCase() + "_API_KEY"] };
}

export async function localModel(req, res, path, getAccess) {
  function fail(status, error) {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: { message: error } }));
  }
  const headers = req.headers;
  const oauth = path === "chatgpt/models" || path === "chatgpt/responses";
  if (oauth) path = path.slice("chatgpt/".length);
  const cloud = path.match(/^cloud\/([a-z]+)\/(.+)$/);
  if (cloud) path = cloud[2];
  const configured = path.startsWith("v1/");
  if (configured) path = path.slice(3);
  const method = oauth && path === "responses" ? "POST" : methods.get(path);
  if (!localRequest(req) || method !== req.method) return fail(403, "Local requests only");
  // Older clients have no target header and always use the original loopback endpoint.
  let target, key, anthropic = path === "messages";
  try {
    const origin = headers["x-qt-model-origin"];
    if (oauth) {
      if (origin || headers.authorization || headers["x-qt-model-base"] || !getAccess)
        return fail(400, "Invalid ChatGPT request");
      target = new URL("https://api.openai.com/v1/" + path);
    } else if (cloud) {
      if (configured) throw new Error();
      ({ target, key, anthropic } = cloudTarget(cloud[1], path, headers));
    } else if (configured) {
      target = new URL(modelBase(origin));
      if (origin !== target.origin) throw new Error();
    } else {
      if (origin !== undefined) throw new Error();
      target = new URL(localBase);
    }
  } catch {
    if (cloud) return fail(400, cloud[1] === "custom" ? "Check QT_CUSTOM_BASE_URL" : "Invalid provider or API");
    return fail(400, "Expected a local or private LAN model origin");
  }
  const upstreamHeaders = { accept: "application/json" };
  let body;
  if (req.method === "POST") {
    if (headers["content-type"]?.split(";")[0] !== "application/json")
      return fail(415, "Expected JSON");
    if (Number(headers["content-length"]) > maxBody) return fail(413, "Request too large");
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) return fail(413, "Request too large");
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
      const data = JSON.parse(body);
      if (oauth) {
        if (!Array.isArray(data?.input) || data.stream !== true || data.store !== false)
          return fail(400, "Expected a stateless streaming Responses request");
      } else if (
        !Array.isArray(data?.messages) ||
        (data.stream !== undefined && typeof data.stream !== "boolean")
      )
        return fail(400, "Expected messages and an optional boolean stream");
      if (data.stream) upstreamHeaders.accept = "text/event-stream, application/json";
    } catch {
      return fail(400, "Invalid request");
    }
    upstreamHeaders["content-type"] = "application/json";
    upstreamHeaders["content-length"] = body.length;
  }
  if (oauth) {
    try { upstreamHeaders.authorization = "Bearer " + await getAccess(); }
    catch (e) { return fail(401, e.message); }
  } else if (anthropic) {
    upstreamHeaders["anthropic-version"] = "2023-06-01";
    if (headers["x-api-key"] || key) upstreamHeaders["x-api-key"] = headers["x-api-key"] || key;
  } else if (headers.authorization?.startsWith("Bearer ")) {
    upstreamHeaders.authorization = headers.authorization;
  } else if (key) upstreamHeaders.authorization = "Bearer " + key;
  const transport = target.protocol === "https:" ? https : http;
  if (!cloud) target.pathname = "/v1/" + path;
  const upstream = transport.request(
    target,
    {
      method: req.method,
      // Slow network tunnels can exceed Node's default per-address connect window.
      ...(cloud && { autoSelectFamilyAttemptTimeout: 2000 }),
      ...(target.hostname === "localhost" && {
        lookup: (_host, options, done) =>
          options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4),
      }),
      headers: upstreamHeaders,
      agent: false,
    },
    (reply) => {
      const stream = reply.headers["content-type"]?.split(";")[0].trim() === "text/event-stream";
      res.writeHead(reply.statusCode, {
        "Content-Type": stream ? "text/event-stream; charset=utf-8" : "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (stream) res.flushHeaders();
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    },
  );
  res.once("close", () => upstream.destroy());
  upstream.on("error", (e) => {
    if (res.headersSent) return res.destroy();
    fail(502, "Model unavailable at " + target.origin + " · " + (e.code || "connection failed"));
  });
  upstream.setTimeout(3600000, () => upstream.destroy());
  upstream.end(body);
}
