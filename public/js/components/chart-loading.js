import { ticker } from "../api.js";
import { t } from "../i18n.js";

const stages = {
  resolve: "Requesting chart data",
  instrument: "Checking the trading board",
  bounds: "Checking available history",
  source: "Waiting for market data",
  history: "Loading history",
  older: "Loading earlier dates",
  session: "Updating the latest session",
  retry: "Connection interrupted. Retrying…",
  prepare: "Preparing chart",
  compare: "Loading comparison symbols",
};

// Each pane owns its timer. A symbol change or layout change aborts its previous request.
export function chartLoader(root, { symbol, tf }, signal) {
  const started = performance.now();
  let number = new Intl.NumberFormat(document.documentElement.lang), last;
  root.innerHTML = `
    <div class="chart-loading">
      <div class="load-heading"><i aria-hidden="true"></i><strong></strong><time></time></div>
      <div class="load-stage" role="status"></div>
      <div class="load-count"><span></span><b></b></div>
      <div class="load-cache" hidden><span></span><b></b></div>
    </div>`;
  root.classList.add("is-loading");
  root.classList.remove("hidden");
  const heading = root.querySelector("strong");
  const time = root.querySelector("time");
  const stage = root.querySelector(".load-stage");
  const count = root.querySelector(".load-count");
  const cache = root.querySelector(".load-cache");
  const tick = () => {
    const seconds = Math.floor((performance.now() - started) / 1000);
    time.textContent = [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
  };
  tick();
  const timer = setInterval(tick, 1000);
  const close = () => {
    clearInterval(timer);
    signal.removeEventListener("abort", close);
    root.classList.remove("is-loading");
    root.classList.add("hidden");
    root.replaceChildren();
  };
  signal.addEventListener("abort", close, { once: true });

  function update(progress) {
    if (signal.aborted) return;
    last = progress;
    const { stage: key, provider, base, received = 0, fromCache = 0 } = progress;
    heading.textContent = [ticker(symbol), tf, provider].filter(Boolean).join(" · ");
    const label = t(stages[key] || "Loading…");
    if (stage.textContent !== label) stage.textContent = label;
    count.firstElementChild.textContent = t("Candles received") + (base && base !== tf ? ` (${base})` : "");
    count.lastElementChild.textContent = number.format(received);
    cache.hidden = !fromCache;
    cache.firstElementChild.textContent = t("From cache");
    cache.lastElementChild.textContent = number.format(fromCache);
  }
  update({ stage: "resolve" });
  return { update, close, translate() {
    number = new Intl.NumberFormat(document.documentElement.lang);
    update(last);
  } };
}
