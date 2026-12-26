import { t } from "./i18n.js";
// News (side tab), Seasonals and Financials (bottom tabs) for the active chart's symbol.
import { api, esc, fmtPct, fmtPrice, ticker, exchange } from "./api.js";
import { seasonals } from "../lib/seasonals.js";

const LW = window.LightweightCharts;
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ago = (t) => {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  const lang = document.documentElement.lang;
  if (m >= 1440) return new Date(t).toLocaleDateString(lang);
  const relative = new Intl.RelativeTimeFormat(lang, { style: "short" });
  return m < 60 ? relative.format(-m, "minute") : relative.format(-Math.round(m / 60), "hour");
};

// ---------- news ----------
const newsFilters = new WeakMap();
export async function renderNews(el, app, refresh = false) {
  const sym = app.active?.cfg.symbol;
  const moex = exchange(sym) === "MOEX";
  const filters = newsFilters.get(el) || { feed: "all", text: "" };
  el.innerHTML = `<div class="pad row-flex"><b>${moex ? "MOEX" : esc(ticker(sym))}</b><span class="spacer"></span><button class="btn small" data-refresh>${t("Refresh")}</button></div>
    ${moex ? `<div class="news-filters">
      <select class="in" data-news-feed aria-label="${t("News feed")}"></select>
      <input class="in" type="search" data-news-search placeholder="${t("Search headlines and summaries")}" aria-label="${t("Search headlines and summaries")}">
    </div>` : ""}
    <div class="pad hint-text" data-note role="status">${t("Loading headlines…")}</div><div data-list></div>`;
  const note = el.querySelector("[data-note]");
  el.querySelector("[data-refresh]").onclick = () => renderNews(el, app, true);
  let latest;
  const labels = new Map(api.info.moexNewsFeeds);
  if (moex) {
    newsFilters.set(el, filters);
    const select = el.querySelector("[data-news-feed]");
    for (const [id, label] of labels) select.add(new Option(t(label), id));
    select.value = filters.feed;
    select.onchange = () => {
      filters.feed = select.value;
      renderNews(el, app);
    };
    const search = el.querySelector("[data-news-search]");
    search.value = filters.text;
    search.oninput = () => {
      filters.text = search.value;
      if (latest) show(latest);
    };
  }
  function show(r) {
    if (!note.isConnected || app.active?.cfg.symbol !== sym) return;
    latest = r;
    const query = moex && filters.text.trim().toLowerCase();
    const items = query ? r.items.filter(n => (n.title + " " + n.summary).toLowerCase().includes(query)) : r.items;
    if (moex) {
      const status = [];
      if (items.length) status.push(t("News") + " · " + items.length);
      if (r.pending) status.push(t("Loading headlines…"));
      else if (!items.length && r.items.length) status.push(t("No matching headlines"));
      else if (!items.length && !r.failed.length) status.push(t("No publications in this feed"));
      if (r.failed.length) status.push(t("Unavailable feeds") + " · " +
        r.failed.map(id => t(labels.get(id))).join(", ") + ". " + t("Check data sources and proxy settings."));
      if (r.unverified.length) status.push("⚠ " + t("MOEX certificate not verified. Headlines may be altered."));
      note.textContent = status.join("\n");
    } else note.textContent = t(r.note);
    el.querySelector("[data-list]").innerHTML = items
      .filter((n) => /^https?:\/\//i.test(n.url))
      .map(
        (n) =>
          `<a class="card news" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer"><div class="news-title">${esc(n.title)}</div><div class="sub">${esc(n.source || "")}${n.time || n.ago ? ` · ${esc(n.ago || ago(n.time))}` : ""}</div>${n.summary ? `<div class="sub news-sum">${esc(n.summary)}</div>` : ""}</a>`,
      )
      .join("");
  }
  try {
    show(await api.info.news(sym, { feed: filters.feed, refresh, onProgress: show }));
  } catch (e) {
    note.textContent = t(e.message);
  }
}

// ---------- seasonals ----------
let seasChart = null;
const PALETTE = [
  "#2962ff",
  "#ff9800",
  "#e91e63",
  "#00bcd4",
  "#8bc34a",
  "#9c27b0",
  "#795548",
  "#607d8b",
  "#cddc39",
  "#3f51b5",
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export async function renderSeasonals(el, app, opts = {}) {
  const sym = app.active?.cfg.symbol;
  const showYears = opts.years || 6;
  el.innerHTML = `<div class="seas"><div class="seas-left"><div class="row-flex pad" style="padding-bottom:4px"><b>${esc(ticker(sym))} · ${t("by calendar year")}</b><label class="field" style="flex-direction:row;align-items:center;gap:6px">${t("Years")}<select data-years>${[3, 6, 10, 20].map((n) => `<option ${n === showYears ? "selected" : ""}>${n}</option>`).join("")}</select></label><span class="hint-text" data-note>${t("Loading daily history…")}</span></div><div class="seas-chart" data-chart></div><div class="seas-legend" data-legend></div></div><div class="seas-right" data-table></div></div>`;
  const note = el.querySelector("[data-note]");
  el.querySelector("[data-years]").onchange = (e) =>
    renderSeasonals(el, app, { years: Number(e.target.value) });
  let bars;
  try {
    bars = (await api.candles(sym, "1D", 8000)).candles;
  } catch (e) {
    note.textContent = e.message;
    return;
  }
  if (app.active?.cfg.symbol !== sym || !note.isConnected) return;
  const s = seasonals(bars);
  note.textContent =
    document.documentElement.lang === "ru"
      ? `Лет истории — ${s.years.length}, полных лет — ${s.completeYears}`
      : `${s.years.length} years of daily bars · average of ${s.completeYears} complete years`;
  seasChart?.remove();
  const box = el.querySelector("[data-chart]");
  const T0 = Date.UTC(2000, 0, 1) / 1000; // a leap year, so 29 February has a slot
  const md = (t) =>
    new Date(t * 1000).toLocaleDateString(document.documentElement.lang, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  seasChart = LW.createChart(box, {
    autoSize: true,
    layout: {
      background: { type: "solid", color: css("--bg") },
      textColor: css("--text"),
      fontSize: 10,
    },
    grid: {
      vertLines: { color: css("--grid") },
      horzLines: { color: css("--grid") },
    },
    rightPriceScale: { borderColor: css("--border") },
    timeScale: {
      borderColor: css("--border"),
      tickMarkFormatter: (t) => md(t),
    },
    localization: {
      timeFormatter: (t) => md(t),
      priceFormatter: (p) => `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`,
    },
  });
  const recent = s.years.slice(-showYears);
  const legend = [];
  recent.forEach((y, k) => {
    const current = y.year === new Date().getUTCFullYear();
    const color = current ? css("--text") : PALETTE[k % PALETTE.length];
    const line = seasChart.addSeries(LW.LineSeries, {
      color,
      lineWidth: current ? 3 : 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const seen = new Set();
    line.setData(
      y.points
        .filter((p) => !seen.has(p.doy) && seen.add(p.doy))
        .map((p) => ({ time: T0 + (p.doy - 1) * 86400, value: p.pct })),
    );
    legend.push(
      `<span><i style="background:${color}"></i>${y.year} <b class="${(y.total ?? 0) >= 0 ? "up" : "down"}">${fmtPct(y.total)}</b></span>`,
    );
  });
  if (s.average.length) {
    const avg = seasChart.addSeries(LW.LineSeries, {
      color: "#9598a1",
      lineWidth: 2,
      lineStyle: LW.LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    avg.setData(s.average.map((p) => ({ time: T0 + (p.doy - 1) * 86400, value: p.pct })));
    legend.push(`<span><i style="background:#9598a1"></i>Average of ${s.completeYears} years</span>`);
  }
  seasChart.timeScale().fitContent();
  el.querySelector("[data-legend]").innerHTML = legend.join("");
  const cell = (v) => {
    if (v == null) return `<td class="muted">·</td>`;
    const a = Math.min(1, Math.abs(v) / 15);
    const bg = v >= 0 ? `rgba(8,153,129,${0.12 + a * 0.55})` : `rgba(242,54,69,${0.12 + a * 0.55})`;
    return `<td style="background:${bg}">${v >= 0 ? "+" : ""}${v.toFixed(1)}</td>`;
  };
  el.querySelector("[data-table]").innerHTML =
    `<table class="t seas-table"><thead><tr><th>${t("Year")}</th>${MONTHS.map((m, i) => `<th>${document.documentElement.lang === "ru" ? new Date(2025, i, 1).toLocaleString("ru", { month: "short" }) : m}</th>`).join("")}<th>${t("Year")}</th></tr></thead><tbody>
    ${[...s.monthly]
      .reverse()
      .map(
        (r) =>
          `<tr><td class="l"><b>${r.year}</b></td>${r.months.map(cell).join("")}${cell(r.total)}</tr>`,
      )
      .join("")}
    <tr class="seas-sum"><td class="l">${t("Average")}</td>${s.monthAvg.map((m) => cell(m?.avg ?? null)).join("")}<td></td></tr>
    <tr class="seas-sum"><td class="l">${t("% of years up")}</td>${s.monthAvg.map((m) => `<td>${m ? `${Math.round(m.upPct)}%` : "·"}</td>`).join("")}<td></td></tr>
  </tbody></table><p class="hint-text pad">${t("Monthly moves in %. Past seasonality doesn't make next year's move.")}</p>`;
}

// ---------- financials ----------
export async function renderFinancials(el, app, opts = {}) {
  const sym = app.active?.cfg.symbol;
  const freq = opts.freq || "annual",
    tab = opts.tab || "income";
  const crypto = ["BINANCE", "COINBASE", "KRAKEN", "BYBIT", "BLOFIN"].includes(exchange(sym));
  if (exchange(sym) !== "US" && !crypto) {
    el.innerHTML = `<div class="pad hint-text">${t("Financials are available for US-listed stocks and crypto.")}</div>`;
    return;
  }
  el.innerHTML = `<div class="pad hint-text">${t("Loading financials…")}</div>`;
  const note = el.firstElementChild;
  let f;
  try {
    f = await api.info.financials(sym, freq);
  } catch (e) {
    if (!note.isConnected) return;
    el.innerHTML = `<div class="pad hint-text">${esc(t(e.message))}</div>`;
    return;
  }
  if (app.active?.cfg.symbol !== sym || !note.isConnected) return;
  if (!f?.stats) {
    note.textContent = t("Financials are unavailable.");
    return;
  }
  if (f.kind === "crypto") {
    el.innerHTML = `<div class="pad">
      <h4 style="margin-top:0">${esc(f.coin)} · ${t("key stats")}</h4>
      <div class="fin-stats">${f.stats.map((x) => `<div><span class="muted">${esc(x.label)}</span><b>${esc(x.value)}</b></div>`).join("")}</div>
      <p class="hint-text">${esc(f.note)} Source: ${esc(f.source)}.</p>
    </div>`;
    return;
  }
  const tables = {
    income: ["Income statement", f.income],
    balance: ["Balance sheet", f.balance],
    cashflow: ["Cash flow", f.cashflow],
    ratios: ["Ratios", f.ratios],
  };
  const table = tables[tab][1];
  // revenue and net income bars, oldest first
  const find = (re) => f.income?.rows.find((r) => re.test(r.label));
  const rev = find(/^total revenue/i),
    ni = find(/^net income$/i) || find(/net income/i);
  const toNum = (v) => {
    const str = String(v ?? "").trim(),
      n = parseFloat(str.replace(/[$,()]/g, ""));
    return Number.isFinite(n) ? (str.startsWith("(") ? -Math.abs(n) : n) : null;
  };
  let bars = "";
  if (rev && f.income) {
    const periods = f.income.periods
      .map((p, k) => ({
        p,
        r: toNum(rev.values[k]),
        n: ni ? toNum(ni.values[k]) : null,
      }))
      .reverse();
    const max = Math.max(...periods.map((x) => Math.abs(x.r || 0)), 1);
    const money = (v) => (v == null ? "—" : `$${(v / 1e6).toFixed(1)}B`);
    bars = `<div class="fin-bars">${periods.map((x) => `<div class="fin-col"><div class="fin-stack"><div class="fin-bar rev" style="height:${(Math.abs(x.r || 0) / max) * 100}%" title="${t("Revenue")} ${money(x.r)}"></div><div class="fin-bar ni ${x.n < 0 ? "neg" : ""}" style="height:${(Math.abs(x.n || 0) / max) * 100}%" title="${t("Net income")} ${money(x.n)}"></div></div><div class="sub">${esc(x.p)}</div><div class="sub">${money(x.r)} · ${money(x.n)}</div></div>`).join("")}</div><div class="hint-text">${t("Blue: revenue. Green: net income.")}</div>`;
  }
  el.innerHTML = `<div class="tester"><div class="left">
      <h4 style="margin-top:0">${esc(ticker(sym))} · ${t("key stats")}</h4>
      <div class="fin-stats">${f.stats.map((x) => `<div><span class="muted">${esc(x.label)}</span><b>${esc(x.value)}</b></div>`).join("")}</div>
      ${f.nextEarnings ? `<p class="hint-text">${esc(f.nextEarnings)}</p>` : ""}
      ${bars}
    </div><div class="right">
      <div class="row-flex">${Object.entries(tables)
        .map(
          ([k, [label, tb]]) =>
            `<button class="btn small ${k === tab ? "primary" : ""}" data-tab="${k}" ${tb ? "" : "disabled"}>${t(label)}</button>`,
        )
        .join(
          "",
        )}<span class="spacer"></span><select class="in" data-freq><option value="annual">${t("Annual")}</option><option value="quarterly">${t("Quarterly")}</option></select></div>
      ${table ? `<table class="t"><thead><tr><th class="l"></th>${table.periods.map((p) => `<th>${esc(p)}</th>`).join("")}</tr></thead><tbody>${table.rows.map((r) => `<tr><td class="l">${esc(r.label)}</td>${r.values.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="hint-text">${t("Not available for this company.")}</p>`}
      <p class="hint-text">${esc(f.note)} Source: ${esc(f.source || "Nasdaq")}.</p>
    </div></div>`;
  el.querySelector("[data-freq]").value = freq;
  el.querySelector("[data-freq]").onchange = (e) =>
    renderFinancials(el, app, { freq: e.target.value, tab });
  el.querySelectorAll("[data-tab]").forEach(
    (b) => (b.onclick = () => renderFinancials(el, app, { freq, tab: b.dataset.tab })),
  );
}
