import { exampleGroups } from "./examples.js";
import { modes, randomId } from "./registry.js";
import { tr } from "./web-client.js";
import { icon } from "../components/ui.js";

// Stable built-in IDs survive translations and reordering. User entries have a
// separate namespace, so a saved edit can never turn a default into a deletable row.
function merge(defaults, saved, field) {
  const changes = new Map();
  if (Array.isArray(saved))
    for (const row of saved) if (typeof row?.id === "string") changes.set(row.id, row);
  const rows = new Map(defaults.map(row => [row.id, row]));
  for (const [id, row] of changes)
    if (/^user-[a-f0-9]{32}$/.test(id) && typeof row[field] === "string") rows.set(id, null);
  return Array.from(rows, ([id, original]) => {
    const edit = changes.get(id);
    const value = typeof edit?.[field] === "string" ? edit[field] : original[field];
    const row = { id, original, disabled: edit?.disabled === true, [field]: value };
    if (field === "title") {
      row.glyph = original?.glyph || "folder-open";
      row.items = merge(original?.items || [], edit?.items, "text");
    } else row.mode = modes.includes(edit?.mode) ? edit.mode : original?.mode || "analyst";
    return row;
  });
}

export function readCollection(saved) {
  return merge(exampleGroups(), saved, "title");
}

// Persist only deviations from defaults so new built-ins and translations still appear.
export function collectionEdits(rows) {
  const saved = [];
  for (const row of rows) {
    const edit = { id: row.id };
    if (row.disabled) edit.disabled = true;
    for (const field of row.items ? ["title"] : ["text", "mode"])
      if (row[field] !== row.original?.[field]) edit[field] = row[field];
    if (row.items) {
      const items = collectionEdits(row.items);
      if (items.length) edit.items = items;
    }
    if (Object.keys(edit).length > 1) saved.push(edit);
  }
  return saved;
}

export function visibleGroups(saved) {
  return readCollection(saved)
    .filter(group => !group.disabled && group.title.trim())
    .map(group => ({ ...group, items: group.items.filter(item => !item.disabled && item.text.trim()) }))
    .filter(group => group.items.length);
}

function reset(row) {
  if (!row.original) return;
  row.disabled = false;
  if (row.items) {
    row.title = row.original.title;
    row.items.forEach(reset);
  } else {
    row.text = row.original.text;
    row.mode = row.original.mode;
  }
}

export function attachCollection(root, saved, modeLabels) {
  const section = root.closest(".ai-section");
  const summary = section.querySelector("summary small");
  let groups = readCollection(saved);
  let group = groups[0], selected, renaming = false;
  const builtIn = () => tr("Built-in", "Встроенный");
  const personal = () => tr("Custom", "Свой");
  const find = id => root.querySelector("#aiCollection" + id);

  function status() {
    const count = group => group.disabled ? 0 : group.items.filter(row => !row.disabled && row.text.trim()).length;
    const enabled = groups.reduce((n, g) => n + count(g), 0);
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    summary.textContent = tr("Enabled · ", "Включено · ") + enabled + " / " + total;
    for (const [i, option] of Array.from(find("Group").options).entries()) {
      const g = groups[i];
      option.text = (g.title || tr("Untitled", "Без названия")) +
        (g.disabled ? tr(" · off", " · выкл.") : " · " + count(g));
    }
  }

  function confirmAction(after, question, action, callback) {
    root.querySelector(".ai-collection-confirm")?.remove();
    const box = document.createElement("div");
    box.className = "ai-collection-confirm";
    box.setAttribute("role", "alert");
    const message = document.createElement("p");
    message.textContent = question;
    box.append(message);
    for (const [label, fn] of [[action, callback], [tr("Cancel", "Отмена"), () => box.remove()]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn small";
      button.textContent = label;
      button.onclick = fn;
      box.append(button);
    }
    after.after(box);
    box.scrollIntoView({ block: "nearest" });
  }

  function itemRow(item) {
    const row = document.createElement("div");
    row.className = "ai-collection-item";
    row.dataset.item = item.id;
    const open = selected === item;
    row.innerHTML = '<div class="ai-collection-line"><input type="checkbox">' +
      '<button type="button" class="ai-collection-edit" aria-expanded="' + open + '">' +
      '<span></span>' + icon("pencil") + '</button></div>';
    const enabled = row.querySelector("input"), edit = row.querySelector("button");
    const title = edit.querySelector("span");
    function caption() {
      title.textContent = item.text.trim().split("\n", 1)[0] || tr("New prompt", "Новый промпт");
      edit.title = title.textContent;
      enabled.setAttribute("aria-label", tr("Show prompt · ", "Показывать промпт · ") + title.textContent);
    }
    caption();
    enabled.checked = !item.disabled;
    enabled.onchange = () => { item.disabled = !enabled.checked; status(); };
    edit.onclick = () => {
      selected = open ? undefined : item;
      render();
      if (selected) find("Text").focus();
    };
    if (!open) return row;
    const editor = document.createElement("div");
    editor.className = "ai-collection-editor";
    editor.innerHTML = '<small>' + (item.original ? builtIn() : personal()) + ' · ' +
      tr("First line labels the button", "Первая строка — название кнопки") + '</small>' +
      '<textarea id="aiCollectionText" class="in" rows="6" maxlength="16000" aria-label="' +
      tr("Prompt text", "Текст промпта") + '"></textarea>' +
      '<label>' + tr("Suggested mode", "Подходящий режим") +
      '<select class="in" id="aiCollectionMode"></select></label>' +
      '<div class="ai-row"><button type="button" class="btn small" id="aiCollectionItemAction">' +
      (item.original ? tr("Reset prompt", "Сбросить промпт") : tr("Delete prompt", "Удалить промпт")) +
      '</button></div>';
    const area = editor.querySelector("textarea"), mode = editor.querySelector("select");
    area.value = item.text;
    area.oninput = () => {
      item.text = area.value;
      area.setCustomValidity("");
      caption();
      status();
    };
    modes.forEach((value, i) => mode.add(new Option(modeLabels[i], value)));
    mode.value = item.mode;
    mode.onchange = () => { item.mode = mode.value; };
    editor.querySelector("button").onclick = () => {
      if (item.original) {
        reset(item);
        render();
      } else {
        confirmAction(editor, tr("Delete this prompt?", "Удалить этот промпт?"), tr("Delete", "Удалить"), () => {
          group.items = group.items.filter(other => other !== item);
          selected = undefined;
          render();
        });
      }
    };
    row.append(editor);
    return row;
  }

  function render() {
    // All user-controlled text is assigned via value, textContent or Option below.
    root.innerHTML =
      '<div class="ai-row"><b>' + tr("Group", "Группа") +
      '</b><button type="button" class="btn small" id="aiCollectionAddGroup">' +
      tr("+ Group", "+ Группа") + '</button></div>' +
      '<select class="in" id="aiCollectionGroup" aria-label="' + tr("Group", "Группа") + '"></select>' +
      '<div class="ai-row"><label><input id="aiCollectionEnabled" type="checkbox">' +
      tr("Show group", "Показывать группу") + '</label>' +
      '<button type="button" class="btn small" id="aiCollectionRename">' + tr("Rename", "Название") +
      '</button></div><input class="in" id="aiCollectionTitle" maxlength="100" aria-label="' +
      tr("Group name", "Название группы") + '">' +
      '<div class="ai-row"><b>' + tr("Prompts", "Промпты") +
      '</b><button type="button" class="btn small" id="aiCollectionAddItem">' + tr("+ Prompt", "+ Промпт") +
      '</button></div><div id="aiCollectionItems"></div>' +
      '<div class="ai-row"><button type="button" class="btn small" id="aiCollectionGroupAction">' +
      (group.original ? tr("Reset group", "Сбросить группу") : tr("Delete group", "Удалить группу")) +
      '</button><button type="button" class="btn small" id="aiCollectionReset">' +
      tr("Reset built-ins", "Сбросить встроенные") + '</button></div>' +
      '<small>' + tr("Unchecked entries stay here. Empty groups are hidden in chat. Save to apply.",
        "Снятые флажки скрывают кнопки в чате. Пустые группы в чате не видны. Сохраните изменения.") + '</small>';
    const picker = find("Group"), name = find("Title"), enabled = find("Enabled");
    groups.forEach(g => picker.add(new Option(g.title, g.id)));
    picker.value = group.id;
    picker.onchange = () => {
      group = groups.find(g => g.id === picker.value);
      selected = undefined;
      renaming = false;
      render();
    };
    enabled.checked = !group.disabled;
    enabled.onchange = () => { group.disabled = !enabled.checked; status(); };
    name.hidden = !renaming;
    name.value = group.title;
    name.oninput = () => { group.title = name.value; name.setCustomValidity(""); status(); };
    find("Rename").onclick = () => {
      name.hidden = false;
      renaming = true;
      name.select();
    };
    find("AddGroup").onclick = () => {
      const title = tr("New group", "Новая группа");
      let unique = title;
      for (let n = 2; groups.some(g => g.title === unique); n++) unique = title + " " + n;
      group = { id: "user-" + randomId(), title: unique, items: [], glyph: "folder-open" };
      groups.push(group);
      selected = undefined;
      renaming = true;
      render();
      find("Title").select();
    };
    find("AddItem").onclick = () => {
      selected = { id: "user-" + randomId(), text: "", mode: "analyst" };
      group.items.push(selected);
      render();
      find("Text").focus();
    };
    const list = find("Items");
    if (group.items.length) list.append(...group.items.map(itemRow));
    else list.textContent = tr("No prompts yet", "В этой группе пока нет промптов");
    find("GroupAction").onclick = () => {
      const question = group.original
        ? tr("Restore this group’s defaults? Your prompts will stay.", "Вернуть настройки группы? Ваши промпты сохранятся.")
        : tr("Delete the group and all its prompts?", "Удалить группу со всеми её промптами?") + " (" + group.items.length + ")";
      confirmAction(find("GroupAction").parentElement, question,
        group.original ? tr("Reset", "Сбросить") : tr("Delete", "Удалить"), () => {
          if (group.original) reset(group);
          else {
            groups = groups.filter(g => g !== group);
            group = groups[0];
          }
          selected = undefined;
          renaming = false;
          render();
        });
    };
    find("Reset").onclick = () => confirmAction(find("Reset").parentElement,
      tr("Restore and enable all built-ins? Your groups and prompts will stay.",
        "Восстановить и включить все встроенные? Ваши группы и промпты сохранятся."),
      tr("Reset", "Сбросить"), () => { groups.forEach(reset); render(); });
    status();
  }

  render();
  return {
    read() {
      for (const g of groups) {
        const blank = g.items.find(item => !item.text.trim());
        if (g.title.trim() && !blank) continue;
        group = g;
        selected = blank;
        renaming = !g.title.trim();
        section.open = true;
        render();
        const field = find(renaming ? "Title" : "Text");
        field.setCustomValidity(tr("Enter text or remove this entry.", "Введите текст или удалите запись."));
        field.focus();
        field.reportValidity();
        return null;
      }
      return collectionEdits(groups);
    },
    translate() {
      const id = group.id;
      groups = readCollection(collectionEdits(groups));
      group = groups.find(g => g.id === id);
      selected = group.items.find(item => item.id === selected?.id);
      render();
    },
  };
}
