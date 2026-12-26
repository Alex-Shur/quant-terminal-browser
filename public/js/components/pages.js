import { onPages, features, grant, loopback, pair, probe, saveGrant } from "../../browser/pages.js";
const tr = (en, ru) => document.documentElement.lang === "ru" ? ru : en;

export function pagesHtml() {
  if (!onPages) return "";
  const labels = [tr("Markets","Котировки"),tr("News","Новости"),tr("OHLCV cache","Кеш OHLCV"),
    "AI / LLM", "Web Search", "Web Fetch", "ChatGPT OAuth"];
  return `<div class="passport-settings" id="pagesProxy">
    <label><input id="pagesEnabled" type="checkbox"> ${tr("Use local proxy","Использовать локальный прокси")}</label>
    <div id="pagesOptions">
      <label class="field">${tr("Local proxy address","Адрес локального прокси")}<input class="in" type="url" id="pagesAddress" autocomplete="off"></label>
      <div class="proxy-picks">${features.map((f,i)=>`<label><input type="checkbox" data-scope="${f}">${labels[i]}</label>`).join("")}</div>
      <p class="hint-text">${tr("Python · 4175 or Node.js · 4173. Approve access in the local window, then save. Applies to this tab until the proxy restarts. MOEX may use unverified TLS.",
        "Python · 4175 или Node.js · 4173. Разрешите доступ в локальном окне и сохраните настройки. Доступ действует в этой вкладке до перезапуска прокси. Для MOEX возможен пропуск проверки сертификата.")}</p>
      <button type="button" class="btn small" id="pagesCheck">${tr("Check connection","Проверить подключение")}</button>
      <div class="hint-text" role="status" id="pagesStatus"></div>
    </div>
  </div><strong>${tr("External HTTPS proxy","Внешний HTTPS-прокси")}</strong>`;
}

export function bindPages(card) {
  if (!onPages) return () => false;
  const get = id => card.querySelector("#pages" + id);
  const active = get("Enabled"), address = get("Address"), status = get("Status"), check = get("Check");
  const picks = [...card.querySelectorAll("[data-scope]")];
  const selected = () => picks.filter(p => p.checked).map(p => p.dataset.scope);
  let current = grant;
  active.checked = !!grant;
  address.value = grant?.address || "http://127.0.0.1:4175";
  for (const p of picks) p.checked = grant ? grant.scopes.includes(p.dataset.scope) : true;
  function show() {
    get("Options").hidden = !active.checked;
    status.textContent = current ? [current.runtime, tr("Connected","Подключено"),
      !current.markets && tr("Markets and news require --moex-proxy","Для котировок и новостей нужен --moex-proxy"),
      !current.cache && tr("SQLite unavailable","SQLite недоступен")].filter(Boolean).join(" · ") : "";
  }
  show();
  active.onchange = show;
  address.oninput = () => { current = null; show(); };
  for (const p of picks) p.onchange = address.oninput;
  check.onclick = async () => {
    const scopes = selected();
    if (!scopes.length) {
      status.textContent = tr("Select at least one feature.","Выберите хотя бы одну функцию.");
      return;
    }
    check.disabled = address.disabled = true;
    for (const p of picks) p.disabled = true;
    status.textContent = tr("Checking…","Проверяю…");
    try {
      current = await (current ? probe(current) : pair(loopback(address.value), scopes));
      show();
    } catch (e) {
      current = null;
      status.textContent = tr("Check the server, pop-ups and local network permission. ",
        "Проверьте сервер, разрешения на всплывающие окна и доступ к локальной сети. ") + e.message;
    } finally {
      check.disabled = address.disabled = false;
      for (const p of picks) p.disabled = false;
    }
  };
  return () => {
    if (active.checked && (check.disabled || !current || loopback(address.value) !== current.address ||
        selected().join() !== current.scopes.join()))
      throw Error(tr("Check the local proxy connection first.","Сначала проверьте подключение к локальному прокси."));
    const next = active.checked ? current : undefined;
    if (next?.token === grant?.token) return false;
    saveGrant(next);
    return true;
  };
}
