import { bondKey, filterBonds, moscowToday, paymentCalendar, paymentPeriod } from "../bond-analysis.js";
import { check } from "./registry.js";

const money = x => Math.round(x * 100) / 100;
const summary = ({ period, currency, coupons, principal, unknownCoupons, unknownPrincipal }) =>
  ({ period, currency, coupons: money(coupons), principal: money(principal), unknownCoupons, unknownPrincipal });

export function calendarReport(positions, schedules, range, args, settlements) {
  const { groupBy = "month", offset = 0, limit = 120 } = args;
  const { rows, totals } = paymentCalendar(positions, schedules, {
    today: range.from, groupBy, settlements, details: false,
  });
  return { ...range, groupBy, totals: totals.map(summary), rowCount: rows.length,
    rows: rows.slice(offset, offset + limit).map(summary),
    nextOffset: offset + limit < rows.length ? offset + limit : null };
}

// Existing holdings include today. For a hypothetical purchase only count
// payments strictly after the board's settlement date.
export function calendarSource(state, { account, proposalId }, market) {
  check(!proposalId || account === undefined, "Choose either account or proposalId");
  const plan = proposalId && state.proposals.find(p => p.id === proposalId);
  check(!proposalId || plan, "Unknown proposal");
  const selected = (plan ? plan.positions : state.positions).filter(p =>
    p.asset !== "fund" && (account === undefined || (p.account ?? "") === account));
  const settlements = plan ? new Map(market.map(b => [bondKey(b), b.settlement])) : undefined;
  const missingSettlement = [];
  const positions = selected.filter(p => {
    if (!plan || Date.parse(settlements.get(bondKey(p))) > 0) return true;
    missingSettlement.push(p.secid);
    return false;
  });
  return { positions, settlements, missingSettlement, proposal: plan?.name };
}

export function incomeRange(from, to, years = 5) {
  check(from >= moscowToday(), "Use a future start date or today");
  const [year, month] = from.split("-").map(Number);
  const end = n => new Date(Date.UTC(year + n, month - 1, 0)).toISOString().slice(0, 10);
  check(year < 9990 && (!to || to <= end(10)), "Use at most 120 calendar months");
  return { from, to: to ?? end(years) };
}

export function incomeCandidates(market, args) {
  const wanted = args.secids && new Set(args.secids.map(s => s.toUpperCase()));
  const { query = wanted || args.type ? undefined : "ОФЗ", type, currency = "RUB", minYield, maxYield } = args;
  const screened = filterBonds(market, { query, type, currency, minYield, maxYield })
    .filter(b => !wanted || wanted.has(b.secid));
  const distinct = new Map();
  for (const b of screened.sort((a,b) => (b.tradesToday || 0) - (a.tradesToday || 0) || a.secid.localeCompare(b.secid))) {
    if (distinct.has(b.secid) || !(b.dirty > 0) || !Number.isFinite(b.dirty) ||
        !(Date.parse(b.settlement) > 0) || !(b.maturity > b.settlement) ||
        !Number.isSafeInteger(b.lotSize) || b.lotSize < 1 || b.lotSize > 1e9) continue;
    const cost = Math.ceil(b.dirty * b.lotSize * 100 - 1e-7);
    if (cost > 0 && cost <= Math.round(args.budget * 100)) distinct.set(b.secid, { ...b, cost });
  }
  return { candidates: [...distinct.values()].slice(0, 100), eligible: distinct.size,
    excludedSecids: wanted ? [...wanted].filter(id => !distinct.has(id)) : undefined };
}

function monthsIn({ from, to }) {
  const months = [];
  for (let d = new Date(from.slice(0, 7) + "-01"); d.toISOString().slice(0, 10) <= to; d.setUTCMonth(d.getUTCMonth()+1))
    months.push(d.toISOString().slice(0, 7));
  return months;
}

// Greedy set cover. First cover as many distinct periods as possible within
// the minimum cost of one lot per issue, then try to balance invested amounts.
function select(choices, periods, budget, maxIssues, group) {
  const remaining = new Set(periods.map(m => paymentPeriod(m, group)));
  const selected = [];
  while (remaining.size && selected.length < maxIssues) {
    let best, gain = 0;
    for (const c of choices) {
      if (c.cost > budget) continue;
      let added = 0;
      for (const period of c[group]) if (remaining.has(period)) added++;
      if (added > gain || (added && added === gain && c.cost < best.cost)) {
        best = c;
        gain = added;
      }
    }
    if (!best) break;
    selected.push(best);
    budget -= best.cost;
    for (const period of best[group]) remaining.delete(period);
  }
  return { selected, gaps: [...remaining] };
}

function allocate(selected, budget) {
  let left = budget;
  const allocations = selected.map(b => ({ b, lots: 1 }));
  // Raise the lowest allocations first, without a loop per purchased unit.
  allocations.sort((x, y) => y.b.cost - x.b.cost);
  for (const [i, a] of allocations.entries()) {
    const target = left / (allocations.length - i);
    a.lots = Math.min(Math.floor(1e9 / a.b.lotSize), Math.max(1, Math.floor(target / a.b.cost)));
    left -= a.lots * a.b.cost;
  }
  const holdings = allocations.map(({ b, lots }) => ({
    secid: b.secid, board: b.board, quantity: lots * b.lotSize, lotSize: b.lotSize,
    pricePct: b.pricePct, accrued: b.accrued, dirty: b.dirty, priceSource: b.priceSource,
    settlement: b.settlement, maturity: b.maturity, yieldPct: b.yieldPct,
    cost: lots * b.cost / 100, budgetPct: money(100 * lots * b.cost / budget),
  }));
  return { holdings, spent: (budget - left) / 100, cash: left / 100 };
}

export function incomePlan(candidates, schedules, range, args) {
  const budget = Math.round(args.budget * 100), { maxIssues = 12, frequency = "monthly" } = args;
  const periods = monthsIn(range);
  const choices = candidates.map(b => {
    const dates = (schedules.get(b.secid) ?? []).filter(p => p.type === "coupons" && p.date > b.settlement &&
      p.date >= range.from && p.date <= range.to && p.currency === b.currency && p.amount > 0);
    return { ...b, month: new Set(dates.map(p => paymentPeriod(p.date,"month"))),
      quarter: new Set(dates.map(p => paymentPeriod(p.date,"quarter"))) };
  });
  const monthly = frequency === "monthly" && select(choices, periods, budget, maxIssues, "month");
  let selected = monthly?.selected;
  if (!monthly || (monthly.gaps.length && args.quarterlyFallback !== false)) {
    const quarterly = select(choices, periods, budget, maxIssues, "quarter");
    if (!monthly || !quarterly.gaps.length) selected = quarterly.selected;
  }
  const amounts = allocate(selected, budget);
  const uncovered = group => [...new Set(periods.map(m => paymentPeriod(m, group)))]
    .filter(p => !selected.some(b => b[group].has(p)));
  const missingMonths = uncovered("month"), missingQuarters = uncovered("quarter");
  const publishedMonths = new Set(), unknownMonths = new Set();
  for (const b of selected) {
    for (const p of schedules.get(b.secid) ?? []) {
      if (p.type !== "coupons" || p.date <= b.settlement || p.date < range.from || p.date > range.to) continue;
      const month = paymentPeriod(p.date, "month");
      publishedMonths.add(month);
      if (p.amount == null) unknownMonths.add(month);
    }
  }
  const settlements = new Map(selected.map(b => [bondKey(b), b.settlement]));
  const calendar = calendarReport(amounts.holdings, schedules, range, {}, settlements);
  return {
    method: "Greedy coverage of known positive coupons, then approximate equal capital. No reinvestment, fees or taxes.",
    currency: args.currency?.toUpperCase().replace(/^SUR$/, "RUB") ?? "RUB",
    budget: budget / 100, ...amounts,
    positions: amounts.holdings.map(({secid, quantity}) => ({ secid, quantity })),
    frequency, coverage: !missingMonths.length ? "monthly" : !missingQuarters.length ? "quarterly" : "partial",
    missingMonths, missingQuarters, unknownMonths: [...unknownMonths].sort(),
    monthsWithoutPublishedCoupons: periods.filter(m => !publishedMonths.has(m)), calendar,
  };
}
