import { localRequest } from "./local-model.js";
import { searchTarget, readPage, validSearchParams, searchParams } from "../public/js/ai/search.js";

// Only fetch the search results page. Never follow a result, redirect or client-supplied URL.
export async function searchRelay(req, res, params, send = fetch) {
  function reply(status, text = "", retryAfter) {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...(retryAfter && { "Retry-After": retryAfter }),
    });
    res.end(text);
  }
  if (!localRequest(req) || req.method !== "GET") return reply(403);
  if (!validSearchParams(params)) return reply(400);
  const query = new URLSearchParams(params);
  const language = query.get("lang");
  query.delete("lang");
  if (query.has("domains")) {
    try {
      query.set("q", searchParams(query.get("q"), { domains: query.get("domains") }).get("q"));
      query.delete("domains");
    } catch {
      return reply(400);
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  res.once("close", () => controller.abort());
  try {
    const response = await send(searchTarget(query), {
      headers: {
        Accept: "text/html",
        "User-Agent": "QuantTerminal/1.0",
        ...(language && { "Accept-Language": language }),
      },
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return reply(
        response.status === 202 ? 429 : response.status >= 400 ? response.status : 502,
        "",
        response.headers.get("retry-after"),
      );
    }
    reply(200, await readPage(response));
  } catch (e) {
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY_LEAF/.test(e.cause?.code)) return reply(526);
    if (e.message.includes("too large")) return reply(413);
    reply(controller.signal.aborted ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
}
