import { esc } from "../api.js";
import { t } from "../i18n.js";
import { drawingColor, strokePattern } from "../drawings.js";
import { chartColorField, bindColorPickers, validateColors } from "./color-picker.js";

export function drawingSettings(app, pane, item) {
  const symbol = pane.cfg.symbol;
  const note = item.type === "text";
  const caption = !["long", "short", "measure"].includes(item.type);
  const options = (values, selected) => values.map(([value, name]) =>
    `<option value="${value}" ${value === selected ? "selected" : ""}>${name}</option>`).join("");
  const card = app.modal("Drawing settings", `
    <div class="form-grid drawing-settings">
      ${chartColorField("drawingColor", "Colour", item.color, drawingColor(item))}
      <label class="field">${t("Opacity")} · <output></output>
        <input type="range" min="0" max="100" data-opacity>
      </label>
      ${note ? "" : `<label class="field">${t("Thickness")}
        <select data-width>${options([1, 1.5, 2, 3, 4, 5].map(w => [w, w + " px"]), item.width ?? 1.5)}</select>
      </label>
      <label class="field">${t("Line style")}
        <select data-style>${options([["solid", t("Solid")], ["dashed", t("Dashed")], ["dotted", t("Dotted")]], item.style || "solid")}</select>
      </label>`}
      ${caption ? `<label class="field">${t(note ? "Note text" : "Caption")}
        <input data-caption ${note ? "required" : 'maxlength="80"'} value="${esc((note ? item.text : item.label) || "")}">
      </label>` : ""}
      ${note ? "" : '<canvas width="360" height="32" aria-hidden="true"></canvas>'}
    </div>`, {
    foot: `<button class="btn" data-cancel>${t("Cancel")}</button><button class="btn primary" data-ok>${t("Apply")}</button>`,
  });
  const field = selector => card.querySelector(selector);
  const opacity = field("[data-opacity]");
  opacity.value = item.opacity ?? 100;
  const read = () => ({
    color: field("#drawingColor").dataset.hex,
    opacity: Number(opacity.value),
    ...(!note && { width: Number(field("[data-width]").value), style: field("[data-style]").value }),
    ...(caption && { [note ? "text" : "label"]: field("[data-caption]").value.trim() }),
  });
  bindColorPickers(card);
  function preview() {
    const { color, opacity, width, style } = read();
    field("output").value = opacity + "%";
    if (note) return;
    const ctx = field("canvas").getContext("2d");
    ctx.clearRect(0, 0, 360, 32);
    ctx.strokeStyle = color;
    ctx.globalAlpha = opacity / 100;
    ctx.lineWidth = width;
    ctx.lineCap = style === "dotted" ? "round" : "butt";
    ctx.setLineDash(strokePattern(style, width));
    ctx.beginPath();
    ctx.moveTo(6, 16);
    ctx.lineTo(354, 16);
    ctx.stroke();
  }
  field(".drawing-settings").oninput = preview;
  preview();
  field("[data-cancel]").onclick = () => app.closeModal();
  field("[data-ok]").onclick = () => {
    if (!validateColors(card)) return;
    const values = read();
    if (note && !values.text) return field("[data-caption]").focus();
    if (pane.cfg.symbol === symbol && pane.drawings.items.includes(item)) {
      Object.assign(item, values);
      pane.drawings.update();
      app.saveDrawings(symbol, pane.drawings.items);
    } else app.toast(t("Drawing no longer available"), "err");
    app.closeModal();
  };
}
