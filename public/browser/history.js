import { enabled, bridgeURL, bridgeHeaders } from "./pages.js";
// Reuse only complete, continuous date ranges. Keep the original creation date
// when expanding a series so that exchange corrections are eventually picked up.
import { historyVersion, recall, remember } from "./store.js";
import { localURL, pagesPreview, unverifiedMOEX } from "./sources.js";
import { t } from "../js/i18n.js";

// Only the local market server advertises this endpoint. Never send history to
// a configured third-party proxy. Keep IndexedDB first, including on GitHub Pages.
const archive = enabled("cache") ? bridgeURL("cache", "./__ohlcv") : localURL && document.querySelector('meta[name="qt-ohlcv-cache"]')?.content === "1"
  ? new URL("../__ohlcv", import.meta.url).href : "";
let retryAfter = 0;
const writes = new Set();

async function archiveRequest(key, value) {
  if (!archive || Date.now() < retryAfter) return;
  try {
    let path = "/clear";
    if (key) {
      const parts = JSON.parse(key);
      // A local port is not a market. Keep different providers and boards separate.
      if (parts[1].startsWith((pagesPreview || localURL) + "?")) parts[1] = new URL(parts[1]).searchParams.get("url");
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
      path = "?key=" + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
    }
    const response = await fetch(archive + path, {
      method: value || !key ? "POST" : "GET",
      headers: { "x-qt": "1", ...bridgeHeaders(archive), ...(value && { "Content-Type": "application/json" }) },
      body: value ? JSON.stringify(value) : undefined,
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(value ? 5000 : 1200),
    });
    if (!response.ok) throw Error("Archive unavailable");
    if (response.status === 200 && !value && key) return await response.json();
  } catch {
    retryAfter = Date.now() + 30000;
    if (!key) throw Error(t("Could not clear the shared SQLite cache"));
  }
}

export async function clearArchive() {
  if (!archive) return;
  await Promise.allSettled([...writes]);
  retryAfter = 0;
  await archiveRequest(null);
}

async function loadHistory(key, usable) {
  const version = historyVersion;
  const entry = await recall(key);
  if (!archive || usable(entry?.value)) return entry;
  const value = await archiveRequest(key);
  if (version !== historyVersion || !usable(value)) return;
  await remember(key, current => usable(current) ? null : value);
  return { at: Date.now(), value };
}

async function saveHistory(key, merge) {
  if (!archive) return remember(key, merge);
  const version = historyVersion;
  let next, merged = false;
  await remember(key, current => {
    merged = true;
    next = merge(current);
    return next;
  });
  if (version !== historyVersion || (key.startsWith('["moex:') && unverifiedMOEX)) return;
  if (!merged) next = merge(null); // browser storage may be unavailable
  if (next) {
    const write = archiveRequest(key, next);
    writes.add(write);
    void write.finally(() => writes.delete(write));
  }
}

const maxAge = 30 * 86400_000;
const maxBars = 120000;
const day = 86400;

function valid(record) {
  const age = Date.now() - record?.since;
  return (
    Number.isFinite(record?.since) &&
    age >= 0 &&
    age < maxAge &&
    Array.isArray(record.bars) &&
    record.bars.length > 0 &&
    record.bars.length <= maxBars &&
    record.bars.every(
      (b, i, rows) =>
        b &&
        Number.isFinite(b.time) &&
        (!i || b.time > rows[i - 1].time) &&
        Number.isFinite(b.open) &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close) &&
        Number.isFinite(b.volume),
    )
  );
}

// Dates are Moscow calendar dates represented by whole UTC days. Candle
// timestamps are absolute seconds. Use the exchange's historical time zone
// at the two boundaries instead of shifting every candle on each read.
export async function dateHistory(key, midnight) {
  const version = historyVersion;
  const usable = (record) =>
    valid(record) &&
    Number.isSafeInteger(record.from) &&
    Number.isSafeInteger(record.until) &&
    Math.abs(record.from) < 8e12 &&
    Math.abs(record.until) < 8e12 &&
    record.from % day === 0 &&
    record.until % day === 0 &&
    record.from < record.until &&
    record.bars[0].time >= midnight(record.from) &&
    record.bars.at(-1).time < midnight(record.until);
  const old = (await loadHistory(key, usable))?.value;
  const saved = usable(old) ? old : null;
  const added = [];
  const slice = (rows, from, until) => {
    const start = midnight(from),
      end = midnight(until);
    return rows.filter((bar) => bar.time >= start && bar.time < end);
  };
  return {
    // All intervals are half-open, including empty weekends and holidays.
    parts(from, until) {
      if (!saved || saved.until <= from || saved.from >= until) return [{ from, until }];
      const left = Math.max(from, saved.from),
        right = Math.min(until, saved.until);
      const parts = [{ from: left, until: right, bars: slice(saved.bars, left, right) }];
      if (from < left) parts.unshift({ from, until: left });
      if (right < until) parts.push({ from: right, until });
      return parts;
    },
    add(from, until, bars) {
      added.push({ from, until, bars: slice(bars, from, until) });
    },
    async commit() {
      if (!added.length || version !== historyVersion) return;
      await saveHistory(key, (current) => {
        // Other charts may have extended the same series while our pages loaded.
        const pieces = [...added];
        const existing = usable(current) ? current : null;
        if (existing) pieces.push(existing);
        if (saved && (!existing || existing.from > saved.from || existing.until < saved.until))
          pieces.push(saved);
        pieces.sort((a, b) => a.from - b.from);
        let from = pieces[0].from,
          until = pieces[0].until,
          since = Date.now();
        const byTime = new Map();
        for (const part of pieces) {
          if (part.from > until) {
            // A gap cannot be treated as a holiday. Retain the newest connected range.
            from = part.from;
            since = Date.now();
            byTime.clear();
          }
          until = Math.max(until, part.until);
          since = Math.min(since, part.since ?? since);
          for (const b of part.bars) byTime.set(b.time, b);
        }
        let bars = [...byTime.values()].sort((a, b) => a.time - b.time);
        if (bars.length > maxBars) {
          // Never mark a partially evicted day as fully downloaded.
          const lastRemoved = bars[bars.length - maxBars - 1].time;
          from = Math.floor(lastRemoved / day) * day;
          while (midnight(from) <= lastRemoved) from += day;
          bars = slice(bars, from, until);
        }
        const result = { from, until, since, bars };
        return usable(result) ? result : null;
      });
    },
  };
}

// Newest-first providers take an exclusive time cursor and a page size. Always
// fetch the live end. Reuse older rows only after a timestamp overlaps, even if
// the local clock is wrong or the instrument skipped one or more intervals.
export async function pagedHistory(
  { source, ticker, base, seconds, want, pageSize, onPage, shortPageEnds = true },
  fetchPage,
) {
  const version = historyVersion;
  const key = () => JSON.stringify(["pages:v1", source(), ticker, base]);
  const initialKey = key();
  // Do not open an archive for every quote or short live-price poll.
  const persist = want >= 200;
  const entry = persist ? await loadHistory(initialKey, valid) : null;
  let previous = valid(entry?.value) ? entry.value : null;
  const rows = new Map();
  let before,
    received = 0,
    fromCache = 0,
    venue;
  while (rows.size < want) {
    let count = Math.min(pageSize, want - rows.size);
    if (previous && !before) {
      // Leave room for the open bar, the last closed bar and a clock boundary.
      const elapsed = Number.isFinite(entry.at) ? Math.max(0, Date.now() - entry.at) : 0;
      count = Math.min(count, 3 + Math.ceil(elapsed / (1000 * seconds)));
    }
    const page = await fetchPage(count, before, !!previous);
    if (!page.length) break;
    const actual = key();
    if (venue && venue !== actual) throw new Error("Market changed during pagination");
    venue = actual;
    if (actual !== initialKey) previous = null;
    let oldest = Infinity;
    for (const bar of page) {
      if (!Number.isFinite(bar.time) || (before != null && bar.time >= before)) continue;
      oldest = Math.min(oldest, bar.time);
      rows.set(bar.time, bar);
    }
    if (!Number.isFinite(oldest)) throw new Error("Market data repeated a candle page");
    received += page.length;
    before = oldest;
    if (previous && before <= previous.bars.at(-1).time) {
      if (rows.has(previous.bars.at(-1).time)) {
        for (let i = previous.bars.length - 1; i >= 0 && rows.size < want; i--) {
          const bar = previous.bars[i];
          if (bar.time >= before) continue;
          rows.set(bar.time, bar);
          before = bar.time;
          fromCache++;
        }
      }
      previous = null;
    }
    onPage?.(received, base, fromCache);
    if (shortPageEnds && page.length < count) break;
  }
  const out = [...rows.values()].sort((a, b) => a.time - b.time);
  if (persist && version === historyVersion && out.length > 1) {
    const closed = out.slice(0, -1);
    const start = closed[0].time,
      last = closed.at(-1).time;
    const cached = entry?.value?.bars;
    if (fromCache && start >= cached[0].time && last === cached.at(-1).time) {
      const a = cached.at(-1),
        b = closed.at(-1);
      if (
        a.open === b.open &&
        a.high === b.high &&
        a.low === b.low &&
        a.close === b.close &&
        a.volume === b.volume
      )
        return out;
    }
    await saveHistory(venue, (current) => {
      let since = Date.now(),
        bars = closed;
      if (valid(current)) {
        if (current.bars[0].time <= last && current.bars.at(-1).time >= start) {
          since = current.since;
          bars = [
            ...current.bars.filter((bar) => bar.time < start),
            ...closed,
            ...current.bars.filter((bar) => bar.time > last),
          ].slice(-maxBars);
        } else if (current.bars[0].time > last) return null;
      }
      return valid({ since, bars }) ? { since, bars } : null;
    });
  }
  return out;
}
