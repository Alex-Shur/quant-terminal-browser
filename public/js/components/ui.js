import { esc } from "../api.js";
import { t } from "../i18n.js";

export const $ = (s, el = document) => el.querySelector(s);
export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const icon = (name) => `<svg aria-hidden="true"><use href="./icons/lucide.svg#${name}"/></svg>`;

let closePopup;
export function popup(anchor, html, className = "") {
  closePopup?.();
  const box = document.createElement("div");
  box.className = "popup " + className;
  box.innerHTML = html;
  document.body.append(box);
  const a = anchor.getBoundingClientRect?.() || { left: anchor.clientX, bottom: anchor.clientY };
  box.style.left = Math.max(6, Math.min(innerWidth - box.offsetWidth - 6, a.left)) + "px";
  box.style.top = Math.max(6, Math.min(innerHeight - box.offsetHeight - 6, a.bottom + 5)) + "px";
  const ctrl = new AbortController();
  const close = () => {
    box.remove();
    ctrl.abort();
    if (closePopup === close) closePopup = null;
  };
  closePopup = close;
  const opts = { capture: true, signal: ctrl.signal };
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!box.contains(e.target)) close();
    },
    opts,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        anchor.focus?.();
      }
      if (e.key === "Escape") e.stopPropagation();
    },
    opts,
  );
  window.addEventListener("resize", close, opts);
  box.querySelector("input:not([type=checkbox]), button:not(:disabled)")?.focus();
  return { box, close };
}

export function menu(anchor, actions) {
  const { box, close } = popup(
    anchor,
    actions
      .map(([label, fn, glyph], i) =>
        fn ? `<button data-index="${i}">${glyph ? icon(glyph) : ""}${esc(t(label))}</button>` : "<hr>",
      )
      .join(""),
    "menu",
  );
  box.onclick = (e) => {
    const item = e.target.closest("[data-index]");
    if (!item) return;
    close();
    actions[item.dataset.index][1]();
  };
  box.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const items = [...box.querySelectorAll("button")];
    items[
      (items.indexOf(document.activeElement) + (e.key === "ArrowUp" ? -1 : 1) + items.length) %
        items.length
    ].focus();
  };
}

export function chooseColumns(anchor, cols, selected, apply) {
  const { box, close } = popup(
    anchor,
    cols
      .map(
        ([key, label], i) =>
          `<label><input type="checkbox" value="${key}" ${i === 0 ? "checked disabled" : selected.includes(key) ? "checked" : ""}> ${esc(t(label))}</label>`,
      )
      .join("") + `<button class="btn primary">${t("Apply")}</button>`,
    "column-picker",
  );
  $("button", box).onclick = () => {
    apply([...box.querySelectorAll(":checked")].map((el) => el.value));
    close();
  };
}
