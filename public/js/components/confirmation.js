import { t } from "../i18n.js";

// Use a separate top-layer dialog so a question never replaces the underlying settings or editor.
function openDialog(title, { action, initial, message, notice = false, danger = false }) {
  const dialog = document.createElement("dialog");
  dialog.className = "qt-question";
  const form = document.createElement("form");
  form.method = "dialog";
  const heading = document.createElement("h3");
  heading.id = "qtQuestionTitle";
  heading.textContent = title;
  dialog.setAttribute("aria-labelledby", heading.id);
  form.append(heading);
  if (message) {
    const body = document.createElement("p");
    body.textContent = message;
    form.append(body);
  }
  const editing = initial !== undefined;
  const input = document.createElement("input");
  if (editing) {
    input.className = "in";
    input.autocomplete = "off";
    input.setAttribute("aria-labelledby", heading.id);
    input.value = initial;
    form.append(input);
  }
  const actions = document.createElement("div");
  actions.className = "qt-question-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn";
  cancel.textContent = t("Cancel");
  const accept = document.createElement("button");
  accept.type = "submit";
  accept.className = danger ? "btn danger" : "btn primary";
  accept.textContent = t(action);
  accept.dataset.accept = "";
  if (!notice) actions.append(cancel);
  actions.append(accept);
  form.append(actions);
  dialog.append(form);
  document.body.append(dialog);

  return new Promise((resolve) => {
    function finish(value) {
      dialog.close();
      dialog.remove();
      resolve(value);
    }
    cancel.onclick = () => finish(null);
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    dialog.onkeydown = (event) => event.stopPropagation();
    input.oninput = () => (accept.disabled = !input.value.trim());
    if (editing) input.oninput();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!accept.disabled) finish(editing ? input.value.trim() : true);
    };
    dialog.showModal();
    if (editing) {
      input.focus();
      input.select();
    } else (notice ? accept : cancel).focus();
  });
}

export function askConfirmation(title, action = "Delete", message) {
  return openDialog(title, { action, message, danger: true });
}

export function askText(title, initial = "", action = "Save") {
  return openDialog(title, { action, initial });
}

export function showNotice(title, message) {
  return openDialog(title, { action: "Close", message, notice: true });
}
