import { plotKinds, colorModes, plotConfig, hasFill, hasStroke, isOHLC, isBand } from "../../lib/plots.js";
import { esc } from "../api.js";
import { t } from "../i18n.js";
import { colorPicker } from "./color-picker.js";

// Lightweight Charts dash lengths are multiples of the stroke width.
const styles = [
  ["Solid", []],
  ["Dotted", [1, 1]],
  ["Dashed", [2, 2]],
  ["Long dash", [6, 6]],
  ["Sparse dots", [1, 4]],
];
const widths = [1, 2, 3, 4];
const validOpacity = v => Number.isInteger(v) && v >= 0 && v <= 100;

export function plotOpacity(ind, out) {
  const saved = ind.opacities?.[out.key];
  return validOpacity(saved) ? saved : validOpacity(out.opacity) ? out.opacity : 100;
}

// Normalise CSS colours from custom indicators for the HEX field.
// Keep the original alpha when attenuating an already translucent series.
let context;
function rgba(color) {
  if (/^#[\da-f]{6}$/i.test(color)) {
    const n = parseInt(color.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255, 255];
  }
  if (!context) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    context = canvas.getContext("2d", { willReadFrequently: true });
    context.globalCompositeOperation = "copy";
  }
  context.fillStyle = "#2962ff";
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data;
}

export function withOpacity(color, opacity) {
  if (opacity === 100 || !color) return color;
  if (color === "rgba(0,0,0,0)") return color;
  const [r, g, b, a] = rgba(color);
  return `rgba(${r},${g},${b},${a / 255 * (opacity / 100)})`;
}

function baseColor(ind, out) {
  return ind.colors?.[out.key] || (ind.id.startsWith("custom:") && out.color) || ind.autoColors?.[out.key] || out.color || "#2962ff";
}

// Keep legend text readable even when the plotted data is translucent.
export function legendColor(ind, out, result, i) {
  const { kind, colorBy, downColor, baseValue } = plotConfig(ind, out);
  const main = baseColor(ind, out);
  if (colorBy === "fixed") return main;
  if (colorBy === "direction") return result["@down:" + out.key]?.[i] ? downColor : main;
  if (colorBy === "value" || kind === "baseline") return result[out.key][i] < baseValue ? downColor : main;
  if (isOHLC(kind)) {
    const candle = result["@ohlc:" + out.key]?.[i];
    return candle?.close < candle?.open ? downColor : main;
  }
  if (kind === "histogram") return result.colors?.[i] || main;
  return main;
}

export function plotOptions(ind, out) {
  const color = withOpacity(baseColor(ind, out), plotOpacity(ind, out));
  const saved = ind.lineStyles?.[out.key], width = ind.lineWidths?.[out.key];
  return {
    color,
    lineWidth: widths.includes(width) ? width : (out.lineWidth ?? 1),
    lineStyle: Number.isInteger(saved) && styles[saved] ? saved : (out.lineStyle ?? 0),
  };
}

function strokeControls(key, name, { lineStyle, lineWidth }) {
  const options = styles.map(([label], i) =>
    `<option value="${i}" ${i === lineStyle ? "selected" : ""}>${t(label)}</option>`).join("");
  const buttons = widths.map(w =>
    `<label title="${w} px"><input type="radio" name="width-${key}" data-line-width="${key}" value="${w}"
      aria-label="${name} · ${w} px" ${w === lineWidth ? "checked" : ""}><span style="height:${w}px"></span></label>`).join("");
  return `<div class="plot-stroke">
    <div>${t("Thickness")}<div class="plot-widths" role="group" aria-label="${t("Thickness")}">${buttons}</div></div>
    <label>${t("Line style")}<select class="in" data-line-style="${key}" aria-label="${name} · ${t("Line style")}">${options}</select></label>
  </div>`;
}

function options(items, selected) {
  return Object.entries(items).map(([v, label]) =>
    `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(t(label))}</option>`).join("");
}

export function plotSettings(outputs, ind) {
  if (!outputs.length) return "";
  const rows = outputs.map(out => {
    const key = esc(out.key), name = esc(out.label || out.key);
    const color = baseColor(ind, out), opacity = plotOpacity(ind, out), p = plotConfig(ind, out);
    const hex = "#" + Array.from(rgba(color).slice(0, 3), c => c.toString(16).padStart(2, "0")).join("");
    const others = outputs.filter(o => o.key !== out.key);
    const targets = Object.fromEntries(others.map(o => [o.key, o.label || o.key]));
    const other = p.fillTo || ({ upper: "lower", lower: "upper", spanA: "spanB", spanB: "spanA" })[out.key];
    const kinds = Object.fromEntries(Object.entries(plotKinds).filter(([k]) => others.length || !isBand(k)));
    return `<details class="plot-row" ${outputs.length === 1 ? "open" : ""}>
      <summary><span class="grow">${name}</span><span class="plot-readout"></span>
        <span class="plot-sample" aria-hidden="true"><i></i>
          <svg viewBox="0 0 76 18"><line x1="0" x2="76" y1="9" y2="9"/><path/></svg>
        </span>
      </summary>
      <div class="plot-editor">
        <div class="plot-modes">
          <label>${t("Plot type")}<select class="in" data-kind>${options(kinds, p.kind)}</select></label>
          <label>${t("Colour by")}<select class="in" data-color-by>${options(colorModes, p.colorBy)}</select></label>
        </div>
        <div class="plot-colours">
          <div class="plot-tabs" hidden>
            <button type="button" data-tone="primary" data-value="${hex}" aria-pressed="true">${t("Primary")}</button>
            <button type="button" data-tone="secondary" data-value="${esc(p.downColor)}" aria-pressed="false">${t("Secondary")}</button>
          </div>
          ${colorPicker(hex, { key: out.key, original: color })}
        </div>
        <div class="plot-fields">
          <div class="plot-opacity">
            <label>${t("Opacity")}<input type="range" min="0" max="100" value="${opacity}" data-opacity="${key}"></label>
            <span><input type="number" min="0" max="100" required value="${opacity}"
              data-opacity-value="${key}" aria-label="${name} · ${t("Opacity")} (%)">%</span>
          </div>
          ${strokeControls(key, name, plotOptions(ind, out))}
          <label data-base-field>${t("Base value")}<input class="in" data-base-value type="number" step="any" value="${esc(p.baseValue)}" required></label>
          <label data-target-field>${t("Fill to")}<select class="in" data-fill-to>${options(targets, other)}</select></label>
          <div class="plot-fill">
            <label>${t("Fill opacity")} %<input class="in" type="number" min="0" max="100" data-fill-opacity value="${esc(p.fillOpacity)}" required></label>
            <label><input type="checkbox" data-gradient ${p.gradient ? "checked" : ""}>${t("Gradient")}</label>
          </div>
        </div>
      </div>
    </details>`;
  }).join("");
  return `<h4>${t("Appearance")}</h4>${rows}`;
}

function selectedColor(row) {
  const input = row.querySelector("[data-c]");
  const hex = row.querySelector("[data-tone=primary]").dataset.value;
  return hex === input.defaultValue ? input.dataset.original : hex;
}

const samples = {
  step: "M0 14H23V8H51V3H76", curved: "M0 13C28 13 23 3 39 3S60 14 76 14",
  histogram: "M6 17V11M18 17V4M30 17V8M42 17V2M54 17V7M66 17V10",
  candles: "M10 3V16M28 0V12M46 5V18M64 2V15M8 6H12V12H8ZM26 3H30V9H26ZM44 8H48V15H44ZM62 5H66V10H62Z",
  bars: "M10 3V16M5 11H10M10 6H15M28 0V12M23 8H28M28 3H33M46 5V18M41 8H46M46 14H51M64 2V15M59 10H64M64 6H69",
  dots: "M8 9h1M23 9h1M38 9h1M53 9h1M68 9h1",
  linemarkers: "M8 9h1M38 9h1M68 9h1",
};

export function bindPlotPreviews(card) {
  for (const row of card.querySelectorAll(".plot-row")) {
    const get = selector => row.querySelector(selector);
    const line = get("line"), path = get("svg path"), color = get("[data-c]");
    const style = get("[data-line-style]"), mode = get("[data-color-by]");
    const opacity = get("[data-opacity]"), percent = get("[data-opacity-value]");
    const tones = row.querySelectorAll("[data-tone]");
    let active = tones[0];
    const selectTone = button => {
      active = button;
      for (const b of tones) b.setAttribute("aria-pressed", b === button);
      color.value = button.dataset.value;
      color.dispatchEvent(new Event("input", { bubbles: true }));
    };
    for (const button of tones) button.onclick = () => selectTone(button);
    const update = () => {
      const kind = get("[data-kind]").value, stroke = hasStroke(kind);
      const two = ["value", "direction"].includes(mode.value) || kind === "cloud" ||
        (mode.value === "auto" && (isOHLC(kind) || kind === "baseline"));
      if (!two && active !== tones[0]) return selectTone(tones[0]);
      get(".plot-tabs").hidden = !two;
      get(".plot-stroke").hidden = !stroke;
      get("[data-target-field]").hidden = !isBand(kind);
      get("[data-base-field]").hidden = !(mode.value === "value" || kind === "histogram" || kind === "baseline");
      get(".plot-fill").hidden = !hasFill(kind);
      for (const b of tones) b.style.setProperty("--tone", b.dataset.value);
      const width = get("[data-line-width]:checked").value;
      const preview = withOpacity(selectedColor(row), opacity.valueAsNumber);
      get(".plot-sample i").style.background = tones[0].dataset.value;
      get(".plot-readout").textContent = (stroke ? width + " px · " : "") + opacity.value + "%";
      line.setAttribute("stroke", samples[kind] && kind !== "linemarkers" ? "none" : preview);
      line.setAttribute("stroke-width", width);
      const dash = styles[style.value][1].map(n => n * width).join(" ") || "none";
      line.setAttribute("stroke-dasharray", dash);
      path.setAttribute("d", samples[kind] || "");
      path.setAttribute("stroke", preview);
      path.setAttribute("stroke-width", kind === "histogram" ? 8 : kind === "dots" || kind === "linemarkers" ? 5 : stroke ? width : 1.5);
      path.setAttribute("stroke-linecap", kind === "dots" || kind === "linemarkers" ? "round" : "butt");
      path.setAttribute("stroke-dasharray", ["curved","step"].includes(kind) ? dash : "none");
    };
    row.addEventListener("input", e => {
      if (e.target === color) active.dataset.value = color.dataset.hex;
      if (e.target === opacity) percent.value = opacity.value;
      if (e.target === percent && percent.validity.valid) opacity.value = percent.value;
      update();
    });
    percent.onblur = () => {
      const value = percent.valueAsNumber;
      if (Number.isFinite(value)) opacity.value = Math.round(value);
      percent.value = opacity.value;
      update();
    };
    update();
  }
}

export function savePlotSettings(card, ind) {
  const settings = { colors: {}, lineStyles: {}, lineWidths: {}, opacities: {}, plots: {} };
  for (const row of card.querySelectorAll(".plot-row")) {
    const get = selector => row.querySelector(selector);
    const key = get("[data-c]").dataset.c;
    const base = get("[data-base-value]"), fill = get("[data-fill-opacity]");
    for (const input of [base, fill]) {
      if (!input.closest("[hidden]") && !input.validity.valid) {
        row.open = true;
        input.reportValidity();
        return false;
      }
    }
    settings.colors[key] = selectedColor(row);
    settings.lineStyles[key] = Number(get("[data-line-style]").value);
    settings.lineWidths[key] = Number(get("[data-line-width]:checked").value);
    settings.opacities[key] = get("[data-opacity]").valueAsNumber;
    settings.plots[key] = {
      kind: get("[data-kind]").value, colorBy: get("[data-color-by]").value,
      downColor: get("[data-tone=secondary]").dataset.value,
      baseValue: base.validity.valid ? base.valueAsNumber : 0,
      fillTo: get("[data-fill-to]").value || undefined,
      fillOpacity: fill.validity.valid ? fill.valueAsNumber : 25,
      gradient: get("[data-gradient]").checked,
    };
  }
  Object.assign(ind, settings);
  return true;
}
