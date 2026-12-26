import { t } from "./i18n.js";
import { prefix } from "../browser/store.js";
// Drag handles for the bottom panel (height) and the side panel (width). Sizes are kept in localStorage.

export const LIMITS = {
  bottom: { min: 120, keepChart: 200, fallback: 370 },
  side: { min: 250, keepChart: 360, fallback: 338 },
};

// Clamp a dragged size so the panel stays usable and the chart keeps at least `keepChart` px.
export function clampSize(size, available, { min, keepChart }) {
  const max = Math.max(min, available - keepChart);
  return Math.round(Math.min(max, Math.max(min, size)));
}

function load(key, fallback) {
  try {
    return Number(localStorage.getItem(prefix + key)) || fallback;
  } catch {
    return fallback;
  }
}
function save(key, v) {
  try {
    localStorage.setItem(prefix + key, String(v));
  } catch {
    /* storage off */
  }
}

// axis "y": handle on the panel's top edge, dragging up makes it taller. axis "x": handle on the left edge.
export function makeResizable(panel, container, { axis, key, limits, onResize }) {
  const prop = axis === "y" ? "height" : "width";
  const avail = () => (axis === "y" ? container.clientHeight : container.clientWidth);
  const apply = (v) => {
    panel.style[prop] = `${clampSize(v, avail(), limits)}px`;
  };
  let preferred = load(key, limits.fallback);
  apply(preferred);

  const handle = document.createElement("div");
  handle.className = `resize-handle resize-${axis}`;
  handle.dataset.tip = "Drag to resize, double-click to reset";
  handle.title = t(handle.dataset.tip);
  panel.prepend(handle);

  handle.addEventListener("pointerdown", (e) => {
    if (panel.classList.contains("collapsed")) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const start = axis === "y" ? e.clientY : e.clientX,
      startSize = panel.getBoundingClientRect()[prop];
    document.body.classList.add(`resizing-${axis}`);
    const move = (ev) => {
      const now = axis === "y" ? ev.clientY : ev.clientX;
      apply(startSize + (start - now));
      onResize?.();
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      document.body.classList.remove(`resizing-${axis}`);
      preferred = parseFloat(panel.style[prop]);
      save(key, preferred);
      onResize?.();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("dblclick", () => {
    preferred = limits.fallback;
    apply(preferred);
    save(key, preferred);
    onResize?.();
  });
  window.addEventListener("resize", () => apply(preferred));
  return (value) => {
    preferred = parseFloat(value) || limits.fallback;
    apply(preferred);
    save(key, preferred);
  };
}
