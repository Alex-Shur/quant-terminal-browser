import { enabled, bridgeURL, bridgeHeaders } from "../../browser/pages.js";
import { readPage } from "./search.js";

import { createWebClient, tr, webError } from "./web-client.js";
export const pageLimit = 2 * 1024 * 1024;
export const urlLimit = 2048;

export function pageURL(raw) {
  if (
    typeof raw !== "string" ||
    raw.length > urlLimit ||
    !/^https:\/\/[^/?#@\\\s]+(?:[/?#]|$)/i.test(raw) ||
    /[\s\\\x00-\x1f]/.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    if (
      url.port ||
      url.username ||
      url.password ||
      !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/i.test(host) ||
      host
        .split(".")
        .some((part) => !part || part.length > 63 || part.startsWith("-") || part.endsWith("-")) ||
      /\.(localhost|local|internal|home|lan|onion|arpa|invalid|test)$/i.test(host)
    )
      return;
    url.hash = "";
    if (url.href.length <= urlLimit) return url.href;
  } catch {
    // Invalid URL
  }
}

export function pageType(value = "") {
  const type = value.split(";")[0].trim().toLowerCase();
  if (["text/html", "application/xhtml+xml"].includes(type)) return "html";
  if (
    [
      "text/plain",
      "text/markdown",
      "text/csv",
      "application/json",
      "text/xml",
      "application/xml",
    ].includes(type) ||
    type.endsWith("+json")
  )
    return "text";
}

// Preserve the original cell strings, including decimal separators and units.
// Bound expanded spans as well as text so even a small input cannot grow without limit.
function readTables(root) {
  const tables = [];
  let budget = 250000;
  for (const table of root.querySelectorAll("table")) {
    if (tables.length === 20 || budget <= 0) break;
    if (table.querySelector("table") || !table.rows.length) continue;
    const rows = [];
    let headers = 0,
      width = 0,
      truncated = false;
    const pending = [];
    for (const row of table.rows) {
      if (rows.length >= 500 || budget <= 0) {
        truncated = true;
        break;
      }
      const cells = [];
      for (let i = 0; i < pending.length; i++) {
        const span = pending[i];
        if (span && span.left > 0) {
          cells[i] = span.text;
          budget -= span.text.length + 1;
          span.left--;
        }
      }
      let col = 0;
      for (const cell of row.cells) {
        while (cells[col] !== undefined) col++;
        if (col >= 40 || budget <= 0) {
          truncated = true;
          break;
        }
        const full = cell.textContent.replace(/\s+/g, " ").trim();
        const value = full.slice(0, 400);
        if (full.length > 400 || col + cell.colSpan > 40) truncated = true;
        const stop = Math.min(40, col + cell.colSpan);
        for (; col < stop; col++) {
          cells[col] = value;
          budget -= value.length + 1;
          if (cell.rowSpan !== 1)
            pending[col] = {
              text: value,
              left:
                cell.rowSpan === 0
                  ? row.parentElement.rows.length - row.sectionRowIndex - 1
                  : cell.rowSpan - 1,
            };
        }
      }
      if (!cells.length) continue;
      if (
        rows.length === headers &&
        (row.closest("thead") ||
          (row.cells.length && Array.from(row.cells).every((c) => c.tagName === "TH")))
      )
        headers++;
      width = Math.max(width, cells.length);
      rows.push(cells);
    }
    if (!rows.length) continue;
    if (headers === rows.length) headers = 0;
    const columns = Array.from(
      { length: width },
      (_, i) =>
        [
          ...new Set(
            rows
              .slice(0, headers)
              .map((r) => r[i])
              .filter(Boolean),
          ),
        ].join(" / ") || String(i + 1),
    );
    const data = rows.slice(headers).map((row) => columns.map((_, i) => row[i] ?? ""));
    tables.push({
      index: tables.length + 1,
      caption: table.caption?.textContent.trim().slice(0, 160) || "",
      columns,
      rows: data,
      truncated,
    });
  }
  return tables;
}

function extract(html) {
  // A detached template does not run scripts, load images or upgrade custom elements.
  const template = document.createElement("template");
  template.innerHTML = html;
  const doc = template.content;
  const title = (doc.querySelector("title") || doc.querySelector("h1"))?.textContent
    .trim()
    .slice(0, 240);
  doc
    .querySelectorAll(
      "title,script,style,noscript,iframe,object,embed,svg,canvas,template,nav,footer,aside,form,[hidden],[aria-hidden=true]",
    )
    .forEach((node) => node.remove());
  const tables = readTables(doc);
  const main =
    doc.querySelector("main, [role=main]") ||
    (doc.querySelectorAll("article").length === 1 && doc.querySelector("article")) ||
    doc;
  for (const node of main.querySelectorAll(
    "p,div,section,article,li,br,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,td,th",
  )) {
    if (node.matches("td, th")) node.after(" ");
    else {
      node.before("\n");
      node.after("\n");
    }
  }
  return {
    title,
    tables,
    text: main.textContent
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n[ \n]*/g, "\n")
      .trim(),
  };
}

function statusMessage(code) {
  return (
    {
      403: tr("Address or access blocked.", "Адрес или доступ заблокирован."),
      409: tr(
        "Redirect blocked. Use the final HTTPS URL.",
        "Перенаправление заблокировано. Укажите конечный HTTPS-адрес.",
      ),
      413: tr("Page exceeds 2 MiB.", "Размер страницы превышает 2 МиБ."),
      415: tr("Expected HTML or text.", "Поддерживаются только HTML и текстовые данные."),
      504: tr("Page request timed out.", "Время загрузки страницы истекло."),
      526: tr(
        "Unable to verify the site's HTTPS certificate.",
        "Не удалось проверить HTTPS-сертификат сайта.",
      ),
    }[code] || "Web Fetch · HTTP " + code
  );
}

async function requestPage(api, { url, refresh }, signal, client, rawOnly = false) {
  const target = pageURL(url);
  if (!target)
    throw webError(
      "invalid_url",
      tr(
        "Enter a public HTTPS URL with a domain name and no credentials.",
        "Укажите публичный HTTPS-адрес с доменным именем без логина и пароля.",
      ),
    );
  const proxy = !enabled("fetch") && api.pageProxy?.(target);
  if (
    !proxy && !enabled("fetch") &&
    (!globalThis.document?.querySelector('meta[name="qt-local-model"]') ||
      !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname))
  )
    throw webError(
      "proxy_required",
      tr(
        "Enable Web Fetch in Data sources and proxy or run locally.",
        "Включите Web Fetch в разделе «Источники данных и прокси» или запустите терминал локально.",
      ),
    );
  const request = proxy || bridgeURL("fetch", "./__fetch?") + new URLSearchParams({ url: target });
  const result = await client.load({
    provider: "Web Fetch",
    origin: new URL(target).origin,
    url: request,
    key: JSON.stringify([request, target, rawOnly]),
    singleUse: rawOnly,
    headers: proxy ? {} : { "x-qt": "1", ...bridgeHeaders(request) },
    signal,
    refresh,
    statusMessage,
    async parse(response) {
      const kind = pageType(response.headers.get(proxy ? "content-type" : "x-qt-content-type") || "");
      if (!kind) {
        await response.body?.cancel();
        throw webError("unsupported_type", statusMessage(415));
      }
      const raw = await readPage(response, pageLimit, statusMessage(413));
      signal?.throwIfAborted();
      if (rawOnly) return raw;
      const page = kind === "html" ? extract(raw) : { text: raw.trim(), tables: [] };
      if (!page.text && !page.tables.length)
        throw webError(
          "empty_page",
          tr(
            "No readable text. This page may require JavaScript.",
            "Нет доступного текста. Возможно, страница требует JavaScript.",
          ),
        );
      return page;
    },
  });
  return { target, ...result };
}

// A sandbox read must not populate the browser's page cache or retry a URL.
export async function sandboxPage(api, url, signal, client) {
  const result = await requestPage(api, { url }, signal, client, true);
  return result.data;
}

async function loadPage(api, args, signal, client) {
  const result = await requestPage(api, args, signal, client);
  const { target } = result;
  const { title, text, tables } = result.data;
  const meta = {
    url: target,
    title,
    cached: result.cached,
    timestamp: result.timestamp,
    tables: tables.map(({ index, caption, columns, rows, truncated }) => ({
      index,
      caption,
      columns: columns.length,
      rows: rows.length,
      truncated,
    })),
  };
  return { meta, text, tables };
}

export async function webFetch(api, args, signal, client = createWebClient()) {
  const { offset = 0, maxChars = 12000 } = args;
  const { meta, text } = await loadPage(api, args, signal, client);
  if (offset >= text.length)
    throw webError("invalid_offset", tr("Offset exceeds page length.", "За пределами текста страницы."));
  let end = Math.min(offset + maxChars, text.length);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return {
    ...meta,
    offset,
    totalChars: text.length,
    text: text.slice(offset, end),
    nextOffset: end < text.length ? end : null,
  };
}

export async function extractTables(api, args, signal, client = createWebClient()) {
  const { table = 1, offset = 0, limit = 20 } = args;
  const { meta, tables } = await loadPage(api, args, signal, client);
  if (!tables.length) return { ...meta, table: null, columns: [], rows: [], nextOffset: null };
  const selected = tables[table - 1];
  if (!selected)
    throw webError("invalid_table", tr("Unknown table number.", "Нет таблицы с таким номером."));
  if (offset && offset >= selected.rows.length)
    throw webError("invalid_offset", tr("Offset exceeds table length.", "За пределами таблицы."));
  const rows = [];
  let chars = 0;
  for (const row of selected.rows.slice(offset, offset + limit)) {
    chars += JSON.stringify(row).length;
    if (rows.length && chars > 24000) break;
    rows.push(row);
  }
  const end = offset + rows.length;
  return {
    ...meta,
    table,
    offset,
    columns: selected.columns,
    rows,
    nextOffset: end < selected.rows.length ? end : null,
  };
}
