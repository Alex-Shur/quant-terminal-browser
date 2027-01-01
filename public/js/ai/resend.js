import { icon } from "../components/ui.js";
import { tr } from "./web-client.js";

const commands = {
  run_javascript: "/js", run_python: "/python", web_search: "/search",
  web_fetch: "/fetch", extract_tables: "/tables",
};

// Only manually submitted commands have original input. Never replay a model or WebMCP call.
export function originalCommand(entry) {
  if (!Object.hasOwn(commands, entry.name)) return;
  const name = commands[entry.name];
  if (!name || ![name, "/"].includes(entry.origin) || typeof entry.command !== "string") return;
  if (entry.command.trim().split(/\s+/)[0].toLowerCase() === name) return name;
}

export function isSubmitKey(event, sendKey) {
  return event.key === "Enter" && !event.shiftKey && !event.altKey && !event.metaKey &&
    !event.isComposing && (sendKey === "enter" ? !event.ctrlKey : event.ctrlKey);
}

export function messageActions(block, entry, resend, busy, sendKey) {
  const command = originalCommand(entry);
  if (entry.role !== "user" && !command) return;
  const text = command ? entry.command : entry.text;
  const actions = document.createElement("span");
  actions.className = "ai-message-actions";
  function button(glyph, label) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "ai-message-action";
    node.title = label;
    node.setAttribute("aria-label", label);
    node.innerHTML = icon(glyph);
    node.disabled = busy;
    actions.append(node);
    return node;
  }
  const edit = button("pencil", tr("Edit and resend", "Изменить и отправить заново"));
  const repeat = button("repeat", tr("Resend", "Отправить повторно"));
  if (command) block.querySelector("summary").prepend(actions);
  else block.querySelector(".ai-copy").after(actions);
  actions.onclick = event => {
    event.preventDefault();
    event.stopPropagation();
  };
  repeat.onclick = () => resend(entry, text);
  edit.onclick = () => {
    const editor = document.createElement("div");
    editor.className = "ai-message-editor";
    const area = document.createElement("textarea");
    area.className = "in";
    area.setAttribute("aria-label", edit.title);
    area.value = text;
    const buttons = document.createElement("div");
    buttons.className = "ai-row";
    const cancel = document.createElement("button");
    const submit = document.createElement("button");
    cancel.type = submit.type = "button";
    cancel.className = "btn small";
    submit.className = "btn small primary";
    cancel.textContent = tr("Cancel", "Отмена");
    submit.textContent = tr("Resend", "Отправить заново");
    submit.title = sendKey() === "enter" ? "Enter" : "Ctrl+Enter";
    const wasOpen = block.open;
    if (command) block.open = true;
    block.classList.add("ai-editing");
    buttons.append(cancel, submit);
    editor.append(area, buttons);
    block.append(editor);
    cancel.onclick = () => {
      editor.remove();
      block.classList.remove("ai-editing");
      if (command) block.open = wasOpen;
      edit.focus();
    };
    submit.onclick = () => {
      if (area.reportValidity()) resend(entry, area.value.trim());
    };
    editor.onkeydown = event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape" || (event.target === area && isSubmitKey(event, sendKey()))) {
        event.preventDefault();
        if (!event.repeat) (event.key === "Escape" ? cancel : submit).click();
      }
    };
    area.oninput = () => {
      area.style.height = "auto";
      area.style.height = area.scrollHeight + 4 + "px";
      const value = area.value.trim();
      submit.disabled = !value;
      const prefix = value.split(/\s+/)[0].toLowerCase();
      area.setCustomValidity(command && (prefix !== command || !value.slice(command.length).trim())
        ? tr("Enter arguments after ", "Укажите аргументы после ") + command : "");
    };
    area.oninput();
    area.focus();
    area.setSelectionRange(text.length, text.length);
    buttons.scrollIntoView({ block: "nearest" });
  };
}
