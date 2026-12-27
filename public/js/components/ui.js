import { esc } from "../api.js";
import { t } from "../i18n.js";

export const $ = (s, el = document) => el.querySelector(s);
export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const icon = (name) => `<svg aria-hidden="true"><use href="./icons/lucide.svg#${name}"/></svg>`;

let closePopup;
export function popup(anchor, html, className = "", { toggle = false } = {}) {
  if (toggle && anchor.getAttribute("aria-expanded") === "true") {
    closePopup?.();
    return null;
  }
  closePopup?.();
  if (toggle) anchor.setAttribute("aria-expanded", "true");
  const box = document.createElement("div");
  box.className = "popup " + className;
  box.innerHTML = html;
  document.body.append(box);
  const a = anchor.getBoundingClientRect?.() || { left: anchor.clientX, bottom: anchor.clientY };
  box.style.left = Math.max(6, Math.min(innerWidth - box.offsetWidth - 6, a.left)) + "px";
  box.style.top = Math.max(6, Math.min(innerHeight - box.offsetHeight - 6, a.bottom + 5)) + "px";
  const ctrl = new AbortController();
  const close = () => {
    if (toggle) anchor.setAttribute("aria-expanded", "false");
    box.remove();
    ctrl.abort();
    if (closePopup === close) closePopup = null;
  };
  closePopup = close;
  const opts = { capture: true, signal: ctrl.signal };
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!box.contains(e.target) && !(toggle && anchor.contains(e.target))) close();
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
      .map(([label, fn, glyph], i) => {
        if (!fn) return "<hr>";
        const nested = Array.isArray(fn);
        return `<button data-index="${i}" ${nested ? 'aria-haspopup="menu" aria-expanded="false"' : ""}>
          ${glyph ? icon(glyph) : ""}${esc(t(label))}${nested ? icon("chevron-right") : ""}</button>`;
      })
      .join(""),
    "menu",
  );
  let owner, child;
  function hideChild() {
    child?.remove();
    owner?.setAttribute("aria-expanded", "false");
    child = owner = null;
  }
  function showChild(button, focus) {
    if (owner !== button) {
      hideChild();
      const items = actions[button.dataset.index][1];
      if (!Array.isArray(items)) return;
      owner = button;
      owner.setAttribute("aria-expanded", "true");
      child = document.createElement("div");
      child.className = "popup menu submenu";
      child.setAttribute("role", "menu");
      child.setAttribute("aria-label", owner.textContent.trim());
      child.innerHTML = items.map(({ label, checked, glyph }, i) => {
        if (!label) return "<hr>";
        const attrs = checked == null ? 'role="menuitem"' : `role="menuitemcheckbox" aria-checked="${checked}"`;
        return `<button data-child="${i}" ${attrs}>${icon(glyph || "check")}${esc(label)}</button>`;
      }).join("");
      box.append(child);
      const r = owner.getBoundingClientRect();
      const left = r.right + child.offsetWidth <= innerWidth - 6 ? r.right : r.left - child.offsetWidth;
      child.style.left = Math.max(6, left) + "px";
      child.style.top = Math.max(6, Math.min(innerHeight - child.offsetHeight - 6, r.top - 6)) + "px";
    }
    if (focus) child?.querySelector("button")?.focus();
  }
  box.onpointerover = e => {
    const button = e.target.closest("[data-index]");
    if (button && e.pointerType === "mouse") showChild(button, false);
  };
  box.onclick = e => {
    const item = e.target.closest("button");
    if (!item) return;
    const fn = item.hasAttribute("data-child")
      ? actions[owner.dataset.index][1][item.dataset.child].run
      : actions[item.dataset.index][1];
    if (Array.isArray(fn)) return showChild(item, true);
    close();
    fn();
  };
  box.onkeydown = e => {
    const inside = child?.contains(e.target);
    if (e.key === "ArrowRight" && e.target.hasAttribute("aria-haspopup")) {
      e.preventDefault();
      return showChild(e.target, true);
    }
    if (e.key === "ArrowLeft" && inside) {
      e.preventDefault();
      owner.focus();
      return hideChild();
    }
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    if (!inside) hideChild();
    const items = [...(inside ? child : box).querySelectorAll(":scope > button")];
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
