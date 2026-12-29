import { askConfirmation, askText } from "../components/confirmation.js";
import { $, icon, chooseColumns } from "../components/ui.js";
import { t } from "../i18n.js";
import { api, esc, fmtPrice, fmtNum, fmtPct } from "../api.js";
import { ruleHtml, bindRules, readRules, compileRules } from "../components/rules.js";
export function screenerPanel(app, bottom, addSymbol) {
  // ======================= SCREENER =======================
  const sc = {
    universe: app.active.cfg.symbol.startsWith("MOEX:") ? "moex" : "crypto",
    rows: [],
    sort: "volume",
    dir: -1,
    filters: {},
    scan: null,
    rule: {
      left: { kind: "ind", id: "rsi", params: { length: 14 }, output: "value" },
      op: "<",
      right: { kind: "value", v: 30 },
    },
    tf: "1D",
  };
  const prefs = app.settings;
  const presets = (app.state.screeners ||= {});
  let request = 0;
  function columns() {
    const moex = sc.universe.startsWith("moex");
    return [
      ["ticker", "Symbol"],
      ["name", "Name"],
      ["price", "Price"],
      ["changePct", "Change %"],
      ["volume", sc.universe === "crypto" ? "Volume (USDT)" : "Volume"],
      ...(["us", "etf"].includes(sc.universe) ? [["marketCap", "Market cap"]] : []),
      ...(sc.universe !== "crypto" ? [["sector", moex ? "Board" : "Sector"]] : []),
      ...(moex
        ? [
            ["lotSize", "Lot"],
            ["minStep", "Price step"],
            ["turnover", "Turnover"],
            ["currency", "Currency"],
          ]
        : []),
    ];
  }
  const visible = () =>
    columns().filter(([key], i) => i === 0 || (prefs.scColumns?.[sc.universe]?.includes(key) ?? i < 6));
  async function loadScreener() {
    const id = ++request;
    const universe = sc.universe;
    $("#scTable").innerHTML = `<div class="pad hint-text">${t("Loading…")}</div>`;
    try {
      const rows = await api.screener(universe);
      if (request !== id) return;
      sc.rows = rows;
      sc.scan = null;
    } catch (e) {
      if (request !== id) return;
      sc.rows = [];
      app.toast(e.message, "err");
    }
    if (sc.rows.length && $("#scTable")) renderScreener();
    else drawScreener();
  }
  function filtered() {
    const f = sc.filters;
    const term = (f.q || "").toLowerCase();
    return sc.rows
      .filter(
        (r) =>
          (!term || `${r.ticker} ${r.name}`.toLowerCase().includes(term)) &&
          (f.minPrice == null || r.price >= f.minPrice) &&
          (f.maxPrice == null || r.price <= f.maxPrice) &&
          (f.minChg == null || r.changePct >= f.minChg) &&
          (f.maxChg == null || r.changePct <= f.maxChg) &&
          (f.minVol == null || r.volume >= f.minVol) &&
          (f.minCap == null || (r.marketCap || 0) >= f.minCap) &&
          (!f.sector || r.sector === f.sector) &&
          (!sc.scan || sc.scan[r.symbol]?.pass),
      )
      .sort(
        (a, b) =>
          sc.dir *
          (typeof a[sc.sort] === "string"
            ? a[sc.sort].localeCompare(b[sc.sort])
            : (a[sc.sort] || 0) - (b[sc.sort] || 0)),
      );
  }
  function renderScreener() {
    const sectors = [...new Set(sc.rows.map((r) => r.sector).filter(Boolean))].sort();
    const n = (k, label, w = 80) =>
      `<label class="field">${t(label)}<input data-f="${k}" type="number" step="any" style="width:${w}px" value="${esc(sc.filters[k] ?? "")}"></label>`;
    bottom.innerHTML = `<div class="screener">
    <div class="sc-bar">
      <select class="in" title="${t("Market")}" id="scU"><option value="crypto">${t("Crypto (USDT pairs)")}</option><option value="us">${t("US stocks")}</option><option value="etf">${t("US ETFs")}</option><option value="india">${t("India (NSE, 100 largest)")}</option><option value="moex">${t("MOEX stocks")}</option><option value="moex-bonds">${t("MOEX bonds")}</option><option value="moex-futures">${t("MOEX futures")}</option><option value="moex-indices">${t("MOEX indices")}</option><option value="moex-currency">${t("MOEX currency")}</option></select>
      <input class="in" placeholder="${t("Search")}" data-f="q" value="${esc(sc.filters.q || "")}" style="width:120px">
      <button id="scFilters" class="btn" aria-expanded="${!!sc.open}">${icon("list-filter")}${t("Filters")}</button>
      <select class="in" id="scPreset"><option value="">${t("Saved filters")}</option>${Object.keys(
        presets,
      )
        .map((n) => `<option value="${esc(n)}">${esc(n)}</option>`)
        .join("")}</select>
      <button class="btn" id="scSave" title="${t("Save filters")}">${icon("save")}</button>
      <button class="btn" id="scRemove" title="${t("Delete")}" ${sc.name ? "" : "disabled"}>${icon("trash-2")}</button>
      <button class="btn" id="scColumns" title="${t("Columns")}">${icon("columns-3")}</button>
      <button class="btn" id="scRefresh">${t("Refresh")}</button>
      <span class="hint-text" id="scCount"></span></div>
      <div id="scAdvanced" class="pad" ${sc.open ? "" : "hidden"}><div class="row-flex">
      ${n("minPrice", "Price from")}${n("maxPrice", "Price to")}${n("minChg", "Change % from", 70)}${n("maxChg", "Change % to", 70)}${n("minVol", "Min volume", 100)}${["us", "etf"].includes(sc.universe) ? n("minCap", "Min market cap", 110) : ""}
      ${sectors.length > 1 ? `<label class="field">${t(sc.universe.startsWith("moex") ? "Board" : "Sector")}<select data-f="sector"><option value="">${t("All")}</option>${sectors.map((s) => `<option value="${esc(s)}" ${s === sc.filters.sector ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>` : ""}
</div>
      <div class="row-flex" style="margin-top:8px"><span class="hint-text">${t("Technical filter:")}</span><div class="rules" id="scRule" style="margin:0">${ruleHtml(sc.rule)}</div><label class="field">${t("On")}<select id="scTf">${["1h", "4h", "1D", "1W"].map((t) => `<option ${t === sc.tf ? "selected" : ""}>${t}</option>`).join("")}</select></label><button class="btn primary" id="scScan" style="align-self:end">${t("Scan top 100")}</button>${sc.scan ? `<button class="btn" id="scClear" style="align-self:end">${t("Clear scan")}</button>` : ""}</div></div>
      <div id="scTable"></div></div>`;
    $("#scFilters").onclick = () => {
      sc.open = !sc.open;
      $("#scAdvanced").hidden = !sc.open;
      $("#scFilters").setAttribute("aria-expanded", sc.open);
    };
    $("#scPreset").value = sc.name || "";
    $("#scPreset").onchange = (e) => {
      const name = e.target.value;
      if (!name) {
        sc.name = "";
        sc.filters = {};
        sc.scan = null;
      } else
        Object.assign(sc, structuredClone(presets[name]), { name, rows: [], scan: null, open: true });
      renderScreener();
    };
    $("#scColumns").onclick = (e) =>
      chooseColumns(
        e.currentTarget,
        columns(),
        visible().map(([k]) => k),
        (keys) => {
          (prefs.scColumns ||= {})[sc.universe] = keys;
          app.persist();
          drawScreener();
        },
      );
    $("#scSave").onclick = async () => {
      const name = await askText(t("Save filters"), sc.name || "");
      if (!name || name in Object.prototype) return;
      if (presets[name] && !await askConfirmation(t("Replace saved configuration?"), "Replace", name)) return;
      const { universe, filters, sort, dir, rule, tf } = sc;
      presets[name] = structuredClone({ universe, filters, sort, dir, rule, tf });
      sc.name = name;
      app.persist();
      renderScreener();
    };
    $("#scRemove").onclick = async () => {
      if (sc.name && await askConfirmation(t("Delete") + " «" + sc.name + "»?")) {
        delete presets[sc.name];
        sc.name = "";
        app.persist();
        renderScreener();
      }
    };
    $("#scU").value = sc.universe;
    $("#scU").onchange = (e) => {
      sc.universe = e.target.value;
      sc.name = "";
      sc.sort = "volume";
      sc.filters = {};
      sc.rows = [];
      sc.scan = null;
      renderScreener();
    };
    bottom.querySelectorAll("[data-f]").forEach((el) => {
      el.oninput = () => {
        const v = el.value.trim();
        sc.filters[el.dataset.f] = v === "" ? null : el.type === "number" ? Number(v) : v;
        drawScreener();
      };
    });
    bindRules($("#scRule"), () => {
      [sc.rule] = readRules($("#scRule"));
    });
    $("#scTf").onchange = (e) => (sc.tf = e.target.value);
    $("#scRule .x")?.remove();
    $("#scRefresh").onclick = loadScreener;
    $("#scClear") &&
      ($("#scClear").onclick = () => {
        sc.scan = null;
        renderScreener();
      });
    $("#scScan").onclick = async () => {
      const id = ++request;
      const [rule] = readRules($("#scRule"));
      sc.rule = rule;
      sc.tf = $("#scTf").value;
      const c = compileRules({ rules: [rule] });
      const prev = sc.scan;
      sc.scan = null;
      const targets = filtered()
        .sort((a, b) => b.volume - a.volume)
        .slice(0, 100)
        .map((r) => r.symbol);
      sc.scan = prev;
      $("#scScan").textContent = `${t("Scanning")} ${targets.length}…`;
      try {
        const res = await api.scan({
          symbols: targets,
          tf: sc.tf,
          indicators: c.indicators,
          rules: c.rules,
        });
        if (id !== request) return;
        sc.scan = Object.fromEntries(res.map((x) => [x.symbol, x]));
        const hits = res.filter((x) => x.pass).length;
        app.toast(`${hits} / ${targets.length}`);
      } catch (e) {
        app.toast(e.message, "err");
      }
      if (id === request && $("#scTable")) renderScreener();
    };
    if (!sc.rows.length) loadScreener();
    else drawScreener();
  }
  function drawScreener() {
    const box = $("#scTable");
    if (!box) return;
    const rows = filtered();
    const cols = visible();
    $("#scCount").textContent = rows.length + " / " + sc.rows.length;
    const sizes = (prefs.scWidths ||= {});
    const width = (k) => Math.min(600, Math.max(58, sizes[k] || (k === "name" ? 205 : 110)));
    function cell(r, key) {
      const v = r[key];
      if (key === "price") return fmtPrice(v);
      if (key === "changePct") return `<span class="${v >= 0 ? "up" : "down"}">${fmtPct(v)}</span>`;
      if (["marketCap", "volume", "turnover"].includes(key)) return fmtNum(v, 0);
      if (key === "ticker") return `<b>${esc(v)}</b>`;
      return esc(v ?? "—");
    }
    const tableWidth = () => cols.reduce((sum, [k]) => sum + width(k), 42);
    box.innerHTML = `<table class="t" style="width:${tableWidth()}px"><colgroup><col style="width:42px">${cols.map(([key]) => `<col data-col="${key}" style="width:${width(key)}px">`).join("")}</colgroup>
    <thead><tr><th></th>${cols.map(([key, label]) => `<th data-k="${key}" class="${["ticker", "name"].includes(key) ? "l" : ""}">${t(label)}${sc.sort === key ? (sc.dir === 1 ? " ↑" : " ↓") : ""}<i data-grip="${key}"></i></th>`).join("")}</tr></thead><tbody></tbody></table>
    <button class="btn small" id="scNext">${t("Show more")}</button>`;
    let count = 0;
    if (!rows.length)
      box.insertAdjacentHTML("beforeend", `<div class="pad muted">${t("No results")}</div>`);
    const next = $("#scNext");
    const page = () => {
      const list = app.state.watchlists[app.state.activeWatchlist];
      $("tbody", box).insertAdjacentHTML(
        "beforeend",
        rows
          .slice(count, count + 300)
          .map(
            (r) =>
              `<tr data-s="${esc(r.symbol)}"><td><button class="add-row" title="${t("Add to watchlist")} · ${esc(app.state.activeWatchlist)}" ${list.includes(r.symbol) ? "disabled" : ""}>${icon(list.includes(r.symbol) ? "check" : "plus")}</button></td>${cols.map(([k]) => `<td class="${["ticker", "name"].includes(k) ? "l" : ""}" title="${esc(r[k])}">${cell(r, k)}</td>`).join("")}</tr>`,
          )
          .join(""),
      );
      count += 300;
      next.hidden = count >= rows.length;
    };
    next.onclick = page;
    page();
    $("thead", box).onpointerdown = (e) => {
      const grip = e.target.closest("[data-grip]");
      if (!grip) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const key = grip.dataset.grip,
        start = width(key);
      grip.onpointermove = (ev) => {
        sizes[key] = Math.max(58, Math.min(600, start + ev.clientX - e.clientX));
        $(`col[data-col="${key}"]`, box).style.width = width(key) + "px";
        $("table", box).style.width = tableWidth() + "px";
      };
      grip.onlostpointercapture = () => {
        grip.onpointermove = null;
        app.persist();
      };
    };
    $("thead", box).onclick = (e) => {
      const k = e.target.closest("th")?.dataset.k;
      if (!k || e.target.closest("[data-grip]")) return;
      sc.dir = sc.sort === k ? -sc.dir : -1;
      sc.sort = k;
      drawScreener();
    };
    $("tbody", box).onclick = async (e) => {
      const sym = e.target.closest("tr")?.dataset.s;
      if (!sym) return;
      const button = e.target.closest(".add-row");
      if (!button) {
        app.setSymbol(sym);
        app.panels.focusChart();
        return;
      }
      button.disabled = true;
      try {
        await addSymbol(sym);
        button.innerHTML = icon("check");
      } catch (err) {
        button.disabled = false;
        app.toast(err.message, "err");
      }
    };
  }
  return { renderScreener };
}
