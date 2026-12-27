import { openPayments } from "./bond-payments.js";
import {
  shortIssuerName,
  bondKey,
  checkLiquidity,
  couponMonths,
  filterBonds,
  moscowToday,
} from "../bond-analysis.js";
import { esc, download } from "../api.js";
import { icon, menu, popup } from "../components/ui.js";
import { tr } from "../ai/web-client.js";
import { panelSettings, updateBonds, watchBonds } from "../../browser/bond-store.js";
import {
  bondMarket,
  fundMarket,
  iss,
  bondLinks,
  issuerWeights,
  bondIssuer,
  issuerPages,
  issuerList,
  issuerKey,
  syncDirectory,
  change,
  readBonds,
  portfolio,
  saveProposal,
  proposalState,
  cashflow,
  maturityYield,
} from "../ai/bonds.js";

const pageSize = 50;
const n = (v) =>
  Number.isFinite(v) ? v.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 2 }) : "—";
const text = (v) => (typeof v === "number" ? n(v) : v || "—");
const btn = (action, glyph, title, active = false) =>
  `<button type="button" class="bd-icon ${active ? "on" : ""}" data-action="${action}" title="${esc(title)}" aria-label="${esc(title)}">${icon(glyph)}</button>`;
const tabs = () => ({
  search: tr("Search", "Поиск"),
  favorites: tr("Favorites", "Избранное"),
  issuers: tr("Issuers", "Эмитенты"),
  positions: tr("Portfolio", "Портфель"),
});
const labels = () => ({
  name: tr("Issue", "Выпуск"),
  yieldPct: tr("Yield %", "Дох. %"),
  pricePct: tr("Price %", "Цена %"),
  durationDays: tr("Duration, d", "Дюр., дн."),
  minDailyTrades: tr("Min trades/day", "Мин. сделок/день"),
  months: tr("Coupon months", "Месяцы купонов"),
  tradesToday: tr("Trades today", "Сделок сегодня"),
  currency: tr("Currency", "Валюта"),
  maturity: tr("Maturity", "Погашение"),
  couponPct: tr("Coupon %", "Купон %"),
  nextCoupon: tr("Next coupon", "Выплата"),
  coupon: tr("Coupon", "Купон"),
  accrued: tr("Accrued", "НКД"),
  face: tr("Face value", "Номинал"),
  offer: tr("Offer", "Оферта"),
  rating: tr("Rating", "Рейтинг"),
  risk: tr("Risk", "Риск"),
  issuer: tr("Issuer", "Эмитент"),
  inn: tr("Tax ID", "ИНН"),
  secid: "SECID",
  isin: "ISIN",
  type: tr("Type", "Тип"),
  asOf: tr("Quote time", "Котировка"),
  quantity: tr("Units", "Штук"),
  unitPrice: tr("Unit price ₽", "Пай ₽"),
  averageUnitPrice: tr("Avg. unit cost ₽", "Ср. цена пая ₽"),
  account: tr("Account", "Счёт"),
  averagePricePct: tr("Avg. cost %", "Средняя цена %"),
  purchased: tr("Purchase date", "Дата покупки"),
  value: tr("Value", "Стоимость"),
  weight: tr("Weight %", "Доля %"),
  comment: tr("Notes", "Заметки"),
  agency: tr("Agency", "Агентство"),
  ratingDate: tr("Rating date", "Дата рейтинга"),
  source: tr("Source", "Источник"),
  sector: tr("Sector", "Отрасль"),
  cap: tr("Max weight %", "Лимит %"),
  count: tr("Issues", "Выпуски"),
});
const base = [
  "name",
  "yieldPct",
  "pricePct",
  "durationDays",
  "tradesToday",
  "currency",
  "maturity",
  "couponPct",
  "nextCoupon",
  "months",
  "coupon",
  "accrued",
  "face",
  "offer",
  "rating",
  "risk",
  "issuer",
  "inn",
  "isin",
  "secid",
  "type",
  "asOf",
];
const defaultBondColumns = [
  "name",
  "yieldPct",
  "pricePct",
  "durationDays",
  "maturity",
  "couponPct",
  "nextCoupon",
  "months",
  "coupon",
  "accrued",
  "face",
  "offer",
  "issuer",
  "type",
];
const defaultVisible = { search: defaultBondColumns, favorites: defaultBondColumns };
const cols = {
  search: [...base.slice(0, 4), "minDailyTrades", ...base.slice(4)],
  favorites: [
    "name",
    "yieldPct",
    "pricePct",
    "rating",
    "risk",
    "comment",
    ...base.slice(3).filter((k) => !["rating", "risk"].includes(k)),
  ],
  issuers: [
    "name",
    "weight",
    "rating",
    "risk",
    "count",
    "inn",
    "agency",
    "ratingDate",
    "sector",
    "cap",
    "comment",
    "source",
  ],
  proposals: ["name", "value", "quantity", "weight", "comment", ...base.slice(1)],
  positions: [
    "name",
    "account",
    "value",
    "quantity",
    "weight",
    "unitPrice",
    "averageUnitPrice",
    "averagePricePct",
    "purchased",
    "comment",
    ...base.slice(1),
  ],
  allocation: ["name", "weight", "value", "currency", "cap", "rating", "risk", "inn"],
};
const find = (items, id) => items.find((p) => p.secid === id);
const input = (key, title, value = "", attrs = "") =>
  `<label>${esc(title)}<input class="in" name="${key}" value="${esc(value)}" ${attrs}></label>`;

export function bondsPanel(app, side) {
  const host = side.parentElement,
    root = document.createElement("section");
  root.className = "bd";
  const q = (s) => root.querySelector(s);
  let records,
    revision = 0,
    prefs;
  let filters, visible, sorts, createGrid, grid, gridKey;
  function releaseGrid() {
    grid?.destroy();
    grid = null;
  }
  const queries = {};
  let tab = "search",
    grouped = false,
    market = [],
    funds = [],
    loading,
    syncing,
    received,
    issue = "",
    page = 0,
    matched = [],
    summary;
  let historyCheck,
    monthsJob,
    monthDate,
    loadedMonths = new Map();
  let planning = false,
    selected;
  const inPlans = () => tab === "positions" && planning;
  const currentPlan = () => records.proposals.find((p) => p.id === selected);
  const view = () => (tab === "positions" && grouped ? "allocation" : inPlans() ? "proposals" : tab);
  function switchPortfolio(plans, id = selected) {
    selected = id;
    planning = plans;
    grouped = false;
    go("positions", "");
  }
  const hasFunds = () => records.positions.some((p) => p.asset === "fund");
  const pricesForHoldings = () => (funds.length ? market.concat(funds) : market);
  const fundPrice = (value) =>
    Number.isFinite(value)
      ? value.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 6 })
      : "—";
  let selectedAccount;
  const accounts = () =>
    records.positions.some((p) => !p.account) ? [...records.accounts, ""] : records.accounts;
  const accountLabel = (name) => name || tr("Unassigned", "Без счёта");
  function manageAccounts() {
    const card = app.modal(tr("Manage accounts", "Управление счетами"), '<div class="bd-accounts"></div>');
    const box = card.querySelector(".bd-accounts");
    let snapshot = records;
    let busy = false;
    function renderAccounts(mode = "create", source = "") {
      const names = snapshot.accounts;
      const stats = new Map(
        [...names, ""].map((name) => [name, { count: 0, totals: new Map(), missing: 0 }]),
      );
      for (const p of portfolio(snapshot, pricesForHoldings()).positions) {
        const row = stats.get(p.account || "");
        row.count++;
        if (p.value === null) row.missing++;
        else row.totals.set(p.currency, (row.totals.get(p.currency) || 0) + p.value);
      }
      const removing = mode === "delete";
      const move = removing && stats.get(source).count > 0;
      const options = ["", ...names.filter((name) => name !== source)];
      const editor = removing
        ? `<b>${tr("Delete account", "Удалить счёт")} «${esc(source)}»?</b>
           ${
             move
               ? `<label>${tr("Transfer all positions to", "Перенести все позиции на")}
           <select name="target" class="in" required><option value="">${tr("Choose destination", "Выберите группу")}</option>${options.map((name, i) => `<option value="${i}">${esc(accountLabel(name))}</option>`).join("")}</select></label>`
               : ""
           }`
        : input(
            "name",
            mode === "create" ? tr("New account", "Новый счёт") : tr("Rename account", "Переименовать счёт"),
            source,
            'required maxlength="100"',
          );
      const submit = removing
        ? move
          ? tr("Transfer and delete", "Перенести и удалить")
          : tr("Delete", "Удалить")
        : mode === "create"
          ? tr("Create", "Создать")
          : tr("Save", "Сохранить");
      box.innerHTML = `<form>${editor}<div><button class="btn primary">${submit}</button>
        ${mode === "create" ? "" : `<button type="button" class="btn" data-action="cancel">${tr("Cancel", "Отмена")}</button>`}</div>
        <p role="alert"></p></form><section>${[...names, ...(stats.get("").count ? [""] : [])]
          .map((name, i) => {
            const { count, totals, missing } = stats.get(name);
            const amounts = [...totals].map(([currency, value]) => n(value) + " " + esc(currency));
            if (missing) amounts.push(tr("Unpriced", "Без оценки") + " · " + missing);
            return `<div data-index="${i}"><div><strong>${esc(accountLabel(name))}</strong>
          <small>${tr("Positions", "Позиций")} · ${count}${amounts.length ? " · " + amounts.join(" · ") : ""}</small></div>
          ${
            name
              ? btn("up", "chevron-up", tr("Move up", "Выше")) +
                btn("down", "chevron-down", tr("Move down", "Ниже")) +
                btn("rename", "pencil", tr("Rename", "Переименовать")) +
                btn("delete", "trash-2", tr("Delete account", "Удалить счёт"))
              : ""
          }</div>`;
          })
          .join("")}</section>`;
      const form = box.querySelector("form");
      if (names.length) {
        box.querySelector('[data-action="up"]').disabled = true;
        box.querySelector(`[data-index="${names.length - 1}"] [data-action="down"]`).disabled = true;
      }
      const editorField = form.querySelector("input,select");
      if (mode !== "create") {
        form.scrollIntoView({ block: "nearest" });
        editorField?.focus();
        editorField?.select?.();
      }
      async function apply(action, from, to) {
        if (busy) return;
        busy = true;
        const error = box.querySelector('[role="alert"]');
        try {
          const result = await updateBonds((state) => {
            const list = state.accounts;
            const i = list.indexOf(from);
            const stale = () => {
              throw Error(
                tr("Accounts changed. Reopen this dialog.", "Счета изменились. Откройте окно заново."),
              );
            };
            if (action !== "create" && i < 0) stale();
            if (action === "create" || action === "rename") {
              if (!to) throw Error(tr("Enter a name", "Введите название"));
              if (list.includes(to) && to !== from)
                throw Error(tr("Account already exists", "Такой счёт уже есть"));
              if (action === "create") list.push(to);
              else list[i] = to;
            } else if (action === "delete") {
              if (to === from || (to && !list.includes(to))) stale();
              const held = new Set(
                state.positions.filter((p) => (p.account || "") === to).map((p) => p.secid),
              );
              const moving = state.positions.filter((p) => p.account === from);
              if (moving.length !== stats.get(from).count) stale();
              const conflict = moving.find((p) => held.has(p.secid));
              if (conflict)
                throw Error(
                  tr(
                    "Destination already holds this issue. Select another account",
                    "На выбранном счёте уже есть этот выпуск. Выберите другую группу",
                  ) +
                    " · " +
                    conflict.secid,
                );
              list.splice(i, 1);
            } else {
              const j = i + (action === "up" ? -1 : 1);
              if (i !== names.indexOf(from) || !list[j]) stale();
              [list[i], list[j]] = [list[j], list[i]];
            }
            if (action === "rename" || action === "delete") {
              for (const p of state.positions) if (p.account === from) p.account = to;
            }
            return state;
          });
          if (from && selectedAccount === from && (action === "rename" || action === "delete"))
            selectedAccount = move || action === "rename" ? to : undefined;
          snapshot = result;
          if (box.isConnected) renderAccounts();
        } catch (e) {
          error.textContent = e.message;
          error.scrollIntoView({ block: "nearest" });
        } finally {
          busy = false;
        }
      }
      form.onsubmit = (e) => {
        e.preventDefault();
        const values = formValues(form);
        apply(mode, source, removing ? (move ? options[values.target] : "") : values.name);
      };
      box.onclick = (e) => {
        const button = e.target.closest("[data-action]");
        if (!button || busy) return;
        const action = button.dataset.action;
        if (action === "cancel") return renderAccounts();
        const name = names[button.closest("[data-index]").dataset.index];
        if (action === "up" || action === "down") return apply(action, name);
        renderAccounts(action, name);
      };
    }
    renderAccounts();
  }
  function planBar() {
    const plans = records.proposals;
    if (!currentPlan()) selected = plans[0]?.id;
    const plan = currentPlan();
    const bar = q(".bd-plans");
    const expanded = bar.querySelector("details")?.open;
    bar.innerHTML = `<div class="bd-switch">
      <button data-action="actual" aria-pressed="${!planning}">${tr("Purchased", "Куплено")}</button>
      <button data-action="plans" aria-pressed="${planning}">${tr("Proposals", "Предложения")} · ${plans.length}</button></div>`;
    if (!planning) {
      const options = accounts();
      if (!options.includes(selectedAccount)) selectedAccount = undefined;

      bar.innerHTML += `<div class="bd-select"><select class="in" data-account aria-label="${labels().account}">
        <option>${tr("All accounts", "Все счета")}</option>
        ${options.map((name) => `<option value="${esc(name)}" ${selectedAccount === name ? "selected" : ""}>${esc(accountLabel(name))}</option>`).join("")}</select>${btn("accounts", "settings", tr("Manage accounts", "Управление счетами"))}</div>`;
      const select = bar.querySelector("[data-account]");
      select.onchange = () => {
        selectedAccount = select.selectedIndex ? select.value : undefined;
        draw(true);
      };
      return;
    }
    bar.innerHTML += `<div class="bd-select">
    ${
      plan
        ? `<select class="in" aria-label="${tr("Proposal", "Предложение")}">${plans.map((p) => `<option value="${esc(p.id)}" ${p.id === selected ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
    ${btn("plan-edit", "pencil", tr("Edit name and notes", "Изменить название и описание"))}
    ${btn("plan-copy", "copy", tr("Duplicate", "Создать копию"))}
    ${btn("plan-delete", "trash-2", tr("Delete proposal", "Удалить предложение"))}`
        : ""
    }</div>
    ${plan?.note ? `<details><summary>${tr("Description", "Описание")}</summary>${esc(plan.note)}</details>` : ""}`;
    if (expanded && bar.querySelector("details")) bar.querySelector("details").open = true;
    const select = bar.querySelector("select");
    if (select) select.onchange = () => switchPortfolio(true, select.value);
  }
  function editPlan(kind) {
    const plan = kind === "plan-new" ? null : currentPlan();
    const copy = kind === "plan-copy";
    if (kind === "plan-delete")
      return form(
        tr("Delete proposal?", "Удалить предложение?"),
        `<b>${esc(plan.name)}</b>`,
        () => saveProposal(plan, true),
        tr("Delete", "Удалить"),
      );
    form(
      !plan
        ? tr("New proposal", "Новое предложение")
        : copy
          ? tr("Duplicate proposal", "Копия предложения")
          : tr("Edit proposal", "Изменить предложение"),
      input(
        "name",
        tr("Name", "Название"),
        (plan?.name || "") + (copy ? tr(" (copy)", " (копия)") : ""),
        'required maxlength="120"',
      ) +
        `<label>${tr("Description", "Описание")}<textarea class="in" name="note" rows="3" maxlength="2000">${esc(plan?.note || "")}</textarea></label>`,
      async (args) => {
        const saved = await saveProposal({
          ...(copy ? {} : plan),
          ...args,
          positions: plan?.positions || [],
        });
        selected = saved.id;
        await load();
        if (active() && inPlans()) switchPortfolio(true, saved.id);
      },
    );
  }
  function editPlanned(b, plan) {
    if (!plan) return editPlan("plan-new");
    const old = find(plan.positions, b.secid);
    form(
      plan.name + " · " + b.secid,
      input(
        "quantity",
        tr("Planned units", "Планируемое количество"),
        old?.quantity ?? 1,
        'type="number" min="1" max="1000000000" required',
      ) + input("comment", labels().comment, old?.comment, 'maxlength="1000"'),
      async (a, el) => {
        const { secid, board, name, inn, issuer, issuerId } = old || (await linked(b));
        if (!el.isConnected) return;
        const row = { secid, board, name, inn, issuer, issuerId, quantity: +a.quantity, comment: a.comment };
        const positions = old ? plan.positions.map((p) => (p === old ? row : p)) : [...plan.positions, row];
        await saveProposal({ ...plan, positions });
      },
    );
  }
  const save = () =>
    panelSettings({
      filters,
      visible,
      sorts,
      query: queries.search,
      grid: prefs.grid,
      grids: prefs.grids,
    }).catch((error) => app.toast("IndexedDB · " + error.message, "err"));
  const active = () => root.isConnected;
  const names = () => ({
    ...labels(),
    name: tab === "issuers" || view() === "allocation" ? labels().issuer : labels().name,
  });
  const gridSettings = () => (view() === "search" ? prefs.grid : prefs.grids[view()]);
  const columns = () =>
    gridSettings().columns.filter(
      (k, i) =>
        (!["unitPrice", "averageUnitPrice"].includes(k) || hasFunds()) &&
        (k !== "minDailyTrades" || +filters.tradeDays > 0) &&
        (!i || !visible[view()] || visible[view()].includes(k)),
    );
  function columnVisibility() {
    const trigger = q('[data-action="visibility"]');
    const titles = names();
    const available = gridSettings().columns.filter(
      (k) =>
        (k !== "minDailyTrades" || +filters.tradeDays > 0) &&
        (!["unitPrice", "averageUnitPrice"].includes(k) || hasFunds()),
    );
    const selected = new Set(visible[view()] ?? gridSettings().columns);
    selected.add("name");
    const panel = popup(
      trigger,
      available
        .map(
          (k) =>
            `<button type="button" role="menuitemcheckbox" data-field="${k}" aria-checked="${selected.has(k)}" ${k === "name" ? "disabled" : ""}>
       ${esc(titles[k])}${icon("check")}</button>`,
        )
        .join("") +
        `<hr><button type="button" role="menuitem">${tr("Show all", "Показать все")}</button>
           <button type="button" role="menuitem" data-defaults>${tr("Restore defaults", "По умолчанию")}</button>`,
      "menu bd-visibility",
      { toggle: true },
    );
    if (!panel) return;
    const { box } = panel;
    box.setAttribute("role", "menu");
    box.setAttribute("aria-label", tr("Column visibility", "Видимость колонок"));
    box.onclick = (e) => {
      const button = e.target.closest("button");
      if (!button || button.disabled) return;
      if (button.hasAttribute("data-defaults")) {
        visible[view()] = defaultVisible[view()] ?? cols[view()];
        gridSettings().columns = [...cols[view()]];
        panel.close();
        trigger.focus();
        save();
        draw();
        return;
      }
      const key = button.dataset.field;
      if (!key) {
        for (const k of gridSettings().columns) selected.add(k);
      } else if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      for (const item of box.querySelectorAll("[data-field]"))
        item.setAttribute("aria-checked", String(selected.has(item.dataset.field)));
      visible[view()] = gridSettings().columns.filter((k) => selected.has(k));
      save();
      draw();
    };
    box.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const items = [...box.querySelectorAll("button:not(:disabled)")];
      const index = items.indexOf(e.target);
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (index + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    };
  }
  function expand(on) {
    host.classList.toggle("bonds-wide", on);
    const el = q('[data-action="expand"]');
    if (el)
      el.outerHTML = btn(
        "expand",
        on ? "shrink" : "expand",
        on ? tr("Restore", "Свернуть") : tr("Expand panel", "Развернуть панель"),
      );
  }
  function leave() {
    releaseGrid();
    expand(false);
    loading?.abort();
    syncing?.abort();
    historyCheck?.abort();
    historyCheck = null;
    monthsJob?.abort();
    root.remove();
  }
  async function load(mounting = false) {
    if (!active()) return;
    const token = ++revision;
    if (!createGrid) {
      try {
        createGrid = (await import("../bond-grid.js")).createBondGrid;
      } catch (error) {
        app.toast("DataTables · " + error.message, "err");
      }
    }
    try {
      const [state, settings] = await Promise.all([readBonds(), prefs ?? panelSettings()]);
      if (!active() || token !== revision) return;
      if (!prefs) {
        prefs = settings;
        prefs.grid ??= {};
        prefs.grids ??= {};
        for (const [key, available] of Object.entries(cols)) {
          const settings = key === "search" ? prefs.grid : (prefs.grids[key] ??= {});
          settings.columns = [...new Set(["name", ...(settings.columns || []), ...available])].filter((k) =>
            available.includes(k),
          );
        }
        filters = settings.filters || {};
        visible = settings.visible || {};
        for (const [key, fields] of Object.entries(defaultVisible)) visible[key] ??= fields;
        sorts = settings.sorts || {};
        queries.search = settings.query || "";
      }
      records = state;
      if (mounting || !q(".bd-scroll")) {
        render();
        if (!loading && (!received || Date.now() - received > 5000)) refresh();
      } else draw();
    } catch (error) {
      if (active() && token === revision) root.textContent = "IndexedDB · " + error.message;
    }
  }
  function mount() {
    side.replaceChildren(root);
    side.scrollTop = 0;
    root.textContent = tr("Loading…", "Загрузка…");
    load(true);
  }
  function render() {
    releaseGrid();
    const titles = tabs();
    root.innerHTML = `<nav>${Object.entries(titles)
      .map(([id, label]) => `<button data-section="${id}" aria-pressed="${tab === id}">${label}</button>`)
      .join("")}</nav>
   ${tab === "positions" ? '<div class="bd-plans"></div>' : ""}
   <div class="bd-tools"><div class="bd-search">${icon("search")}<input type="search" aria-label="${titles[tab]}" value="${esc(queries[tab])}" placeholder="${tr("Name, SECID, INN", "Название, SECID, ИНН")}"></div>
   ${tab === "search" ? btn("filter", "list-filter", tr("Filters", "Фильтры"), !!Object.keys(filters).length) : btn("add", "plus", tr("Add", "Добавить"))}
   <button class="bd-visibility-toggle" data-action="visibility" aria-haspopup="menu" aria-expanded="false" aria-label="${tr("Column visibility", "Видимость колонок")}" title="${tr("Column visibility", "Видимость колонок")}">${icon("columns-3")}<span>${tr("Column visibility", "Колонки")}</span>${icon("chevron-down")}</button>
   ${btn("refresh", "history", tr("Refresh quotes", "Обновить котировки"))}
   ${btn("options", "ellipsis", tr("Columns, scrolling and export", "Колонки, прокрутка и экспорт"))}${btn("expand", "expand", "")}</div>
   <div class="bd-actions"></div><div class="bd-info"></div><div class="bd-status" role="status"></div>
   <div class="bd-scroll"></div><footer></footer>`;
    expand(host.classList.contains("bonds-wide"));
    q("input").oninput = (e) => {
      queries[tab] = e.target.value;
      page = 0;
      draw(true);
      if (tab === "search") save();
    };
    draw();
  }
  function report(job) {
    return (kind, done, total, date) => {
      if (job.signal.aborted) return;
      const title = {
        quotes: tr("Quotes, KiB", "Котировки, КиБ"),
        calendar: tr("Trading days", "Торговые дни"),
        issues: tr("Checking issues", "Проверено выпусков"),
        history: tr("History pages", "Страницы истории"),
        coupons: tr("Coupons", "Купоны"),
      }[kind];
      job.msg =
        title +
        " · " +
        n(kind === "quotes" ? Math.ceil(done / 1024) : done) +
        (total ? " / " + n(total) : "") +
        (date ? " · " + date : "");
      job.total = total;
      job.done = done;
      status();
    };
  }
  function status() {
    if (!active() || !q(".bd-status")) return;
    const job = loading || syncing || monthsJob || (historyCheck?.busy ? historyCheck : null);
    const msg =
      job === syncing && syncing
        ? tr("Issuer directory", "Справочник") + " · " + n(syncing.count)
        : job?.msg || (job ? tr("Loading MOEX…", "Загрузка MOEX…") : issue);
    const dates = tab === "search" && historyCheck?.dates;
    q(".bd-status").innerHTML =
      esc(msg) +
      (job
        ? btn("cancel", "x", tr("Cancel", "Отменить")) +
          `<progress ${job.total ? 'max="' + job.total + '" value="' + job.done + '"' : ""}></progress>`
        : "") +
      (!job && dates?.length
        ? `<small>${tr("Min trades/day", "Мин. сделок/день")} ≥ ${n(+filters.minTrades)} · ${dates.at(-1)} — ${dates[0]}</small>`
        : "");
  }
  function screen(candidates) {
    if (!+filters.tradeDays || !candidates.length) {
      if (historyCheck) issue = "";
      historyCheck?.abort();
      historyCheck = null;
      return candidates;
    }
    const key = [moscowToday(), filters.tradeDays, filters.minTrades, ...candidates.map(bondKey)].join("|");
    if (historyCheck?.key !== key) {
      historyCheck?.abort();
      const job = (historyCheck = new AbortController());
      job.key = key;
      job.busy = true;
      issue = "";
      const timer = setTimeout(async () => {
        try {
          const { results, dates } = await checkLiquidity(candidates, filters, iss, job.signal, report(job));
          job.signal.throwIfAborted();
          job.minima = new Map(results.map((b) => [bondKey(b), b.minDailyTrades]));
          job.dates = dates;
        } catch (e) {
          if (!job.signal.aborted)
            issue = tr("Liquidity check failed", "Ошибка проверки ликвидности") + " · " + e.message;
        } finally {
          job.busy = false;
          if (historyCheck === job) draw();
        }
      }, 350);
      job.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    }
    if (!historyCheck.minima) return [];
    return candidates
      .filter((b) => historyCheck.minima.has(bondKey(b)))
      .map((b) => ({ ...b, minDailyTrades: historyCheck.minima.get(bondKey(b)) }));
  }
  async function loadMonths(list) {
    if (monthsJob) return;
    const job = (monthsJob = new AbortController());
    issue = "";
    status();
    try {
      const { result, errors } = await couponMonths(
        list.filter((b) => b.asset !== "fund" && !loadedMonths.has(b.secid)),
        iss,
        job.signal,
        report(job),
        monthDate,
      );
      job.signal.throwIfAborted();
      for (const [id, value] of result) loadedMonths.set(id, value);
      if (errors.length)
        issue = tr("Coupon schedules unavailable", "Не загружены купоны") + " · " + errors.length;
    } catch (e) {
      if (!job.signal.aborted) issue = e.message;
    } finally {
      monthsJob = null;
      draw();
    }
  }
  function monthText(b) {
    const months = loadedMonths.get(b.secid);
    if (!months) return null;
    return months.length === 12
      ? tr("Every month", "Ежемесячно")
      : months.map((v) => String(v).padStart(2, "0")).join(" · ") || tr("None scheduled", "Нет выплат");
  }
  function totals() {
    const l = labels();
    const metric = (label, value, count, size) =>
      !size
        ? ""
        : `<span>${label} <b>${n(value)}</b>${count < size ? " (" + count + "/" + size + ")" : ""}</span>`;
    return (
      summary.metrics
        .map(
          (m) => `<div class="bd-metric"><strong>${n(summary.totals[m.currency])} ${esc(m.currency)}</strong>
      ${metric(l.yieldPct, m.yieldPct, m.yieldCount, m.issues)}
      ${metric(l.durationDays, m.durationDays, m.durationCount, m.issues)}
      ${metric(l.accrued, m.accrued, m.accruedCount, m.issues)}</div>`,
        )
        .join("") +
      `<small>${tr("Positions", "Позиций")} · ${summary.positions.length}　${tr("Issuers", "Эмитенты")} · ${summary.issuerCount}　${tr("Unpriced", "Без оценки")} · ${summary.unpriced.length}</small>` +
      (summary.unknownIssuerCount
        ? `<small>${tr("Unknown issuer", "Без эмитента")} · ${summary.unknownIssuerCount}</small>`
        : "")
    );
  }
  async function refresh() {
    if (loading) return;
    loading = new AbortController();
    issue = "";
    status();
    try {
      const [bonds, fundQuotes] = await Promise.allSettled([
        bondMarket(loading.signal, report(loading)),
        records.positions.some((p) => p.asset === "fund" && p.board === "TQBR")
          ? fundMarket(loading.signal)
          : null,
      ]);
      loading.signal.throwIfAborted();
      if (fundQuotes.status === "fulfilled" && fundQuotes.value) funds = fundQuotes.value;
      if (fundQuotes.status === "rejected") {
        funds = [];
        issue = tr("Fund quotes unavailable. ", "Нет котировок фондов. ") + fundQuotes.reason.message;
      }
      if (bonds.status === "rejected") throw bonds.reason;
      const next = bonds.value;
      if (!next.length) throw Error(tr("No ISS data", "Нет данных ISS"));
      market = next;
      if (historyCheck && !historyCheck.busy) historyCheck = null;
      received = Date.now();
    } catch (e) {
      if (!loading.signal.aborted)
        issue = tr("MOEX unavailable. Check proxy. ", "MOEX недоступна. Проверьте прокси. ") + e.message;
    } finally {
      loading = null;
      draw();
    }
  }
  async function sync() {
    if (syncing) return;
    syncing = new AbortController();
    syncing.count = 0;
    issue = "";
    status();
    try {
      const entries = [];
      for await (const batch of issuerPages(syncing.signal)) {
        syncing.signal.throwIfAborted();
        entries.push(...batch);
        syncing.count = entries.length;
        status();
      }
      if (!entries.length) throw Error(tr("Empty directory", "Справочник пуст"));
      await syncDirectory(entries);
    } catch (e) {
      if (!syncing.signal.aborted) issue = tr("Issuer directory", "Справочник") + " · " + e.message;
    } finally {
      syncing = null;
      draw();
    }
  }
  function data(state) {
    const { links, issuers, enrich: decorate } = bondLinks(state);
    const holdings = new Set(state.positions.map((p) => p.secid));
    const favorites = new Set(state.favorites.map((p) => p.secid));
    const enrich = (b) =>
      b.asset === "fund"
        ? { ...b, held: true, type: tr("Fund", "Фонд") }
        : {
            ...decorate(b),
            held: holdings.has(b.secid),
            favorite: favorites.has(b.secid),
            months: monthText(b),
          };
    summary = null;
    if (tab === "issuers") {
      const counts = new Map();
      for (const ref of links.values()) counts.set(issuerKey(ref), (counts.get(issuerKey(ref)) || 0) + 1);
      const weights = issuerWeights(state, pricesForHoldings());
      return [...issuers.values()].map((p) => ({
        weights: weights.get(issuerKey(p)) || [],
        weight:
          weights.get(issuerKey(p))?.[0]?.percent ??
          (state.positions.some((b) => issuerKey(b) === issuerKey(p)) ? null : 0),
        ...p,
        name: p.name || issuerKey(p),
        count: counts.get(issuerKey(p)) || 0,
      }));
    }
    if (tab === "search")
      return screen(filterBonds(market.map(enrich), { ...filters, query: queries.search }));
    const prices = new Map(pricesForHoldings().map((b) => [b.secid + "/" + b.board, b]));
    const quote = (p) => prices.get(p.secid + "/" + p.board);
    if (tab === "favorites") return state.favorites.map((p) => enrich({ ...p, ...quote(p) }));
    const plan = inPlans() ? currentPlan() : null;
    summary = portfolio(
      inPlans() ? proposalState(state, plan ?? { positions: [] }) : state,
      pricesForHoldings(),
      inPlans() ? undefined : selectedAccount,
    );
    if (grouped)
      return summary.allocation.map((a) => {
        if (a.asset === "fund") return { ...a, weight: a.percentOfPricedCurrency, groupedFund: true };
        const em = issuers.get(a.issuer);
        return {
          ...em,
          name: em?.name || a.name || a.issuer,
          value: a.value,
          weight: a.percentOfPricedCurrency,
          currency: a.currency,
        };
      });
    return summary.positions.map((p) =>
      enrich({
        ...p,
        ...quote(p),
        account: p.account ?? "",
        plan,
        weight: p.value == null ? null : (100 * p.value) / summary.totals[p.currency],
      }),
    );
  }
  const yieldLabel = () => tr("Calculate yield to maturity", "Рассчитать доходность к погашению");
  function renderCell(b, k) {
    if (k === "yieldPct" && b.secid && b.asset !== "fund") {
      return `<button type="button" data-action="yield" class="bd-yield-button" title="${yieldLabel()}" aria-label="${yieldLabel()} · ${esc(b.secid)}"><span>${esc(text(b.yieldPct))}</span><svg aria-hidden="true" viewBox="0 0 16 18"><rect x="1.5" y="1" width="13" height="16" rx="2"/><path d="M4.5 5h7M5 9h.1m3 0h.1m3 0h.1M5 13h.1m3 0h.1m3 0h.1"/></svg></button>`;
    }
    if (k === "name")
      return `<div>${b.secid && b.asset !== "fund" ? btn("star", "star", b.favorite ? tr("Unfavorite", "Убрать из избранного") : tr("Favorite", "В избранное"), b.favorite) : ""}
    <button class="bd-name" data-action="detail" title="${esc(b.fullName || b.name)}">${esc(b.secid ? b.name : shortIssuerName(b.name))}<small>${esc(b.secid || issuerKey(b))}${b.held ? " · ●" : ""}</small></button>
    ${btn("row", "ellipsis", tr("Actions", "Действия"))}</div>`;
    if (k === "value" && b.asset === "fund" && b.value == null) return tr("Unpriced", "Без оценки");
    if (k === "unitPrice" || k === "averageUnitPrice") return fundPrice(b[k]);
    if (k === "months" && b.asset === "fund") return "—";
    if (k === "account") return esc(accountLabel(b.account));
    if (k === "months" && !b.months)
      return `<button class="bd-month" data-action="month">${tr("Load", "Загрузить")}</button>`;
    if (k === "weight") {
      const weight = (percent, currency) =>
        `<span class="${b.cap !== "" && b.cap != null && percent > +b.cap ? "bd-over" : ""}">${esc(text(percent))}${currency ? " " + esc(currency) : ""}</span>`;
      return b.weights?.length
        ? b.weights.map((w) => weight(w.percent, w.currency)).join(" · ")
        : weight(b.weight);
    }
    return (
      esc(text(k === "issuer" ? shortIssuerName(b.issuer) : b[k])) +
      (k === "value" && b.currency ? " " + esc(b.currency) : "")
    );
  }
  function drawGrid(host, fields, titles, reset, defaultOrder) {
    const settings = gridSettings();
    const { paged, sort } = settings;
    const key = view() + "/" + fields.join("/") + "/" + !!paged;
    if (grid && gridKey === key) return grid.update(matched, reset);
    const searches = grid?.searches();
    const offset = reset ? null : grid?.offset();
    releaseGrid();
    gridKey = key;
    grid = createGrid(host, fields, titles, matched, {
      paged,
      searches,
      offset,
      pageSize,
      sort: sort ?? defaultOrder,
      hint: tr(
        "Drag to move · Shift+click to sort by multiple columns",
        "Перетащите колонку · Shift + клик для сортировки по нескольким колонкам",
      ),
      ordered(order) {
        settings.sort = order;
        save();
      },
      reorder(keys) {
        let index = 0;
        settings.columns = settings.columns.map((k) => (keys.includes(k) ? keys[index++] : k));
        gridKey = view() + "/" + keys.join("/") + "/" + !!paged;
        save();
      },
      range(start, end, total) {
        const footer = q("footer");
        if (!footer) return;
        footer.innerHTML =
          `<span>${start}–${end} / ${total}</span><small>${received && tab !== "issuers" ? "MOEX · " + new Date(received).toLocaleTimeString() : ""}</small>` +
          (paged
            ? `<button data-action="prev" ${start <= 1 ? "disabled" : ""}>‹</button><button data-action="next" ${end >= total ? "disabled" : ""}>›</button>`
            : "");
      },
      render: renderCell,
    });
  }
  function draw(reset = false) {
    if (!active() || !q(".bd-scroll")) return;
    if (monthDate !== moscowToday()) {
      monthDate = moscowToday();
      loadedMonths.clear();
    }
    if (tab === "positions") planBar();
    const state = records,
      key = view(),
      fields = columns(),
      titles = names();
    const search = tab === "search" ? null : queries[tab]?.trim().toLowerCase();
    matched = data(state).filter(
      (b) =>
        !search ||
        [
          b.name,
          b.fullName,
          b.secid,
          b.isin,
          b.issuer,
          shortIssuerName(b.secid ? b.issuer : b.name),
          issuerKey(b),
          b.rating,
          b.risk,
          b.comment,
          b.account,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search),
    );
    const [sort, dir] =
      sorts[key] ||
      (key === "issuers" ? ["name", 1] : key === "search" ? ["tradesToday", -1] : ["value", -1]);
    const useGrid = createGrid && matched.length;
    // Keep the most traded issues first even when the trades column is hidden.
    if (!useGrid || (!gridSettings().sort && !fields.includes(sort)))
      matched.sort((a, b) =>
        a[sort] == null
          ? b[sort] == null
            ? 0
            : 1
          : b[sort] == null
            ? -1
            : dir *
              (typeof a[sort] === "number" ? a[sort] - b[sort] : String(a[sort]).localeCompare(b[sort])),
      );
    const last = Math.max(0, Math.ceil(matched.length / pageSize) - 1);
    page = Math.min(page, last);
    const start = page * pageSize;
    const action = (id, label, tip = "") =>
      `<button data-action="${id}"${tip ? ` title="${esc(tip)}"` : ""}>${esc(label)}</button>`;
    const syncLabel = state.synced
      ? tr("Update issuers", "Обновить эмитентов")
      : tr("Load issuers", "Загрузить эмитентов");
    q(".bd-actions").innerHTML =
      tab === "issuers"
        ? action("sync", syncLabel) + (state.synced ? esc(new Date(state.synced).toLocaleDateString()) : "")
        : tab === "positions"
          ? action("group", grouped ? tr("By issue", "По выпускам") : tr("By issuer", "По эмитентам"))
          : tab === "search"
            ? (Object.keys(filters).length
                ? action(
                    "clear",
                    tr("Clear filters", "Сбросить фильтры") + " · " + Object.keys(filters).length,
                  )
                : "") + (!state.synced ? action("sync", syncLabel) : "")
            : "";
    if (inPlans()) {
      q(".bd-actions").innerHTML =
        action("plan-new", tr("New proposal", "Новое предложение")) +
        (currentPlan() ? q(".bd-actions").innerHTML : "");
    }
    if (tab === "positions")
      q(".bd-actions").innerHTML += action("payments", tr("Payment calendar", "Календарь выплат"));
    if (fields.includes("months") && matched.some((b) => b.asset !== "fund"))
      q(".bd-actions").innerHTML += action(
        "months",
        tr("Load coupon months", "Загрузить месяцы купонов"),
        useGrid && !gridSettings().paged
          ? tr("Load coupons for visible rows", "Загрузить месяцы купонов для видимых строк")
          : tr(
              "Load coupon months only for bonds on the current page",
              "Загрузить месяцы выплат только для облигаций на текущей странице",
            ),
      );
    if (historyCheck && !historyCheck.busy && !historyCheck.minima && tab === "search")
      q(".bd-actions").innerHTML += action("retry", tr("Retry", "Повторить"));
    q(".bd-info").innerHTML =
      summary && summary.positions.length
        ? `<small>${inPlans() ? tr("Estimated cost incl. accrued", "Расчётная стоимость с НКД") : tr("Market value incl. accrued", "Стоимость с НКД")}</small>` +
          totals()
        : "";
    status();
    const table = q(".bd-scroll");
    if (useGrid) {
      try {
        return drawGrid(table, fields, titles, reset, [[sort, dir > 0 ? "asc" : "desc"]]);
      } catch (error) {
        console.error(error);
        app.toast("DataTables · " + error.message, "err");
        createGrid = null;
        table.classList.remove("bd-grid");
        return draw();
      }
    }
    releaseGrid();
    const x = table.scrollLeft,
      y = table.scrollTop;
    table.innerHTML = matched.length
      ? `<table><thead><tr>${fields.map((f) => `<th><button data-sort="${f}">${esc(titles[f])} ${sort === f ? (dir > 0 ? "↑" : "↓") : ""}</button></th>`).join("")}</tr></thead><tbody>${matched
          .slice(start, start + pageSize)
          .map(
            (b, i) => `<tr data-row="${start + i}">
    ${fields.map((f) => `<td class="${f === "yieldPct" ? "bd-yield" : ""}" title="${esc(text(b[f]))}">${renderCell(b, f)}</td>`).join("")}</tr>`,
          )
          .join("")}</tbody></table>`
      : `<div class="bd-empty">${icon(tab === "favorites" ? "star" : "search")}<b>${loading || historyCheck?.busy ? tr("Loading…", "Загрузка…") : historyCheck && !historyCheck.minima ? tr("Not checked", "Проверка не завершена") : search || tab === "search" ? tr("No matches", "Нет совпадений") : tr("No records yet", "Пока нет записей")}</b>
    ${inPlans() && !currentPlan() ? tr("Create a proposal here or ask your AI buddy to save one.", "Создайте предложение или попросите напарника сохранить вариант портфеля.") : tab === "positions" || tab === "favorites" ? action("add", tab === "positions" && !inPlans() ? tr("Choose a bond or fund", "Выбрать облигацию или фонд") : tr("Choose a bond", "Выбрать облигацию")) : tab === "search" && !loading ? action("clear", tr("Reset search", "Сбросить поиск")) : ""}</div>`;
    table.scrollLeft = x;
    table.scrollTop = y;
    q("footer").innerHTML =
      `<span>${matched.length ? start + 1 : 0}–${Math.min(start + pageSize, matched.length)} / ${matched.length}</span><small>${received && tab !== "issuers" ? "MOEX · " + new Date(received).toLocaleTimeString() : ""}</small><button data-action="prev" ${!page ? "disabled" : ""}>‹</button><button data-action="next" ${page >= last ? "disabled" : ""}>›</button>`;
  }
  function go(section, query) {
    if (section !== "search" && historyCheck) {
      historyCheck.abort();
      historyCheck = null;
    }
    if (section !== tab) {
      monthsJob?.abort();
      issue = "";
    }
    tab = section;
    if (query !== undefined) queries[tab] = query;
    page = 0;
    render();
  }
  const formValues = (el) => Object.fromEntries([...new FormData(el)].map(([key, v]) => [key, v.trim()]));
  function form(title, html, submit, label = tr("Save", "Сохранить")) {
    const card = app.modal(
      title,
      `<form class="bd-form">${html}<p role="alert"></p><button class="btn primary">${label}</button></form>`,
    );
    const el = card.querySelector("form");
    el.onsubmit = async (e) => {
      e.preventDefault();
      const button = el.querySelector(".primary");
      if (button.disabled) return;
      button.disabled = true;
      try {
        await submit(formValues(el), el);
        if (el.isConnected) app.closeModal();
      } catch (error) {
        el.querySelector("p").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    return el;
  }
  function filter() {
    const titles = labels();
    let presets = records.filterPresets;
    const validated = (a) => {
      if (
        ["Yield", "Price", "Days", "Coupon"].some(
          (k) => a["min" + k] && a["max" + k] && +a["min" + k] > +a["max" + k],
        ) ||
        (a.from && a.to && a.from > a.to)
      )
        throw Error(tr("Check range", "Проверьте границы диапазона"));
      if (+a.tradeDays > 0 && !(+a.minTrades > 0))
        throw Error(tr("Enter the daily minimum (at least 1)", "Укажите минимум сделок за день от 1"));
      if (!+a.tradeDays) a.tradeDays = "";
      return Object.fromEntries(Object.entries(a).filter(([, v]) => v));
    };
    const select = (k, list) =>
      `<label>${titles[k]}<select class="in" name="${k}"><option value="">${tr("All", "Все")}</option>${[
        ...new Set([...list.map((b) => b[k]), filters[k]].filter(Boolean)),
      ]
        .sort()
        .map((v) => `<option ${v === filters[k] ? "selected" : ""}>${esc(v)}</option>`)
        .join("")}</select></label>`;
    const range = (k, title) =>
      ["min", "max"]
        .map((p, i) =>
          input(p + k, title + " " + (i ? "≤" : "≥"), filters[p + k], 'type="number" step="any"'),
        )
        .join("");
    const issuers = records.issuers;
    const el = form(
      tr("Bond filters", "Фильтры облигаций"),
      `<fieldset class="bd-presets">
        <legend>${tr("Filter presets", "Пресеты фильтра")}</legend>
        <select class="in" aria-label="${tr("Preset", "Пресет")}"></select>
        <input class="in" maxlength="80" aria-label="${tr("Preset name", "Название пресета")}" placeholder="${tr("Preset name", "Название пресета")}">
        <div>
          <button type="button" class="btn small" data-preset="create">${tr("Save as new", "Сохранить как новый")}</button>
          <button type="button" class="btn small" data-preset="update">${tr("Update", "Обновить")}</button>
          <button type="button" class="btn small danger" data-preset="delete">${tr("Delete", "Удалить")}</button>
        </div>
        <div class="bd-confirm" hidden>
          <span></span>
          <button type="button" class="btn small danger" data-preset="confirm">${tr("Delete", "Удалить")}</button>
          <button type="button" class="btn small" data-preset="cancel">${tr("Cancel", "Отмена")}</button>
        </div>
        <small role="status"></small>
      </fieldset>` +
        select("currency", market) +
        select("type", market) +
        range("Yield", titles.yieldPct) +
        range("Price", titles.pricePct) +
        range("Days", titles.durationDays) +
        range("Coupon", titles.couponPct) +
        input("from", tr("Maturity from", "Погашение с"), filters.from, 'type="date"') +
        input("to", tr("Maturity to", "Погашение до"), filters.to, 'type="date"') +
        select("rating", issuers) +
        select("risk", issuers) +
        input(
          "minTrades",
          tr("Trades per day ≥", "Сделок за день ≥"),
          filters.minTrades,
          'type="number" min="0"',
        ) +
        input(
          "tradeDays",
          tr("Sessions · 0 = today", "Торговых дней · 0 = сегодня"),
          filters.tradeDays || 0,
          'type="number" min="0" max="60"',
        ),
      (a) => {
        filters = validated(a);
        save();
        go("search");
      },
      tr("Apply", "Применить"),
    );
    const box = el.querySelector(".bd-presets");
    const dropdown = box.querySelector("select"),
      name = box.querySelector("input");
    const status = box.querySelector("small"),
      confirm = box.querySelector(".bd-confirm");
    const current = () => presets[dropdown.selectedIndex - 1];
    const reset = () => {
      confirm.hidden = true;
      status.textContent = "";
      el.querySelector("p").textContent = "";
    };
    function syncSelection() {
      reset();
      name.value = current()?.name || "";
      for (const action of ["update", "delete"])
        box.querySelector(`[data-preset="${action}"]`).disabled = !current();
    }
    function options(selected) {
      dropdown.replaceChildren(
        new Option(tr("Custom settings", "Свои настройки"), ""),
        ...presets.map((p) => new Option(p.name, p.name)),
      );
      dropdown.value = selected || "";
      syncSelection();
    }
    const match = presets.find(
      (p) =>
        Object.keys(filters).length === Object.keys(p.filters).length &&
        Object.entries(filters).every(([key, v]) => p.filters[key] === v),
    );
    options(match?.name);
    dropdown.onchange = () => {
      syncSelection();
      if (!current()) return;
      for (const field of el.elements) {
        if (!field.name) continue;
        const value = current().filters[field.name] ?? (field.name === "tradeDays" ? "0" : "");
        if (field.tagName === "SELECT" && !Array.from(field.options).some((o) => o.value === value))
          field.add(new Option(value, value));
        field.value = value;
      }
    };
    el.oninput = reset;
    box.onclick = async (e) => {
      const action = e.target.dataset.preset;
      if (!action || box.disabled) return;
      const selected = current();
      reset();
      if (action === "cancel") return;
      if (action === "delete") {
        confirm.querySelector("span").textContent =
          tr("Delete preset", "Удалить пресет") + " «" + selected.name + "»?";
        confirm.hidden = false;
        return;
      }
      const remove = action === "confirm";
      const title = name.value.trim();
      try {
        if (!remove && !title) {
          name.focus();
          throw Error(tr("Enter a preset name", "Введите название пресета"));
        }
        if (!remove && !el.reportValidity()) return;
        const values = remove ? null : validated(formValues(el));
        box.disabled = true;
        el.querySelector(".primary").disabled = true;
        presets = await updateBonds(({ filterPresets: list }) => {
          const index = action === "create" ? -1 : list.findIndex((p) => p.name === selected.name);
          if (
            action !== "create" &&
            (index < 0 || JSON.stringify(list[index].filters) !== JSON.stringify(selected.filters))
          )
            throw Error(tr("Preset changed. Reopen filters.", "Пресет изменился. Откройте фильтры заново."));
          if (remove) list.splice(index, 1);
          else {
            if (list.some((p, i) => i !== index && p.name.toLowerCase() === title.toLowerCase()))
              throw Error(tr("Name already in use", "Пресет с таким названием уже есть"));
            const preset = { name: title, filters: values };
            if (index < 0) list.push(preset);
            else list[index] = preset;
          }
          return list;
        });
        options(remove ? "" : title);
        status.textContent = remove
          ? tr("Preset deleted", "Пресет удалён")
          : tr("Preset saved", "Пресет сохранён");
      } catch (error) {
        status.textContent = error.message;
      } finally {
        box.disabled = false;
        el.querySelector(".primary").disabled = false;
      }
    };
  }
  function editIssuer(b = {}) {
    const id = issuerKey(b);
    const old = issuerList(records).find((p) => issuerKey(p) === id) || b;
    const titles = labels();
    const fallback = id.startsWith("MOEX:");
    form(
      tr("Issuer", "Эмитент"),
      input(
        "inn",
        titles.inn,
        fallback ? id : old.inn,
        id ? "readonly" : 'required pattern="[0-9]{10}([0-9]{2})?"',
      ) +
        input("name", tr("Name", "Название"), old.name || "", 'required maxlength="300"') +
        ["rating", "risk", "agency", "ratingDate", "source", "sector", "cap", "comment"]
          .map((k) =>
            input(
              k,
              titles[k],
              old[k],
              k === "ratingDate"
                ? 'type="date"'
                : k === "cap"
                  ? 'type="number" min="0" max="100" step="any"'
                  : 'maxlength="1000"',
            ),
          )
          .join(""),
      (a) => {
        if (!a.name) throw Error(tr("Enter name", "Введите название"));
        if (fallback) {
          delete a.inn;
          a.issuerId = old.issuerId;
        }
        if (!id && issuerList(records).some((p) => p.inn === a.inn))
          throw Error(tr("Tax ID already in directory", "ИНН уже есть в справочнике"));
        return change("issuers", "save", a);
      },
    );
  }
  async function linked(b) {
    if (issuerKey(b)) return b;
    const ref = await bondIssuer(b.secid, AbortSignal.timeout(15000));
    return { ...b, ...ref };
  }
  function editablePosition(b) {
    if (!b.held) return;
    const matches = records.positions.filter((p) => p.secid === b.secid);
    if (Object.hasOwn(b, "account")) return matches.find((p) => (p.account ?? "") === b.account);
    if (matches.length === 1) return matches[0];
  }
  function editPosition(b) {
    const old = editablePosition(b);
    const fund = b.asset === "fund";
    const priceKey = fund ? "averageUnitPrice" : "averagePricePct";
    const initialAccount = old ? (old.account ?? "") : tab === "positions" ? (selectedAccount ?? "") : "";
    const l = labels();
    form(
      b.name + " · " + b.secid,
      `<label>${l.account}<select class="in" name="account">
        ${["", ...records.accounts].map((name) => `<option value="${esc(name)}" ${name === initialAccount ? "selected" : ""}>${esc(accountLabel(name))}</option>`).join("")}
      </select></label>` +
        input(
          "quantity",
          fund ? tr("Units (not lots)", "Количество паёв") : l.quantity,
          old?.quantity ?? 1,
          'type="number" min="1" max="1000000000" required',
        ) +
        input(
          priceKey,
          l[priceKey],
          old?.[priceKey] ?? (fund ? b.unitPrice : b.pricePct) ?? "",
          'type="number" step="any" min="0.000001" required',
        ) +
        input("purchased", l.purchased, old?.purchased, 'type="date"') +
        input("comment", l.comment, old?.comment, 'maxlength="1000"'),
      async (a, el) => {
        const ref = old ? null : fund ? b : await linked(b);
        if (!el.isConnected) return;
        await change(
          "positions",
          old ? "update" : "add",
          {
            secid: b.secid,
            ...a,
            quantity: +a.quantity,
            [priceKey]: +a[priceKey],
            ...(fund ? { asset: "fund" } : {}),
          },
          ref,
          old ? (old.account ?? "") : a.account,
        ).catch((error) => {
          if (error.code === "duplicatePosition")
            throw Error(
              tr(
                "This account already holds the issue. Edit its existing position.",
                "На этом счёте уже есть такой выпуск. Измените существующую позицию.",
              ),
            );
          throw error;
        });
      },
      old ? tr("Save", "Сохранить") : tr("Record purchase", "Записать покупку"),
    );
  }
  async function star(b) {
    if (b.favorite) await change("favorites", "remove", { secid: b.secid });
    else await change("favorites", "add", { secid: b.secid }, await linked(b));
  }
  async function showYield(b, output) {
    output.classList.add("bd-calculator");
    output.textContent = tr("Loading payments…", "Загрузка выплат…");
    const l = labels();
    try {
      if (!Number.isFinite(Date.parse(b.settlement)))
        throw Error(
          tr(
            "Refresh bond quotes to get a settlement date.",
            "Обновите котировки для получения даты расчётов.",
          ),
        );
      const payments = await cashflow(b, AbortSignal.timeout(30000));
      if (!output.isConnected) return;
      const unit = esc(b.currency || "");
      const pct = (value) => (Number.isFinite(value) ? n(value) + "%" : "—");
      const cash = (value) => (Number.isFinite(value) ? n(value) + " " + unit : "—");
      output.innerHTML = `<div class="bd-calc-title"><strong>${tr("Effective annual yield to maturity", "Эффективная доходность к погашению")}</strong>
        <small>${esc(b.secid)} · ${esc(b.board)} · ${esc(b.settlement)} → ${esc(b.maturity || "—")}</small></div>
        <label>${tr("Clean price, % of face value", "Чистая цена, % от номинала")}
        <input class="in" name="yieldPrice" inputmode="decimal" value="${esc(b.pricePct ?? "")}" autocomplete="off"></label>
        <div class="bd-calc-buttons">${b.pricePct > 0 ? `<button class="btn" type="button" data-price="${esc(b.pricePct)}">${tr("Quote", "Котировка")} · ${pct(b.pricePct)}</button>` : ""}
        ${b.averagePricePct > 0 ? `<button class="btn" type="button" data-price="${esc(b.averagePricePct)}">${tr("Avg. cost", "Средняя цена")} · ${pct(b.averagePricePct)}</button>` : ""}</div>
        <output aria-live="polite"></output>
        <dl><dt>${tr("MOEX yield", "Доходность MOEX")}</dt><dd>${pct(b.yieldPct)}</dd>
        <dt>${l.face}</dt><dd>${cash(b.face)}</dd><dt>${l.accrued}</dt><dd>${cash(b.accrued)}</dd>
        <dt>${tr("Cost incl. accrued", "Цена с НКД")}</dt><dd data-cost></dd></dl>
        <small>${esc([b.priceSource, b.asOf].filter(Boolean).join(" · "))}</small>
        <small>${tr("ACT/365 from settlement to maturity. No fees, taxes or early redemption.", "ACT/365 от даты расчётов до погашения. Без комиссий, налогов и досрочного выкупа.")}</small>
        ${b.offer ? `<small>${l.offer} · ${esc(b.offer)}</small>` : ""}
        <details><summary>${tr("Future payments per bond", "Будущие выплаты на одну облигацию")} · ${payments.length}</summary>
        <dl>${payments.map((p) => `<dt>${esc(p.date)} · ${p.type === "coupons" ? l.coupon : tr("Principal", "Номинал")}</dt><dd>${n(p.amount)} ${esc(p.currency || "")}</dd>`).join("")}</dl></details>`;
      const price = output.querySelector("input");
      const result = output.querySelector("output");
      const cost = output.querySelector("[data-cost]");
      function calculate() {
        const raw = price.value.trim().replace(",", ".");
        const value = Number(raw);
        cost.textContent = "—";
        result.classList.add("bd-over");
        if (!/^(?:\d+\.?\d*|\.\d+)$/.test(raw) || !Number.isFinite(value) || value <= 0) {
          result.textContent = tr("Enter a positive price.", "Введите цену больше нуля.");
          return;
        }
        try {
          const y = maturityYield(b, payments, value);
          result.classList.remove("bd-over");
          result.textContent = pct(y.effectiveAnnualPct) + tr(" per year", " годовых");
          cost.textContent = cash(y.cost);
        } catch (error) {
          const messages = {
            "Missing price, accrued interest or currency conversion": tr(
              "Check face value, accrued interest and currencies.",
              "Проверьте номинал, НКД и валюту расчётов.",
            ),
            "Unknown payment or currency": tr(
              "A payment is unknown or in another currency.",
              "Неизвестна сумма выплаты или отличается валюта.",
            ),
            "Incomplete principal schedule": tr(
              "Incomplete redemption schedule.",
              "Неполный график погашения номинала.",
            ),
            "Cannot bracket yield": tr(
              "No yield found in the calculation range.",
              "Доходность вне диапазона расчёта.",
            ),
          };
          result.textContent = messages[error.message] || error.message;
        }
      }
      price.oninput = calculate;
      for (const button of output.querySelectorAll("[data-price]"))
        button.onclick = () => {
          price.value = button.dataset.price;
          calculate();
        };
      calculate();
    } catch (error) {
      output.textContent = error.message + " ";
      const retry = document.createElement("button");
      retry.className = "btn";
      retry.textContent = tr("Retry", "Повторить");
      retry.onclick = () => showYield(b, output);
      output.append(retry);
    }
  }
  function detail(b) {
    if (b.asset === "fund") {
      const card = app.modal(
        b.name,
        `<div class="bd-detail"><small>${esc(b.fullName || b.secid)} · MOEX:${esc(b.secid)} · ${esc(b.board)}</small>
        <dl>${["unitPrice", "quantity", "averageUnitPrice", "value", "account", "asOf"]
          .filter((k) => !b.groupedFund || ["value"].includes(k))
          .map((k) => `<dt>${esc(labels()[k])}</dt><dd>${renderCell(b, k)}</dd>`)
          .join("")}</dl>
        <small>${esc(b.priceSource || "")}</small><div>${b.groupedFund ? "" : `<button class="btn primary" data-action="position">${tr("Edit position", "Изменить позицию")}</button>`}
        <button class="btn" data-action="chart">${tr("Chart", "График")}</button></div></div>`,
      );
      card.querySelector(".bd-detail").onclick = (e) => {
        const action = e.target.closest("[data-action]")?.dataset.action;
        if (action) {
          app.closeModal();
          run(action, b);
        }
      };
      return;
    }
    const l = labels();
    const card = app.modal(
      b.name,
      `<div class="bd-detail"><small>${esc(b.fullName || b.secid)} · ${esc(b.board)}</small><div>${btn("star", "star", tabs().favorites, b.favorite)}<button class="btn primary" data-action="position">${inPlans() ? tr("Edit planned units", "Изменить план") : editablePosition(b) ? tr("Edit position", "Изменить позицию") : tr("Record purchase", "Записать покупку")}</button><button class="btn" data-action="chart">${tr("Chart", "График")}</button></div>
    <dl>${["secid", "isin", "issuer", "inn", "rating", "risk", "currency", "pricePct", "yieldPct", "durationDays", "maturity", "face", "accrued", "coupon", "couponPct", "nextCoupon", "offer", "tradesToday", "asOf"].map((k) => `<dt>${l[k]}</dt><dd data-field="${k}"${k === "issuer" ? ` title="${esc(b[k])}"` : ""}>${esc(text(k === "issuer" ? shortIssuerName(b[k]) : b[k]))}</dd>`).join("")}</dl>
    <small>${esc(b.priceSource)} · ${tr("Incl. accrued", "С НКД")} ${n(b.dirty)}</small>
    <div><button class="btn" data-action="issuer">${l.issuer}</button><button class="btn" data-action="cash">${tr("Payments and yield", "Выплаты и доходность")}</button></div><section></section></div>`,
    );
    const dialog = card.querySelector(".bd-detail"),
      output = dialog.querySelector("section");
    if (!issuerKey(b))
      linked(b)
        .then((ref) => {
          b = ref;
          const manual = issuerList(records).find((p) => issuerKey(p) === issuerKey(ref));
          const issuer = manual?.name || b.issuer;
          const field = dialog.querySelector('[data-field="issuer"]');
          field.title = text(issuer);
          field.textContent = text(shortIssuerName(issuer));
          for (const k of ["inn", "rating", "risk"])
            dialog.querySelector('[data-field="' + k + '"]').textContent = text(manual?.[k] || b[k]);
        })
        .catch((e) => {
          dialog.querySelector('[data-field="issuer"]').textContent = e.message;
        });
    dialog.onclick = async (e) => {
      const button = e.target.closest("[data-action]");
      if (!button) return;
      const act = button.dataset.action;
      if (act === "cash") {
        button.disabled = true;
        await showYield(b, output);
        button.disabled = false;
        if (output.isConnected) output.scrollIntoView({ block: "nearest" });
      } else {
        app.closeModal();
        run(act, b);
      }
    };
  }
  function exportCSV() {
    const fields = grid?.names() ?? columns(),
      namesNow = names();
    const cell = (v) =>
      '"' +
      String(v ?? "")
        .replace(/^[\s]*[=+@-]/, (c) => (typeof v === "number" ? c : "'" + c))
        .replaceAll('"', '""') +
      '"';
    const lines = [
      fields.map((k) => namesNow[k]),
      ...(grid?.sorted() ?? matched).map((b) =>
        fields.map((k) =>
          k === "weight" && b.weights?.length
            ? b.weights.map((w) => n(w.percent) + " " + w.currency).join(" · ")
            : b[k],
        ),
      ),
    ];
    download("bonds-" + view() + ".csv", "\uFEFF" + lines.map((row) => row.map(cell).join(";")).join("\r\n"));
  }
  function pick() {
    const target = tab,
      plan = inPlans() ? currentPlan() : null;
    const title = plan
      ? plan.name
      : target === "favorites"
        ? tr("Add to favorites", "Добавить в избранное")
        : tr("Record purchase", "Записать покупку");
    const actual = target === "positions" && !plan;
    const card = app.modal(
      title,
      `<div class="bd-pick">${actual ? `<select class="in" aria-label="${labels().type}"><option value="all">${tr("Bonds and funds", "Облигации и фонды")}</option><option value="bonds">${tr("Bonds", "Облигации")}</option><option value="funds">${tr("Exchange-traded funds · LQDT, SBMM…", "Биржевые фонды · LQDT, SBMM…")}</option></select><small></small>` : ""}<input class="in" type="search" placeholder="${tr("Name, SECID, ISIN", "Название, SECID, ISIN")}"><div></div></div>`,
    );
    const el = card.querySelector(".bd-pick"),
      input = el.querySelector("input"),
      list = el.querySelector("div");
    const kind = el.querySelector("select");
    let choices;
    input.oninput = () => {
      const query = input.value
        .toLowerCase()
        .trim()
        .replace(/^moex:/, "");
      const current = plan ? plan.positions : records[target];
      choices = (kind?.value === "funds" ? funds : kind?.value === "all" ? market.concat(funds) : market)
        .filter(
          (b) =>
            [b.name, b.fullName, b.secid, b.isin].join(" ").toLowerCase().includes(query) &&
            ((target === "positions" && !plan) || !find(current, b.secid)),
        )
        .sort((a, b) => (b.tradesToday || 0) - (a.tradesToday || 0))
        .slice(0, kind?.value === "funds" ? funds.length : 40);
      list.innerHTML =
        choices
          .map(
            (b, i) =>
              `<button data-index="${i}"><strong>${esc(b.name)}</strong> ${esc(b.secid)} · ${esc(b.board)}${b.asset === "fund" ? `<br><small>${esc(b.fullName)} · ${fundPrice(b.unitPrice) + " ₽"}</small>` : ""}</button>`,
          )
          .join("") || tr("No matches", "Нет совпадений");
    };
    list.onclick = (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      const b = choices[button.dataset.index],
        link = records.directory?.[b.secid];
      app.closeModal();
      if (b.asset === "fund") return editPosition(b);
      if (plan) return editPlanned({ ...b, ...link }, plan);
      run(target === "favorites" ? "star" : "position", { ...b, ...link });
    };
    if (kind) {
      kind.onchange = input.oninput;
      const info = el.querySelector("small");
      info.textContent = tr("Loading funds…", "Загрузка фондов…");
      fundMarket(AbortSignal.timeout(15000))
        .then((rows) => {
          if (!el.isConnected) return;
          funds = rows;
          info.textContent = "";
          input.oninput();
          draw();
        })
        .catch((e) => {
          if (el.isConnected) info.textContent = tr("Funds unavailable. ", "Фонды недоступны. ") + e.message;
        });
    }
    input.oninput();
    input.focus();
  }
  function actions(anchor, b) {
    const opts = b.secid
      ? [
          [tr("Details", "Карточка"), "detail", "eye"],
          [yieldLabel(), "yield", "chart-no-axes-combined"],
          [tr("Open on MOEX", "Открыть на сайте Мосбиржи"), "moex", "bookmark"],
          [tr("Open chart", "Открыть график"), "chart", "chart-candlestick"],
          [
            b.favorite ? tr("Unfavorite", "Убрать из избранного") : tr("Favorite", "В избранное"),
            "star",
            "star",
          ],
          [
            inPlans()
              ? tr("Edit planned units", "Изменить план")
              : editablePosition(b)
                ? tr("Edit position", "Изменить позицию")
                : tr("Record purchase", "Записать покупку"),
            "position",
            "plus",
          ],
          [tr("Issuer", "Эмитент"), "issuer", "pencil"],
          ...(tab === "favorites" ? [[tr("Notes", "Заметки"), "notes", "pencil"]] : []),
          ...(tab === "positions" ? [[tr("Remove position", "Удалить позицию"), "remove", "trash-2"]] : []),
        ]
      : [
          [tr("Edit issuer", "Изменить эмитента"), "issuer", "pencil"],
          [tr("Show issues", "Показать выпуски"), "issues", "search"],
        ];
    menu(
      anchor,
      opts
        .filter(
          ([, act]) =>
            b.asset !== "fund" ||
            ["detail", "chart"].includes(act) ||
            (!b.groupedFund && ["position", "remove"].includes(act)),
        )
        .map(([title, act, glyph]) => [title, () => run(act, b), glyph]),
    );
  }
  async function run(act, b, el) {
    try {
      switch (act) {
        case "yield": {
          const card = app.modal(yieldLabel(), '<div class="bd-detail"><section></section></div>');
          return showYield(b, card.querySelector(".bd-detail section"));
        }
        case "detail":
          return b.secid ? detail(b) : editIssuer(b);
        case "moex":
          window.open(
            "https://www.moex.com/ru/issue.aspx?code=" + encodeURIComponent(b.secid),
            "_blank",
            "noopener,noreferrer",
          );
          break;
        case "row":
          return actions(el, b);
        case "refresh":
          return refresh();
        case "sync":
          return sync();
        case "payments":
          return openPayments(app, records, market, selectedAccount, inPlans() ? currentPlan() : null);
        case "months":
          return loadMonths(grid?.visible() ?? matched.slice(page * pageSize, (page + 1) * pageSize));
        case "month":
          return loadMonths([b]);
        case "retry":
          historyCheck = null;
          issue = "";
          draw();
          break;
        case "cancel":
          if (historyCheck?.busy) {
            historyCheck.abort();
            historyCheck.busy = false;
          }
          monthsJob?.abort();
          issue = tr("Cancelled", "Остановлено");
          loading?.abort();
          syncing?.abort();
          draw();
          break;
        case "expand":
          expand(!host.classList.contains("bonds-wide"));
          break;
        case "prev":
        case "next":
          if (grid) return grid.page(act === "next" ? "next" : "previous");
          page += act === "next" ? 1 : -1;
          draw();
          q(".bd-scroll").scrollTop = 0;
          break;
        case "accounts":
          return manageAccounts();
        case "actual":
          return switchPortfolio(false);
        case "plans":
          return switchPortfolio(true);
        case "plan-new":
        case "plan-copy":
        case "plan-edit":
        case "plan-delete":
          return editPlan(act);
        case "add":
          if (inPlans() && !currentPlan()) return editPlan("plan-new");
          if (inPlans() && !market.length) return refresh();
          return tab === "issuers"
            ? editIssuer()
            : market.length || (tab === "positions" && !inPlans())
              ? pick()
              : go("search", "");
        case "filter":
          return filter();
        case "clear":
          for (const k in filters) delete filters[k];
          go("search", "");
          save();
          break;
        case "group":
          grouped = !grouped;
          go(tab, "");
          break;
        case "visibility":
          return columnVisibility();
        case "options":
          return menu(el, [
            [tr("Columns", "Колонки"), columnVisibility, "columns-3"],
            ...(createGrid
              ? [
                  [
                    gridSettings().paged
                      ? tr("Virtual scrolling", "Виртуальная прокрутка")
                      : tr("Pages · 50 rows", "Страницы по 50 строк"),
                    () => {
                      gridSettings().paged = !gridSettings().paged;
                      save();
                      draw(true);
                    },
                    "list-filter",
                  ],
                  [
                    tr("Reset column order", "Сбросить порядок колонок"),
                    () => {
                      gridSettings().columns = [...cols[view()]];
                      save();
                      draw(true);
                    },
                    "columns-3",
                  ],
                  ...(grid
                    ? [
                        [
                          tr("Clear column searches", "Сбросить поиск по колонкам"),
                          () => grid.clearSearch(),
                          "search",
                        ],
                        [
                          tr("Export Excel", "Экспорт Excel"),
                          () => grid.excel().catch((e) => app.toast(e.message, "err")),
                          "download",
                        ],
                      ]
                    : []),
                ]
              : []),
            [tr("Export CSV", "Экспорт CSV"), exportCSV, "download"],
          ]);
        case "star":
          await star(b);
          break;
        case "notes":
          return form(b.name, input("comment", labels().comment, b.comment, 'maxlength="1000"'), (a) =>
            change("favorites", "update", { secid: b.secid, ...a }),
          );
        case "position":
          return b.plan ? editPlanned(b, b.plan) : editPosition(b);
        case "remove": {
          const plan = b.plan;
          return form(
            plan
              ? tr("Remove from proposal?", "Убрать из предложения?")
              : tr("Remove position?", "Удалить позицию?"),
            `<b>${esc(b.name)} · ${n(b.quantity)}${plan ? "" : " · " + esc(accountLabel(b.account))}</b>`,
            () =>
              plan
                ? saveProposal({ ...plan, positions: plan.positions.filter((p) => p.secid !== b.secid) })
                : change("positions", "remove", { secid: b.secid, account: b.account }),
            tr("Remove", "Удалить"),
          );
        }
        case "chart":
          expand(false);
          app.panels.focusChart();
          app.active.tabs.open("MOEX:" + b.secid + "@" + b.board);
          break;
        case "issues":
          go("search", issuerKey(b) || b.name);
          break;
        case "issuer": {
          if (!b.secid) return editIssuer(b);
          const ref = await linked(b);
          if (!issuerKey(ref)) throw Error(tr("No issuer ID", "Нет идентификатора эмитента"));
          await syncDirectory(
            [[ref.secid, { inn: ref.inn, issuer: ref.issuer, issuerId: ref.issuerId }]],
            false,
          );
          editIssuer({ ...ref, name: ref.issuer });
          break;
        }
      }
    } catch (e) {
      app.toast(e.message);
    }
  }
  root.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    const { section, sort, action } = button.dataset;
    if (section) return go(section);
    if (sort) {
      const old = sorts[view()];
      sorts[view()] = [sort, old?.[0] === sort ? -old[1] : 1];
      page = 0;
      save();
      draw();
      q(".bd-scroll").scrollTop = 0;
      return;
    }
    if (action) run(action, matched[button.closest("tr")?.dataset.row], button);
  };
  root.oncontextmenu = (e) => {
    const row = e.target.closest("[data-row]");
    if (!row) return;
    e.preventDefault();
    actions(e, matched[row.dataset.row]);
  };
  watchBonds(() => load());
  return { mount, leave, expand };
}
