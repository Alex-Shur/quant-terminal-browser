import {
  shortIssuerName,
  portfolioStats,
  filterBonds,
  checkLiquidity,
  couponMonths,
  moscowToday,
  paymentSchedules,
} from "../bond-analysis.js";
import { calendarReport, calendarSource, incomeCandidates, incomePlan, incomeRange } from "./bond-income.js";
import { readBonds, updateBonds } from "../../browser/bond-store.js";
export { readBonds };
import { array, check, integer, number, object, randomId, str } from "./registry.js";

const code = {
  ...str(32),
  pattern: "^[A-Za-z0-9_-]+$",
  description: "MOEX bond SECID or ISIN",
};
const inn = { ...str(12), pattern: "^(?:[0-9]{10}|[0-9]{12})$" };
const limit = integer(1, 100);
const identifier = { secid: code };
const price = {
  ...number,
  minimum: 0.000001,
  description: "Clean price as percent of face value",
};
const fields =
  "SECID,BOARDID,ISIN,SHORTNAME,SECNAME,LOTSIZE,FACEVALUE,FACEUNIT,CURRENCYID,ACCRUEDINT,COUPONVALUE,COUPONPERCENT,NEXTCOUPON,MATDATE,OFFERDATE,PREVLEGALCLOSEPRICE,PREVPRICE,SETTLEDATE,BONDTYPE";
const quotes = "SECID,BOARDID,LAST,YIELD,DURATION,NUMTRADES,SYSTIME";
const unit = (value) => (value === "SUR" ? "RUB" : value);
const positive = (value) => Number.isFinite(value) && value > 0;
const rowKey = (row) => row.SECID + "/" + row.BOARDID;
function rows(block) {
  check(Array.isArray(block?.data) && Array.isArray(block.columns), "Missing ISS data");
  return block.data.map((row) =>
    Object.fromEntries(block.columns.map((name, i) => [name.toUpperCase(), row[i]])),
  );
}
export async function iss(path, params, signal, progress) {
  const { marketFetch } = await import("../../browser/sources.js");
  const url =
    "https://iss.moex.com/iss/" +
    path +
    ".json?" +
    new URLSearchParams({ "iss.meta": "off", ...params }).toString().replaceAll("%2C", ",");
  const response = await marketFetch(url, { signal });
  if (!response.ok)
    throw Object.assign(Error("MOEX ISS HTTP " + response.status), { status: response.status });
  if (!progress || !response.body?.getReader) return response.json();
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let json = "",
    bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      json += decoder.decode(value, { stream: true });
      progress("quotes", bytes);
    }
    return JSON.parse(json + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
// Traded fund units are quoted in money, never in percent of par.
export async function fundMarket(signal) {
  const data = await iss(
    "engines/stock/markets/shares/boards/TQBR/securities",
    {
      "iss.only": "securities,marketdata",
      "securities.columns":
        "SECID,BOARDID,SHORTNAME,SECNAME,ISIN,CURRENCYID,PREVPRICE,LOTSIZE,INSTRID,SECTYPE",
      "marketdata.columns": "SECID,BOARDID,LAST,NUMTRADES,SYSTIME",
    },
    signal,
  );
  const quotes = new Map(rows(data.marketdata).map((r) => [rowKey(r), r]));
  return rows(data.securities)
    .filter((s) => s.INSTRID === "IFTF" && s.BOARDID === "TQBR" && unit(s.CURRENCYID) === "RUB")
    .map((s) => {
      const m = quotes.get(rowKey(s)) || {};
      const source = positive(m.LAST) ? "LAST" : positive(s.PREVPRICE) ? "PREVPRICE" : null;
      return {
        asset: "fund",
        secid: s.SECID,
        board: s.BOARDID,
        isin: s.ISIN,
        name: s.SHORTNAME,
        fullName: s.SECNAME,
        currency: "RUB",
        unitPrice: source === "LAST" ? m.LAST : source ? s.PREVPRICE : null,
        priceSource: source,
        tradesToday: m.NUMTRADES,
        asOf: m.SYSTIME,
        lotSize: s.LOTSIZE,
      };
    });
}
async function holdingsMarket(state, signal, unavailable) {
  async function fetchQuotes(asset, load) {
    try {
      return await load(signal);
    } catch (error) {
      if (!unavailable || signal?.aborted || error.name === "AbortError") throw error;
      unavailable.push(asset);
      return [];
    }
  }
  const sources = [];
  if (state.positions.some((p) => p.asset !== "fund")) sources.push(fetchQuotes("bonds", bondMarket));
  if (state.positions.some((p) => p.asset === "fund" && p.board === "TQBR"))
    sources.push(fetchQuotes("funds", fundMarket));
  return (await Promise.all(sources)).flat();
}

export async function bondMarket(signal, progress) {
  const result = await iss(
    "engines/stock/markets/bonds/securities",
    {
      "iss.only": "securities,marketdata",
      "securities.columns": fields,
      "marketdata.columns": quotes,
    },
    signal,
    progress,
  );
  const market = new Map(rows(result.marketdata).map((row) => [rowKey(row), row]));
  return rows(result.securities).map((s) => {
    const m = market.get(rowKey(s)) || {};
    const source = ["LAST", "PREVLEGALCLOSEPRICE", "PREVPRICE"].find((k) =>
      positive(k === "LAST" ? m[k] : s[k]),
    );
    const pricePct = source === "LAST" ? m.LAST : (s[source] ?? null);
    const currency = unit(s.FACEUNIT);
    const dirty =
      pricePct &&
      positive(s.FACEVALUE) &&
      currency &&
      currency === unit(s.CURRENCYID) &&
      Number.isFinite(s.ACCRUEDINT)
        ? (s.FACEVALUE * pricePct) / 100 + s.ACCRUEDINT
        : null;
    return {
      secid: s.SECID,
      isin: s.ISIN,
      board: s.BOARDID,
      name: s.SHORTNAME,
      fullName: s.SECNAME,
      type: s.BONDTYPE,
      currency,
      settlementCurrency: unit(s.CURRENCYID),
      lotSize: s.LOTSIZE,
      face: s.FACEVALUE,
      pricePct,
      priceSource: source ?? null,
      accrued: s.ACCRUEDINT,
      dirty,
      yieldPct: m.YIELD ?? null,
      durationDays: m.DURATION ?? null,
      tradesToday: m.NUMTRADES ?? null,
      asOf: m.SYSTIME,
      settlement: s.SETTLEDATE,
      maturity: s.MATDATE,
      offer: s.OFFERDATE,
      coupon: s.COUPONVALUE,
      couponPct: s.COUPONPERCENT,
      nextCoupon: s.NEXTCOUPON,
    };
  });
}
function issuerData(s) {
  return { issuer: s.EMITENT_TITLE, inn: s.EMITENT_INN, issuerId: s.EMITENT_ID };
}
export async function* issuerPages(signal) {
  for (let start = 0; start < 50000; start += 100) {
    const params = { engine: "stock", market: "bonds", is_trading: 1, start, limit: 100 };
    let page;
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      try {
        const data = await iss(
          "securities",
          attempt === 1
            ? params
            : {
                ...params,
                "securities.columns": "secid,emitent_title,emitent_inn,emitent_id",
              },
          signal,
        );
        page = rows(data.securities);
        check(
          page.every((row) => row.SECID && "EMITENT_INN" in row),
          "Incomplete issuer page",
        );
        break;
      } catch (error) {
        signal?.throwIfAborted();
        if (attempt >= 2 || (error.status && ![408, 502, 503, 504].includes(error.status))) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
    yield page.map((s) => [s.SECID, issuerData(s)]);
    if (page.length < 100) return;
  }
  throw Error("ISS pagination limit");
}
export async function bondIssuer(secid, signal) {
  const id = secid.toUpperCase();
  const data = await iss("securities", { market: "bonds", q: id }, signal);
  const issuer = rows(data.securities).find((s) => s.SECID === id || s.ISIN === id);
  check(issuer, "Unknown MOEX bond");
  return { secid: issuer.SECID, primaryBoard: issuer.PRIMARY_BOARDID, ...issuerData(issuer) };
}
async function info({ secid }, signal) {
  const issuer = await bondIssuer(secid, signal);
  const matches = (await bondMarket(signal)).filter((b) => b.secid === issuer.secid);
  const bond = matches.find((b) => b.board === issuer.primaryBoard) ?? matches[0];
  check(bond, "No bond market data");
  return {
    ...bond,
    ...issuer,
  };
}
export async function cashflow(bond, signal, from) {
  const rows = await publishedCashflow(bond.secid, signal);
  return rows.filter(p => from ? p.date >= from : p.date > bond.settlement);
}

async function publishedCashflow(secid, signal) {
  const payments = [];
  let start = 0;
  while (true) {
    const result = await iss(
      "statistics/engines/stock/markets/bonds/bondization/" + secid,
      {
        start,
        "iss.only": "coupons,coupons.cursor,amortizations,amortizations.cursor",
      },
      signal,
    );
    let more = false,
      size;
    for (const type of ["coupons", "amortizations"]) {
      const cursor = rows(result[type + ".cursor"])[0];
      const page = rows(result[type]);
      size ??= cursor?.PAGESIZE;
      check(
        Number.isInteger(size) &&
          size > 0 &&
          cursor?.PAGESIZE === size &&
          cursor.INDEX === start &&
          Number.isInteger(cursor.TOTAL) &&
          page.length === Math.max(0, Math.min(size, cursor.TOTAL - start)),
        "Incomplete ISS cash flow",
      );
      for (const row of page) {
        const date = type === "coupons" ? row.COUPONDATE : row.AMORTDATE;
        check(/^\d{4}-\d{2}-\d{2}$/.test(date) && (!row.SECID || row.SECID === secid), "Invalid ISS payment");
        payments.push({ date, type, amount: row.VALUE ?? null, currency: unit(row.FACEUNIT) });
      }
      more ||= start + page.length < cursor.TOTAL;
    }
    if (!more) break;
    start += size;
    check(start < 5000, "Too many cash flow pages");
  }
  return payments.sort((a, b) => a.date.localeCompare(b.date));
}

export function maturityYield(bond, payments, pricePct) {
  check(
    positive(pricePct) &&
      positive(bond.face) &&
      Number.isFinite(bond.accrued) &&
      bond.currency &&
      bond.currency === bond.settlementCurrency,
    "Missing price, accrued interest or currency conversion",
  );
  const cost = (pricePct * bond.face) / 100 + bond.accrued;
  const years = payments.map((p) => (Date.parse(p.date) - Date.parse(bond.settlement)) / 31536000000);
  check(
    years.every(positive) &&
      payments.every((p) => p.currency === bond.currency && Number.isFinite(p.amount) && p.amount >= 0),
    "Unknown payment or currency",
  );
  const principal = payments.filter((p) => p.type === "amortizations");
  check(
    principal.at(-1)?.date === bond.maturity &&
      Math.abs(principal.reduce((s, p) => s + p.amount, 0) - bond.face) < 0.01,
    "Incomplete principal schedule",
  );
  const npv = (rate) => payments.reduce((s, p, i) => s + p.amount / (1 + rate) ** years[i], -cost);
  let lo = -0.999999,
    hi = 1;
  while (hi < 1e6 && npv(hi) > 0) hi *= 2;
  check(npv(lo) >= 0 && npv(hi) <= 0, "Cannot bracket yield");
  for (let i = 0; i < 90; i++) {
    const mid = (lo + hi) / 2;
    if (npv(mid) > 0) lo = mid;
    else hi = mid;
  }
  return {
    secid: bond.secid,
    settlement: bond.settlement,
    maturity: bond.maturity,
    pricePct,
    cost,
    currency: bond.currency,
    effectiveAnnualPct: 100 * hi,
    assumptions: "ACT/365, hold to maturity, no fees or taxes, no early redemption",
  };
}

export function issuerKey(item) {
  return item.inn || (item.issuerId ? "MOEX:" + item.issuerId : "");
}
// Exchange identities and user edits have separate lifetimes. Sync never replaces an assessment.
export function syncDirectory(entries, full = true) {
  return updateBonds((state) => {
    state.directory = { ...state.directory, ...Object.fromEntries(entries) };
    if (full) state.synced = Date.now();
    for (const p of [...state.positions, ...state.favorites]) {
      const data = state.directory[p.secid];
      if (data?.inn && !p.inn) Object.assign(p, data);
    }
  }, true);
}
export function issuerList(state) {
  const issuers = new Map();
  for (const p of [...state.positions, ...state.favorites, ...Object.values(state.directory || {})]) {
    const id = issuerKey(p);
    if (id) issuers.set(id, { inn: p.inn, issuerId: p.issuerId, name: p.issuer });
  }
  for (const row of state.issuers) {
    const id = issuerKey(row);
    const source = issuers.get(id);
    issuers.set(id, source ? { ...source, ...row, name: row.name || source.name } : row);
  }
  return [...issuers.values()];
}
function record(state, group, id) {
  return state[group].find((item) => (group === "issuers" ? issuerKey(item) : item.secid) === id);
}
export function change(group, operation, args, bond, originalAccount = args.account) {
  return updateBonds((state) => {
    const id = bond?.secid ?? args.secid?.toUpperCase() ?? issuerKey(args);
    let previous;
    if (group === "positions") {
      const account = (args.account ?? "").trim();
      check(account.length <= 100, "Invalid account");
      const lookup = (name) => state.positions.find((p) => p.secid === id && (p.account ?? "") === name);
      previous = lookup((originalAccount ?? "").trim());
      const target = lookup(account);
      if (operation !== "remove" && target && (operation === "add" || target !== previous)) {
        throw Object.assign(new Error("Position already exists in this account"), {
          code: "duplicatePosition",
        });
      }
      args = { ...args, account };
    } else previous = record(state, group, id);
    check(operation !== "add" || !previous, "Already present");
    check(!["remove", "update"].includes(operation) || previous, "Record not found");
    if (operation === "remove") state[group].splice(state[group].indexOf(previous), 1);
    else {
      const item = { ...previous, ...args };
      if (group !== "issuers") item.secid = id;
      if (bond)
        Object.assign(item, {
          name: bond.name,
          board: bond.board,
          inn: bond.inn,
          issuer: bond.issuer,
          issuerId: bond.issuerId,
        });
      if (previous) Object.assign(previous, item);
      else state[group].push(item);
    }

    return { operation, group, id, saved: true };
  });
}
// A proposal is a separate document. Never fall back to the real holdings
// when a stale editor targets a proposal that was changed or removed.
export function saveProposal({ id, revision, name, note = "", positions }, remove = false) {
  return updateBonds(({ proposals }) => {
    const index = proposals.findIndex((p) => p.id === id);
    if (id || remove)
      check(index >= 0 && proposals[index].revision === revision, "Proposal changed. Reload before editing.");
    if (remove) {
      proposals.splice(index, 1);
      return;
    }
    name = name.trim();
    check(name && name.length <= 120 && note.length <= 2000, "Invalid proposal name or note");
    check(
      !proposals.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase()),
      "Proposal name already in use",
    );
    check(
      positions.length <= 100 && new Set(positions.map((p) => p.secid)).size === positions.length,
      "Use up to 100 distinct issues",
    );
    check(
      positions.every(
        (p) => p.secid && p.board && Number.isSafeInteger(p.quantity) && p.quantity > 0 && p.quantity <= 1e9,
      ),
      "Invalid proposed position",
    );
    const next = { id: id || randomId(), revision: randomId(), name, note, positions, updated: Date.now() };
    if (id) proposals[index] = next;
    else proposals.push(next);
    return next;
  });
}
export function proposalState(state, proposal) {
  return { ...state, positions: proposal.positions.map((p) => ({ ...p, ...state.directory?.[p.secid] })) };
}
export function portfolio(state, market, account) {
  const totals = new Map();
  const byIssue = new Map(market.map((b) => [b.secid + "/" + b.board, b]));
  const holdings =
    account === undefined ? state.positions : state.positions.filter((p) => (p.account ?? "") === account);
  const positions = holdings.map((p) => {
    const bond = byIssue.get(p.secid + "/" + p.board);
    const fund = p.asset === "fund";
    const price = fund ? bond?.unitPrice : bond?.dirty;
    const value = positive(price) ? p.quantity * price : null;
    const currency = bond?.currency;
    if (value !== null) totals.set(currency, (totals.get(currency) ?? 0) + value);
    return {
      ...p,
      ...(fund ? { unitPrice: price ?? null } : {}),
      currency,
      value,
      yieldPct: bond?.yieldPct ?? null,
      durationDays: bond?.durationDays ?? null,
      accrued: !fund && currency && currency === bond.settlementCurrency ? bond.accrued : null,
      asOf: bond?.asOf,
      priceSource: bond?.priceSource,
      manualIssuer: record(state, "issuers", issuerKey(p)),
    };
  });
  const byIssuer = new Map();
  for (const p of positions) {
    if (p.value === null) continue;
    const issuer = p.inn || (p.issuerId ? "MOEX:" + p.issuerId : p.secid);
    const id = issuer + "/" + p.currency;
    const row = byIssuer.get(id) ?? {
      issuer,
      ...(p.asset === "fund" ? { asset: "fund", secid: p.secid, board: p.board } : {}),
      name: p.asset === "fund" ? p.name : p.manualIssuer?.name || p.issuer,
      currency: p.currency,
      value: 0,
    };
    row.value += p.value;
    row.percentOfPricedCurrency = (row.value / totals.get(p.currency)) * 100;
    byIssuer.set(id, row);
  }
  return {
    positions,
    ...portfolioStats(positions),
    allocation: [...byIssuer.values()],
    totals: Object.fromEntries(totals),
    unpriced: positions.filter((p) => p.value === null).map((p) => p.secid),
  };
}

export function bondLinks(state) {
  const links = new Map([...state.favorites, ...state.positions].map((p) => [p.secid, p]));
  for (const [id, p] of Object.entries(state.directory || {})) links.set(id, p);
  const issuers = new Map(issuerList(state).map((p) => [issuerKey(p), p]));
  function enrich(b) {
    const ref = links.get(b.secid) || b;
    const em = issuers.get(issuerKey(ref));
    return {
      ...b,
      inn: ref.inn,
      issuerId: ref.issuerId,
      issuer: em?.name || ref.issuer,
      rating: em?.rating,
      risk: em?.risk,
    };
  }
  return { links, issuers, enrich };
}
export function issuerWeights(state, market) {
  const weights = new Map();
  for (const row of portfolio(state, market).allocation) {
    if (!weights.has(row.issuer)) weights.set(row.issuer, []);
    weights.get(row.issuer).push({ currency: row.currency, percent: row.percentOfPricedCurrency });
  }
  return weights;
}
async function issuerRows(state, signal) {
  const weights = issuerWeights(state, await holdingsMarket(state, signal));
  return issuerList(state).map((p) => ({ ...p, weights: weights.get(issuerKey(p)) || [] }));
}
const localScreen = (a) =>
  Boolean(
    a.query ||
    a.rating ||
    a.risk ||
    a.issuer ||
    a.includeIssuer ||
    ["issuer", "inn", "risk", "rating"].includes(a.sortBy),
  );
const date = { ...str(10), pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" };
const accountSchema = {
  ...str(100),
  minLength: 0,
  description: "Exact account name. Omit for all accounts or use an empty string for unassigned holdings.",
};
const money = (v) => Math.round(v * 100) / 100;

function accountSummary(state, market) {
  const accounts = new Map(
    state.accounts.map((account) => [account, { account, positionCount: 0, totals: {}, unpriced: [] }]),
  );
  const result = portfolio(state, market);
  for (const p of result.positions) {
    const account = p.account ?? "";
    if (!accounts.has(account))
      accounts.set(account, { account, positionCount: 0, totals: {}, unpriced: [] });
    const row = accounts.get(account);
    row.positionCount++;
    if (p.value === null) row.unpriced.push(p.secid);
    else row.totals[p.currency] = (row.totals[p.currency] ?? 0) + p.value;
  }
  for (const row of [...accounts.values(), result]) {
    for (const key of Object.keys(row.totals)) row.totals[key] = money(row.totals[key]);
  }
  return { accounts: [...accounts.values()], positionCount: result.positions.length, totals: result.totals };
}

// Quantities and average prices describe open positions, not a transaction ledger.
// Compare clean bond prices on the same remaining nominal, even after amortization.
export function portfolioPerformance(state, market, { account, secid, offset = 0, limit = 50 } = {}) {
  const quotes = new Map(market.map((b) => [b.secid + "/" + b.board, b]));
  const ticker = secid
    ?.trim()
    .toUpperCase()
    .replace(/^MOEX:/, "");
  const totals = new Map(),
    accounts = new Map(),
    positions = [];
  function add(map, currency, cost, value) {
    const row = map.get(currency) ?? { currency, cost: 0, value: 0, positionCount: 0 };
    row.cost += cost;
    row.value += value;
    row.positionCount++;
    map.set(currency, row);
  }
  const metrics = (cost, value) => ({
    cost: money(cost),
    value: money(value),
    pnl: money(value - cost),
    pnlPct: Math.round(((value - cost) / cost) * 1000000) / 10000,
  });
  const summarize = (map) =>
    [...map.values()].map(({ currency, positionCount, cost, value }) => ({
      currency,
      positionCount,
      ...metrics(cost, value),
    }));
  let excluded = 0;
  for (const p of state.positions) {
    const name = p.account ?? "";
    if ((account !== undefined && account !== name) || (ticker && p.secid !== ticker)) continue;
    const group = accounts.get(name) ?? { account: name, totals: new Map(), excluded: 0 };
    accounts.set(name, group);
    const quote = quotes.get(p.secid + "/" + p.board);
    const fund = p.asset === "fund";
    const average = fund ? p.averageUnitPrice : p.averagePricePct;
    const current = fund ? quote?.unitPrice : quote?.pricePct;
    const currency = quote?.currency;
    const row = {
      account: name,
      secid: p.secid,
      board: p.board,
      quantity: p.quantity,
      asset: fund ? "fund" : "bond",
      currency: currency ?? null,
      ...(fund
        ? { averageUnitPrice: average, unitPrice: current ?? null }
        : { averagePricePct: average, pricePct: current ?? null, face: quote?.face ?? null }),
      asOf: quote?.asOf ?? null,
      priceSource: quote?.priceSource ?? null,
    };
    positions.push(row);
    if (!positive(current) || !positive(average) || !currency || (!fund && !positive(quote?.face))) {
      row.reason = !positive(current)
        ? "Missing quote"
        : !positive(average)
          ? "Missing cost"
          : "Missing currency or face value";
      row.pnl = row.pnlPct = null;
      group.excluded++;
      excluded++;
      continue;
    }
    const scale = p.quantity * (fund ? 1 : quote.face / 100);
    const cost = average * scale,
      value = current * scale;
    Object.assign(row, metrics(cost, value));
    add(group.totals, currency, cost, value);
    add(totals, currency, cost, value);
  }
  return {
    basis:
      "Unrealized price change on open units only. Bonds use current face for both clean prices. Excludes accrued interest, distributions, principal repayments, fees, taxes and FX.",
    totals: summarize(totals),
    accounts: [...accounts.values()].map((g) => ({ ...g, totals: summarize(g.totals) })),
    total: positions.length,
    excluded,
    offset,
    positions: positions.slice(offset, offset + limit),
  };
}

const paymentRange = {
  from: { ...date, description: "First payment date inclusive, YYYY-MM-DD. Default today in Moscow." },
  to: { ...date, description: "Last payment date inclusive, YYYY-MM-DD. Default through maturity." },
};
function paymentWindow(args) {
  const from = args.from ?? moscowToday(), to = args.to;
  for (const value of [from, to]) {
    if (value == null) continue;
    check(Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
      "Invalid payment date. Use YYYY-MM-DD.");
  }
  check(!to || from <= to, "Invalid payment date range");
  return { from, to };
}

// Reuse the calendar's bounded parallelism, retries and ISS cache keys. A failed
// request or an unpublished schedule must not be reported as zero income.
async function publishedPayments(issues, range, signal) {
  const schedules = new Map();
  const errors = await paymentSchedules(issues, schedules,
    (secid, _, abort) => publishedCashflow(secid, abort), signal ?? new AbortController().signal);
  const noSchedule = [];
  for (const [secid, rows] of schedules) {
    if (!rows.length) noSchedule.push(secid);
    schedules.set(secid, rows.filter(p => p.date >= range.from && (!range.to || p.date <= range.to)));
  }
  return { schedules, errors, noSchedule };
}

async function searchByCoupon(args, signal) {
  check(args.months || args.from || args.to, "Provide months (1–12), from or to for coupon dates");
  const range = paymentWindow(args);
  const { query, type, currency, offset = 0, limit = 30 } = args;
  const months = new Set(args.months);
  const market = filterBonds(await bondMarket(signal), { query, type, currency });
  const distinct = new Map();
  for (const bond of market) if (!distinct.has(bond.secid)) distinct.set(bond.secid, bond);
  const candidates = [...distinct.values()].sort((a, b) => a.secid.localeCompare(b.secid));
  const page = candidates.slice(offset, offset + limit);
  const { schedules, errors, noSchedule } = await publishedPayments(page, range, signal);
  const bonds = [];
  for (const { secid, name, maturity, currency, yieldPct } of page) {
    const coupons = schedules.get(secid)?.filter(p => p.type === "coupons");
    if (!coupons?.length) continue;
    const month = p => Number(p.date.slice(5, 7));
    const matching = coupons.filter(p => !months.size || months.has(month(p)));
    if (!matching.length) continue;
    if (args.matchAll && months.size && new Set(matching.map(month)).size !== months.size) continue;
    bonds.push({ secid, name, maturity, currency, yieldPct,
      couponMonths: [...new Set(coupons.map(month))].sort((a, b) => a - b),
      firstMatch: matching[0].date, matchingCount: matching.length });
  }
  const end = offset + page.length;
  return { ...range, candidates: candidates.length, scanned: page.length,
    nextOffset: end < candidates.length ? end : null, errors, noSchedule, bonds };
}

async function batchCashflow(args, signal) {
  const range = paymentWindow(args);
  const secids = [...new Set(args.secids.map(id => id.toUpperCase()))];
  const { schedules, errors, noSchedule } = await publishedPayments(secids.map(secid => ({ secid })), range, signal);
  const payments = [];
  for (const secid of secids) {
    for (const p of schedules.get(secid) ?? []) {
      if (!args.type || p.type === args.type)
        payments.push({ secid, ...p });
    }
  }
  payments.sort((a, b) => a.date.localeCompare(b.date) || a.secid.localeCompare(b.secid));
  const { offset = 0, limit = 200 } = args;
  return { ...range, secids, errors, noSchedule, total: payments.length,
    nextOffset: offset + limit < payments.length ? offset + limit : null,
    payments: payments.slice(offset, offset + limit) };
}

export function bondTools(add) {
  function tool(name, description, schema, required, run, options = {}) {
    add(name, description, schema, required, (args, _, signal) => run(args, signal), {
      bonds: true,
      ...options,
    });
  }
  tool(
    "search_bonds",
    "Screen MOEX bonds. Prices, yields and coupons in %, duration minDays/maxDays in days. from/to = maturity dates. minTrades applies today or EACH of tradeDays completed market sessions. Local issuer data, ratings and risk require approval. includeCouponMonths loads future months (1–12) for the returned page.",
    {
      query: str(),
      issuer: { ...str(), description: "Issuer name or INN" },
      includeIssuer: { type: "boolean" },
      rating: str(),
      risk: str(),
      currency: str(5),
      type: str(),
      from: date,
      to: date,
      minYield: number,
      maxYield: number,
      minPrice: number,
      maxPrice: number,
      minCoupon: number,
      maxCoupon: number,
      minDays: integer(0, 100000),
      maxDays: integer(0, 100000),
      minTrades: integer(0, 1e9),
      tradeDays: integer(0, 60),
      includeCouponMonths: { type: "boolean" },
      sortBy: {
        type: "string",
        enum: [
          "name",
          "secid",
          "isin",
          "type",
          "currency",
          "yieldPct",
          "pricePct",
          "couponPct",
          "durationDays",
          "tradesToday",
          "minDailyTrades",
          "maturity",
          "nextCoupon",
          "coupon",
          "accrued",
          "face",
          "offer",
          "asOf",
          "issuer",
          "inn",
          "rating",
          "risk",
        ],
      },
      ascending: { type: "boolean" },
      offset: integer(0, 100000),
      limit,
    },
    [],
    async (a, signal) => {
      let market = await bondMarket(signal),
        directoryLoaded;
      if (localScreen(a)) {
        const state = await readBonds();
        directoryLoaded = !!state.synced;
        market = market.map(bondLinks(state).enrich);
      }
      let results = filterBonds(market, a),
        dates;
      if (a.tradeDays) ({ results, dates } = await checkLiquidity(results, a, iss, signal));
      const key = a.sortBy || "yieldPct",
        direction = a.ascending ? 1 : -1;
      results.sort((a, b) =>
        a[key] == null
          ? b[key] == null
            ? 0
            : 1
          : b[key] == null
            ? -1
            : direction *
              (typeof a[key] === "number" ? a[key] - b[key] : String(a[key]).localeCompare(b[key])),
      );
      const offset = a.offset || 0,
        bonds = results.slice(offset, offset + (a.limit ?? 15));
      if (a.includeCouponMonths) {
        const { result } = await couponMonths(bonds, iss, signal);
        for (const b of bonds) b.couponMonths = result.get(b.secid) ?? null;
      }
      return { total: results.length, offset, dates, directoryLoaded, bonds };
    },
    { approveWhen: localScreen },
  );
  tool(
    "search_bonds_by_coupon",
    "Find MOEX bonds by published coupon dates. Supply months and/or payment dates, not maturity. Filter by query (e.g. ОФЗ). Pages count candidates before matching. Follow nextOffset even for empty pages. Get exact dates with get_bonds_cashflow.",
    {
      query: str(), currency: str(5), type: { ...str(), description: "MOEX BONDTYPE" },
      months: { ...array(integer(1, 12), 12), description: "Calendar months, e.g. [3,9]. Match any by default." },
      matchAll: { type: "boolean", description: "Require a coupon in every listed month within the range." },
      ...paymentRange, offset: integer(0, 100000), limit: integer(1, 50),
    },
    [], searchByCoupon,
  );
  tool(
    "get_bonds_cashflow",
    "MOEX ISS payment calendar for 1–20 SECIDs. Per bond, coupons are income, amortizations are principal including redemption. Null amount means unknown. Follow nextOffset for more payments. Check errors and noSchedule.",
    {
      secids: array({ ...code, description: "MOEX SECID, e.g. SU26238RMFS4" }, 20),
      ...paymentRange,
      type: { ...str(16), enum: ["coupons", "amortizations"], description: "Omit for both." },
      offset: integer(0, 1000000), limit: integer(1, 500),
    },
    ["secids"], batchCashflow,
  );
  tool("get_bond_info", "Get ISS bond details, price, issuer and INN.", identifier, ["secid"], info);
  for (const calc of [false, true]) {
    tool(
      calc ? "calculate_bond_yield" : "get_bond_cashflow",
      calc
        ? "Estimate effective annual yield to maturity for known payments."
        : "Future coupons and principal per bond after settlement.",
      calc ? { ...identifier, pricePct: price } : identifier,
      ["secid"],
      async (args, signal) => {
        const bond = await info(args, signal);
        check(Date.parse(bond.settlement) > 0, "Missing settlement date");
        const payments = await cashflow(bond, signal);
        return calc
          ? maturityYield(bond, payments, args.pricePct ?? bond.pricePct)
          : { secid: bond.secid, settlement: bond.settlement, payments };
      },
    );
  }
  const sensitive = { privateData: true };
  tool(
    "get_bond_favorites",
    "List local favorite bonds.",
    {},
    [],
    async () => (await readBonds()).favorites,
    sensitive,
  );
  tool(
    "get_bond_issuers",
    "List local issuers and user ratings. Optional query, offset and limit.",
    { query: str(), offset: integer(0, 100000), limit },
    [],
    async ({ query = "", offset = 0, limit = 100 }, signal) => {
      const list = (await issuerRows(await readBonds(), signal)).filter((p) =>
        [p.name, shortIssuerName(p.name), p.inn].join(" ").toLowerCase().includes(query.toLowerCase()),
      );
      return { total: list.length, issuers: list.slice(offset, offset + limit) };
    },
    sensitive,
  );
  tool(
    "get_bond_issuer",
    "Read manual issuer assessment and portfolio weights by currency by INN.",
    { inn },
    ["inn"],
    async (a, signal) =>
      (await issuerRows(await readBonds(), signal)).find((p) => p.inn === a.inn) ?? {
        inn: a.inn,
        assessment: null,
      },
    sensitive,
  );
  tool(
    "search_funds",
    "Search MOEX TQBR RUB exchange-traded funds by ticker (LQDT or MOEX:LQDT), ISIN or name. Includes all fund categories. Price per unit in RUB, LAST or previous price PREVPRICE. No account data.",
    { query: str(), offset: integer(0, 100000), limit },
    [],
    async ({ query = "", offset = 0, limit = 25 }, signal) => {
      const q = query
        .trim()
        .toUpperCase()
        .replace(/^MOEX:/, "");
      const list = (await fundMarket(signal))
        .filter((f) => [f.secid, f.isin, f.name, f.fullName].some((v) => v?.toUpperCase().includes(q)))
        .sort(
          (a, b) =>
            Number(b.secid === q) - Number(a.secid === q) ||
            (b.tradesToday || 0) - (a.tradesToday || 0) ||
            a.secid.localeCompare(b.secid),
        );
      return { total: list.length, offset, funds: list.slice(offset, offset + limit) };
    },
  );
  tool(
    "get_bond_accounts",
    "List actual accounts in saved order including empty accounts. Position counts, market totals including accrued interest per currency, and unpriced tickers. Empty account name means unassigned.",
    {},
    [],
    async (_, signal) => {
      const state = await readBonds();
      const unavailableQuotes = [];
      const market = await holdingsMarket(state, signal, unavailableQuotes);
      return { ...accountSummary(state, market), unavailableQuotes };
    },
    sensitive,
  );
  tool(
    "get_portfolio_performance",
    "Unrealized price P&L on actual open bonds and funds, per position, account and currency. Not total return. Bond prices compared on current face, excluding accrued interest and payouts. Totals cover all filtered rows, not just this page. Report excluded positions.",
    {
      account: accountSchema,
      secid: { ...str(37), description: "Optional exact ticker with or without MOEX: prefix" },
      offset: integer(0, 100000),
      limit,
    },
    [],
    async (args, signal) => {
      const state = await readBonds();
      const unavailableQuotes = [];
      const market = await holdingsMarket(state, signal, unavailableQuotes);
      return { ...portfolioPerformance(state, market, args), unavailableQuotes };
    },
    sensitive,
  );
  for (const allocation of [false, true]) {
    tool(
      allocation ? "get_bond_allocation" : "get_bond_portfolio",
      allocation
        ? "Issuer weights by currency, excluding unpriced positions."
        : "Actual holdings including fund units (asset=fund, unitPrice and averageUnitPrice in RUB). Totals include funds. Yield, duration and accrued interest cover bonds only.",
      { account: accountSchema },
      [],
      async ({ account }, signal) => {
        const state = await readBonds();
        const result = portfolio(state, await holdingsMarket(state, signal), account);
        if (allocation) delete result.positions;
        return result;
      },
      sensitive,
    );
  }
  function edit(group, operation, name, description, schema, required) {
    tool(
      name,
      description,
      schema,
      required,
      async (args, signal) => {
        check(
          operation === "add" || operation === "remove" || Object.keys(args).length > 1,
          "Specify changes",
        );
        const bond = operation === "add" ? await info(args, signal) : undefined;
        signal?.throwIfAborted();
        return change(group, operation, args, bond);
      },
      {
        write: true,
        preview: async (args) => ({
          ...args,
          previous: record(await readBonds(), group, args.secid?.toUpperCase() ?? args.inn),
        }),
      },
    );
  }
  edit(
    "issuers",
    "save",
    "update_bond_issuer",
    "Save user-supplied issuer data by INN.",
    {
      inn,
      name: str(300),
      risk: str(),
      rating: str(),
      agency: str(),
      sector: str(),
      cap: { ...number, minimum: 0, maximum: 100 },
      ratingDate: str(10),
      source: str(500),
      comment: str(1000),
    },
    ["inn"],
  );
  edit("favorites", "add", "add_bond_favorite", "Add a bond to local favorites.", identifier, ["secid"]);
  const exact = { secid: { ...code, description: "Exact SECID from local records" } };
  const token = { ...str(32), pattern: "^[a-f0-9]{32}$" };
  tool(
    "get_portfolio_cashflow",
    "Upcoming gross payments for actual bonds (all or one account), or a saved proposalId after settlement. Totals by currency over the entire interval, rows only for published payments. Coupons exclude principal. Check unknown counts and errors.",
    {
      account: accountSchema, proposalId: token, ...paymentRange,
      groupBy: { ...str(7), enum: ["day", "month", "quarter", "year"], description: "Default month" },
      offset: integer(0, 1000000), limit: integer(1, 500),
    },
    [],
    async (args, signal) => {
      const range = paymentWindow(args);
      check(range.from >= moscowToday(), "Portfolio cash flow starts today or later");
      check(!args.proposalId || args.account === undefined, "Choose either account or proposalId");
      const state = await readBonds();
      const market = args.proposalId ? await bondMarket(signal) : [];
      const { positions, settlements, proposal, missingSettlement } = calendarSource(state, args, market);
      const { schedules, errors, noSchedule } = await publishedPayments(positions, range, signal);
      return { proposal, account: args.account, positionCount: positions.length,
        missingSettlement, errors, noSchedule, ...calendarReport(positions, schedules, range, args, settlements) };
    },
    sensitive,
  );
  tool(
    "build_bond_income_portfolio",
    "Build a draft bond portfolio with monthly or quarterly coupons using ISS schedules and dirty lot costs. Default RUB OFZ, 5 years including current month. Up to 100 eligible issues by trades today. Never buys or saves. To save on request pass positions to save_bond_proposal.",
    {
      budget: { ...number, minimum: 0.01, maximum: 1e12, description: "Budget including accrued interest" },
      frequency: { ...str(9), enum: ["monthly", "quarterly"], description: "Default monthly" },
      quarterlyFallback: { type: "boolean", description: "Try quarterly if monthly coverage is incomplete. Default true." },
      years: integer(1, 10), from: paymentRange.from,
      to: { ...date, description: "Inclusive horizon end YYYY-MM-DD, instead of years." },
      query: { ...str(), description: "Issue name or code. Defaults to ОФЗ unless type or secids provided." },
      type: { ...str(), description: "MOEX BONDTYPE" }, currency: str(5),
      secids: array({ ...code, description: "Exact SECID" }, 100),
      minYield: number, maxYield: number, maxIssues: integer(1, 20),
    },
    ["budget"],
    async (args, signal) => {
      check(!(args.to && args.years), "Supply either years or to");
      const { from, to } = paymentWindow(args);
      const range = incomeRange(from, to, args.years);
      const { candidates, eligible, excludedSecids } = incomeCandidates(await bondMarket(signal), args);
      const { schedules, errors, noSchedule } = await publishedPayments(candidates, range, signal);
      const unknownCoupons = candidates.filter(b => schedules.get(b.secid)?.some(p =>
        p.type === "coupons" && p.date > b.settlement && p.amount == null)).map(b => b.secid);
      return { ...range, eligible, scanned: candidates.length, excludedSecids, errors, noSchedule, unknownCoupons,
        ...incomePlan(candidates, schedules, range, args) };
    },
  );
  tool(
    "list_bond_proposals",
    "List saved model portfolios with IDs, revisions and notes. Actual holdings are separate.",
    {},
    [],
    async () =>
      (await readBonds()).proposals.map(({ positions, ...meta }) => ({ ...meta, issues: positions.length })),
    sensitive,
  );
  tool(
    "get_bond_proposal",
    "Read a model portfolio, its revision, planned units and current valuation by currency.",
    { id: token },
    ["id"],
    async ({ id }, signal) => {
      const state = await readBonds();
      const plan = state.proposals.find((p) => p.id === id);
      check(plan, "Unknown proposal");
      const market = plan.positions.length ? await bondMarket(signal) : [];
      return { ...plan, ...portfolio(proposalState(state, plan), market) };
    },
    sensitive,
  );
  tool(
    "save_bond_proposal",
    "Save ONE proposal only. Omit id and revision for a new unique name. For edits read it first, supply both tokens and the complete replacement including all positions and notes. Quantity is planned units. No purchases.",
    {
      id: token,
      revision: token,
      name: str(120),
      note: str(2000),
      positions: array(
        object({ secid: code, quantity: integer(1, 1e9), comment: str(1000) }, ["secid", "quantity"]),
        100,
      ),
    },
    ["name", "positions"],
    async (args, signal) => {
      check(!!args.id === !!args.revision, "Provide both id and revision for edits");
      const state = await readBonds();
      const previous = state.proposals.find((p) => p.id === args.id);
      const market = await bondMarket(signal);
      const positions = [];
      for (const { secid, quantity, comment } of args.positions) {
        const key = secid.toUpperCase();
        const old = previous?.positions.find((p) => p.secid === key);
        const bond = old ?? market.find((b) => b.secid === key || b.isin === key);
        check(bond, "Unknown MOEX issue: " + key);
        const { inn, issuer, issuerId } =
          state.directory[bond.secid] ?? old ?? (await bondIssuer(bond.secid, signal));
        positions.push({
          secid: bond.secid,
          board: bond.board,
          name: bond.name,
          inn,
          issuer,
          issuerId,
          quantity,
          comment: comment ?? old?.comment,
        });
      }
      signal?.throwIfAborted();
      const { id, revision, name } = await saveProposal({
        ...args,
        note: args.note ?? previous?.note,
        positions,
      });
      return { id, revision, name, saved: true, issues: positions.length };
    },
    {
      write: true,
      preview: async (args) => ({
        ...args,
        previous: args.id ? (await readBonds()).proposals.find((p) => p.id === args.id) : undefined,
      }),
    },
  );
  edit("favorites", "remove", "remove_bond_favorite", "Remove a local favorite.", exact, ["secid"]);
}
