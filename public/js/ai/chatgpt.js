import { showNotice } from "../components/confirmation.js";
import { onPages, enabled, bridgeURL, bridgeHeaders } from "../../browser/pages.js";
import { tr } from "./web-client.js";

export function chatGPTFields(t) {
  return `<div id="aiChatGPT" hidden>
    <p>${t("Eligible requests use your ChatGPT plan.", "Запросы расходуют лимит вашего плана ChatGPT.")}
      <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">${t("Manage usage", "Управление лимитами")}</a></p>
    <p id="aiAccount" role="status"></p>
    <select id="aiAccounts" class="in" aria-label="${t("Saved ChatGPT accounts", "Сохранённые аккаунты ChatGPT")}" hidden></select>
    <div class="ai-row">
      <button type="button" class="btn primary" id="aiSignIn">${t("Continue with ChatGPT", "Продолжить с ChatGPT")}</button>
      <button type="button" class="btn small" id="aiOtherAccount" hidden>${t("Different account", "Другой аккаунт")}</button>
      <button type="button" class="btn small" id="aiSignOut" hidden>${t("Sign out", "Выйти")}</button>
      <button type="button" class="btn small" id="aiLoginCancel" hidden>${t("Cancel", "Отмена")}</button>
    </div>
    <p id="aiLoginStatus" role="status" hidden></p>
  </div>`;
}

async function auth(path) {
  const url = bridgeURL("oauth", "/__chatgpt/" + path);
  const response = await fetch(url, {
    method: path === "status" ? "GET" : "POST",
    headers: { "x-qt": "1", ...bridgeHeaders(url) },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(50000),
  });
  if (response.status === 403 && onPages)
    throw Error(tr("Proxy access denied. Reconnect under Settings → Data sources and proxy with ChatGPT OAuth enabled.",
      "Прокси отклонил запрос. В разделе «Настройки → Источники данных и прокси» включите ChatGPT OAuth и повторите подключение."));
  if (response.status === 404)
    throw Error(tr("Restart the local terminal server to enable ChatGPT sign-in.",
      "Перезапустите локальный сервер терминала, чтобы включить вход через ChatGPT."));
  const endpoint = "__chatgpt/" + path.split("?")[0] + " · HTTP " + response.status;
  const raw = await response.text();
  if (!raw.trim()) {
    if (path === "cancel" && response.ok) return {};
    throw Error(endpoint + tr(" · Empty proxy response. Check the proxy connection.",
      " · Пустой ответ прокси. Проверьте подключение к прокси."));
  }
  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    // Don't include a possible login URL, account or credentials in the error.
    throw Error(endpoint + tr(" · Invalid JSON from proxy.", " · Прокси вернул некорректный JSON."));
  }
  if (!result || typeof result !== "object" || Array.isArray(result) ||
      (response.ok && path.startsWith("start") && typeof result.url !== "string") ||
      (response.ok && path === "status" && typeof result.connected !== "boolean"))
    throw Error(endpoint + tr(" · Unexpected proxy response.", " · Неожиданный ответ прокси."));
  if (!response.ok) throw Error(result.error?.message || result.error || "ChatGPT HTTP " + response.status);
  return result;
}

export function attachChatGPT(q, controls, resetModels, onChange) {
  const selected = () => controls.provider.value === "chatgpt";
  const available = enabled("oauth") ||
    location.hostname === "127.0.0.1" &&
    document.querySelector('meta[name="qt-local-model"]')?.content === "__llm/";
  const login = q("SignIn"),
    logout = q("SignOut"),
    other = q("OtherAccount"),
    accounts = q("Accounts");
  let account,
    waiting = false,
    timer,
    revision = 0;
  const connected = () => !!account?.connected;
  function notice(message = "") {
    q("LoginStatus").textContent = message;
    q("LoginStatus").hidden = !message;
  }
  function render() {
    q("ChatGPT").hidden = !selected();
    if (!selected()) return;
    login.hidden = !available || connected();
    other.hidden = login.hidden || !account?.registered;
    logout.hidden = !connected();
    accounts.hidden = login.hidden || !(account?.accounts?.length > 1);
    accounts.disabled = waiting;
    q("LoginCancel").hidden = !waiting;
    login.disabled = other.disabled = logout.disabled = waiting;
    q("Test").disabled = !connected() || waiting;
    q("Account").textContent = !available && onPages
      ? tr("Enable ChatGPT OAuth under Settings → Data sources and proxy.",
          "Включите ChatGPT OAuth в разделе Настройки → Источники данных и прокси.")
      : !available
      ? tr(
          "Run uv run --project proxy proxy/proxy.py or npm run serve and open the terminal on 127.0.0.1.",
          "Запустите uv run --project proxy proxy/proxy.py или npm run serve и откройте терминал на 127.0.0.1.",
        )
      : connected()
        ? tr("Signed in · ", "Подключён · ") + (account.accounts?.[account.active] || account.email)
        : waiting
          ? tr("Finish signing in in the new tab…", "Завершите вход в новой вкладке…")
          : tr("Signed out", "Вход не выполнен") +
            (accounts.hidden && account?.email ? " · " + account.email : "");
  }
  async function check() {
    if (!selected() || !available) return;
    const id = ++revision;
    clearTimeout(timer);
    try {
      const result = await auth("status");
      if (id !== revision || !selected()) return;
      const changed = connected() !== !!result.connected || account?.active !== result.active;
      account = result;
      if (changed) onChange();
      if (result.accounts?.length > 1) {
        accounts.replaceChildren(...result.accounts.map((name, i) => new Option(name, String(i))));
        accounts.selectedIndex = Math.max(0, result.active);
      }
      if (waiting && (result.pending || result.busy)) {
        timer = setTimeout(check, 1200);
        return;
      }
      const signedIn = waiting && connected();
      waiting = false;
      if (result.error) {
        const messages = {
          "Sign-in cancelled": tr("Sign-in cancelled.", "Вход отменён."),
          "ChatGPT plan permission required": tr(
            "Allow ChatGPT plan usage to continue.",
            "Для доступа к моделям разрешите использование плана ChatGPT.",
          ),
          "ChatGPT sign-in failed": tr(
            "Sign-in failed. Check your connection and try again.",
            "Войти не удалось. Проверьте соединение и повторите попытку.",
          ),
        };
        notice(messages[result.error] || result.error);
      }
      if (signedIn) {
        render();
        let welcomed = false;
        try {
          welcomed = !!localStorage.getItem("qt-chatgpt-plan-notice");
        } catch {
          /* private window */
        }
        if (!welcomed) {
          await showNotice("ChatGPT",
            tr(
              "You’re using your ChatGPT plan. Manage usage in ChatGPT settings.",
              "Напарник использует ваш план ChatGPT. Лимиты доступны в настройках ChatGPT.",
            ),
          );
          try {
            localStorage.setItem("qt-chatgpt-plan-notice", "1");
          } catch {
            /* private window */
          }
        }
        q("Test").click();
      }
    } catch (e) {
      if (id !== revision) return;
      waiting = false;
      notice(e.message);
    }
    render();
  }
  async function start(fresh) {
    const tab = window.open("about:blank", "_blank");
    if (!tab) return notice(tr("Allow pop-ups to sign in.", "Разрешите всплывающие окна для входа."));
    tab.opener = null;
    const id = ++revision;
    waiting = true;
    notice();
    render();
    try {
      const result = await auth(
        fresh ? "start?new=1" : accounts.hidden ? "start" : "start?account=" + accounts.value,
      );
      if (id !== revision) return tab.close();
      const url = new URL(result.url);
      if (url.origin !== "https://auth.openai.com" || url.pathname !== "/api/accounts/authorize")
        throw Error("Invalid ChatGPT login URL");
      tab.location.replace(url.href);
      timer = setTimeout(check, 1200);
    } catch (e) {
      tab.close();
      waiting = false;
      notice(e.message);
      render();
    }
  }
  login.onclick = () => start(false);
  other.onclick = () => start(true);
  q("LoginCancel").onclick = async () => {
    revision++;
    waiting = false;
    clearTimeout(timer);
    try {
      await auth("cancel");
    } catch (e) {
      notice(e.message);
    }
    render();
    check();
  };
  logout.onclick = async () => {
    logout.disabled = true;
    notice();
    try {
      const result = await auth("logout");
      account = null;
      onChange();
      if (selected()) {
        resetModels();
        controls.model.value = "";
      }
      if (!result.revoked)
        notice(
          tr(
            "Signed out locally. Disconnect the app in ChatGPT settings to confirm revocation.",
            "Выполнен локальный выход. Для полного отключения удалите доступ в настройках ChatGPT.",
          ),
        );
      await check();
    } catch (e) {
      notice(e.message);
    }
    render();
  };
  return {
    selected,
    connected,
    check,
    refresh() {
      const on = selected();
      for (const name of ["base", "key", "connection", "maxTokens", "streaming"]) {
        controls[name].closest(".ai-field").hidden =
          on || (controls.provider.value === "browser" && ["maxTokens", "streaming"].includes(name));
      }
      if (on) {
        controls.connection.value = "proxy";
        controls.streaming.value = "true";
        controls.key.value = "";
        controls.maxTokens.value = "4096"; // Local history reserve only.
      } else {
        clearTimeout(timer);
        revision++;
        waiting = false;
        q("Test").disabled = controls.provider.value === "browser";
      }
      render();
      check();
    },
  };
}
