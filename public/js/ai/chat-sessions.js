import { prefix } from "../../browser/store.js";
import { icon } from "../components/ui.js";
import { randomId } from "./registry.js";
import { tr } from "./web-client.js";

// Chats are separate from settings backups and the market data cache.
// Read just the titles when opening the drawer, not every chart and tool result.
let database;
function openDatabase() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open(prefix + "chats", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("titles", { keyPath: "id" });
      request.result.createObjectStore("chats", { keyPath: "id" });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = null; };
      resolve(db);
    };
  }).catch(error => { database = null; throw error; });
  return database;
}

// Every persistent record written before favorites existed was explicitly bookmarked.
function chatData({ id, title, updated, model, chart, renamed, target, mode, entries, conversation, favorite = true }) {
  return { id, title, updated, model, chart, renamed, target, mode, entries, conversation, favorite };
}

// Temporary chats travel across the single reload after a full restore. They
// never appear in the history index and are consumed on startup.
const handoff = "@restore";
async function storage(action, session) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const read = ["list", "open", "all"].includes(action);
    const tx = db.transaction(["titles", "chats"], read ? "readonly" : "readwrite");
    const titles = tx.objectStore("titles");
    const chats = tx.objectStore("chats");
    let request;
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(request?.result);
    function put(chat) {
      const { id, title, updated, model, chart } = chat;
      titles.put({ id, title, updated, model, chart, favorite: chat.favorite !== false });
      chats.put(chatData(chat));
    }
    if (action === "list") request = titles.getAll();
    else if (action === "open") request = chats.get(session.id);
    else if (action === "save") put(session);
    else if (action === "all") request = chats.getAll();
    else if (action === "consume") {
      request = chats.get(handoff);
      chats.delete(handoff);
    } else if (action === "replace") {
      try {
        titles.clear();
        chats.clear();
        for (const chat of session.saved) put(chat);
        if (session.resume) chats.put({ id: handoff, ...session.resume });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    } else if (action === "clear") {
      // Only delete ordinary chats, atomically in both stores.
      const cursor = titles.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.value.favorite === false) {
          chats.delete(row.key);
          row.delete();
        }
        row.continue();
      };
    } else if (action === "rename" || action === "favorite") {
      // Edit the stored records in place, even if the chat hasn't been opened in this tab.
      for (const store of [titles, chats]) {
        const existing = store.get(session.id);
        existing.onsuccess = () => {
          if (!existing.result) return tx.abort();
          const change = action === "rename" ? {title:session.title,renamed:true} : {favorite:session.favorite};
          store.put({ ...existing.result, ...change });
        };
      }
    } else {
      titles.delete(session.id);
      chats.delete(session.id);
    }
  });
}

export async function exportChats({ live = [], active = null } = {}) {
  const saved = new Map((await storage("all")).filter(c => c.id !== handoff).map(c => [c.id, chatData(c)]));
  const temporary = [];
  for (const chat of live) {
    if (saved.has(chat.id)) saved.set(chat.id, chatData(chat));
    else temporary.push(chatData(chat));
  }
  return { saved: [...saved.values()], temporary, active };
}

export function replaceChats({ saved, temporary, active }, panels) {
  const current = saved.find(c => c.id === active);
  return storage("replace", { saved, resume: panels && { panels, temporary, active, current } });
}

export const takeRestoredSession = () => storage("consume");

function sameTarget(session, current) {
  if (session.target === current.target) return true;
  // Legacy MiniCPM5 chat IDs included the unused local server URL.
  if (current.address !== "WebGPU") return false;
  try {
    const [provider, protocol, , model] = JSON.parse(session.target);
    return provider === "local" && protocol === "minicpm" && model === current.model;
  } catch { return false; }
}

function button(name, label, action) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "btn small";
  node.title = label;
  node.setAttribute("aria-label", label);
  node.innerHTML = icon(name);
  node.onclick = action;
  return node;
}

export function attachSessions(q, { activate, confirm, target, locked, autosave }, restored) {
  const toggle = q("Sessions"), drawer = q("Drawer"), list = q("SessionsList");
  const sessions = new Map(), saved = new Map();
  let active, editing, loading = false, explicitTemporary = false;
  function temporary() {
    return active ? !!active.temporary : explicitTemporary || !autosave();
  }
  function status() {
    q("TemporaryBadge").hidden = !temporary();
  }
  const warning = q("SessionWarning");
  function warn() {
    warning.hidden = false;
    warning.textContent = tr("Browser storage unavailable. Check your saved chats.",
      "Ошибка хранилища браузера. Проверьте сохранённые чаты.");
  }
  async function save(session) {
    try {
      await storage("save", session);
      saved.set(session.id, session);
      warning.hidden = true;
    } catch { warn(); }
  }
  function record(entries, conversation, chart) {
    if (!entries.length) return;
    if (!active) active = { id: randomId(), favorite:false, temporary:temporary() };
    if (!active.renamed) {
      const first = entries.find(entry => entry.role === "user") || entries[0];
      active.title = (first.text || first.command || first.name).trim().split("\n")[0].slice(0, 100);
    }
    if (chart) active.chart = chart;
    Object.assign(active, { entries, conversation, updated: Date.now(),
      mode: q("Mode").value, ...target() });
    sessions.set(active.id, active);
    if (!active.temporary) save(active);
  }

  function close() {
    if (drawer.hidden) return;
    editing = null;
    drawer.hidden = true;
    drawer.after(warning);
    list.replaceChildren();
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  }
  function select(session, asTemporary = false) {
    close();
    if (active) {
      active.draft = q("Prompt").value;
      active.mode = q("Mode").value;
    }
    active = session;
    explicitTemporary = asTemporary;
    status();
    if (active) sessions.set(active.id, active);
    activate(active);
  }
  async function perform(action) {
    if (loading || locked()) return;
    loading = list.inert = true;
    try {
      await action();
    } catch { warn(); }
    finally {
      loading = list.inert = false;
      render();
      if (!drawer.hidden && !drawer.contains(document.activeElement)) q("SessionsClose").focus();
    }
  }
  async function resume(item) {
    if (active === item) return close();
    const session = sessions.get(item.id) || await storage("open", item);
    if (!session) {
      saved.delete(item.id);
      return;
    }
    session.favorite ??= true;
    const current = target();
    if (!sameTarget(session, current) && !await confirm(
      tr("Continue with the current model?", "Продолжить с текущей моделью?"),
      tr("Future requests will share this conversation with ", "При следующем запросе история будет передана ") +
        current.model + " · " + current.address,
      tr("Continue", "Продолжить"))) return;
    if (!locked() && !drawer.hidden) select(session);
  }
  async function remove(item) {
    if (!await confirm(tr("Delete chat?", "Удалить чат?"), item.title, tr("Delete", "Удалить"))) return;
    if (saved.has(item.id)) await storage("delete", item);
    saved.delete(item.id);
    sessions.delete(item.id);
    if (active === item) select();
  }
  async function bookmark(item) {
    const favorite = !item.favorite;
    if (item.temporary || !saved.has(item.id)) {
      await storage("save", {...item,favorite});
      item.temporary = false;
      saved.set(item.id,item);
    } else {
      await storage("favorite", {id:item.id,favorite});
    }
    item.favorite = favorite;
    saved.get(item.id).favorite = favorite;
    status();
  }
  async function clearHistory() {
    if (!await confirm(tr("Clear chat history?", "Очистить историю чатов?"),
      tr("Delete all non-favorite chats, including temporary chats in this tab? This cannot be undone.",
        "Удалить все чаты, кроме избранных, включая временные в этой вкладке? Восстановить их будет нельзя."),
      tr("Clear history", "Очистить историю"))) return;
    await storage("clear");
    for (const map of [sessions,saved])
      for (const [id,item] of map) if (!item.favorite) map.delete(id);
    if (active && !active.favorite) select();
  }

  function editTitle(item, row) {
    const input = document.createElement("input");
    input.className = "in";
    input.maxLength = 100;
    input.value = editing.value;
    input.setAttribute("aria-label", tr("Chat name", "Название чата"));
    const rowIndex = list.childElementCount;
    const cancel = () => {
      editing = null;
      render();
      list.querySelectorAll(".ai-session-rename")[rowIndex]?.focus();
    };
    const accept = button("check", tr("Save name", "Сохранить название"), () => {
      const title = input.value.trim();
      if (!title) return;
      if (title === item.title) return cancel();
      perform(async () => {
        if (saved.has(item.id)) await storage("rename", { id: item.id, title });
        item.title = title;
        item.renamed = true;
        editing = null;
      });
    });
    input.oninput = () => {
      editing.value = input.value;
      accept.disabled = !input.value.trim();
    };
    input.oninput();
    row.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        cancel();
      } else if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        accept.click();
      }
    };
    row.classList.add("ai-session-edit");
    row.append(input, accept, button("x", tr("Cancel", "Отмена"), cancel));
  }

  function render() {
    status();
    if (drawer.hidden) return;
    list.replaceChildren();
    const chats = new Map([...saved, ...sessions]);
    q("SessionsEmpty").hidden = !!chats.size;
    q("ClearHistory").disabled = ![...chats.values()].some(item => !item.favorite);
    const time = new Intl.DateTimeFormat(document.documentElement.lang,
      { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    for (const item of [...chats.values()].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updated - a.updated)) {
      const row = document.createElement("div");
      row.className = "ai-session";
      if (editing?.id === item.id) {
        editTitle(item, row);
        list.append(row);
        continue;
      }
      const open = document.createElement("button");
      open.type = "button";
      open.className = "ai-session-open";
      open.title = [item.title, item.chart, item.model].filter(Boolean).join("\n");
      if (item === active) open.setAttribute("aria-current", "true");
      const title = document.createElement("strong"), info = document.createElement("small");
      title.textContent = item.title;
      info.textContent = (item.temporary ? tr("Temporary · ", "Временный · ") : "") + time.format(item.updated) + (item.model ? " · " + item.model : "");
      open.append(title);
      if (item.chart) {
        const chart = document.createElement("small");
        chart.className = "ai-session-chart";
        chart.textContent = item.chart;
        open.append(chart);
      }
      open.append(info);
      open.onclick = () => perform(() => resume(item));
      const rename = button("pencil", tr("Rename chat", "Переименовать чат"), () => {
        editing = { id: item.id, value: item.title };
        render();
        const input = list.querySelector(".ai-session-edit input");
        input.focus();
        input.select();
      });
      rename.classList.add("ai-session-rename");
      const mark = button("bookmark", item.favorite
        ? tr("Remove from favorites", "Убрать из избранного")
        : item.temporary ? tr("Save in browser and add to favorites", "Сохранить в браузере и добавить в избранное")
        : tr("Add to favorites", "Добавить в избранное"), () => perform(() => bookmark(item)));
      mark.setAttribute("aria-pressed", String(item.favorite));
      const trash = button("trash-2", tr("Delete chat", "Удалить чат"), () => perform(() => remove(item)));
      const actions = document.createElement("div");
      actions.className = "ai-session-actions";
      actions.append(rename, mark, trash);
      row.append(open, actions);
      list.append(row);
    }
  }
  toggle.onclick = () => {
    if (!drawer.hidden) return close();
    drawer.hidden = false;
    drawer.querySelector("aside").append(warning);
    toggle.setAttribute("aria-expanded", "true");
    q("SessionsClose").focus();
    render();
    perform(async () => {
      const titles = await storage("list");
      saved.clear();
      for (const item of titles) {
        item.favorite ??= true;
        saved.set(item.id, item);
        const live = sessions.get(item.id);
        if (live) live.favorite = item.favorite;
      }
    });
  };
  drawer.onclick = event => { if (event.target === drawer) close(); };
  drawer.onkeydown = event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  };
  drawer.onfocusout = event => {
    if (event.relatedTarget && !drawer.contains(event.relatedTarget) && !loading) close();
  };
  q("SessionsClose").onclick = close;
  q("SessionsNew").onclick = () => { if (!locked() && !loading) select(); };
  q("TemporaryNew").onclick = () => { if (!locked() && !loading) select(undefined,true); };
  q("ClearHistory").onclick = () => perform(clearHistory);
  for (const item of restored?.temporary || []) sessions.set(item.id, {...item,temporary:true,favorite:false});
  if (restored?.current) restored.current.favorite ??= true;
  status();
  if (restored?.current) saved.set(restored.current.id, restored.current);
  return {
    record, close, render, newChat: () => select(),
    resume() {
      const item = sessions.get(restored?.active) || restored?.current;
      if (item && sameTarget(item, target())) select(item);
      restored = null;
    },
    snapshot: () => ({ live: [...sessions.values()], active: active?.id ?? null }),
  };
}
