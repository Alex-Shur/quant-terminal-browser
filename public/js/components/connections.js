import { pagesHtml, bindPages } from "./pages.js";
import { t } from "../i18n.js";
import { write } from "../../browser/store.js";
import {
  sources,
  proxy,
  proxyKey,
  validateProxy,
  localURL,
  previewSources,
  moexPassport,
  excludeMoexAuction,
  checkPassport,
} from "../../browser/sources.js";

const accessMessages = {
  granted: "ISS confirms real-time access for this instrument.",
  delayed:
    "ISS returned data delayed by 15 minutes. Check your subscription, sign-in and third-party cookie settings.",
  unknown: "ISS did not confirm the access level. The data may be delayed.",
  forbidden: "MOEX denied access. Check your session and subscription for this market.",
  unavailable:
    "Direct MOEX ISS connection failed. Check the network, certificate and browser permissions.",
};
export const passportHint = (access) => t(accessMessages[access] || accessMessages.unknown);

export function sourceSettingsHtml() {
  return `<details class="proxy-settings">
      <summary>${t("Data sources and proxy")}</summary>
      <div class="passport-settings">
        <label><input id="moexPassport" type="checkbox"> ${t("Use MOEX Passport")}</label>
        <p class="hint-text">${t("Sign in on MOEX in this browser. Real-time data requires a subscription. Passport connects directly to ISS over HTTPS without a proxy.")}</p>
        <div class="row-flex">
          <a class="link" href="https://www.moex.com/" rel="noopener noreferrer" target="_blank">${t("Sign in on MOEX")} ↗</a>
          <button type="button" class="btn small" id="checkPassport" disabled>${t("Check SBER access")}</button>
        </div>
        <div class="hint-text" id="passportResult" role="status" aria-live="polite"></div>
      </div>
      <div class="passport-settings">
        <label><input id="excludeMoexAuction" type="checkbox"> ${t("Exclude MOEX opening auction candles")}</label>
        <p class="hint-text">${t("Currencies (CETS), futures (RFUD) and stocks (TQBR). Skip single-price bars just before opening. Daily and longer charts use hourly data and may load more slowly.")}</p>
      </div>
      ${pagesHtml()}
      <p class="hint-text">${t("Requests go directly to each source unless selected below. Only use a proxy you trust. It can read and change market data.")}</p>
      <label class="field">${t("Proxy URL")}<input class="in" id="proxyUrl" type="url" autocomplete="off" placeholder="https://example.org/proxy?url={url}"></label>
      <p class="hint-text" id="previewNote" hidden>${t("Local proxy may skip certificate checks for public MOEX ISS and six MOEX RSS feeds. Data may be altered in transit.")}</p>
      <div class="proxy-picks">${sources.map(([id, name]) => `<label><input type="checkbox" data-proxy="${id}">${name}</label>`).join("")}</div>
      <p class="hint-text">${t("Only public HTTPS requests use the proxy. Changing these options reloads the tab. Save drafts first.")}</p>
      <div id="proxyError" role="alert" class="down"></div>
    </details>`;
}

export function bindSourceSettings(card) {
  const savePages = bindPages(card);
  const passport = card.querySelector("#moexPassport");
  const check = card.querySelector("#checkPassport");
  const result = card.querySelector("#passportResult");
  const url = card.querySelector("#proxyUrl");
  const inputs = [...card.querySelectorAll("[data-proxy]")];
  const moex = inputs.find((input) => input.dataset.proxy === "moex");
  const moexRss = inputs.find((input) => input.dataset.proxy === "moexrss");
  const auction = card.querySelector("#excludeMoexAuction");
  auction.checked = excludeMoexAuction;
  passport.checked = moexPassport;
  url.value = proxy.address;
  for (const input of inputs) input.checked = proxy.selected.includes(input.dataset.proxy);

  // Suspend the previous public route while Passport is enabled. Switching
  // back restores the user's choice, including the loopback preview proxy.
  let useProxyForMOEX = moex.checked;
  moex.onchange = () => {
    useProxyForMOEX = moex.checked;
  };
  const display = () => {
    const preview = Boolean(localURL) && url.value.trim() === localURL;
    card.querySelector("#previewNote").hidden = !preview || (passport.checked && !moexRss.checked);
    for (const input of inputs) {
      input.disabled =
        (input === moex && passport.checked) || (preview && !previewSources.has(input.dataset.proxy));
      if (input.disabled) input.checked = false;
    }
    if (!passport.checked) moex.checked = useProxyForMOEX;
  };
  let revision = 0;
  moexRss.onchange = display;
  passport.onchange = () => {
    revision++;
    result.textContent = "";
    check.disabled = !passport.checked;
    display();
  };
  check.onclick = async () => {
    const current = ++revision;
    check.disabled = true;
    result.textContent = t("Checking…");
    result.dataset.access = "";
    const access = await checkPassport();
    if (revision !== current || !card.isConnected) return;
    result.dataset.access = access;
    result.textContent = "SBER · " + passportHint(access);
    check.disabled = false;
  };
  url.oninput = display;
  passport.onchange();

  return () => {
    try {
      const address = validateProxy(url.value);
      const selected = inputs
        .filter(
          (input) => input.checked || (input === moex && passport.checked && useProxyForMOEX && address),
        )
        .map((input) => input.dataset.proxy);
      if (!address && selected.length)
        throw new Error(t("Enter your proxy URL or clear the selected sources."));
      const changed =
        savePages() ||
        address !== proxy.address ||
        selected.join() !== proxy.selected.join() ||
        auction.checked !== excludeMoexAuction || passport.checked !== moexPassport;
      if (changed) write(proxyKey, { address, selected, moexPassport: passport.checked, excludeMoexAuction: auction.checked });
      return changed;
    } catch (error) {
      card.querySelector(".proxy-settings").open = true;
      card.querySelector("#proxyError").textContent = t(error.message);
      url.focus();
      return null;
    }
  };
}
