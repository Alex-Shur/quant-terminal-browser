import { esc } from "../api.js";
import { t } from "../i18n.js";

// Neutral and saturated rows, then six shades of each hue.
const colors = `
  ffffff dbdbdb b8b8b8 9b9b9b 7b7b7b 606060 434343 222222 0d0d0d 000000
  f23645 ff9800 ffeb3b 4caf50 009688 00bcd4 2962ff 673ab7 9c27b0 e91e63
  fccacd ffe0b2 fff9c4 c8e6c9 b2dfdb b2ebf2 bbdefb d1c4e9 e1bee7 f8bbd0
  faa1a4 ffcc80 fff59d a5d6a7 80cbc4 80deea 90caf9 b39ddb ce93d8 f48fb1
  f77c80 ffb74d fff176 81c784 4db6ac 4dd0e1 64b5f6 9575cd ba68c8 f06292
  f5515e ffa726 ffee58 66bb6a 26a69a 26c6da 3179f5 7e57c2 ab47bc ec407a
  b22833 f57c00 fbc02d 388e3c 00796b 0097a7 1848cc 512da8 7b1fa2 c2185b
  801922 e65100 f57f17 1b5e20 004d40 006064 0c3299 311b92 4a148c 880e4f
`.trim().split(/\s+/).map(hex => "#" + hex);

const swatches = colors.map(color =>
  `<button type="button" tabindex="-1" data-swatch="${color}" style="background:${color}"
    aria-label="${color}" aria-pressed="false" title="${color}"></button>`).join("");

export function colorPicker(hex, { key, original, id }) {
  const attrs = id ? `id="${esc(id)}"` : `data-c="${esc(key)}" data-original="${esc(original)}"`;
  return `<div class="color-palette" role="group" aria-label="${t("Colour")}">${swatches}</div>
    <label class="color-hex"><span>${t("Custom colour")} · HEX</span>
      <input type="text" class="in" data-hex ${attrs} value="${esc(hex)}" placeholder="#2962ff"
        autocomplete="off" spellcheck="false" autocapitalize="off">
      <small>#RGB / #RRGGBB</small>
    </label>`;
}

export function chartColorField(id, label, value, fallback) {
  const hex = /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  return `<div class="field">${t(label)}
    <details class="chart-color" name="chart-colors">
      <summary aria-label="${t(label)}"><i></i><span></span></summary>
      ${colorPicker(hex, { id })}
    </details>
  </div>`;
}

function parseHex(value) {
  const hex = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[a-f0-9]{3}$/.test(hex)) return "#" + hex.replace(/./g, c => c + c);
  if (/^[a-f0-9]{6}$/.test(hex)) return "#" + hex;
  return null;
}

export function bindColorPickers(card) {
  for (const input of card.querySelectorAll("[data-hex]")) {
    const row = input.closest("details"), grid = row.querySelector(".color-palette");
    const buttons = grid.querySelectorAll("button");
    const readout = row.querySelector(".chart-color summary span");
    const update = () => {
      const hex = parseHex(input.value);
      input.setAttribute("aria-invalid", !hex);
      if (!hex) return;
      input.dataset.hex = hex;
      row.style.setProperty("--plot-color", hex);
      if (readout) readout.textContent = hex;
      const selected = colors.indexOf(hex);
      grid.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      buttons[selected]?.setAttribute("aria-pressed", "true");
      grid.querySelector('[tabindex="0"]')?.setAttribute("tabindex", "-1");
      buttons[Math.max(selected, 0)].tabIndex = 0;
    };
    input.oninput = update;
    input.onblur = () => {
      if (parseHex(input.value)) input.value = input.dataset.hex;
    };
    grid.onclick = e => {
      const hex = e.target.dataset.swatch;
      if (!hex) return;
      input.value = hex;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // One tab stop per palette. Arrow keys move focus, Enter or Space selects.
    grid.onkeydown = e => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = buttons[colors.indexOf(e.target.dataset.swatch) + step];
      if (next) {
        e.target.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    };
    row.querySelector("summary").addEventListener("click", () => {
      requestAnimationFrame(() => {
        if (row.open) row.scrollIntoView({ block: "nearest" });
      });
    });
    update();
  }
}

export function validateColors(card) {
  for (const input of card.querySelectorAll("[data-hex]")) {
    const hex = parseHex(input.value);
    if (!hex) {
      input.setAttribute("aria-invalid", "true");
      input.closest("details").open = true;
      input.focus();
      return false;
    }
    input.value = hex;
  }
  return true;
}
