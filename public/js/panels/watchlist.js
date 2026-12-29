import { askConfirmation, askText } from "../components/confirmation.js";
import { sparkPoints } from "../components/metrics.js";
import { $, icon, menu, chooseColumns } from "../components/ui.js";
import { t } from "../i18n.js";
import { api, esc, fmtPrice, fmtNum, fmtPct, ticker, exchange } from "../api.js";
import { moveSymbol, shownLists } from "../watchlist.js";
import { openSymbolBrowser } from "../symbol-browser.js";
export function watchlistPanel(app, side, paperSymbols) {
  // ======================= WATCHLIST =======================
  const quotes = Object.create(null),
    history = new Map();
  const columns = [
    ["symbol", "Symbol"],
    ["price", "Price"],
    ["change", "Change"],
    ["changePct", "Change %"],
    ["volume", "Volume"],
    ["trend", "Trend"],
  ];
  const settings = app.settings;
  const chosen = () => settings.watchColumns || ["symbol", "price", "changePct"];
  const colors = ["#94a3b8", "#f05260", "#f5b443", "#16b99a", "#3b82f6", "#be91ff"];
  const values = (s) => {
    const q = quotes[s] || {},
      price = app.prices[s] ?? q.price;
    const change =
      q.changePct != null && q.changePct !== -100 && q.price != null
        ? (q.price * q.changePct) / (100 + q.changePct)
        : null;
    return { ...q, price, change, symbol: ticker(s) };
  };
  function rowMenu(anchor, row) {
    const { sym, list } = row.dataset;
    const mark = (i) => {
      (settings.marks ||= {})[sym] = i;
      app.persist();
      drawRows();
    };
    menu(anchor, [
      [
        "Open chart",
        () => {
          app.setSymbol(sym);
          app.panels.focusChart();
        },
        "chart-candlestick",
      ],
      [
        "Create alert",
        () => app.panels.openAlertDialog({ symbol: sym, price: values(sym).price }),
        "bell",
      ],
      [
        "Color label",
        () =>
          menu(
            anchor,
            ["Clear label", "Red", "Yellow", "Green", "Blue", "Purple"].map((label, i) => [
              label,
              () => mark(i),
              settings.marks?.[sym] === i ? "check" : null,
            ]),
          ),
        "bookmark",
      ],
      [
        "Remove",
        () => {
          app.state.watchlists[list] = app.state.watchlists[list].filter((v) => v !== sym);
          app.persist();
          drawRows();
        },
        "trash-2",
      ],
    ]);
  }
  // The chart already holds the qualified symbol, including for offline charts.
  function watchlistActions(symbol) {
    const lists = app.state.watchlists;
    const notify = (name, added) => {
      app.persist();
      drawRows();
      refreshQuotes();
      app.toast(symbol + " · " + t(added ? "Added to watchlist" : "Removed from watchlist") + " «" + name + "»");
    };
    return [
      ...Object.keys(lists).map(name => ({
        label: name,
        checked: lists[name].includes(symbol),
        run() {
          const list = lists[name];
          const added = !list.includes(symbol);
          if (added) list.push(symbol);
          else lists[name] = list.filter(id => id !== symbol);
          notify(name, added);
        },
      })),
      {},
      { label: t("New list"), glyph: "plus", run() {
        const card = app.modal("New list", `
          <p>${esc(symbol)}</p>
          <label class="field">${t("Name for the new list")}<input id="watchlistName" required></label>`, {
          foot: `<button class="btn" data-cancel>${t("Cancel")}</button><button class="btn primary" data-ok>${t("Add")}</button>`,
        });
        const input = $("#watchlistName", card);
        const create = () => {
          const name = input.value.trim();
          input.setCustomValidity(!name ? t("Name for the new list") :
            Object.hasOwn(lists, name) || name in Object.prototype ? t("List name already in use") : "");
          if (!input.reportValidity()) return;
          lists[name] = [symbol];
          app.closeModal();
          if ($("#wlSel")) renderWatchlist();
          notify(name, true);
        };
        $("#modalCard [data-cancel]").onclick = () => app.closeModal();
        $("#modalCard [data-ok]").onclick = create;
        input.onkeydown = e => { if (e.key === "Enter") create(); };
        input.focus();
      } },
    ];
  }
  async function addSymbol(raw, target = app.state.activeWatchlist) {
    const { id } = await api.resolve(raw);
    const list = app.state.watchlists[target];
    if (!list || list.includes(id)) return false;
    list.push(id);
    app.persist();
    drawRows();
    refreshQuotes();
    return true;
  }
  const showAll = () => !!app.state.watchlistShowAll;
  function renderWatchlist() {
    const names = Object.keys(app.state.watchlists);
    side.innerHTML = `<div class="wl-head"><select class="in" id="wlSel"><option value="" ${showAll() ? "selected" : ""}>${t("All lists")}</option>${names.map((n) => `<option ${!showAll() && n === app.state.activeWatchlist ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><button class="btn" id="wlNew" title="${t("New list")}">${icon("list-plus")}</button><button class="btn" id="wlColumns" title="${t("Columns")}">${icon("columns-3")}</button><button class="btn" id="wlDel" title="${t("Delete this list")}">${icon("trash-2")}</button></div>
      <div class="wl-add">
        <input class="in" id="wlAdd" placeholder="${t("Add symbol (Enter)")}" aria-label="${t("Add symbol (Enter)")}">
        <button class="btn" id="wlBrowse" aria-haspopup="dialog">${icon("plus")}${t("Browse")}</button>
      </div><div id="wlRows"></div><div id="wlDetails"></div>`;
    $("#wlColumns").onclick = (e) =>
      chooseColumns(e.currentTarget, columns, chosen(), (keys) => {
        settings.watchColumns = keys;
        settings.watchSort = null;
        app.persist();
        drawRows();
      });
    $("#wlDel").disabled = showAll() || names.length === 1;
    $("#wlBrowse").onclick = () =>
      openSymbolBrowser(app, { listName: app.state.activeWatchlist, onPick: addSymbol });
    $("#wlSel").onchange = (e) => {
      app.state.watchlistShowAll = !e.target.value;
      if (e.target.value) app.state.activeWatchlist = e.target.value;
      app.persist();
      renderWatchlist();
      refreshQuotes();
    };
    $("#wlNew").onclick = async () => {
      const n = await askText(t("Name for the new list"), "", "Add");
      if (!n || app.state.watchlists[n]) return;
      app.state.watchlists[n] = [];
      app.state.watchlistShowAll = false;
      app.state.activeWatchlist = n;
      app.persist();
      renderWatchlist();
    };
    $("#wlDel").onclick = async () => {
      if (names.length < 2) return app.toast("Keep at least one list.");
      if (!await askConfirmation(t("Delete") + " «" + app.state.activeWatchlist + "»?")) return;
      delete app.state.watchlists[app.state.activeWatchlist];
      app.state.activeWatchlist = Object.keys(app.state.watchlists)[0];
      app.persist();
      renderWatchlist();
    };
    $("#wlAdd").onkeydown = async (e) => {
      if (e.key !== "Enter" || !e.target.value.trim()) return;
      try {
        const raw = e.target.value;
        await addSymbol(raw.trim());
        if (e.target.value === raw) e.target.value = "";
      } catch (err) {
        app.toast(err.message, "err");
      }
    };
    const rows = $("#wlRows");
    rows.oncontextmenu = (e) => {
      const row = e.target.closest(".wl-row");
      if (row) {
        e.preventDefault();
        rowMenu(e, row);
      }
    };
    rows.onkeydown = (e) => {
      const row = e.target.closest(".wl-row");
      if (row && e.target === row && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        row.click();
      }
    };
    rows.onclick = (e) => {
      const col = e.target.closest("[data-sort]")?.dataset.sort;
      if (col) {
        const prev = settings.watchSort;
        settings.watchSort =
          prev?.key !== col ? { key: col, dir: 1 } : prev.dir === 1 ? { key: col, dir: -1 } : null;
        app.persist();
        return drawRows();
      }
      const head = e.target.closest(".wl-list-head");
      if (head) {
        if (e.target.closest("[data-fold]")) {
          const name = head.dataset.list,
            folded = settings.folded || [];
          settings.folded = folded.includes(name) ? folded.filter((v) => v !== name) : [...folded, name];
          app.persist();
          return drawRows();
        }
        app.state.activeWatchlist = head.dataset.list;
        app.persist();
        return renderWatchlist();
      }
      const row = e.target.closest(".wl-row");
      if (!row) return;
      if (e.target.closest(".row-options")) return rowMenu(e.target.closest("button"), row);
      app.setSymbol(row.dataset.sym);
      app.panels.focusChart();
    };
    // Drag a row to reorder it, or onto another list (in "All lists") to move it there.
    let dragged = null;
    const clearMarks = () =>
      rows
        .querySelectorAll(".drop-before,.drop-after,.drop-into")
        .forEach((el) => el.classList.remove("drop-before", "drop-after", "drop-into"));
    const target = (e) => {
      const row = e.target.closest(".wl-row");
      if (row) {
        const r = row.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        const next = after ? row.nextElementSibling : row;
        return {
          el: row,
          cls: after ? "drop-after" : "drop-before",
          list: row.dataset.list,
          before: next?.classList.contains("wl-row") ? next.dataset.sym : undefined,
        };
      }
      const sec = e.target.closest(".wl-list");
      return sec && { el: sec, cls: "drop-into", list: sec.dataset.list };
    };
    rows.ondragstart = (e) => {
      const row = e.target.closest(".wl-row");
      if (!row) return;
      dragged = { sym: row.dataset.sym, list: row.dataset.list };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", row.dataset.sym);
      row.classList.add("dragging");
    };
    rows.ondragover = (e) => {
      const t = dragged && target(e);
      if (!t) return;
      e.preventDefault();
      clearMarks();
      t.el.classList.add(t.cls);
    };
    rows.ondragleave = (e) => {
      if (!rows.contains(e.relatedTarget)) clearMarks();
    };
    rows.ondrop = (e) => {
      const t = dragged && target(e);
      clearMarks();
      if (!t) return;
      e.preventDefault();
      if (moveSymbol(app.state.watchlists, dragged.list, dragged.sym, t.list, t.before)) {
        settings.watchSort = null;
        app.persist();
        drawRows();
      }
    };
    rows.ondragend = () => {
      dragged = null;
      clearMarks();
      rows.querySelector(".dragging")?.classList.remove("dragging");
    };
    drawRows();
  }
  function drawRows() {
    const box = $("#wlRows");
    if (!box) return;
    const cur = app.active?.cfg.symbol;
    if ($(".dragging", box)) return;
    const fields = columns.filter(([key]) => chosen().includes(key));
    const sort = settings.watchSort;
    const grid = "minmax(76px,1fr) " + "minmax(74px,auto) ".repeat(fields.length - 1) + "20px";
    function cell(key, s, q) {
      if (key === "symbol")
        return `<strong class="sym" title="${esc(s)}"><i style="background:${colors[settings.marks?.[s]] || "var(--border)"}"></i>${esc(ticker(s))}</strong>`;
      if (key === "trend") {
        const v = history.get(s) || [];
        return v.length < 2
          ? "<span>—</span>"
          : `<svg class="spark ${v.at(-1) >= v[0] ? "up" : "down"}" viewBox="0 0 64 20"><polyline points="${sparkPoints(v)}"/></svg>`;
      }
      const v = q[key],
        change = key.startsWith("change");
      const content =
        key === "volume"
          ? fmtNum(v, 0)
          : key === "changePct"
            ? fmtPct(v)
            : (key === "change" && v > 0 ? "+" : "") + fmtPrice(v);
      return `<span class="${change && v != null ? (v >= 0 ? "up" : "down") : ""}">${content}</span>`;
    }
    const row = (s, l) => {
      const q = values(s);
      return `<div class="wl-row ${s === cur ? "current" : ""}" tabindex="0" draggable="true" data-sym="${esc(s)}" data-list="${esc(l)}">
        ${fields.map(([key]) => cell(key, s, q)).join("")}
        <button class="row-options" title="${t("More")}">${icon("ellipsis")}</button></div>`;
    };
    const lists = app.state.watchlists;
    box.style.setProperty("--columns", grid);
    const sorted = (list) =>
      !sort
        ? list
        : [...list].sort((a, b) => {
            const x = values(a)[sort.key],
              y = values(b)[sort.key];
            if (x == null || y == null) return Number(x == null) - Number(y == null);
            return sort.dir * (typeof x === "string" ? x.localeCompare(y) : x - y);
          });
    box.innerHTML =
      `<div class="watch-grid"><div class="wl-cols">${fields.map(([key, label]) => `<button ${key === "trend" ? "disabled" : `data-sort="${key}"`}>${t(label)}${sort?.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}</button>`).join("")}</div>` +
      shownLists(lists, app.state.activeWatchlist, showAll())
        .map((l) => {
          const folded = showAll() && settings.folded?.includes(l);
          const head = showAll()
            ? `<div class="wl-list-head ${l === app.state.activeWatchlist ? "active" : ""}" data-list="${esc(l)}"><button data-fold aria-expanded="${!folded}" title="${t("Collapse")}">${icon(folded ? "chevron-right" : "chevron-down")}</button> ${esc(l)} <span class="muted">${lists[l].length}</span></div>`
            : "";
          const body = folded
            ? ""
            : sorted(lists[l])
                .map((s) => row(s, l))
                .join("") || `<div class="pad hint-text">${t("Empty list. Add a symbol above.")}</div>`;
          return `<div class="wl-list" data-list="${esc(l)}">${head}${body}</div>`;
        })
        .join("") +
      "</div>";
    const q = values(cur);
    const data = [
      ["Board", q.board],
      ["Lot", q.lotSize],
      ["Price step", q.minStep],
      ["Currency", q.currency],
      ["Volume", fmtNum(q.volume, 0)],
      ["Change", fmtPct(q.changePct)],
    ];
    $("#wlDetails").innerHTML =
      `<div class="quote-head"><strong>${esc(ticker(cur))}</strong><span class="muted">${esc(exchange(cur))}</span><b>${fmtPrice(q.price)}</b></div>
    ${q.name ? `<div class="hint-text">${esc(q.name)}</div>` : ""}
    <div class="quote-info">${data
      .filter(([, v]) => v != null)
      .map(([k, v]) => `<div><span>${t(k)}</span> ${esc(v)}</div>`)
      .join("")}</div>`;
  }
  let refreshing = false;
  async function refreshQuotes() {
    if (refreshing || !navigator.onLine) return;
    const shown = shownLists(app.state.watchlists, app.state.activeWatchlist, showAll()).flatMap(
      (l) => app.state.watchlists[l],
    );
    const syms = [...new Set([...shown, app.active.cfg.symbol, ...paperSymbols()])];
    if (!syms.length) return;
    refreshing = true;
    try {
      const q = await api.quotes(syms);
      Object.assign(quotes, q);
      for (const [s, v] of Object.entries(q))
        if (v.price) {
          app.onPrice(s, v.price);
          history.set(s, [...(history.get(s) || []).slice(-47), v.price]);
        }
      drawRows();
    } catch {
      /* offline */
    } finally {
      refreshing = false;
    }
  }
  window.addEventListener('online', refreshQuotes);
  setInterval(refreshQuotes, 5000);
  refreshQuotes();

  return { renderWatchlist, addSymbol, drawRows, refreshQuotes, watchlistActions };
}
