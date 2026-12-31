// MOEX ISS data adapter, based on the request and pagination logic in amoex (Unlicense).
import { excludeMoexAuction, marketURL, moexPassport, passportAccess } from "./sources.js";
import { getJson, cached, mark } from "./providers.js";
import { dateHistory } from "./history.js";
import { historyVersion } from "./store.js";
import { bucketStart, nativeBase, parseTf, resample, isIntraday } from "../lib/series.js";

const BASE = "https://iss.moex.com/iss";
const DAY = 86400;
const INTERVALS = { "1m": 1, "10m": 10, "1h": 60, "1D": 24, "1W": 7, "1M": 31 };
const MOSCOW = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Moscow",
  timeZoneName: "longOffset",
});
const failure = (message, status = 502) => Object.assign(new Error(message), { status });
const number = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const upper = (v) => String(v ?? "").toUpperCase();
const pathPart = (v) => encodeURIComponent(v);

export const MOEX_UNIVERSES = {
  moex: { engine: "stock", market: "shares", board: "TQBR", type: "stock" },
  "moex-bonds": { engine: "stock", market: "bonds", type: "bond" },
  "moex-futures": { engine: "futures", market: "forts", board: "RFUD", type: "futures" },
  "moex-indices": { engine: "stock", market: "index", board: "SNDX", type: "index" },
  "moex-currency": { engine: "currency", market: "selt", board: "CETS", type: "forex" },
};

export function parseSymbol(ticker) {
  const m = /^([A-Z0-9][A-Z0-9._-]{0,39})(?:@([A-Z0-9_]{1,20}))?$/i.exec(ticker);
  if (!m) throw failure("Use a MOEX ticker, for example MOEX:SBER or MOEX:SBER@TQBR.", 400);
  return { secid: upper(m[1]), board: m[2] ? upper(m[2]) : null };
}

// ISS supports both extended JSON (amoex's format) and the standard columns/data format.
export function table(raw, name) {
  const block = Array.isArray(raw) ? raw[1]?.[name] : raw?.[name];
  const normalize = (row) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
  if (Array.isArray(block)) return block.map(normalize);
  if (Array.isArray(block?.columns) && Array.isArray(block.data)) {
    const columns = block.columns.map((k) => k.toLowerCase());
    return block.data.map((row) => Object.fromEntries(columns.map((k, i) => [k, row[i]])));
  }
  return null;
}

// Do not exhaust per-host connections on a large watchlist or a multi-chart layout.
const queue = [];
let active = 0;
async function request(path, params = {}, onRetry, onResponse) {
  if (active >= 3) await new Promise((resolve) => queue.push(resolve));
  else active++;
  const url = new URL(`${BASE}/${path}.json`);
  url.search = new URLSearchParams({ "iss.meta": "off", "iss.json": "extended", ...params });
  try {
    const raw = await getJson(url.href, {}, undefined, {
      retryNetwork: true,
      cooldownMs: 5000,
      onRetry,
      onResponse,
    });
    mark("moex", true);
    return raw;
  } catch (e) {
    mark("moex", false, e);
    throw e;
  } finally {
    if (queue.length) queue.shift()();
    else active--;
  }
}

function requiredTable(raw, name) {
  const rows = table(raw, name);
  if (!rows) throw failure(`MOEX ISS returned no ${name} table`);
  return rows;
}

// ISS returns history in pages. Some endpoints publish a cursor, others only the data.
// Advance by the actual row count when no cursor is available (page sizes vary).
async function pages(path, name, params, accept, { untilEmpty = true, onRetry, onResponse } = {}) {
  let start = 0;
  let previousFirst, expectedTotal = 0;
  for (;;) {
    const raw = await request(path, { ...params, start }, onRetry, onResponse);
    const rows = requiredTable(raw, name);
    if (!rows.length) {
      if (name === "candles" && start < expectedTotal)
        throw failure("MOEX ISS returned incomplete candle history");
      return;
    }
    const first = JSON.stringify(rows[0]);
    if (first === previousFirst) throw failure(`MOEX ISS repeated a ${name} page`);
    previousFirst = first;
    accept(rows, raw);
    const cursor = table(raw, `${name}.cursor`)?.[0] ?? table(raw, "history.cursor")?.[0];
    if (cursor) {
      const size = number(cursor.pagesize);
      const total = number(cursor.total);
      if (number(cursor.index) !== start || !(size > 0) || total == null)
        throw failure("MOEX ISS returned an invalid pagination cursor");
      if (name === "candles") {
        expectedTotal = total;
        if (rows.length < Math.min(size, total - start))
          throw failure("MOEX ISS returned an incomplete candle page");
      }
      if (start + size >= total) return;
      start += size;
    } else {
      if (!untilEmpty) return;
      start += rows.length;
    }
  }
}

const marketPath = ({ engine, market, board }) =>
  `engines/${pathPart(engine)}/markets/${pathPart(market)}${board ? `/boards/${pathPart(board)}` : ""}/securities`;
const instrumentPath = (instrument) => `${marketPath(instrument)}/${pathPart(instrument.secid)}`;

async function searchRows(q) {
  return cached(`moex:search:${q}`, 5 * 60e3, async () => {
    const raw = await request("securities", { q, "iss.only": "securities" });
    return requiredTable(raw, "securities").filter((r) => r.secid);
  });
}

export async function search(q) {
  const query = upper(q).trim();
  if (!query) return (await screener("moex")).sort((a, b) => b.turnover - a.turnover).slice(0, 30);
  const [term, board] = query.split("@");
  const rows = await searchRows(term);
  // ISS can list fixings and indices ahead of a company's own shares.
  const nameMatch = (r) => {
    const name = upper(r.shortname);
    if (name === term || upper(r.name) === term) return 2;
    return Number(name.startsWith(term) || upper(r.secid).startsWith(term));
  };
  return rows
    .filter((r) => !board || upper(r.secid) === term)
    .sort(
      (a, b) =>
        Number(upper(b.secid) === term) - Number(upper(a.secid) === term) ||
        Number(b.is_traded || 0) - Number(a.is_traded || 0) ||
        nameMatch(b) - nameMatch(a) ||
        Number(b.group === "stock_shares") - Number(a.group === "stock_shares") ||
        Number(b.type === "common_share") - Number(a.type === "common_share"),
    )
    .slice(0, 30)
    .map((r) => ({
      symbol: `MOEX:${upper(r.secid)}${board ? `@${board}` : ""}`,
      name: r.shortname || r.name || r.secid,
      exchange: "MOEX",
      type: r.type || r.group || "security",
      traded: Number(r.is_traded) === 1,
    }));
}

export async function hasSymbol(ticker) {
  const rows = await searchRows(ticker);
  return rows.some((r) => upper(r.secid) === ticker && Number(r.is_traded) === 1);
}

// Resolve the real engine, market and board from the ISS instrument directory. This also handles
// bonds, indices, currencies and dated futures, whose routes differ from the stock route.
export async function instrument(ticker, onRetry) {
  const { secid, board } = parseSymbol(ticker);
  return cached(
    `moex:instrument:${ticker}`,
    6 * 3600e3,
    async (report) => {
      const load = (id) =>
        request(`securities/${pathPart(id)}`, { "iss.only": "boards" }, () => report("retry"));
      let raw = await load(secid).catch((e) => {
        if (e.status === 404) return null;
        throw e;
      });
      let boards = raw ? requiredTable(raw, "boards") : [];
      if (!boards.length) {
        // Futures codes may have mixed case (SiZ6). Preserve the exchange's actual spelling.
        const match = (await searchRows(secid)).find((r) => upper(r.secid) === secid);
        if (match && match.secid !== secid) {
          raw = await load(match.secid);
          boards = requiredTable(raw, "boards");
        }
      }
      const routes = boards.filter(
        (r) => r.engine && r.market && r.boardid && (!board || upper(r.boardid) === board),
      );
      const available = routes.filter((r) => Number(r.has_candles) === 1);
      const candidates = available.length ? available : routes;
      const chosen =
        candidates.find((r) => Number(r.is_primary) === 1) ||
        candidates.find((r) => Number(r.is_traded) === 1) ||
        candidates[0];
      if (!chosen) throw failure(`MOEX ISS has no instrument ${ticker} on that board`, 404);
      return {
        secid: chosen.secid || secid,
        engine: chosen.engine,
        market: chosen.market,
        board: chosen.boardid,
        currency: chosen.currencyid || null,
      };
    },
    onRetry,
  );
}

const dateDay = (s) => Date.parse(`${String(s).slice(0, 10)}T00:00:00Z`) / 1000;
const dayText = (t) => new Date(t * 1000).toISOString().slice(0, 10);

function moscowOffset(time) {
  const zone = MOSCOW.formatToParts(new Date(time * 1000)).find((p) => p.type === "timeZoneName")?.value;
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(zone || "");
  return m ? (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) * 60 : 0;
}

// Intraday ISS times are Moscow wall time. Use historical Moscow offsets (including the old
// summer-time rules). Daily and longer bars use their trading date at UTC midnight, like other feeds.
export function candleTime(begin, tf) {
  if (!isIntraday(tf)) return dateDay(begin);
  const wall = Date.parse(`${String(begin).replace(" ", "T")}Z`) / 1000;
  if (!Number.isFinite(wall)) return NaN;
  return wall - moscowOffset(wall - moscowOffset(wall));
}

function candle(row, tf) {
  const time = candleTime(row.begin, tf);
  const open = number(row.open),
    high = number(row.high),
    low = number(row.low),
    close = number(row.close);
  if (!Number.isFinite(time) || [open, high, low, close].some((v) => v == null)) return null;
  return { time, open, high, low, close, volume: number(row.volume) ?? 0 };
}

function aggregate(bars, base, tf) {
  if (base === tf) return bars;
  if (!isIntraday(base)) return resample(bars, tf);
  // Bucket intraday bars on the exchange's clock, preserving Moscow trading dates at midnight.
  const local = bars.map((b) => ({ ...b, time: b.time + moscowOffset(b.time) }));
  const result = resample(local, tf);
  if (!isIntraday(tf)) return result;
  return result.map((b) => ({ ...b, time: b.time - moscowOffset(b.time - moscowOffset(b.time)) }));
}

async function candleRange(path, base, from, till, report, onResponse) {
  const bars = [];
  let complete = true;
  await pages(
    `${path}/candles`,
    "candles",
    {
      interval: INTERVALS[base],
      from: dayText(from),
      till: dayText(till),
      "iss.only": "candles,candles.cursor,history.cursor",
      "candles.columns": "begin,open,high,low,close,volume",
    },
    (rows) => {
      for (const row of rows) {
        const bar = candle(row, base);
        if (bar) bars.push(bar);
        else complete = false;
      }
      report({ count: bars.length });
    },
    { onRetry: () => report({ count: bars.length, retry: true }), onResponse },
  );
  return { bars, complete };
}

// Opening schedules in Moscow time (MOEX n77059, n97672, n101980, n103379).
export const openingSchedules = {
  "currency/selt/CETS": { start: dateDay("2026-02-16"), open: 10, change: dateDay("2026-09-14"), next: 9 },
  "futures/forts/RFUD": { start: dateDay("2025-01-27"), open: 9, change: dateDay("2026-07-14"), next: 7, weekend: 10 },
  "stock/shares/TQBR": { start: dateDay("2025-01-27"), open: 7, weekend: 10 },
};
const msk = 3 * 3600;
export function isOpeningAuction(bar, base, schedule) {
  const local = bar.time + msk;
  if (local < schedule.start || bar.open !== bar.close || bar.high !== bar.open || bar.low !== bar.open)
    return false;
  const weekday = (Math.floor(local / DAY) + 4) % 7;
  const hour = schedule.weekend && (weekday === 0 || weekday === 6) ? schedule.weekend
    : schedule.change && local >= schedule.change ? schedule.next : schedule.open;
  return local % DAY === hour * 3600 - parseTf(base).seconds;
}

// ISS can assign Saturday and Sunday trades to Monday. Use actual ISS trading
// dates instead of inventing weekend daily bars or shifting them across weeks.
function rebuildTradingDays(daily, hours, schedule) {
  const result = [];
  let i = 0;
  for (const day of daily) {
    const regular = [];
    const removed = [];
    while (i < hours.length && hours[i].time + msk < day.time + DAY) {
      const bar = hours[i++];
      if (isOpeningAuction(bar, "1h", schedule)) removed.push(bar);
      else regular.push(bar);
    }
    if (!removed.length) result.push(day);
    else if (regular.length) {
      // RFUD daily volume can exceed the sum of its hourly volumes. Preserve
      // exchange totals and the latest daily close, even during a live session.
      const open = removed[0].time < regular[0].time ? regular[0].open : day.open;
      const high = removed.some(b => b.high === day.high)
        ? Math.max(day.close, open, ...regular.map(b => b.high)) : day.high;
      const low = removed.some(b => b.low === day.low)
        ? Math.min(day.close, open, ...regular.map(b => b.low)) : day.low;
      const volume = Math.max(0, day.volume - removed.reduce((sum, b) => sum + b.volume, 0));
      result.push({ ...day, open, high, low, volume });
    }
  }
  return result;
}

export async function candles(ticker, tf, limit, onProgress) {
  let received = 0,
    fromCache = 0;
  const status = (stage, base, count = 0) =>
    onProgress?.({
      stage,
      provider: "MOEX ISS",
      base,
      received: received + count,
      fromCache,
    });
  const retry = () => status("retry");
  status("instrument");
  const route = await instrument(ticker, retry);
  const path = instrumentPath(route);
  status("bounds");
  const borders = await cached(
    `moex:borders:${path}`,
    30e3,
    async (report) => {
      const raw = await request(`${path}/candleborders`, { "iss.only": "borders" }, () =>
        report("retry"),
      );
      return requiredTable(raw, "borders");
    },
    retry,
  );
  const native = Object.keys(INTERVALS).filter((t) =>
    borders.some((r) => Number(r.interval) === INTERVALS[t]),
  );
  const filter = excludeMoexAuction && openingSchedules[[route.engine, route.market, route.board].join("/")];
  const rebuild = filter && !isIntraday(tf) && native.includes("1h");
  const daily = rebuild && native.includes("1D");
  const base = daily ? "1D" : rebuild ? "1h" : nativeBase(tf, native);
  if (!base)
    throw failure(
      `MOEX ISS has no ${tf} candles for ${ticker}. Available: ${native.join(", ") || "none"}.`,
      422,
    );
  const border = borders.find((r) => Number(r.interval) === INTERVALS[base]);
  const earliest = dateDay(border.begin),
    latest = dateDay(border.end);
  if (!Number.isFinite(earliest) || !Number.isFinite(latest) || earliest > latest)
    throw failure("MOEX ISS returned invalid candle date bounds");

  let moexAccess;
  const recordAccess = (response) => {
    const current = passportAccess(response);
    moexAccess = moexAccess && moexAccess !== current ? "unknown" : current;
  };
  const options = {
    route, path, tf, limit, status, filter, version: historyVersion, recordAccess,
    count(n, hit) {
      if (hit) fromCache += n;
      else received += n;
    },
  };
  let result;
  if (daily) {
    const days = await readRange({ ...options, keepDaily: true }, base, earliest, latest);
    const hourly = borders.find(r => Number(r.interval) === INTERVALS["1h"]);
    // Include all calendar days after the previous trading date (weekends and holidays).
    const first = resample(days, tf).at(-limit)?.time ?? earliest;
    const previous = days.findLast(day => day.time < first);
    const from = Math.max(filter.start, dateDay(hourly.begin), previous ? previous.time + DAY : first - 7 * DAY);
    const end = dateDay(hourly.end);
    const hours = days.length && from <= end ? await readRange({
      ...options, tf: "1h", filter: null, limit: 24 * ((end - from) / DAY + 1),
    }, "1h", from, end) : [];
    result = resample(rebuildTradingDays(days, hours, filter), tf);
  } else result = await readRange(options, base, earliest, latest);
  status("prepare", base);
  return { candles: result.slice(-limit), moexAccess };
}

async function readRange(options, base, earliest, latest) {
  const { route, path, tf, limit, status, filter, version, recordAccess, count } = options;
  // Start close to the latest available bar (also works for expired contracts). Widen the date
  // range when weekends, holidays or illiquid instruments leave fewer bars than requested.
  // Start with about 14 hourly bars per calendar day for actively traded shares.
  // A larger fixed multiplier downloads years of extra data on liquid instruments.
  const factor = isIntraday(tf) && route.market === "shares" ? 1.7 : 2;
  let span = Math.ceil(((limit * parseTf(tf).seconds) / DAY) * factor) + 2;
  let till = latest;
  const byTime = new Map();
  // Cache closed trading dates by native interval, independent of the requested
  // chart length and any resampling. A live price poll should never read a large file.
  const recent = Math.max(earliest, isIntraday(base) ? latest : bucketStart(latest, base));
  const split = limit > 10 && recent > earliest;
  const midnight = isIntraday(base) ? (day) => day - moscowOffset(day) : (day) => day;
  const history = split && !moexPassport && (await dateHistory(
    JSON.stringify(["moex:v1", marketURL(BASE + "/"), path, base]), midnight,
  ));
  const skipAuction = filter && isIntraday(base);
  const include = (bars) => {
    for (const bar of bars) {
      if (skipAuction && isOpeningAuction(bar, base, filter)) continue;
      if (!byTime.has(bar.time)) byTime.set(bar.time, bar);
    }
  };
  const collect = async (from, end, stage, closed = false) => {
    status(stage, base);
    let downloaded = false;
    const onPage = ({ count, retry }) => {
      downloaded = true;
      status(retry ? "retry" : stage, base, count);
    };
    const onResponse = moexPassport && end === latest ? recordAccess : undefined;
    const load = (report) => candleRange(path, base, from, end, report, onResponse);
    // Share outstanding page requests. Only private charts use a short-lived
    // in-memory range cache instead of persistent public history.
    const { bars, complete } = closed
      ? await cached(`moex:history:${path}:${base}:${from}:${end}`, moexPassport ? 15 * 60e3 : 0, load, onPage)
      : await load(onPage);
    count(bars.length, !downloaded);
    if (closed && history && complete) history.add(from, end + DAY, bars);
    include(bars);
  };
  let result = [];
  while (till >= earliest) {
    const from = Math.max(earliest, till - (span - 1) * DAY);
    const stage = till === latest ? "history" : "older";
    if (split && from < recent) {
      const until = Math.min(till + DAY, recent);
      const parts = history ? history.parts(from, until) : [{ from, until }];
      for (const part of parts) {
        if (part.bars) {
          include(part.bars);
          count(part.bars.length, true);
          status(stage, base);
        } else await collect(part.from, part.until - DAY, stage, true);
      }
      if (till === latest) await collect(recent, latest, "session");
    } else {
      await collect(from, till, stage);
    }
    const sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
    result = aggregate(sorted, base, tf);
    if (result.length >= limit || from === earliest) {
      if (options.keepDaily) result = sorted;
      break;
    }
    till = from - DAY;
    // Estimate missing days from observed density, but keep doubling for very sparse series.
    const days = (latest - from) / DAY + 1;
    const missing = limit - result.length;
    span = result.length
      ? Math.min(span * 2, Math.ceil((1.1 * days * missing) / result.length) + 2)
      : span * 2;
  }
  if (history && version === historyVersion) await history.commit();
  return result;
}

// One board request includes both the instrument directory and today's market data (amoex's
// get_board_securities). Join by SECID AND BOARDID so different trading modes cannot mix prices.
async function snapshot(route) {
  const path = marketPath(route);
  return cached(`moex:snapshot:${path}`, 10e3, async () => {
    const key = (r) => `${upper(r.secid)}@${upper(r.boardid || route.board)}`;
    const securities = new Map();
    const byKey = new Map();
    await pages(
      path,
      "securities",
      { "iss.only": "securities,marketdata,securities.cursor" },
      (rows, raw) => {
        for (const s of rows) securities.set(key(s), s);
        for (const m of requiredTable(raw, "marketdata")) byKey.set(key(m), m);
      },
      { untilEmpty: false },
    );
    return [...securities.values()].map((s) => {
      const m = byKey.get(key(s)) || {};
      const price = [
        m.last,
        m.currentvalue,
        m.closeprice,
        m.settleprice,
        s.prevprice,
        s.prevsettleprice,
        s.prevlegalcloseprice,
        m.lastvalue,
      ]
        .map(number)
        .find((v) => v != null && v > 0);
      const previous = [s.prevprice, s.prevsettleprice, s.prevlegalcloseprice, m.lastvalue, m.prevvalue]
        .map(number)
        .find((v) => v != null && v > 0);
      const changePct =
        number(m.lasttoprevprice) ??
        number(m.lastchangepprc) ??
        number(m.lastchangeprc) ??
        (price && previous ? (price / previous - 1) * 100 : null);
      return {
        secid: s.secid,
        board: s.boardid || route.board,
        name: s.shortname || s.secname || s.secid,
        price: price ?? null,
        changePct,
        volume: number(m.voltoday) ?? number(m.marketvolume) ?? 0,
        turnover: number(m.valtoday) ?? number(m.marketvalue) ?? 0,
        marketCap: number(m.issuecapitalization) ?? number(m.marketcap) ?? number(m.capitalization),
        high: number(m.high),
        low: number(m.low),
        bid: number(m.bid),
        ask: number(m.offer),
        lotSize: number(s.lotsize) ?? number(s.lotvolume),
        minStep: number(s.minstep),
        currency: s.currencyid || s.faceunit || null,
      };
    });
  });
}

export async function quote(ticker) {
  const route = await instrument(ticker);
  const row = (await snapshot(route)).find(
    (r) => upper(r.secid) === upper(route.secid) && upper(r.board) === upper(route.board),
  );
  return row || null;
}

const marketSymbol = (route, secid, board) =>
  `MOEX:${upper(secid)}${route.board ? "" : `@${upper(board)}`}`;

// A directory includes instruments without a price. Avoid downloading the full
// quote snapshot for every board, especially for the bond market.
export async function marketSymbols(universe) {
  if (!Object.hasOwn(MOEX_UNIVERSES, universe)) throw failure(`Unknown MOEX market ${universe}`, 400);
  const route = MOEX_UNIVERSES[universe];
  const result = [];
  await pages(
    marketPath(route),
    "securities",
    {
      "iss.only": "securities,securities.cursor",
      "securities.columns": "SECID,BOARDID,SHORTNAME,SECNAME",
    },
    (rows) => {
      for (const r of rows) {
        if (!r.secid || !(r.boardid || route.board)) continue;
        result.push({
          symbol: marketSymbol(route, r.secid, r.boardid),
          name: r.shortname || r.secname || r.secid,
        });
      }
    },
    { untilEmpty: false },
  );
  return result;
}

export async function screener(universe = "moex") {
  const route = MOEX_UNIVERSES[universe];
  if (!Object.hasOwn(MOEX_UNIVERSES, universe)) throw failure(`Unknown MOEX market ${universe}`, 400);
  return (await snapshot(route))
    .filter((r) => r.secid && r.price != null && r.board)
    .map((r) => ({
      ...r,
      ticker: upper(r.secid),
      // On an all-boards market (bonds), retain the exact board used for the quote.
      symbol: marketSymbol(route, r.secid, r.board),
      exchange: "MOEX",
      type: route.type,
      sector: r.board,
    }));
}

export async function probe() {
  const raw = await request("index", { "iss.only": "engines" });
  return requiredTable(raw, "engines");
}
