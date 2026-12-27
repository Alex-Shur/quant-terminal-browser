import DataTable from "../vendor/bond-grid/grid.js";
import { tr } from "./ai/web-client.js";
import { shortIssuerName } from "./bond-analysis.js";
import { esc } from "./api.js";

const compare = (dir) => (a, b) =>
  a == null
    ? +(b != null)
    : b == null
      ? -1
      : dir * (typeof a === "number" ? a - b : String(a).localeCompare(String(b)));
DataTable.ext.type.order["bond-asc"] = compare(1);
DataTable.ext.type.order["bond-desc"] = compare(-1);

const columnClasses = {
  issuer: "bd-text-column",
  account: "bd-text-column",
  comment: "bd-text-column",
  sector: "bd-text-column",
  agency: "bd-text-column",
  source: "bd-text-column",

  type: "bd-text-column",
  pricePct: "bd-compact bd-percent",
  yieldPct: "bd-compact bd-percent",
  durationDays: "bd-compact bd-duration",
  maturity: "bd-compact bd-maturity",
  couponPct: "bd-compact bd-rate",
  nextCoupon: "bd-compact bd-payment-date",
  months: "bd-compact bd-months",
  coupon: "bd-compact bd-amount",
  accrued: "bd-compact bd-accrued",
  face: "bd-compact bd-face",
  offer: "bd-compact bd-date",
};
const numeric = new Set([
  "value",
  "quantity",
  "count",
  "averagePricePct",
  "unitPrice",
  "averageUnitPrice",
  "cap",
  "weight",
  "yieldPct",
  "pricePct",
  "durationDays",
  "tradesToday",
  "minDailyTrades",
  "couponPct",
  "coupon",
  "accrued",
  "face",
]);
const comparisons = { equal: "Равно", notEqual: "Не равно", empty: "Пусто", notEmpty: "Не пусто" };
const columnLanguage = {
  dropdown: "Меню колонки",
  orderAsc: "По возрастанию",
  orderDesc: "По убыванию",
  orderRemove: "Убрать из сортировки",
  orderClear: "Сбросить сортировку",
  orderAddAsc: "Добавить по возрастанию",
  orderAddDesc: "Добавить по убыванию",
  searchClear: "Очистить поиск",
  search: {
    text: {
      ...comparisons,
      contains: "Содержит",
      notContains: "Не содержит",
      starts: "Начинается с",
      ends: "Заканчивается на",
    },
    number: {
      ...comparisons,
      greater: "Больше",
      greaterOrEqual: "Больше или равно",
      less: "Меньше",
      lessOrEqual: "Меньше или равно",
    },
  },
};

// Keep the input array in source order. Row indices belong to DataTables,
// whereas scroll offsets and exports refer to its ordered result.
export function createBondGrid(
  host,
  fields,
  titles,
  rows,
  { pageSize, paged, sort, render, reorder, ordered, range, hint, searches, offset },
) {
  host.classList.add("bd-grid");
  const table = document.createElement("table");
  // Keep compact columns at their intrinsic widths in the expanded panel.
  table.style.width = "auto";
  const header = table.createTHead().insertRow();
  for (const key of fields) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = titles[key];
    header.append(th);
  }
  host.replaceChildren(table);
  const height = () =>
    Math.max(44, host.clientHeight - (host.querySelector(".dt-scroll-head")?.offsetHeight || 34));
  const order = sort.filter(([k]) => fields.includes(k)).map(([k, d]) => [fields.indexOf(k), d]);
  const dt = new DataTable(table, {
    language: {
      zeroRecords: tr("No matches", "Нет совпадений"),
      columnControl: document.documentElement.lang === "ru" ? columnLanguage : {},
      aria: {
        orderable: tr(" · Sort", " · Сортировать"),
        orderableReverse: tr(" · Reverse order", " · Обратная сортировка"),
      },
    },
    layout: { topStart: null, topEnd: null, bottomStart: null, bottomEnd: null },
    searching: true,
    // Restore only the current screen's column searches across layout changes.
    // The terminal already manages sorting and visibility in IndexedDB.
    stateSave: !!searches,
    stateSaveCallback: () => {},
    stateLoadCallback: () => (searches ? { time: Date.now(), columnControl: searches } : null),
    info: false,
    deferRender: true,
    orderClasses: false,
    orderDescReverse: false,
    order,
    scrollX: true,
    scrollY: height() + "px",
    pageLength: pageSize,
    displayStart: paged ? (offset?.start ?? 0) : 0,
    scroller: paged ? false : { rowHeight: 44, displayBuffer: 5 },
    colReorder: { columns: fields.slice(1).map((_, i) => i + 1) },
    data: rows,
    createdRow: (tr, b, i) => {
      tr.dataset.row = i;
    },
    columns: fields.map((k) => ({
      name: k,
      className: columnClasses[k] || "",
      title: esc(titles[k]),
      type: "bond",
      data: null,
      columnControl: [
        [
          "orderAsc",
          "orderDesc",
          "orderRemove",
          "orderClear",
          "orderAddAsc",
          "orderAddDesc",
          "spacer",
          numeric.has(k) ? "searchNumber" : "searchText",
          "searchClear",
        ],
      ],

      orderSequence: ["asc", "desc"],
      render: (b, type) => {
        if (type === "display") return render(b, k);
        if (type === "export" && k === "weight" && b.weights?.length)
          return b.weights.map((w) => w.percent + " " + w.currency).join(" · ");
        if (type === "filter" && (k === "issuer" || (k === "name" && !b.secid))) return shortIssuerName(b[k]) ?? "";
        if (numeric.has(k) && b[k] != null && b[k] !== "" && Number.isFinite(+b[k])) return +b[k];
        if (type === "filter") return b[k] ?? "";
        return b[k] ?? (type === "export" ? "" : null);
      },
      createdCell: (td, _, b) => {
        if (k === "yieldPct") td.classList.add("bd-yield");
        if (k !== "name" && b[k] != null) td.title = String(b[k]);
      },
    })),
  });
  const body = host.querySelector(".dt-scroll-body");
  const head = host.querySelector(".dt-scroll-head");
  head.title = hint;
  const normalizeDecimal = (e) => {
    if (e.target.matches(".dtcc-searchNumber input") && e.target.value.includes(","))
      e.target.value = e.target.value.replace(",", ".");
  };
  host.addEventListener("input", normalizeDecimal, true);
  // A press on a column menu must not start a ColReorder drag.
  for (const event of ["mousedown", "touchstart"])
    head.addEventListener(
      event,
      (e) => {
        if (e.target.closest(".dtcc")) e.stopPropagation();
      },
      true,
    );
  const bounds = () => {
    if (!paged) return dt.scroller.page();
    const { start, end } = dt.page.info();
    return { start, end: end - 1 };
  };
  let reported;
  const report = () => {
    const { start, end } = bounds();
    const total = dt.page.info().recordsDisplay;
    const next = [start, end, total].join("/");
    if (next !== reported) range(total ? start + 1 : 0, total ? end + 1 : 0, total);
    reported = next;
  };
  const names = () => dt.columns().names().toArray();
  const sorting = () => dt.order().map(([i, d]) => [dt.column(i).name(), d]);
  let last = JSON.stringify(sorting()),
    destroyed = false,
    frame;
  dt.on("columns-reordered", () => {
    if (!destroyed) reorder(names());
  });
  dt.on("order", () => {
    if (destroyed) return;
    const next = sorting();
    if (JSON.stringify(next) !== last) {
      last = JSON.stringify(next);
      ordered(next);
    }
  });
  body.addEventListener("scroll", report);
  dt.on("draw", report);
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (destroyed || !host.isConnected) return;
      const h = height() + "px";
      if (body.style.maxHeight !== h) {
        body.style.height = body.style.maxHeight = h;
        if (!paged) dt.scroller.measure();
      }
      report();
    });
  });
  observer.observe(host);
  if (offset) {
    body.scrollLeft = offset.left;
    body.scrollTop = offset.top;
  }
  report();
  const sorted = () => dt.rows({ order: "applied", search: "applied" }).data().toArray();
  return {
    sorted,
    names,
    offset: () => ({ left: body.scrollLeft, top: body.scrollTop, start: dt.page.info().start }),
    searches: () => dt.state()?.columnControl,
    clearSearch: () => dt.columns().columnControl.searchClear().draw(),
    page(direction) {
      dt.page(direction).draw("page");
      body.scrollTop = 0;
    },
    visible() {
      const { start, end } = bounds();
      return sorted().slice(start, end + 1);
    },
    update(data, reset) {
      const x = body.scrollLeft,
        y = reset ? 0 : body.scrollTop;
      reported = null;
      dt.clear().rows.add(data).draw(reset);
      body.scrollLeft = x;
      body.scrollTop = y;
      report();
    },
    async excel() {
      const { default: zip } = await import("../vendor/bond-grid/zip.js");
      if (destroyed) return;
      if (!dt.buttons().count()) {
        DataTable.Buttons.jszip(zip);
        new DataTable.Buttons(dt, {
          buttons: [
            {
              extend: "excelHtml5",
              title: null,
              filename: "MOEX-bonds",
              exportOptions: {
                orthogonal: "export",
                stripHtml: false,
                decodeEntities: false,
                escapeExcelFormula: true,
              },
            },
          ],
        });
      }
      dt.button(0).trigger();
    },
    destroy() {
      destroyed = true;
      host.removeEventListener("input", normalizeDecimal, true);
      observer.disconnect();
      cancelAnimationFrame(frame);
      body.removeEventListener("scroll", report);
      dt.destroy(true);
      host.classList.remove("bd-grid");
    },
  };
}
