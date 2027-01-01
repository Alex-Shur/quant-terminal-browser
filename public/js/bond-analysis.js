// Functions shared by the sidebar, the AI assistant and WebMCP.
import { check } from "./ai/registry.js";

// Display conventions from Bonds/index.js. Never rewrite the stored issuer.
export function shortIssuerName(name) {
  if (!name) return name;
  return name
    .replace(/["'«»“”„]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<!\p{L})администрация(?!\p{L})/giu, "Адм")
    .replace(/(?<!\p{L})акционерное общество(?!\p{L})/giu, "АО")
    .replace(/(?<!\p{L})коммерческий банк(?!\p{L})/giu, "КБ")
    .replace(/(?<!\p{L})микрофинансовая компания(?!\p{L})/giu, "МФК")
    .replace(/(?<!\p{L})общество с ограниченной ответственностью(?!\p{L})/giu, "ООО")
    .replace(/(?<!\p{L})министерство финансов(?!\p{L})/giu, "МинФин")
    .replace(/(?<!\p{L})финансово-промышленной корпорации(?!\p{L})/giu, "ФПК")
    .replace(/(?<!\p{L})публичное(?!\p{L})/giu, "Пуб");
}

export function portfolioStats(positions) {
  const groups = new Map(),
    issuers = new Set();
  for (const p of positions) {
    if (p.asset !== "fund" && (p.inn || p.issuerId)) issuers.add(p.inn || "MOEX:" + p.issuerId);
    if (!p.currency) continue;
    if (!groups.has(p.currency)) groups.set(p.currency, []);
    if (p.asset !== "fund") groups.get(p.currency).push(p);
  }
  const metrics = [];
  for (const [currency, group] of groups) {
    const weighted = (field) => {
      let sum = 0,
        value = 0,
        count = 0;
      for (const p of group) {
        if (!(p.value > 0) || !Number.isFinite(p[field])) continue;
        sum += p[field] * p.value;
        value += p.value;
        count++;
      }
      return [value ? sum / value : null, count];
    };
    const [yieldPct, yieldCount] = weighted("yieldPct");
    const [durationDays, durationCount] = weighted("durationDays");
    const known = group.filter((p) => Number.isFinite(p.accrued));
    const accrued = known.length ? known.reduce((s, p) => s + p.accrued * p.quantity, 0) : null;
    metrics.push({
      currency,
      issues: group.length,
      yieldPct,
      durationDays,
      accrued,
      yieldCount,
      durationCount,
      accruedCount: known.length,
    });
  }
  return {
    issuerCount: issuers.size,
    unknownIssuerCount: positions.filter((p) => p.asset !== "fund" && !p.inn && !p.issuerId).length,
    metrics,
  };
}

export const bondKey = (b) => b.secid + "/" + (b.board ?? b.boardid);
const dateAt = (stamp) => new Date(stamp).toISOString().slice(0, 10);
export const moscowToday = () => dateAt(Date.now() + 10800000);
const given = (value) => value !== undefined && value !== null && value !== "";
const range = (v, lo, hi) =>
  (!given(lo) && !given(hi)) || (Number.isFinite(v) && (!given(lo) || v >= +lo) && (!given(hi) || v <= +hi));

export function filterBonds(list, f) {
  const query = f.query?.trim().toLowerCase();
  for (const k of ["Yield", "Days", "Price", "Coupon"])
    check(
      !given(f["min" + k]) || !given(f["max" + k]) || +f["min" + k] <= +f["max" + k],
      "Invalid range: " + k,
    );
  check(!f.from || !f.to || f.from <= f.to, "Invalid maturity range");
  return list.filter(
    (b) =>
      (!query ||
        [
          b.name,
          b.fullName,
          b.secid,
          b.isin,
          b.issuer,
          shortIssuerName(b.issuer),
          b.inn,
          b.issuerId && "MOEX:" + b.issuerId,
          b.rating,
          b.risk,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)) &&
      (!f.issuer ||
        [b.issuer, shortIssuerName(b.issuer), b.inn]
          .join(" ")
          .toLowerCase()
          .includes(f.issuer.trim().toLowerCase())) &&
      (!f.currency || b.currency === f.currency.toUpperCase().replace(/^SUR$/, "RUB")) &&
      (!f.type || b.type === f.type) &&
      (!f.rating || b.rating === f.rating) &&
      (!f.risk || b.risk === f.risk) &&
      ((!f.from && !f.to) ||
        (b.maturity &&
          b.maturity !== "0000-00-00" &&
          (!f.from || b.maturity >= f.from) &&
          (!f.to || b.maturity <= f.to))) &&
      range(b.yieldPct, f.minYield, f.maxYield) &&
      range(b.pricePct, f.minPrice, f.maxPrice) &&
      range(b.durationDays, f.minDays, f.maxDays) &&
      range(b.couponPct, f.minCoupon, f.maxCoupon) &&
      (+f.tradeDays > 0 || range(b.tradesToday, f.minTrades)),
  );
}

// Bound concurrency even for a screen covering the entire market.
async function pool(items, fn, signal) {
  let index = 0,
    failed = false;
  async function worker() {
    while (!failed && index < items.length) {
      signal?.throwIfAborted();
      try {
        await fn(items[index++]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
}
async function request(fetchPage, path, params, signal) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fetchPage(path, params, signal);
    } catch (e) {
      if (attempt >= 1 || signal?.aborted || ![408, 502, 503, 504].includes(e.status)) throw e;
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  }
}
function unpack(data, key, start) {
  const block = data[key],
    cursor = data[key + ".cursor"];
  const number = (k) => cursor?.data?.[0]?.[cursor.columns.indexOf(k)];
  const total = number("TOTAL"),
    size = number("PAGESIZE");
  check(
    number("INDEX") === start &&
      Number.isInteger(total) &&
      total >= 0 &&
      Number.isInteger(size) &&
      size > 0 &&
      block?.data?.length === Math.max(0, Math.min(size, total - start)),
    "Incomplete ISS page: " + key,
  );
  const fields = block.columns.map((k) => k.toLowerCase());
  return {
    total,
    size,
    rows: block.data.map((row) => Object.fromEntries(fields.map((k, i) => [k, row[i]]))),
  };
}

const history = "history/engines/stock/markets/bonds";
// The common market calendar prevents newly listed or suspended issues from passing on fewer sessions.
export async function checkLiquidity(list, f, fetchPage, signal, progress = () => {}, today = moscowToday()) {
  const days = +f.tradeDays,
    threshold = +f.minTrades;
  check(
    Number.isInteger(days) && days >= 1 && days <= 60 && Number.isInteger(threshold) && threshold >= 1,
    "Specify 1–60 trading days and a minimum of at least one trade per day",
  );
  const dates = [],
    first = new Map(),
    counts = new Map();
  if (!list.length) return { dates, results: [] };
  const page = async (suffix, params, start = 0) => {
    const data = await request(
      fetchPage,
      history + suffix,
      {
        ...params,
        start,
        limit: 100,
        "iss.only": "history,history.cursor",
        "history.columns": "SECID,BOARDID,TRADEDATE,NUMTRADES",
      },
      signal,
    );
    const block = unpack(data, "history", start);
    check(
      block.rows.every((r) => r.secid && r.boardid && r.tradedate && "numtrades" in r),
      "Invalid trading history",
    );
    return block;
  };
  const dayPage = (date, start) => page("/securities", { date }, start);
  const stamp = Date.parse(today);
  for (let offset = 1; dates.length < days && offset <= days * 3 + 20; ) {
    const batch = Array.from({ length: Math.min(4, days - dates.length) }, () =>
      dateAt(stamp - offset++ * 86400000),
    );
    await pool(
      batch,
      async (date) => {
        const block = await dayPage(date, 0);
        if (block.total) {
          check(
            block.rows.every((r) => r.tradedate === date),
            "Unexpected ISS trading date",
          );
          first.set(date, block);
        }
        progress("calendar", first.size, days);
      },
      signal,
    );
    dates.push(...batch.filter((date) => first.has(date)));
  }
  check(dates.length === days, "Insufficient MOEX trading history");
  let remaining = list;
  const passed = (key, trades) => {
    if (!Number.isFinite(trades) || trades < threshold) return false;
    counts.set(key, Math.min(counts.get(key) ?? Infinity, trades));
    return true;
  };
  // Broad screens use daily pages. Once the set narrows, switch to one range per issue.
  for (let i = 0; i < dates.length && remaining.length; i++) {
    const date = dates[i],
      block = first.get(date);
    const pages = Math.ceil(block.total / block.size);
    if (remaining.length < (pages - 1) * (days - i)) {
      const keep = new Set();
      let done = 0;
      await pool(
        remaining,
        async (b) => {
          const values = new Map();
          const key = bondKey(b);
          check(
            [b.board, b.secid].every((s) => /^[A-Za-z0-9_-]+$/.test(s)),
            "Invalid board or issue",
          );
          const range = await page("/boards/" + b.board + "/securities/" + b.secid, {
            from: dates.at(-1),
            till: date,
          });
          check(range.total <= range.size, "Incomplete issue history");
          for (const row of range.rows) if (bondKey(row) === key) values.set(row.tradedate, row.numtrades);
          if (dates.slice(i).every((d) => passed(key, values.get(d)))) keep.add(key);
          progress("issues", ++done, remaining.length);
        },
        signal,
      );
      remaining = remaining.filter((b) => keep.has(bondKey(b)));
      break;
    }
    const trades = new Map();
    let done = 0;
    function consume(part) {
      check(
        part.total === block.total && part.rows.every((r) => r.tradedate === date),
        "Inconsistent ISS history",
      );
      for (const row of part.rows) trades.set(bondKey(row), row.numtrades);
      progress("history", i * pages + ++done, days * pages, date);
    }
    consume(block);
    await pool(
      Array.from({ length: pages - 1 }, (_, j) => (j + 1) * block.size),
      async (start) => consume(await dayPage(date, start)),
      signal,
    );
    remaining = remaining.filter((b) => passed(bondKey(b), trades.get(bondKey(b))));
  }
  return { dates, results: remaining.map((b) => ({ ...b, minDailyTrades: counts.get(bondKey(b)) })) };
}

export async function couponMonths(list, fetchPage, signal, progress = () => {}, today = moscowToday()) {
  const result = new Map(),
    errors = [];
  const ids = [...new Set(list.map((b) => b.secid))];
  let done = 0;
  await pool(
    ids,
    async (id) => {
      try {
        check(/^[A-Za-z0-9_-]+$/.test(id), "Invalid issue");
        const months = new Set();
        for (let start = 0; ; ) {
          const data = await request(
            fetchPage,
            "statistics/engines/stock/markets/bonds/bondization/" + id,
            {
              from: today,
              limit: 100,
              start,
              "iss.only": "coupons,coupons.cursor",
              "coupons.columns": "secid,coupondate",
            },
            signal,
          );
          const block = unpack(data, "coupons", start);
          for (const row of block.rows) {
            check(
              row.secid === id && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(row.coupondate),
              "Invalid coupon schedule",
            );
            if (row.coupondate >= today) months.add(+row.coupondate.slice(5, 7));
          }
          start += block.size;
          if (start >= block.total) break;
        }
        result.set(
          id,
          [...months].sort((a, b) => a - b),
        );
      } catch (e) {
        if (signal?.aborted) throw e;
        errors.push(id);
      }
      progress("coupons", ++done, ids.length);
    },
    signal,
  );
  return { result, errors };
}

// One schedule per issue, even if it is held in multiple accounts. Cache only
// completed schedules in the open calendar so a retry can fill missing issues.
export async function paymentSchedules(positions, cache, load, signal, progress = () => {}) {
  const ids = [...new Set(positions.filter((p) => p.asset !== "fund").map((p) => p.secid))];
  const errors = [];
  let done = 0;
  progress(done, ids.length);
  await pool(
    ids,
    async (secid) => {
      try {
        if (!cache.has(secid)) {
          check(/^[A-Za-z0-9_-]+$/.test(secid), "Invalid issue");
          const payments = await request(load, secid, {}, signal);
          signal.throwIfAborted();
          cache.set(secid, payments);
        }
      } catch (error) {
        signal.throwIfAborted();
        errors.push({ secid, message: error.message });
      }
      progress(++done, ids.length);
    },
    signal,
  );
  return errors;
}

export function paymentPeriod(date, groupBy) {
  if (groupBy === "year") return date.slice(0, 4);
  if (groupBy === "quarter") return date.slice(0, 4) + "-Q" + Math.ceil(+date.slice(5, 7) / 3);
  return groupBy === "month" ? date.slice(0, 7) : date;
}

export function paymentCalendar(
  positions,
  schedules,
  { today = moscowToday(), monthly = true, groupBy = monthly ? "month" : "day", year = "", settlements, details = true } = {},
) {
  const years = new Set(),
    periods = new Map(),
    totals = new Map();
  function bucket(map, key, period, currency) {
    if (!map.has(key))
      map.set(key, {
        period,
        currency,
        coupons: 0,
        principal: 0,
        unknownCoupons: 0,
        unknownPrincipal: 0,
        details: [],
      });
    return map.get(key);
  }
  for (const p of positions) {
    if (p.asset === "fund") continue;
    const settlement = settlements?.get(bondKey(p));
    for (const payment of schedules.get(p.secid) ?? []) {
      const { date, type, currency } = payment;
      if (date < today || (settlement && date <= settlement)) continue;
      years.add(date.slice(0, 4));
      if (year && !date.startsWith(year + "-")) continue;
      const period = paymentPeriod(date, groupBy);
      const row = bucket(periods, period + "/" + (currency || ""), period, currency);
      const total = bucket(totals, currency, "", currency);
      const amount =
        Number.isFinite(payment.amount) && payment.amount >= 0 ? payment.amount * p.quantity : null;
      const coupon = type === "coupons";
      for (const entry of [row, total]) {
        if (amount === null) entry[coupon ? "unknownCoupons" : "unknownPrincipal"]++;
        else entry[coupon ? "coupons" : "principal"] += amount;
      }
      if (details) row.details.push({
        date,
        secid: p.secid,
        name: p.name,
        account: p.account,
        quantity: p.quantity,
        type,
        amount,
      });
    }
  }
  const rows = [...periods.values()].sort(
    (a, b) => a.period.localeCompare(b.period) || String(a.currency).localeCompare(String(b.currency)),
  );
  for (const row of rows)
    row.details.sort((a, b) => a.date.localeCompare(b.date) || a.secid.localeCompare(b.secid));
  return { rows, totals: [...totals.values()], years: [...years].sort() };
}
