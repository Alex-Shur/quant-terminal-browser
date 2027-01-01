import { runtimeProfile } from "./ai/runtime-settings.js";
import { samplingProfiles } from "./ai/sampling.js";
import { readBonds, replaceBonds } from "../browser/bond-store.js";
import { api, download, esc } from "./api.js";
import { parseTf } from "../lib/series.js";
import { localURL, proxy, proxyKey, sources, validateProxy } from "../browser/sources.js";
import { exportChats, replaceChats } from "./ai/chat-sessions.js";
import { modelBase, modelProviders as providers } from "./ai/model-url.js";
import { guardSettings } from "./ai/guard.js";
import { webDefaults, tr } from "./ai/web-client.js";
import { browserProfiles, miniDefaults } from "./ai/minicpm-model.js";
import { chatGPTProfile } from "./ai/chatgpt-model.js";

export const aiSettingsKey = "qt-ai-local-v1";
const format = "quant-terminal-browser";
const version = 1;
const layouts = { 1: 1, "2v": 2, "2h": 2, 3: 3, 4: 4, 6: 6, 8: 8, 16: 16 };
const object = value => !!value && typeof value === "object" && !Array.isArray(value);
const string = value => typeof value === "string";
const array = (value, check) => Array.isArray(value) && value.every(check);
const pick = (source, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(source, k)).map(k => [k, source[k]]));
function check(ok, section) {
  if (!ok) throw new Error(tr("Invalid terminal backup", "Некорректная копия терминала") + " · " + section);
}

// Copy settings by name. Credentials, WebMCP grants and sandbox network access
// must never be enabled by opening a backup.
const profileKeys = ["protocol", "base", "connection", "model", "supportsImages", "contextK",
  "maxTokens", "reasoning", "streaming"];
export function portableAI(source) {
  if (source == null) return null;
  check(object(source), "AI");
  const result = pick(source, [...profileKeys, ...Object.keys(guardSettings()), ...Object.keys(webDefaults),
    ...Object.keys(miniDefaults), "provider", "steps", "candleLimit", "autoCompact", "compactPercent",
    "summaryTokens", "keepMessages", "pythonEnabled", "pythonTimeout", "pythonExtra", "jsDomains",
    "saveHistory", "showThinking", "sendKey", "toolRouter", "rolePrompts", "collection", "disabledTools", "defaultsVersion"]);
  const validate = (profile, provider) => {
    check(Object.hasOwn(providers, provider) && (!profile.model || string(profile.model)), "AI");
    if (profile.base) modelBase(profile.base, provider);
  };
  if (result.provider === "browser") check(result.protocol === "minicpm" && !result.base, "WebGPU");
  else validate(result, result.provider || "local");
  if (result.provider === "chatgpt") result.chatgpt = chatGPTProfile(source);
  result.miniRuntime = runtimeProfile(source.miniRuntime);
  result.samplingProfiles = samplingProfiles(source.samplingProfiles);
  result.profiles = {};
  if (source.miniProfiles) result.miniProfiles = browserProfiles(source.miniProfiles);
  for (const [provider, profile] of Object.entries(source.profiles || {})) {
    if (!Object.hasOwn(providers, provider)) continue;
    validate(profile, provider);
    result.profiles[provider] = pick(profile, profileKeys);
    if (provider === "chatgpt") result.profiles[provider].chatgpt = chatGPTProfile(profile);
  }
  return result;
}

function portableSources(config) {
  check(object(config) && array(config.selected, string) && string(config.address), "Proxy");
  const preview = config.preview === true || !!localURL && config.address === localURL;
  let address = preview ? "" : validateProxy(config.address);
  // A custom proxy's query may include an API key. Only carry a URL placeholder.
  if (address) {
    const query = new URL(address).search;
    if (query && !/^\?[\w.-]+=\{url\}$/.test(query)) address = "";
  }
  return { preview, address, selected: config.selected.filter(k => sources.some(([id]) => id === k)),
    excludeMoexAuction: config.excludeMoexAuction !== false, moexPassport: config.moexPassport === true };
}
function portableAlerts(alerts) {
  return alerts.map(({ webhook, ...rest }) => ({ ...rest, webhook: "" }));
}

function validChart(p) {
  return object(p) && string(p.symbol) && p.symbol && string(p.tf) && parseTf(p.tf) &&
    array(p.indicators, i => object(i) && string(i.id)) && array(p.compare, string);
}
function validWorkspace(state) {
  return object(state) && Object.hasOwn(layouts, state.layout) && state.panes?.length === layouts[state.layout] &&
    (state.active == null || Number.isInteger(state.active) && state.active >= 0 && state.active < state.panes.length) &&
    array(state.panes, p => validChart(p) && (!p.instrumentTabs ||
      (array(p.instrumentTabs.others, validChart) && Number.isInteger(p.instrumentTabs.index) &&
        p.instrumentTabs.index >= 0 && p.instrumentTabs.index <= p.instrumentTabs.others.length)));
}
function validAccount(account) {
  return account == null || (object(account) && Number.isFinite(account.cash) && object(account.positions) &&
    Object.values(account.positions).every(object) && array(account.orders, object) && array(account.history, object));
}
function validStrategy(s) {
  if (s?.kind === "js") return string(s.code) && s.code.length <= 60000 && object(s.inputs) &&
    Object.values(s.inputs).every(v => typeof v === "boolean" || Number.isFinite(v));
  return object(s) && ["entryLong", "exitLong", "entryShort", "exitShort"].every(k => s[k] == null ||
    array(s[k], r => object(r) && string(r.op) && r.left != null && r.right != null));
}
function validView(view) {
  return view == null || (object(view) && Number.isFinite(view.range?.from) && Number.isFinite(view.range.to) &&
    view.range.to > view.range.from && [view.anchor, view.time, view.length].every(Number.isFinite) &&
    array(view.scales, s => object(s) && Number.isFinite(s.stretch) &&
      (!s.price || [s.price.from, s.price.to].every(Number.isFinite))));
}
function validChat(chat) {
  const validEntry = e => object(e) && (e.role
    ? ["user","reply","intermediate","notice","summary","error","thinking"].includes(e.role) && string(e.text)
    : string(e.name) && string(e.origin) && object(e.args) && Object.hasOwn(e, "output") &&
      (!e.output?.image || /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(e.output.image)));
  const c = chat?.conversation;
  return object(chat) && /^[a-f0-9]{32}$/.test(chat.id) && string(chat.title) && string(chat.target) &&
    Number.isFinite(new Date(chat.updated).getTime()) && array(chat.entries, validEntry) &&
    object(c) && string(c.summary) && Number.isFinite(c.usage) &&
    array(c.history, m => ["user","assistant"].includes(m?.role) && string(m.content));
}

export function parseBackup(text) {
  const data = JSON.parse(text, (key, value) => {
    check(key !== "__proto__", "JSON");
    return value;
  });
  check(data?.format === format && data.version === version && Number.isFinite(Date.parse(data.created)), "v1");
  const { state, panels, chats, custom, imports, alerts, alertLog } = data;
  check(validWorkspace(state) && object(state.settings) && object(state.drawings) && object(state.watchlists) &&
    Object.hasOwn(state.watchlists, state.activeWatchlist) &&
    Object.values(state.watchlists).every(list => array(list, string)) &&
    Object.values(state.drawings).every(list => array(list, d => object(d) && Array.isArray(d.points))) &&
    Object.values(state.workspaces || {}).every(validWorkspace) &&
    Object.values(state.templates || {}).every(item => array(item?.indicators, object)) &&
    object(state.strategies) && Object.values(state.strategies).every(validStrategy), "Workspace");
  check(validAccount(state.paper) && validAccount(state.replayPaper), "Paper");
  check(object(panels) && ["watchlist","bonds","ai","alerts","calendar","news"].includes(panels.sideTab) &&
    ["tester","screener","heatmap","seasonals","financials","paper","editor"].includes(panels.bottomTab) &&
    Number.isFinite(panels.sideWidth) && Number.isFinite(panels.bottomHeight) &&
    validStrategy(panels.tester?.strategy) && array(panels.views, views => array(views, validView)) &&
    (!panels.editor || (string(panels.editor.name) && string(panels.editor.code))), "Panels");
  check(object(chats) && array(chats.saved, validChat) && array(chats.temporary, validChat), "Chats");
  const ids = [...chats.saved, ...chats.temporary].map(c => c.id);
  check(ids.length === new Set(ids).size && (chats.active === null || ids.includes(chats.active)), "Chat IDs");
  check(array(custom, item => object(item) && /^[\p{L}\d_-]{1,64}\.js$/u.test(item.file) &&
    string(item.code) && item.code.trim()) && new Set(custom.map(i => i.file)).size === custom.length, "JavaScript");
  check(array(imports, i => object(i) && /^[A-Z0-9_]{1,30}$/.test(i.info?.name) &&
    i.info.symbol === "CSV:" + i.info.name && Number.isFinite(i.baseSeconds) && i.baseSeconds > 0 &&
    i.bars?.length === i.info.bars && array(i.bars, (b, j) => object(b) &&
      [b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite) && (!j || b.time > i.bars[j-1].time))) &&
    new Set(imports.map(i => i.info.name)).size === imports.length, "CSV");
  check(array(alerts, a => object(a) && /^[\w-]+$/.test(a.id) && string(a.tf) &&
    (string(a.symbol) || string(a.watchlist)) && (!a.conditions || array(a.conditions, object)) &&
    Number.isFinite(a.fired)) && array(alertLog, object), "Alerts");
  if (Object.hasOwn(data,"bonds")) {
    const b = data.bonds;
    const validBond = p => object(p) && string(p.secid) && /^[A-Z0-9_-]{1,32}$/.test(p.secid) && string(p.board);
    const token = value => string(value) && /^[a-f0-9]{32}$/.test(value);
    const validProposal = plan => object(plan) && token(plan.id) && token(plan.revision) &&
      string(plan.name) && plan.name.trim() && plan.name.length <= 120 && string(plan.note) && plan.note.length <= 2000 &&
      Number.isSafeInteger(plan.updated) && array(plan.positions, p => validBond(p) &&
        Number.isSafeInteger(p.quantity) && p.quantity > 0 && p.quantity <= 1e9) && plan.positions.length <= 100 &&
      new Set(plan.positions.map(p => p.secid)).size === plan.positions.length;
    const validPreset = p => object(p) && string(p.name) && p.name.trim() && p.name.length <= 80 &&
      object(p.filters) && Object.values(p.filters).every(string);
    check(object(b) && array(b.favorites, validBond) &&
      (b.accounts === undefined || (array(b.accounts, a => string(a) && a && a.length <= 100 && a.trim() === a) &&
        new Set(b.accounts).size === b.accounts.length)) &&
      (b.filterPresets === undefined || (array(b.filterPresets, validPreset) &&
        new Set(b.filterPresets.map(p => p.name.trim().toLowerCase())).size === b.filterPresets.length)) &&
      (b.proposals === undefined || (array(b.proposals, validProposal) &&
        new Set(b.proposals.map(p => p.id)).size === b.proposals.length &&
        new Set(b.proposals.map(p => p.name.trim().toLowerCase())).size === b.proposals.length)) &&
      array(b.positions, p => validBond(p) && Number.isSafeInteger(p.quantity) && p.quantity > 0 &&
        (p.account === undefined || (string(p.account) && p.account.length <= 100 && p.account === p.account.trim())) &&
        (p.asset === "fund" ? (p.board === "TQBR" || (p.board === "TQTF" && p.secid === "FXMM")) && Number.isFinite(p.averageUnitPrice) && p.averageUnitPrice > 0 :
          p.asset === undefined && Number.isFinite(p.averagePricePct) && p.averagePricePct > 0)) &&
      new Set(b.positions.map(p => JSON.stringify([p.secid, p.account ?? ""]))).size === b.positions.length &&
      array(b.issuers, e => object(e) && ((string(e.inn) && /^([0-9]{10}|[0-9]{12})$/.test(e.inn)) ||
          (!e.inn && Number.isSafeInteger(e.issuerId)))) &&
      (b.directory === undefined || (object(b.directory) && Object.values(b.directory).every(object))), "Bonds");
  }
  data.alerts = portableAlerts(alerts);
  data.ai = portableAI(data.ai);
  data.sources = portableSources(data.sources);
  return data;
}

export async function snapshot(app) {
  const [custom, imports, chats] = await Promise.all([
    api.store.all("custom"), api.store.all("imports"), exportChats(app.panels.chatSnapshot()),
  ]);
  const state = { ...app.state, active: app.panes.indexOf(app.active), panes: app.panes.map(p => p.tabs.config()) };
  return {
    format, version, created: new Date().toISOString(), state, panels: app.panels.snapshot(),
    ai: portableAI(JSON.parse(localStorage.getItem(aiSettingsKey))),
    bonds: await readBonds(),
    sources: portableSources(proxy), chats, custom, imports,
    alerts: portableAlerts(api.alerts.list()), alertLog: api.alerts.history(),
  };
}

function localChanges(data) {
  const { panels, sources: config } = data;
  const { prefix } = api.store;
  const address = config.preview ? localURL : config.address;
  const values = {
    state: { ...data.state, resumeBackup: true },
    alerts: data.alerts,
    "alert-log": data.alertLog,
    "qt-side-width": panels.sideWidth,
    "qt-bottom-height": panels.bottomHeight,
    [proxyKey]: { address, selected: address ? config.selected : [], moexPassport: config.moexPassport, excludeMoexAuction: config.excludeMoexAuction !== false },
  };
  return [
    ...Object.entries(values).map(([name, value]) => [prefix + name, JSON.stringify(value)]),
    [aiSettingsKey, data.ai ? JSON.stringify(data.ai) : null],
  ];
}

function writeLocal(entries) {
  // Free space before assigning the new values in a nearly full profile.
  for (const [key] of entries) localStorage.removeItem(key);
  for (const [key, value] of entries) if (value !== null) localStorage.setItem(key, value);
}

async function replace(app, next, prior) {
  const changes = localChanges(next);
  const old = changes.map(([key]) => [key, localStorage.getItem(key)]);
  const undo = [];
  app.restoring = true;
  try {
    await api.alerts.stop();
    await api.store.replaceLibrary(next);
    undo.push(() => api.store.replaceLibrary(prior));
    await replaceChats(next.chats, next.panels);
    undo.push(() => replaceChats(prior.chats));
    if (next.bonds) {
      await replaceBonds(next.bonds);
      undo.push(() => replaceBonds(prior.bonds));
    }
    undo.push(() => writeLocal(old));
    writeLocal(changes);
    location.reload();
  } catch (error) {
    // Separate databases cannot share one transaction. Revert completed steps.
    let failed = false;
    for (const rollback of undo.reverse()) {
      try { await rollback(); } catch { failed = true; }
    }
    app.restoring = false;
    api.alerts.start();
    if (failed) throw new Error(tr("Rollback incomplete. Restore the downloaded copy.",
      "Откат не завершён. Восстановите скачанную резервную копию."));
    throw error;
  }
}

function fileName(data, before) {
  const stamp = data.created.slice(0, 19).replaceAll(":", "-");
  return "quant-terminal-" + (before ? "before-import-" : "full-") + stamp + "Z.json";
}

function summary(data) {
  const { state, chats, panels } = data;
  const charts = state.panes.flatMap(p => [p, ...(p.instrumentTabs?.others || [])]);
  const counts = [
    [tr("Chart tabs / indicators", "Вкладки графиков / индикаторы"),
      charts.length + " / " + charts.reduce((n, c) => n + c.indicators.length, 0)],
    [tr("Workspaces / templates", "Рабочие пространства / шаблоны"),
      Object.keys(state.workspaces || {}).length + " / " + Object.keys(state.templates || {}).length],
    [tr("Watchlists / drawings", "Списки тикеров / рисунки"),
      Object.keys(state.watchlists).length + " / " + Object.values(state.drawings).flat().length],
    [tr("Saved strategies + current tester", "Сохранённые стратегии + текущий тестер"),
      Object.keys(state.strategies).length + " + 1"],
    [tr("Custom indicators / CSV series", "Свои индикаторы / ряды CSV"), data.custom.length + " / " + data.imports.length],
    [tr("Saved / temporary chats", "Сохранённые / временные чаты"), chats.saved.length + " / " + chats.temporary.length],
    [tr("Alerts / events", "Оповещения / события"), data.alerts.length + " / " + data.alertLog.length],
    [tr("AI settings", "Настройки AI"), data.ai?.model || tr("Defaults", "По умолчанию")],
  ];
  if (data.bonds?.accounts?.length) counts.push([tr("Bond accounts", "Счета облигаций"), data.bonds.accounts.length]);
  if (data.bonds?.filterPresets?.length) counts.push([tr("Bond filter presets", "Пресеты фильтра облигаций"), data.bonds.filterPresets.length]);
  if (data.bonds) counts.push([tr("Bond holdings / proposals / favorites / assessments", "Облигации / предложения / избранное / оценки"),
    [data.bonds.positions, data.bonds.proposals ?? [], data.bonds.favorites, data.bonds.issuers].map(list => list.length).join(" / ")]);
  if (data.ai?.base) counts.push(["API", data.ai.base]);
  if (data.sources.preview || data.sources.address)
    counts.push([tr("Market data proxy", "Прокси данных"), data.sources.address || tr("Local", "Локальный")]);
  return '<p class="hint-text">' + esc(new Date(data.created).toLocaleString(document.documentElement.lang)) +
    ' · ' + esc(state.panes[state.active || 0]?.symbol || "") + '</p><dl class="backup-summary">' +
    counts.map(([key, value]) => '<dt>' + esc(key) + '</dt><dd>' + esc(value) + '</dd>').join("") +
    '</dl><p class="hint-text">' + tr("Also includes terminal and panel settings, saved screens and paper accounts.",
      "Также включены настройки терминала и панелей, сохранённые фильтры и демосчета.") +
    (panels.editor ? tr(" Includes the indicator editor draft.", " Включён черновик редактора индикаторов.") : "") + '</p>';
}

const privacy = () => '<p class="hint-text">' + tr(
  "Plain JSON includes conversations, tool results and code. Keep it private. API keys, webhook URLs, cookies, execution approvals, JS network access, model files and quote caches are excluded.",
  "Открытый JSON содержит переписку, результаты инструментов и код. Храните его в надёжном месте. Ключи API, адреса вебхуков, cookies, разрешения на запуск, доступ JS к сети, файлы моделей и кеш котировок не переносятся.") + '</p>';

async function prepare(app) {
  const data = await snapshot(app);
  const json = JSON.stringify(data);
  // Never offer a recovery copy our own importer cannot read.
  const validated = parseBackup(json);
  return { data: validated, json };
}

export async function exportTerminal(app) {
  try {
    const { data, json } = await prepare(app);
    const card = app.modal("Export full terminal", summary(data) + privacy(), {
      foot: '<button class="btn primary" id="downloadTerminal">' +
        tr("Download JSON", "Скачать JSON") + ' · ' + (new Blob([json]).size / 1048576).toFixed(2) + ' MB</button>',
    });
    card.querySelector("#downloadTerminal").onclick = () => {
      download(fileName(data), json, "application/json");
      app.closeModal();
    };
  } catch (error) { app.toast(error.message, "err"); }
}

export async function importTerminal(app, file) {
  if (!file || app.restoring) return;
  try {
    const next = parseBackup(await file.text());
    const warning = '<p class="down">' + tr(
      "Only use a trusted file. This replaces local data, including chats and paper accounts. Close other terminal tabs first.",
      "Используйте только доверенный файл. Текущие данные, включая чаты и демосчета, будут заменены. Закройте другие вкладки терминала.") + '</p>';
    const scripts = next.custom.length ? '<details class="backup-code"><summary>' +
      tr("Inspect indicator code", "Посмотреть код индикаторов") + '</summary>' +
      next.custom.map(item => '<b>' + esc(item.file) + '</b><pre>' + esc(item.code) + '</pre>').join("") +
      '</details><label class="backup-trust"><input id="trustIndicators" type="checkbox"> ' +
      tr("I trust these indicators. Their JavaScript will run with access to the terminal on reload.",
        "Я доверяю этим индикаторам. При перезагрузке их JavaScript выполнится с доступом к терминалу.") + '</label>' : "";
    const card = app.modal("Import full terminal", summary(next) + warning + scripts + privacy() +
      '<div class="hint-text" id="restoreStatus" role="status">' +
      tr("Download the current state first. Confirm replacement only after the file has been saved.",
        "Сначала скачайте текущее состояние. Подтверждайте замену только после сохранения файла.") + '</div>', {
      foot: '<button class="btn" id="beforeImport">' + tr("Download backup", "Скачать резервную копию") +
        '</button><button class="btn primary" id="replaceTerminal" disabled>' +
        tr("Replace and reload", "Заменить и перезагрузить") + '</button>',
    });
    const before = card.querySelector("#beforeImport"), apply = card.querySelector("#replaceTerminal");
    const trust = card.querySelector("#trustIndicators"), status = card.querySelector("#restoreStatus");
    let prior;
    const update = () => { apply.disabled = !prior || !!trust && !trust.checked; };
    if (trust) trust.onchange = update;
    const fail = error => {
      status.textContent = error.message;
      status.className = "down";
      before.disabled = false;
      prior = null;
      update();
    };
    before.onclick = async () => {
      before.disabled = true;
      apply.disabled = true;
      try {
        const { data, json } = await prepare(app);
        if (!before.isConnected) return;
        const name = fileName(data, true);
        download(name, json, "application/json");
        prior = data;
        status.textContent = tr("Check your downloads for ", "Проверьте наличие файла в загрузках · ") + name;
        before.disabled = false;
        update();
      } catch (error) { fail(error); }
    };
    apply.onclick = async () => {
      if (!prior || (trust && !trust.checked) || app.restoring) return;
      before.disabled = apply.disabled = true;
      if (trust) trust.disabled = true;
      status.textContent = tr("Restoring…", "Восстановление…");
      try { await replace(app, next, prior); }
      catch (error) {
        if (trust) trust.disabled = false;
        fail(error);
      }
    };
  } catch (error) { app.toast(error.message, "err"); }
}
