import { t } from "./i18n.js";
import { api, esc, ticker } from "./api.js";

// Only leaves have a directory endpoint. Opening the dialog or an exchange
// with several markets does not fetch any instruments.
const groups = [
  [
    "MOEX",
    [
      ["Stocks", "moex"],
      ["Bonds", "moex-bonds"],
      ["Futures", "moex-futures"],
      ["Indices", "moex-indices"],
      ["Currencies", "moex-currency"],
    ],
  ],
  [
    "Binance",
    [
      ["Spot", "binance-spot"],
      ["Perpetuals", "binance-perps"],
    ],
  ],
  ["Bybit", "bybit"],
  ["BloFin", "blofin"],
  ["Coinbase", "coinbase"],
  ["Kraken", "kraken"],
  [
    "US",
    [
      ["Stocks", "us-stocks"],
      ["ETFs", "us-etf"],
    ],
  ],
  ["NSE India", "india"],
  [
    "Forex",
    [
      ["Currency pairs", "fx"],
      ["Metals", "metals"],
    ],
  ],
  ["CME futures", "cme"],
  ["Deriv", "deriv"],
  ["Imported CSV", "csv"],
];
const page = 80;

// Watchlists accept multiple additions. Chart and comparison pickers select once,
// independently of which instruments the user already watches.
export function openSymbolBrowser(
  app,
  { onPick, listName, title = "Symbol search", action = "Open", initial = "", nested = false },
) {
  const adding = listName != null;
  const card = app.modal(
    adding ? `${t("Add symbols to")} ${listName}` : title,
    `
    <div class="symbol-browser">
      <input type="search" class="search-in" id="symQ" placeholder="${t("Filter by exchange, ticker or name…")}"
             aria-label="${t("Filter by exchange, ticker or name…")}" aria-controls="symList" autocomplete="off">
      <div class="symbol-tree" id="symList" role="group" aria-label="${t("Markets")}"></div>
    </div>`,
    { nested },
  );
  const input = card.querySelector("#symQ");
  const tree = card.querySelector(".symbol-tree");
  const branches = new Map(),
    expanded = new Set(),
    limits = new Map();
  const overrides = new Map(),
    pending = new Set();
  let query = "",
    selected = null,
    lookup,
    timer;

  async function load(key) {
    if (branches.has(key)) return;
    branches.set(key, { loading: true });
    try {
      const rows = await api.symbols(key);
      branches.set(key, { rows });
    } catch (e) {
      branches.set(key, { error: e.message });
    }
    if (tree.isConnected) draw();
  }

  function draw() {
    const seen = new Set();
    const existing = adding ? new Set(app.state.watchlists[listName]) : null;
    const focused = tree.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const matches = (s) => s.toUpperCase().includes(query);
    function symbols(rows, key) {
      const limit = limits.get(key) || page;
      return (
        rows
          .slice(0, limit)
          .map(({ symbol, name }) => {
            const added = existing?.has(symbol);
            const busy = pending.has(symbol);
            const label = adding ? (added ? "Added" : busy ? "Adding…" : "Add") : action;
            return `<button type="button" class="symbol-leaf" data-symbol="${esc(symbol)}" data-key="${esc(symbol)}"
          aria-label="${t(label)} ${esc(symbol)}" ${added || busy ? "disabled" : ""}>
          <b>${esc(key === "search" ? symbol : ticker(symbol))}</b>
          <span class="muted">${esc(name)}</span><span>${t(label)}</span></button>`;
          })
          .join("") +
        (rows.length > limit
          ? `<button class="btn small" data-more="${key}" data-key="more-${key}">${t("Show more")} (${rows.length - limit})</button>`
          : "")
      );
    }

    function branch([label, children], parent = "") {
      const leaf = typeof children === "string";
      const key = leaf ? children : label;
      const path = `${parent} ${label} ${t(label)}`.trim();
      const whole = !query || matches(path);
      let body = "",
        count = "";
      if (leaf) {
        const state = branches.get(key);
        if (state?.rows) {
          const rows = whole ? state.rows : state.rows.filter((r) => matches(`${r.symbol} ${r.name}`));
          if (!whole && !rows.length) return "";
          count = rows.length.toLocaleString();
          if (query) for (const r of rows) seen.add(r.symbol);
          if (!rows.length) body = `<div class="hint-text">${t("No symbols available.")}</div>`;
          else if (query || expanded.has(key)) body = symbols(rows, key);
        } else if (!whole) return "";
        else if (state?.error)
          body = `<div class="hint-text" role="alert">${esc(state.error)}
            <button class="btn small" data-retry="${key}">${t("Retry")}</button></div>`;
        else if (state?.loading)
          body = `<div class="hint-text" role="status">${t("Loading symbols…")}</div>`;
      } else {
        body = children.map((child) => branch(child, path)).join("");
        if (!whole && !body) return "";
      }
      const open = query ? (overrides.get(key) ?? (!whole || expanded.has(key))) : expanded.has(key);
      return `<div class="symbol-branch">
        <button class="symbol-toggle" data-key="${key}" aria-expanded="${open}" ${leaf ? "data-leaf" : ""}>
          <span>${esc(t(label))}</span><small class="muted">${count}</small><b aria-hidden="true">${open ? "−" : "+"}</b>
        </button>
        ${open ? `<div class="symbol-children">${body}</div>` : ""}
      </div>`;
    }

    let html = groups.map((group) => branch(group)).join("");
    const extra = (lookup?.rows || []).filter((r) => !seen.has(r.symbol));
    if (extra.length)
      html += `<div class="hint-text">${t("Search results")}</div>` + symbols(extra, "search");
    if (lookup?.pending) html += `<div class="hint-text" role="status">${t("Searching…")}</div>`;
    if (lookup?.failed)
      html += `<div class="hint-text" role="status">${t("Search unavailable. Try again.")}</div>`;
    // Direct input also covers spreads and tickers absent from the directory.
    if (!adding && query && !lookup?.pending && !seen.size && !extra.length)
      html += symbols([{ symbol: input.value.trim(), name: t("press Enter") }], "search");
    if (!html) html = `<div class="hint-text" role="status">${t("No matches.")}</div>`;
    tree.innerHTML = html;
    if (!adding && query) {
      const active = selected && tree.querySelector(`[data-symbol="${CSS.escape(selected)}"]:enabled`);
      (active || tree.querySelector(".symbol-leaf:enabled"))?.classList.add("sel");
    }
    if (focused)
      tree.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  tree.onclick = async (e) => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    const { key, symbol, more, retry } = button.dataset;
    if (symbol) {
      if (!adding) {
        app.closeModal();
        onPick(symbol);
        return;
      }
      if (pending.has(symbol)) return;
      pending.add(symbol);
      draw();
      try {
        await onPick(symbol, listName);
      } catch (err) {
        app.toast(err.message, "err");
      } finally {
        pending.delete(symbol);
      }
    } else if (retry) {
      branches.delete(retry);
      load(retry);
    } else if (more) {
      limits.set(more, (limits.get(more) || page) + page);
    } else {
      const open = button.getAttribute("aria-expanded") !== "true";
      if (query) overrides.set(key, open);
      else if (open) expanded.add(key);
      else expanded.delete(key);
      if (open && button.hasAttribute("data-leaf")) load(key);
    }
    if (tree.isConnected) draw();
  };

  // Enter can start a debounced search early or join one already in progress.
  // Only the latest input may redraw the list or select a result.
  function searchNow() {
    clearTimeout(timer);
    const current = lookup;
    if (!current?.pending || !tree.isConnected) return;
    current.request ??= api
      .search(query)
      .then((rows) => {
        current.rows = rows;
      })
      .catch(() => {
        current.failed = true;
      })
      .finally(() => {
        current.pending = false;
        if (current === lookup && tree.isConnected) draw();
      });
    return current.request;
  }

  input.oninput = () => {
    clearTimeout(timer);
    query = input.value.trim().toUpperCase();
    selected = null;
    overrides.clear();
    limits.clear();
    tree.scrollTop = 0;
    // Search other markets without opening and downloading every directory.
    const market = groups.some(([name]) => name.toUpperCase().startsWith(query));
    lookup = { pending: adding ? query.length >= 2 && !market : !!query };
    draw();
    if (lookup.pending) timer = setTimeout(searchNow, adding ? 300 : 180);
  };

  input.onkeydown = async (e) => {
    if (e.isComposing) return;
    if (!adding && e.key === "Enter" && query) {
      e.preventDefault();
      const current = lookup;
      if (!tree.querySelector(".symbol-leaf.sel")) await searchNow();
      if (current !== lookup || document.activeElement !== input) return;
      tree.querySelector(".symbol-leaf.sel")?.click();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const active = tree.querySelector(".symbol-leaf.sel");
      if (!active) return tree.querySelector("button:enabled")?.focus();
      const rows = [...tree.querySelectorAll(".symbol-leaf:enabled")];
      const index = rows.indexOf(active) + (e.key === "ArrowDown" ? 1 : -1);
      const next = rows[Math.max(0, Math.min(index, rows.length - 1))];
      active.classList.remove("sel");
      next.classList.add("sel");
      selected = next.dataset.symbol;
      next.scrollIntoView({ block: "nearest" });
    }
  };
  tree.onkeydown = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = [...tree.querySelectorAll("button:enabled")];
    const next = buttons.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1);
    (next < 0 ? input : buttons[next])?.focus();
  };
  input.value = initial;
  input.oninput();
  input.focus();
  input.setSelectionRange(initial.length, initial.length);
}
