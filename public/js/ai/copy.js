import { t } from "../i18n.js";
import { tr } from "./web-client.js";
import { icon } from "../components/ui.js";

// Local HTTP servers may lack the async Clipboard API. Preserve the draft and
// the user's focus when falling back to the browser's selection-based copy.
function copySelection(text) {
  const active = document.activeElement;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const field = document.createElement("textarea");
  field.className = "ai-copy-source";
  field.readOnly = true;
  field.value = text;
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    if (!document.execCommand("copy")) throw new Error("Copy unavailable");
  } finally {
    field.remove();
    active?.focus({ preventScroll: true });
    if (range) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
}

async function chartPNG(img) {
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png"),
  );
}

function copyHint(button) {
  const title = tr("Copy", "Копировать") + " · " + t(button.dataset.copyLabel);
  button.title = title;
  button.setAttribute("aria-label", title);
}

export function translateCopies(stream) {
  for (const button of stream.querySelectorAll("button.ai-copy[data-copy-label]")) {
    if (!button.dataset.state) copyHint(button);
    const bar = button.parentElement;
    if (bar.classList.contains("ai-copy-bar")) bar.firstChild.nodeValue = t(button.dataset.copyLabel);
  }
}

export function copyButton(label, read) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ai-copy";
  button.setAttribute("aria-live", "polite");
  button.dataset.copyLabel = label;
  let timer;
  function show(state, title) {
    button.dataset.state = state;
    button.innerHTML = icon(state === "ok" ? "check" : state === "error" ? "x" : "copy");
    if (!state) return copyHint(button);
    button.title = title;
    button.setAttribute("aria-label", title);
  }
  const reset = () => show("");
  reset();
  button.onclick = async () => {
    clearTimeout(timer);
    try {
      const value = read();
      if (value instanceof HTMLImageElement) {
        const item = new ClipboardItem({ "image/png": chartPNG(value) });
        await navigator.clipboard.write([item]);
      } else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else copySelection(value);
      show("ok", tr("Copied", "Скопировано"));
    } catch {
      show("error", tr("Could not copy. Check clipboard access.", "Не удалось скопировать. Проверьте доступ к буферу обмена."));
    }
    timer = setTimeout(reset, 1800);
  };
  return button;
}

export function copyBar(label, read) {
  const bar = document.createElement("div");
  bar.className = "ai-copy-bar";
  bar.textContent = t(label);
  bar.append(copyButton(label, read));
  return bar;
}

export function tableText(table) {
  return Array.from(table.rows, (row) =>
    Array.from(row.cells, (cell) => cell.innerText.replace(/[\t\r\n]+/g, " ")).join("\t"),
  ).join("\n");
}
