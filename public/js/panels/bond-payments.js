import { esc } from "../api.js";
import { cashflow } from "../ai/bonds.js";
import { tr } from "../ai/web-client.js";
import { bondKey, moscowToday, paymentCalendar, paymentSchedules } from "../bond-analysis.js";

export function openPayments(app, state, market, account, plan) {
  const today = moscowToday();
  const accounts = [...state.accounts];
  if (state.positions.some((p) => !p.account)) accounts.push("");
  const sources = [
    { name: tr("All accounts", "Все счета"), positions: state.positions },
    ...accounts.map((name) => ({ name: name || tr("Unassigned", "Без счёта"), account: name })),
    ...state.proposals.map((p) => ({ name: p.name, plan: p.id, positions: p.positions })),
  ];
  const option = (s, i) => `<option value="${i}">${esc(s.name)}</option>`;
  const firstPlan = 1 + accounts.length;
  const card = app.modal(
    tr("Payment calendar", "Календарь выплат"),
    `
    <div class="bd-payments">
      <div class="bd-pay-controls">
        <select class="in" data-portfolio aria-label="${tr("Portfolio", "Портфель")}">
          <optgroup label="${tr("Purchased", "Куплено")}">${sources.slice(0, firstPlan).map(option).join("")}</optgroup>
          ${
            state.proposals.length
              ? `<optgroup label="${tr("Proposals", "Предложения")}">${sources
                  .slice(firstPlan)
                  .map((s, i) => option(s, i + firstPlan))
                  .join("")}</optgroup>`
              : ""
          }
        </select>
        <div class="bd-switch">
          <button type="button" data-period="day">${tr("Daily", "По дням")}</button>
          <button type="button" data-period="month">${tr("Monthly", "По месяцам")}</button>
        </div>
        <select class="in" data-year aria-label="${tr("Year", "Год")}"></select>
      </div>
      <div role="status"></div>
      <div class="bd-pay-table"></div>
      <small></small>
    </div>`,
    { wide: true },
  );
  const box = card.querySelector(".bd-payments");
  const select = box.querySelector("[data-portfolio]");
  const year = box.querySelector("[data-year]");
  const status = box.querySelector('[role="status"]');
  const body = box.querySelector(".bd-pay-table");
  const note = box.querySelector("small");
  const periodButtons = box.querySelectorAll("[data-period]");
  const schedules = new Map();
  const settlements = new Map(market.map((b) => [bondKey(b), b.settlement]));
  const money = new Intl.NumberFormat(document.documentElement.lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const hint = (message) =>
    `<abbr class="bd-pay-unknown" title="${esc(message)}" aria-label="${esc(message)}">?</abbr>`;
  const unknownAmount = hint(
    tr(
      "MOEX has not published the payment amount yet. It is excluded from the total.",
      "MOEX пока не опубликовала сумму выплаты. Она не включена в итог.",
    ),
  );
  const partialAmount = hint(
    tr(
      "Only known payments are included. MOEX has not published the remaining amounts yet.",
      "Показана сумма только известных выплат. Размер остальных выплат MOEX пока не опубликовала.",
    ),
  );
  const fmt = (amount, unknown) =>
    unknown && !amount ? unknownAmount : money.format(amount) + (unknown ? " + " + partialAmount : "");
  const dateLabel = (date) => esc(tr(date, date.split("-").reverse().join(".")));
  const ccy = (r) =>
    r.currency
      ? esc(r.currency)
      : hint(tr("MOEX did not specify the payment currency.", "MOEX не указала валюту выплаты."));
  let monthly = true,
    job,
    positions = [],
    errors = [],
    proposed = false;
  select.selectedIndex = Math.max(
    0,
    sources.findIndex((s) => (plan ? s.plan === plan.id : s.account === account)),
  );
  const observer = new MutationObserver(() => {
    if (!box.isConnected) {
      job?.abort();
      observer.disconnect();
    }
  });
  observer.observe(card, { childList: true, subtree: true });

  function render() {
    for (const button of periodButtons)
      button.setAttribute("aria-pressed", String((button.dataset.period === "month") === monthly));
    const selectedYear = year.value;
    const { rows, totals, years } = paymentCalendar(positions, schedules, {
      today,
      monthly,
      year: selectedYear,
      settlements: proposed ? settlements : null,
    });
    year.innerHTML =
      `<option value="">${tr("All years", "Все годы")}</option>` +
      years.map((y) => `<option>${esc(y)}</option>`).join("");
    if (years.includes(selectedYear)) year.value = selectedYear;
    year.disabled = !years.length;
    const missing = totals.reduce((sum, t) => sum + t.unknownCoupons + t.unknownPrincipal, 0);
    const warning = proposed && positions.some((p) => !settlements.get(bondKey(p)));
    const info = [];
    if (errors.length)
      info.push(
        `<div class="bd-over">${tr("Incomplete schedule. Failed to load", "График неполный. Не загружены")} · ${errors.map((e) => esc(e.secid)).join(", ")} <button class="btn" data-retry>${tr("Retry", "Повторить")}</button></div>`,
      );
    if (missing)
      info.push(
        `<div>${tr("Unknown amounts", "Неизвестные суммы")} · ${missing}. ${unknownAmount} ${tr("marks unpublished amounts. Totals include known amounts only.", "— сумма не опубликована. В итогах учтены только известные суммы.")}</div>`,
      );
    if (warning)
      info.push(
        tr(
          "Missing settlement dates. For these issues the schedule starts today.",
          "Для выпусков без даты расчётов показаны выплаты с сегодняшнего дня.",
        ),
      );
    status.innerHTML = info.join("");
    const cells = (r) =>
      `<td>${ccy(r)}</td><td>${fmt(r.coupons, r.unknownCoupons)}</td><td>${fmt(r.principal, r.unknownPrincipal)}</td><td><strong>${fmt(r.coupons + r.principal, r.unknownCoupons + r.unknownPrincipal)}</strong></td>`;
    body.innerHTML = rows.length
      ? `<table><thead><tr>
      <th>${monthly ? tr("Month", "Месяц") : tr("Date", "Дата")}</th><th>${tr("Currency", "Валюта")}</th>
      <th>${tr("Coupons", "Купоны")}</th><th>${tr("Principal", "Аморт. и погашение")}</th><th>${tr("Total", "Сумма")}</th>
      </tr></thead><tbody>${rows.map((r, i) => `<tr><td><button data-expand="${i}" aria-expanded="false">${dateLabel(r.period)}</button></td>${cells(r)}</tr>`).join("")}</tbody>
      <tfoot>${totals.map((r) => `<tr><th>${tr("Total", "Итого")}</th>${cells(r)}</tr>`).join("")}</tfoot></table>`
      : `<p>${!positions.length ? tr("No bonds in this portfolio.", "В этом портфеле нет облигаций.") : tr("No published payments for this period.", "Нет опубликованных выплат за этот период.")}</p>`;
    body.onclick = (e) => {
      const button = e.target.closest("[data-expand]");
      if (!button) return;
      const trEl = button.closest("tr");
      const open = button.getAttribute("aria-expanded") === "true";
      button.setAttribute("aria-expanded", String(!open));
      if (open) {
        trEl.nextElementSibling.remove();
        return;
      }
      const row = rows[button.dataset.expand];
      const details = row.details
        .map(
          (p) => `<div>
        <span>${dateLabel(p.date)} · ${esc(p.name || p.secid)}<small>${esc(p.secid)} · ${esc(String(p.quantity))} ${tr("units", "шт.")}${proposed ? "" : " · " + esc(p.account || tr("Unassigned", "Без счёта"))}</small></span>
        <span>${p.type === "coupons" ? tr("Coupon", "Купон") : tr("Principal", "Аморт. и погашение")}</span>
        <b>${p.amount === null ? unknownAmount : money.format(p.amount)} ${ccy(row)}</b></div>`,
        )
        .join("");
      trEl.insertAdjacentHTML("afterend", `<tr><td class="bd-pay-details" colspan="5">${details}</td></tr>`);
    };
  }
  async function load() {
    job?.abort();
    job = new AbortController();
    const { signal } = job;
    const source = sources[select.selectedIndex];
    proposed = !!source.plan;
    positions = (
      source.positions ?? state.positions.filter((p) => (p.account ?? "") === source.account)
    ).filter((p) => p.asset !== "fund");
    note.textContent =
      (proposed
        ? tr("Proposal · Payments after settlement.", "Предложение · Выплаты после даты расчётов.")
        : tr("Purchased · From today (Moscow).", "Куплено · С сегодняшнего дня по Москве.")) +
      " " +
      tr(
        "Before taxes, assuming unchanged quantities. Principal includes partial and final redemption. Select a period for details.",
        "До налогов, при неизменном количестве бумаг. Погашение включает возврат остатка номинала. Нажмите на период для детализации.",
      );
    body.replaceChildren();
    year.disabled = true;
    try {
      const failures = await paymentSchedules(
        positions,
        schedules,
        (secid, _, signal) =>
          cashflow({ secid }, AbortSignal.any([signal, AbortSignal.timeout(30000)]), today),
        signal,
        (done, count) => {
          if (!signal.aborted)
            status.textContent = tr("Loading schedules", "Загрузка выплат") + " · " + done + " / " + count;
        },
      );
      if (signal.aborted) return;
      errors = failures;
      render();
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    } finally {
      if (!signal.aborted) job = null;
    }
  }
  select.onchange = () => {
    year.value = "";
    load();
  };
  year.onchange = render;
  for (const button of periodButtons)
    button.onclick = () => {
      monthly = button.dataset.period === "month";
      for (const b of periodButtons) b.setAttribute("aria-pressed", String(b === button));
      if (!job) render();
    };
  status.onclick = (e) => {
    if (e.target.closest("[data-retry]")) load();
  };
  load();
}
