import { askConfirmation } from "./components/confirmation.js";
import { api, esc, fmtPrice, fmtPct, fmtNum, ticker, exchange } from "./api.js";
import { renderNews, renderSeasonals, renderFinancials } from "./research.js";
import { makeResizable, LIMITS } from "./resize.js";
import { $, css, icon } from "./components/ui.js";
import { t } from "./i18n.js";
import { testerPanel } from "./panels/tester.js";
import { watchlistPanel } from "./panels/watchlist.js";
import { screenerPanel } from "./panels/screener.js";
import { bondsPanel } from "./panels/bonds.js";
import { alertsPanel } from "./panels/alerts.js";
export function initPanels(app, restored) {
  const initial = restored?.panels;
  const side = $("#sideBody"),
    bottom = $("#bottomBody"),
    bottomEl = $("#bottom");
  let sideTab = "watchlist",
    bottomTab = "tester";
  const P = {};
  const redraw = () => {
    if (bottomTab === "heatmap" && !bottomEl.classList.contains("collapsed")) drawHeatmap();
  };
  const setHeight = makeResizable(bottomEl, bottomEl.parentElement, {
    axis: "y",
    key: "qt-bottom-height",
    limits: LIMITS.bottom,
    onResize: redraw,
  });
  const setWidth = makeResizable($(".side"), $(".main"), {
    axis: "x",
    key: "qt-side-width",
    limits: LIMITS.side,
  });

  const narrow = matchMedia("(max-width:900px)");
  function applySide(open = false) {
    const visible = narrow.matches ? open : !app.settings.sideHidden;
    if (!visible) $("#side").classList.remove("bonds-wide");
    $("#side").classList.toggle("hidden", !visible);
    $("#sideToggle").setAttribute("aria-expanded", visible);
  }
  function toggleSide() {
    if (!narrow.matches) {
      app.settings.sideHidden = !app.settings.sideHidden;
      app.persist();
    }
    applySide($("#side").classList.contains("hidden"));
    redraw();
  }
  $("#sideToggle").onclick = $("#closeSide").onclick = toggleSide;
  narrow.addEventListener("change", () => applySide());
  applySide();
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("#modal").classList.contains("hidden")) {
      if ($("#side").classList.contains("bonds-wide")) bonds.expand(false);
      else if (narrow.matches && !$("#side").classList.contains("hidden")) applySide();
      else if (bottomEl.classList.contains("maximized")) maximize(false);
    }
  });
  function maximize(on) {
    bottomEl.classList.toggle("maximized", on);
    $("#bottomMax").innerHTML = icon(on ? "shrink" : "expand");
    $("#bottomMax").setAttribute("aria-pressed", on);
    requestAnimationFrame(redraw);
  }
  $("#bottomMax").onclick = () => {
    if (bottomEl.classList.contains("collapsed")) showBottom(bottomTab);
    maximize(!bottomEl.classList.contains("maximized"));
  };
  P.restore = ({ side, bottom, tab }) => {
    setWidth(side);
    setHeight(bottom);
    applySide();
    P.resetSide();
    maximize(false);
    if (tab) showBottom(tab);
    else bottomEl.classList.add("collapsed");
  };
  P.translate = () => {
    ai?.translate();
    if (sideTab !== "ai") renderSide();
    renderBottom();
  };
  P.focusChart = () => {
    if (narrow.matches) applySide();
    maximize(false);
  };
  // ---------- tabs ----------

  const { renderWatchlist, drawRows, refreshQuotes, addSymbol, watchlistActions } = watchlistPanel(
    app,
    side,
    paperSymbols,
  );
  const bonds = bondsPanel(app, side);
  const { renderAlerts, openAlertDialog } = alertsPanel(app, side, showSide);
  const tester = testerPanel(app, bottom, initial?.tester);
  let ai;
  async function renderAI() {
    try {
      const { assistantPanel } = await import("./ai/panel.js");
      ai ??= assistantPanel(app, api, restored);
      restored = null;
      if (sideTab === "ai") ai.mount(side);
    } catch (e) {
      if (sideTab === "ai") side.textContent = e.message;
    }
  }
  const { renderTester } = tester;
  const { renderScreener } = screenerPanel(app, bottom, addSymbol);
  $("#sideTabs").onclick = (e) => {
    const t = e.target.dataset.tab;
    if (t) showSide(t);
  };
  $("#bottomTabs").onclick = (e) => {
    const t = e.target.closest("[data-tab]")?.dataset.tab;
    if (t) showBottom(t, true);
  };
  $("#bottomToggle").onclick = () => {
    maximize(false);
    bottomEl.classList.toggle("collapsed");
    if (!bottomEl.classList.contains("collapsed")) renderBottom();
  };

  function showSide(t) {
    if (sideTab === "bonds" && t !== "bonds") bonds.leave();
    sideTab = t;
    document
      .querySelectorAll("#sideTabs button")
      .forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
    renderSide();
  }
  function showBottom(t, toggle = false) {
    if (toggle && t === bottomTab && !bottomEl.classList.contains("collapsed")) {
      maximize(false);
      bottomEl.classList.add("collapsed");
      return;
    }
    bottomTab = t;
    bottomEl.classList.remove("collapsed");
    document
      .querySelectorAll("#bottomTabs [data-tab]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
    renderBottom();
  }
  const renderSide = () =>
    ({
      watchlist: renderWatchlist,
      bonds: bonds.mount,
      ai: renderAI,
      alerts: renderAlerts,
      calendar: renderCalendar,
      news: () => renderNews(side, app),
    })[sideTab]();
  const renderBottom = () => {
    tester.cleanup();
    if ($("#edCode")) editorDraft = { code: $("#edCode").value, name: $("#edName").value };
    if (!bottomEl.classList.contains("collapsed"))
      ({
        tester: renderTester,
        screener: renderScreener,
        heatmap: renderHeatmap,
        seasonals: () => renderSeasonals(bottom, app),
        financials: () => renderFinancials(bottom, app),
        paper: renderPaper,
        editor: renderEditor,
      })[bottomTab]();
  };

  // ======================= CALENDAR =======================
  let calFilter = "High",
    calView = "economic",
    calMine = false;
  async function renderCalendar() {
    side.innerHTML = `<div class="pad row-flex"><select class="in" id="calV"><option value="economic">${t("Economic")}</option><option value="earnings">${t("Earnings")}</option><option value="dividends">${t("Dividends")}</option></select><span class="spacer"></span>${
      calView === "economic"
        ? `<select class="in" id="calF"><option value="all">${t("All")}</option><option value="Medium">${t("Medium + high")}</option><option value="High">${t("High impact")}</option></select>`
        : `<label class="hint-text"><input type="checkbox" id="calMine" ${calMine ? "checked" : ""}> ${t("My watchlists")}</label>`
    }</div><div id="calList" class="pad hint-text">${t("Loading…")}</div>`;
    $("#calV").value = calView;
    $("#calV").onchange = (e) => {
      calView = e.target.value;
      renderCalendar();
    };
    if ($("#calF")) {
      $("#calF").value = calFilter;
      $("#calF").onchange = (e) => {
        calFilter = e.target.value;
        renderCalendar();
      };
    }
    if ($("#calMine"))
      $("#calMine").onchange = (e) => {
        calMine = e.target.checked;
        renderCalendar();
      };
    const list = $("#calList");
    const dayHead = (label) => `<h4 class="pad" style="margin:0;padding-bottom:0">${esc(label)}</h4>`;
    const fmtDay = (iso) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString(document.documentElement.lang, {
        weekday: "long",
        day: "numeric",
        month: "short",
      });
    const mine = new Set(Object.values(app.state.watchlists || {}).flat());
    try {
      if (calView === "economic") {
        const rows = await api.calendar();
        const keep = (r) =>
          calFilter === "all" ||
          r.impact === "High" ||
          (calFilter === "Medium" && r.impact === "Medium");
        let day = "";
        list.className = "";
        list.innerHTML =
          rows
            .filter(keep)
            .map((r) => {
              const d = new Date(r.date);
              const label = d.toLocaleDateString(document.documentElement.lang, {
                weekday: "long",
                day: "numeric",
                month: "short",
              });
              const head = label !== day ? dayHead((day = label)) : "";
              return `${head}<div class="card"><div class="top"><span><b>${esc(r.country)}</b> ${esc(r.title)}</span><span class="impact-${esc(r.impact)}">${esc(t(r.impact))}</span></div><div class="sub">${d.toLocaleTimeString(document.documentElement.lang, { hour: "2-digit", minute: "2-digit" })}${r.forecast ? ` · ${t("forecast")} ${esc(r.forecast)}` : ""}${r.previous ? ` · ${t("previous")} ${esc(r.previous)}` : ""}</div></div>`;
            })
            .join("") ||
          `<div class="pad hint-text">${t("Nothing at this impact level this week.")}</div>`;
        return;
      }
      const rows = (await api.info[calView](5)).filter(
        (r) => !calMine || mine.has(r.symbol),
      );
      rows.sort(
        (x, y) =>
          x.date.localeCompare(y.date) ||
          mine.has(y.symbol) - mine.has(x.symbol) ||
          (y.marketCap || 0) - (x.marketCap || 0),
      );
      let day = "";
      list.className = "";
      list.innerHTML =
        rows
          .slice(0, 250)
          .map((r) => {
            const head = r.date !== day ? dayHead(fmtDay((day = r.date))) : "";
            const star = mine.has(r.symbol)
              ? ` <span class="up" title="${t("On your watchlist")}">●</span>`
              : "";
            const sub =
              calView === "earnings"
                ? `${esc(r.when)}${r.epsForecast ? ` · ${t("EPS forecast")} ${esc(r.epsForecast)}` : ""}${r.lastYearEps ? ` · ${t("last year")} ${esc(r.lastYearEps)}` : ""}${r.marketCap ? ` · ${t("cap")} ${fmtNum(r.marketCap)}` : ""}`
                : `${r.amount != null ? `${fmtPrice(r.amount)} ${t("a share")}` : ""}${r.payDate ? ` · ${t("paid")} ${esc(r.payDate)}` : ""}${r.annual ? ` · ${fmtPrice(r.annual)} ${t("a year")}` : ""}`;
            return `${head}<div class="card cal-row" data-sym="${esc(r.symbol)}" style="cursor:pointer"><div class="top"><span><b>${esc(r.ticker)}</b>${star} <span class="muted">${esc((r.name || "").slice(0, 34))}</span></span></div><div class="sub">${sub}</div></div>`;
          })
          .join("") ||
        `<div class="pad hint-text">${t(calMine ? "None of your watchlist symbols in the next five trading days." : "Nothing listed for the next five trading days.")}</div>`;
      list.onclick = (e) => {
        const row = e.target.closest(".cal-row");
        if (row) app.setSymbol(row.dataset.sym);
      };
    } catch (e) {
      list.textContent = t(e.message);
    }
  }

  // ======================= HEATMAP =======================
  const hm = { universe: app.active.cfg.symbol.startsWith("MOEX:") ? "moex" : "us", size: "marketCap" };
  async function renderHeatmap() {
    bottom.innerHTML = `<div class="pad row-flex"><label class="field">${t("Market")}<select id="hmU"><option value="us">${t("US stocks (200 largest)")}</option><option value="crypto">${t("Crypto (100 most traded)")}</option><option value="moex">${t("MOEX stocks (100 most traded)")}</option></select></label><label class="field">${t("Size by")}<select id="hmS"><option value="marketCap">${t("Market cap")}</option><option value="volume">${t("Volume")}</option></select></label><span class="hint-text" style="align-self:end">${t("Colour = today's change. Click a tile to open its chart.")}</span></div><div class="heatmap-wrap" style="height:calc(100% - 64px)"><canvas id="hmC"></canvas></div>`;
    $("#hmU").value = hm.universe;
    $("#hmS").value = hm.size;
    $("#hmU").onchange = (e) => {
      hm.universe = e.target.value;
      renderHeatmap();
    };
    $("#hmS").onchange = (e) => {
      hm.size = e.target.value;
      drawHeatmap();
    };
    try {
      const universe = hm.universe;
      const rows = await api.screener(universe);
      if (universe !== hm.universe) return;
      hm.rows =
        hm.universe === "us"
          ? rows
              .filter((r) => r.marketCap > 0)
              .sort((a, b) => b.marketCap - a.marketCap)
              .slice(0, 200)
          : rows.sort((a, b) => (b.turnover ?? b.volume) - (a.turnover ?? a.volume)).slice(0, 100);
      drawHeatmap();
    } catch (e) {
      app.toast(e.message, "err");
    }
  }
  function squarify(items, x, y, w, h) {
    const out = [];
    let rest = items.filter((i) => i.value > 0);
    const total = rest.reduce((a, i) => a + i.value, 0);
    if (!total) return out;
    const scale = (w * h) / total;
    let rx = x,
      ry = y,
      rw = w,
      rh = h;
    while (rest.length) {
      const short = Math.min(rw, rh);
      const row = [];
      let best = Infinity;
      for (const it of rest) {
        const test = [...row, it];
        const s = test.reduce((a, i) => a + i.value * scale, 0);
        const max = Math.max(...test.map((i) => i.value * scale)),
          min = Math.min(...test.map((i) => i.value * scale));
        const worst = Math.max((short * short * max) / (s * s), (s * s) / (short * short * min));
        if (worst > best) break;
        best = worst;
        row.push(it);
      }
      const area = row.reduce((a, i) => a + i.value * scale, 0);
      const thick = area / short;
      let off = 0;
      for (const it of row) {
        const len = (it.value * scale) / thick;
        if (rw >= rh) out.push({ ...it, x: rx, y: ry + off, w: thick, h: len });
        else out.push({ ...it, x: rx + off, y: ry, w: len, h: thick });
        off += len;
      }
      if (rw >= rh) {
        rx += thick;
        rw -= thick;
      } else {
        ry += thick;
        rh -= thick;
      }
      rest = rest.slice(row.length);
    }
    return out;
  }
  function drawHeatmap() {
    const c = $("#hmC");
    if (!c || !hm.rows) return;
    const dpr = window.devicePixelRatio || 1,
      W = c.clientWidth,
      H = c.clientHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);
    const cap = hm.universe === "us" ? 3 : 8;
    const color = (ch) => {
      const t = Math.max(-1, Math.min(1, ch / cap));
      const base = [66, 69, 80],
        up = [8, 153, 129],
        dn = [242, 54, 69];
      const tgt = t >= 0 ? up : dn,
        k = Math.abs(t);
      return `rgb(${base.map((b, i) => Math.round(b + (tgt[i] - b) * k)).join(",")})`;
    };
    const val = (r) =>
      Math.max(
        1,
        hm.size === "volume"
          ? (r.turnover ?? r.volume * (hm.universe === "us" ? r.price : 1))
          : r.marketCap || r.turnover || r.volume,
      );
    let tiles = [];
    if (hm.universe === "us") {
      const bySector = {};
      for (const r of hm.rows) (bySector[r.sector || "Other"] ||= []).push(r);
      const groups = Object.entries(bySector)
        .map(([name, rs]) => ({
          name,
          value: rs.reduce((a, r) => a + val(r), 0),
          rs,
        }))
        .sort((a, b) => b.value - a.value);
      for (const g of squarify(groups, 0, 0, W, H)) {
        const inner = squarify(
          g.rs.map((r) => ({ ...r, value: val(r) })).sort((a, b) => b.value - a.value),
          g.x + 1,
          g.y + 14,
          g.w - 2,
          g.h - 15,
        );
        tiles.push(...inner);
        ctx.fillStyle = css("--panel");
        ctx.fillRect(g.x, g.y, g.w, g.h);
        ctx.fillStyle = css("--muted");
        ctx.font = "600 10px -apple-system, Segoe UI, sans-serif";
        ctx.textBaseline = "top";
        if (g.w > 50) ctx.fillText(g.name.toUpperCase().slice(0, Math.floor(g.w / 7)), g.x + 4, g.y + 2);
      }
    } else
      tiles = squarify(
        hm.rows.map((r) => ({ ...r, value: val(r) })).sort((a, b) => b.value - a.value),
        0,
        0,
        W,
        H,
      );
    for (const t of tiles) {
      ctx.fillStyle = color(t.changePct);
      ctx.fillRect(t.x + 0.5, t.y + 0.5, t.w - 1, t.h - 1);
      if (t.w > 34 && t.h > 22) {
        const fs = Math.max(10, Math.min(22, Math.sqrt(t.w * t.h) / 5));
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${fs}px -apple-system, Segoe UI, sans-serif`;
        ctx.fillText(
          t.ticker.replace(/USDT$/, ""),
          t.x + t.w / 2,
          t.y + t.h / 2 - (t.h > 40 ? fs * 0.45 : 0),
        );
        if (t.h > 40) {
          ctx.font = `${fs * 0.75}px -apple-system, Segoe UI, sans-serif`;
          ctx.fillText(fmtPct(t.changePct), t.x + t.w / 2, t.y + t.h / 2 + fs * 0.6);
        }
        ctx.textAlign = "left";
      }
    }
    hm.tiles = tiles;
    let tip = document.querySelector(".tip");
    c.onmousemove = (e) => {
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const tile = tiles.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
      if (!tile) {
        tip?.remove();
        tip = null;
        return;
      }
      if (!tip) {
        tip = document.createElement("div");
        tip.className = "tip";
        document.body.appendChild(tip);
      }
      tip.innerHTML = `<b>${esc(tile.ticker)}</b> ${esc(tile.name || "")}<br>${fmtPrice(tile.price)} <span class="${tile.changePct >= 0 ? "up" : "down"}">${fmtPct(tile.changePct)}</span>${tile.marketCap ? `<br>${t("Market cap")} ${fmtNum(tile.marketCap)}` : ""}`;
      tip.style.left = `${e.clientX + 14}px`;
      tip.style.top = `${e.clientY + 14}px`;
    };
    c.onmouseleave = () => {
      tip?.remove();
      tip = null;
    };
    c.onclick = (e) => {
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const t = tiles.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
      if (t) app.setSymbol(t.symbol);
    };
  }
  window.addEventListener("resize", () => {
    if (bottomTab === "heatmap") drawHeatmap();
  });

  // ======================= PAPER TRADING =======================
  // While the active chart is in bar replay, paper trading uses a separate practice account that
  // fills at the replayed bar's prices, so replay trades never mix with the live paper account.
  const replayPane = () => (app.active?.replay ? app.active : null);
  const freshAccount = () => ({
    initial: 100000,
    cash: 100000,
    feePct: 0.05,
    positions: {},
    orders: [],
    history: [],
  });
  const paper = () => (replayPane() ? (app.state.replayPaper ||= freshAccount()) : livePaper());
  const livePaper = () =>
    (app.state.paper ||= {
      initial: 100000,
      cash: 100000,
      feePct: 0.05,
      positions: {},
      orders: [],
      history: [],
    });
  const price = (s) => {
    const rp = replayPane();
    if (rp && s === rp.cfg.symbol) return rp.bars[rp.replay.index]?.close;
    if (rp || !navigator.onLine || (app.active?.cachedAt && s === app.active.cfg.symbol)) return null;
    return app.prices[s];
  };
  function paperSymbols() {
    const p = app.state.paper;
    return p ? [...Object.keys(p.positions), ...p.orders.map((o) => o.symbol)] : [];
  }
  function fill(sym, side, qty, px, note = "", acct = null) {
    const p = acct || paper();
    const rp = acct ? null : replayPane();
    const signed = side === "buy" ? qty : -qty;
    const pos = p.positions[sym] || { qty: 0, avg: 0 };
    const fee = Math.abs(qty * px) * (p.feePct / 100);
    let realized = 0;
    if (pos.qty !== 0 && Math.sign(pos.qty) !== Math.sign(signed)) {
      const closing = Math.sign(signed) * Math.min(Math.abs(signed), Math.abs(pos.qty));
      realized = -closing * (px - pos.avg);
    }
    const nq = pos.qty + signed;
    if (nq === 0) delete p.positions[sym];
    else if (pos.qty === 0 || Math.sign(nq) !== Math.sign(pos.qty))
      p.positions[sym] = { qty: nq, avg: px };
    else if (Math.sign(signed) === Math.sign(pos.qty))
      p.positions[sym] = {
        qty: nq,
        avg: (pos.qty * pos.avg + signed * px) / nq,
      };
    else p.positions[sym] = { qty: nq, avg: pos.avg };
    p.cash -= signed * px + fee;
    p.history.unshift({
      time: rp ? rp.bars[rp.replay.index].time * 1000 : Date.now(),
      symbol: sym,
      side,
      qty,
      price: px,
      fee,
      realized: realized - fee,
      note,
    });
    p.history = p.history.slice(0, 500);
    app.persist();
    app.toast(`${t("Paper trading")} · ${t(side)} ${fmtNum(qty, 4)} ${ticker(sym)} · ${fmtPrice(px)}`);
  }
  function checkOrders(sym, px) {
    const p = app.state.paper;
    if (!p?.orders.length) return;
    let changed = false;
    for (const o of [...p.orders]) {
      if (o.symbol !== sym) continue;
      const hit =
        o.type === "limit"
          ? o.side === "buy"
            ? px <= o.price
            : px >= o.price
          : o.side === "buy"
            ? px >= o.price
            : px <= o.price;
      if (!hit) continue;
      p.orders = p.orders.filter((x) => x !== o && (!o.oco || x.oco !== o.oco));
      fill(sym, o.side, o.qty, o.type === "limit" ? o.price : px, o.note || `${o.type} order`, p);
      changed = true;
    }
    if (changed && bottomTab === "paper") renderPaper();
  }
  app.priceListeners.add((sym, px) => {
    checkOrders(sym, px);
    if (
      bottomTab === "paper" &&
      !bottomEl.classList.contains("collapsed") &&
      app.state.paper?.positions[sym]
    )
      drawPaperNumbers();
  });
  function equity() {
    const p = paper();
    return (
      p.cash +
      Object.entries(p.positions).reduce((a, [s, pos]) => a + pos.qty * (price(s) ?? pos.avg), 0)
    );
  }
  function drawPaperNumbers() {
    const p = paper();
    const eq = equity();
    const el = $("#ppEq");
    if (el) {
      el.innerHTML = `<div class="stat"><div class="k">${t("Equity")}</div><div class="v">${fmtPrice(eq)}</div></div><div class="stat"><div class="k">${t("Cash")}</div><div class="v">${fmtPrice(p.cash)}</div></div><div class="stat"><div class="k">${t("Total P&amp;L")}</div><div class="v ${eq >= p.initial ? "up" : "down"}">${fmtPrice(eq - p.initial)} (${fmtPct(((eq - p.initial) / p.initial) * 100)})</div></div>`;
    }
    const pos = $("#ppPos");
    if (pos) {
      pos.innerHTML =
        Object.entries(p.positions)
          .map(([s, x]) => {
            const px = price(s) ?? x.avg,
              pnl = x.qty * (px - x.avg);
            return `<tr data-s="${esc(s)}"><td><b>${esc(ticker(s))}</b></td><td>${t(x.qty > 0 ? "Long" : "Short")}</td><td>${fmtNum(Math.abs(x.qty), 4)}</td><td>${fmtPrice(x.avg)}</td><td>${fmtPrice(px)}</td><td class="${pnl >= 0 ? "up" : "down"}">${fmtPrice(pnl)} (${fmtPct(((px - x.avg) / x.avg) * 100 * Math.sign(x.qty))})</td><td><button class="btn small" data-close="${esc(s)}">${t("Close")}</button></td></tr>`;
          })
          .join("") || `<tr><td colspan="7" class="l muted">${t("No open positions.")}</td></tr>`;
    }
  }
  function orderPrice(symbol) {
    const pane = app.active;
    if (replayPane()) return price(symbol);
    if (!navigator.onLine || pane?.cachedAt || pane?.loading) return null;
    return price(symbol) ?? pane?.bars.at(-1)?.close;
  }
  function renderPaper() {
    const p = paper();
    const sym = app.active?.cfg.symbol || "";
    const px = orderPrice(sym);
    bottom.innerHTML = `<div class="tester"><div class="left">
      <h4 style="margin-top:0">${t("Order ticket")} · ${esc(ticker(sym))} ${px ? `<span class="muted">${fmtPrice(px)}</span>` : ""}</h4>
      <div class="row-flex"><label class="field">${t("Type")}<select id="ppType"><option value="market">${t("Market order")}</option><option value="limit">${t("Limit")}</option><option value="stop">${t("Stop")}</option></select></label><label class="field">${t("Price")}<input id="ppPrice" type="number" step="any" value="${px ? Number(px.toPrecision(6)) : ""}" style="width:110px"></label><label class="field">${t("Amount")} (${exchange(sym) === "MOEX" ? t("quote units") : "$"})<input id="ppAmt" type="number" step="any" value="1000" style="width:100px"></label></div>
      <div class="row-flex" style="margin-top:6px"><label class="field">${t("Stop loss % (optional)")}<input id="ppSl" type="number" step="any" style="width:90px"></label><label class="field">${t("Take profit % (optional)")}<input id="ppTp" type="number" step="any" style="width:90px"></label></div>
      <div class="row-flex" style="margin-top:10px"><button class="btn primary" id="ppBuy" style="background:var(--up);border-color:var(--up)">${t("Buy")}</button><button class="btn primary" id="ppSell" style="background:var(--down);border-color:var(--down)">${t("Sell / short")}</button></div>
      <h4>${t("Account")}</h4><div class="row-flex"><label class="field">${t("Starting balance")}<input id="ppInit" type="number" value="${p.initial}" style="width:110px"></label><label class="field">${t("Fee % per trade")}<input id="ppFee" type="number" step="any" value="${p.feePct}" style="width:80px"></label><button class="btn danger" id="ppReset" style="align-self:end">${t("Reset account")}</button></div>
      <p class="hint-text">${t(replayPane() ? "Replay uses a separate practice account. Advance the replay to fill orders." : "Paper trades use simulated fills. No real orders are sent.")}</p>
    </div><div class="right"><div class="stats" id="ppEq"></div>
      <h4>${t("Positions")}</h4><table class="t"><thead><tr><th>${t("Symbol")}</th><th>${t("Side")}</th><th>${t("Qty")}</th><th>${t("Avg price")}</th><th>${t("Last")}</th><th>P&amp;L</th><th></th></tr></thead><tbody id="ppPos"></tbody></table>
      <h4>${t("Working orders")}</h4><table class="t"><thead><tr><th>${t("Symbol")}</th><th>${t("Side")}</th><th>${t("Type")}</th><th>${t("Price")}</th><th>${t("Qty")}</th><th></th></tr></thead><tbody>${p.orders.map((o) => `<tr><td><b>${esc(ticker(o.symbol))}</b></td><td>${esc(t(o.side))}</td><td>${esc(t(o.type))}${o.oco ? " (bracket)" : ""}</td><td>${fmtPrice(o.price)}</td><td>${fmtNum(o.qty, 4)}</td><td><button class="btn small" data-cancel="${o.id}">${t("Cancel")}</button></td></tr>`).join("") || `<tr><td colspan="6" class="l muted">${t("None.")}</td></tr>`}</tbody></table>
      <h4>${t("History")}</h4><table class="t"><thead><tr><th>${t("Time")}</th><th>${t("Symbol")}</th><th>${t("Side")}</th><th>${t("Qty")}</th><th>${t("Price")}</th><th>${t("Realised")}</th></tr></thead><tbody>${p.history
        .slice(0, 100)
        .map(
          (h) =>
            `<tr><td>${new Date(h.time).toLocaleString(document.documentElement.lang)}</td><td>${esc(ticker(h.symbol))}</td><td>${esc(t(h.side))}</td><td>${fmtNum(h.qty, 4)}</td><td>${fmtPrice(h.price)}</td><td class="${h.realized >= 0 ? "up" : "down"}">${h.realized ? fmtPrice(h.realized) : ""}</td></tr>`,
        )
        .join("")}</tbody></table>
    </div></div>`;
    drawPaperNumbers();
    const place = async (side) => {
      const type = $("#ppType").value,
        amt = Number($("#ppAmt").value);
      let cur = orderPrice(sym);
      if (!cur && navigator.onLine && !replayPane()) {
        try {
          cur = (await api.quotes([sym]))[sym]?.price;
        } catch {
          /* none */
        }
      }
      if (!cur || !(amt > 0)) return app.toast("Need a live price and an amount.", "err");
      const qty = amt / cur;
      const sl = Number($("#ppSl").value),
        tp = Number($("#ppTp").value);
      const entry = type === "market" ? cur : Number($("#ppPrice").value);
      const exitSide = side === "buy" ? "sell" : "buy",
        dir = side === "buy" ? 1 : -1;
      const addBracket = () => {
        const oco = sl > 0 && tp > 0 ? `oco${Date.now()}` : null;
        if (sl > 0)
          paper().orders.push({
            id: `o${Date.now()}s`,
            symbol: sym,
            side: exitSide,
            type: "stop",
            price: entry * (1 - (dir * sl) / 100),
            qty,
            oco,
            note: "stop loss",
          });
        if (tp > 0)
          paper().orders.push({
            id: `o${Date.now()}t`,
            symbol: sym,
            side: exitSide,
            type: "limit",
            price: entry * (1 + (dir * tp) / 100),
            qty,
            oco,
            note: "take profit",
          });
      };
      if (type === "market") {
        fill(sym, side, qty, cur);
        addBracket();
      } else {
        if (!(entry > 0)) return app.toast("Set a price for the order.", "err");
        paper().orders.push({
          id: `o${Date.now()}`,
          symbol: sym,
          side,
          type,
          price: entry,
          qty: amt / entry,
        });
        addBracket();
        app.toast(`${t("Order placed")} · ${t(type)} · ${t(side)}`);
      }
      app.persist();
      renderPaper();
      refreshQuotes();
    };
    $("#ppBuy").onclick = () => place("buy");
    $("#ppSell").onclick = () => place("sell");
    $("#ppReset").onclick = async () => {
      const target = replayPane();
      if (!await askConfirmation(t("Reset the paper account? Positions, orders and history are cleared."), "Reset")) return;
      if (target !== replayPane()) return;
      app.state[target ? "replayPaper" : "paper"] = {
        initial: Number($("#ppInit").value) || 100000,
        cash: Number($("#ppInit").value) || 100000,
        feePct: Number($("#ppFee").value) || 0,
        positions: {},
        orders: [],
        history: [],
      };
      app.persist();
      renderPaper();
    };
    $("#ppFee").onchange = (e) => {
      paper().feePct = Number(e.target.value) || 0;
      app.persist();
    };
    bottom.onclick = (e) => {
      const close = e.target.closest("[data-close]")?.dataset.close;
      if (close) {
        const pos = paper().positions[close];
        const px2 = price(close);
        if (!px2) return app.toast("Need a live price and an amount.", "err");
        fill(close, pos.qty > 0 ? "sell" : "buy", Math.abs(pos.qty), px2, "closed");
        paper().orders = paper().orders.filter((o) => o.symbol !== close);
        app.persist();
        renderPaper();
      }
      const cancel = e.target.closest("[data-cancel]")?.dataset.cancel;
      if (cancel) {
        paper().orders = paper().orders.filter((o) => o.id !== cancel);
        app.persist();
        renderPaper();
      }
    };
  }

  // ======================= INDICATOR EDITOR =======================
  const TEMPLATE = `export default {
  name: 'EMA ribbon squeeze',
  overlay: true, // true = drawn on the price chart, false = its own pane
  inputs: [
    { key: 'fast', label: 'Fast EMA', type: 'int', default: 8 },
    { key: 'slow', label: 'Slow EMA', type: 'int', default: 34 },
  ],
  outputs: [
    { key: 'fast', label: 'Fast', kind: 'line', color: '#26a69a' },
    { key: 'slow', label: 'Slow', kind: 'line', color: '#ef5350' },
  ],
  // bars: [{ time, open, high, low, close, volume }], p: your inputs,
  // ta: sma, ema, rma, wma, hma, rsi, atr, stdev, highest, lowest, crossover, crossunder, source, compute(...)
  calc(bars, p, ta) {
    const close = ta.source(bars, 'close');
    const fast = ta.ema(close, p.fast), slow = ta.ema(close, p.slow);
    const up = ta.crossover(fast, slow);
    return {
      fast,
      slow,
      markers: bars.filter((b, i) => up[i]).map((b) => ({ time: b.time, position: 'belowBar', shape: 'arrowUp', color: '#26a69a', text: 'Cross' })),
    };
  },
};
`;
  let editorDraft = initial?.editor || null;
  let cleanDraft = { code: TEMPLATE, name: "EMA ribbon squeeze" };
  P.openIndicatorDraft = (name, code) => {
    const current = $("#edCode") ? { code: $("#edCode").value, name: $("#edName").value } : editorDraft;
    if (current && (current.code !== cleanDraft.code || current.name !== cleanDraft.name))
      throw new Error(t("Save or discard the current editor draft first."));
    edFile = null;
    editorDraft = { name, code };
    if ($("#edCode")) {
      $("#edName").value = name;
      $("#edCode").value = code;
    }
    showBottom("editor");
  };
  let edFile = null;
  const edListHtml = (list) =>
    list
      .map(
        (c) =>
          `<div class="card" data-file="${esc(c.file)}"><div class="top"><span>${esc(c.file)}</span><span class="row-flex"><button class="btn small" data-act="open">${t("Edit")}</button><button class="btn small" data-act="add">${t("Add to chart")}</button><button class="btn small danger" data-act="del">${t("Delete")}</button></span></div>${c.error ? `<div class="sub down" style="white-space:pre-line">${esc(c.error)}</div>` : ""}</div>`,
      )
      .join("") || `<p class="hint-text">${t("None yet.")}</p>`;
  async function renderEditor() {
    let list = [];
    try {
      list = await api.custom.list();
    } catch {
      /* none */
    }
    if (bottomTab !== "editor") return;
    bottom.innerHTML = `<div class="tester"><div class="left"><div class="row-flex"><button class="btn primary" id="edNew">${t("New indicator")}</button></div>
      <h4>${t("Your indicators")}</h4><div id="edList">${edListHtml(list)}</div>
      <p class="hint-text">${t("Indicators run in your browser and can access site data. Use only code you trust.")}</p></div>
      <div class="right"><div class="row-flex"><input class="in" id="edName" placeholder="${t("Indicator name")}" style="flex:1"><button class="btn" id="edSave">${t("Save")}</button><button class="btn primary" id="edSaveAdd">${t("Save and add to chart")}</button></div><textarea class="in" id="edCode" spellcheck="false" style="flex:1;min-height:220px"></textarea><div id="edErr" class="down" style="white-space:pre-line"></div></div></div>`;
    const code = $("#edCode");
    code.value = editorDraft?.code ?? TEMPLATE;
    $("#edName").value = editorDraft?.name ?? "EMA ribbon squeeze";
    code.onkeydown = (e) => {
      if (e.key !== "Tab") return;
      e.preventDefault();
      const s = code.selectionStart;
      code.setRangeText("  ", s, code.selectionEnd, "end");
    };
    $("#edNew").onclick = () => {
      edFile = null;
      code.value = TEMPLATE.replace("'EMA ribbon squeeze'", "'My indicator'");
      $("#edName").value = "My indicator";
      cleanDraft = { name: $("#edName").value, code: code.value };
    };
    const save = async (add) => {
      $("#edErr").textContent = "";
      const name = $("#edName").value.trim() || "indicator";
      let src = code.value;
      try {
        const r = await api.custom.save(name, src);
        const def = await app.importCustom(r.file);
        if (!def) throw new Error("Saved, but the browser could not load it. Check the code.");
        app.toast(`${t("File saved")} · ${r.file}`);
        if (add) app.active.addIndicator(def.id);
        else app.panes.forEach((p) => p.render(false));
        edFile = r.file;
        cleanDraft = { name: $("#edName").value, code: src };
        renderEditorList();
      } catch (e) {
        $("#edErr").textContent = e.message;
      }
    };
    $("#edSave").onclick = () => save(false);
    $("#edSaveAdd").onclick = () => save(true);
    $("#edList").onclick = async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const file = btn.closest("[data-file]").dataset.file;
      if (btn.dataset.act === "open") {
        code.value = await api.custom.source(file);
        $("#edName").value = file.replace(/\.js$/, "").replace(/-/g, " ");
        edFile = file;
        cleanDraft = { name: $("#edName").value, code: code.value };
      }
      if (btn.dataset.act === "add") {
        const def = await app.importCustom(file);
        if (def) app.active.addIndicator(def.id);
      }
      if (btn.dataset.act === "del" && await askConfirmation(`${t("Delete")} ${file}?`)) {
        await api.custom.erase(file);
        renderEditor();
      }
    };
  }
  const renderEditorList = async () => {
    const box = $("#edList");
    if (box) box.innerHTML = edListHtml(await api.custom.list().catch(() => []));
  };

  // Limit and stop orders in the replay account fill when a replayed bar's range reaches them.
  function checkReplayOrders(pane, bar) {
    const p = app.state.replayPaper;
    if (!p?.orders.length) return;
    for (const o of [...p.orders]) {
      if (o.symbol !== pane.cfg.symbol) continue;
      let px = null;
      if (o.type === "limit" && o.side === "buy" && bar.low <= o.price) px = Math.min(o.price, bar.open);
      if (o.type === "limit" && o.side === "sell" && bar.high >= o.price)
        px = Math.max(o.price, bar.open);
      if (o.type === "stop" && o.side === "buy" && bar.high >= o.price) px = Math.max(o.price, bar.open);
      if (o.type === "stop" && o.side === "sell" && bar.low <= o.price) px = Math.min(o.price, bar.open);
      if (px == null) continue;
      p.orders = p.orders.filter((x) => x !== o && (!o.oco || x.oco !== o.oco));
      fill(o.symbol, o.side, o.qty, px, o.note || `${o.type} order`);
    }
  }
  let paperRenderAt = 0;
  P.onReplayBar = (pane, bar) => {
    if (pane !== app.active || !bar) return;
    checkReplayOrders(pane, bar);
    if (
      bottomTab === "paper" &&
      !bottomEl.classList.contains("collapsed") &&
      Date.now() - paperRenderAt > 250
    ) {
      paperRenderAt = Date.now();
      renderPaper();
    }
  };
  P.onReplayChange = () => {
    if (bottomTab === "paper" && !bottomEl.classList.contains("collapsed")) renderPaper();
  };

  // ---------- hooks for the app ----------
  P.readStrategy = tester.readTester;
  P.openStrategyDraft = (strategy) => {
    showBottom("tester");
    tester.applyStrategy(strategy);
    return tester.readTester();
  };
  P.saveStrategy = tester.saveStrategy;
  P.showBottom = showBottom;
  P.addSymbol = addSymbol;
  P.watchlistActions = watchlistActions;
  P.onPaneLoading = tester.changedPane;
  P.resetSide = () => {
    showSide("watchlist");
    refreshQuotes();
  };
  P.openAlertDialog = openAlertDialog;
  let lastSymbol = null;
  P.onActiveChange = () => {
    ai?.refresh();
    tester.changedPane();
    if (sideTab === "watchlist") drawRows();
    const sym = app.active?.cfg.symbol;
    if (sym !== lastSymbol) {
      lastSymbol = sym;
      if (sideTab === "news") renderNews(side, app);
      if (!bottomEl.classList.contains("collapsed") && bottomTab === "seasonals")
        renderSeasonals(bottom, app);
      if (!bottomEl.classList.contains("collapsed") && bottomTab === "financials")
        renderFinancials(bottom, app);
    }
    if (bottomTab === "paper" && !bottomEl.classList.contains("collapsed")) renderPaper();
  };
  P.onAlertFired = () => {
    if (sideTab === "alerts") renderAlerts();
  };
  P.onTheme = () => {
    renderBottom();
  };
  P.snapshot = () => ({
    sideTab, bottomTab,
    collapsed: bottomEl.classList.contains("collapsed"),
    maximized: bottomEl.classList.contains("maximized"),
    sideWidth: parseInt($("#side").style.width, 10) || LIMITS.side.fallback,
    bottomHeight: parseInt(bottomEl.style.height, 10) || LIMITS.bottom.fallback,
    tester: tester.snapshot(),
    editor: $("#edCode") ? { name: $("#edName").value, code: $("#edCode").value } : editorDraft,
    views: app.panes.map(p => p.tabs.snapshotViews()),
  });
  P.chatSnapshot = () => ai?.chatSnapshot() ?? { live: restored?.temporary, active: restored?.active };
  showSide(initial?.sideTab || "watchlist");
  if (initial) {
    bottomTab = initial.bottomTab;
    if (initial.collapsed) bottomEl.classList.add("collapsed");
    else {
      showBottom(bottomTab);
      if (initial.maximized) maximize(true);
    }
  }
  return P;
}
