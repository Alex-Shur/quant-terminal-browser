// Only same-project application assets. Never intercept external market data or proxies.
const scope = self.registration.scope;
const prefix = "qt-shell:" + scope + ":";
const version = prefix + "19";
const assets = [
  "HowTo.md",
  "HowTo.en.md",
  "browser/alerts.js",
  "browser/custom.js",
  "browser/history.js",
  "browser/imports.js",
  "browser/market-info.js",
  "browser/moex.js",
  "browser/providers.js",
  "browser/sources.js",
  "browser/store.js",
  "browser/terminal.js",
  "css/app.css",
  "css/components.css",
  "css/howto.css",
  "css/layout.css",
  "css/screener.css",
  "css/tester.css",
  "css/themes.css",
  "css/toolbar.css",
  "css/watchlist.css",
  "fonts/inter-cyrillic.woff2",
  "fonts/inter-latin.woff2",
  "fonts/jetbrains-mono-cyrillic.woff2",
  "fonts/jetbrains-mono-latin.woff2",
  "icon.svg",
  "icons/lucide.svg",
  "index.html",
  "js/api.js",
  "js/app.js",
  "js/boot.js",
  "js/chart.js",
  "js/components/chart-loading.js",
  "js/components/color-picker.js",
  "js/components/connections.js",
  "js/components/howto.js",
  "js/components/indicator-style.js",
  "js/components/instrument-tabs.js",
  "js/components/metrics.js",
  "js/components/plot-band.js",
  "js/components/plot-series.js",
  "js/components/rules.js",
  "js/components/toolbar.js",
  "js/components/ui.js",
  "js/components/workspaces.js",
  "js/cycle-spectrum.js",
  "js/drawings.js",
  "js/i18n.js",
  "js/panels.js",
  "js/panels/alerts.js",
  "js/panels/screener.js",
  "js/panels/tester.js",
  "js/panels/watchlist.js",
  "js/quantui.js",
  "js/research.js",
  "js/resize.js",
  "js/symbol-browser.js",
  "js/volume-profile.js",
  "js/watchlist.js",
  "lib/backtest.js",
  "lib/ehlers.js",
  "lib/indicators.js",
  "lib/look.js",
  "lib/plots.js",
  "lib/seasonals.js",
  "lib/series.js",
  "manifest.webmanifest",
  "vendor/lightweight-charts.standalone.production.js",
  "vendor/markdown-it.min.js",
];
const checks = ["browser/quant-worker.js", "lib/strategy-checks.js"];
const files = new Set([...assets, ...checks].map((path) => new URL(path, scope).href));
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(assets);
    // An unavailable strategy check must not prevent offline access to charts.
    try {
      await cache.addAll(checks);
    } catch (error) {
      console.warn("Strategy checks unavailable offline", error);
    }
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((name) => name.startsWith(prefix) && name !== version).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate") url.search = "";
  if (url.href === scope) url.pathname += "index.html";
  if (!files.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        try { await cache.put(url.href, response.clone()); } catch { /* quota */ }
      }
      return response;
    } catch (e) {
      const hit = await cache.match(url.href);
      if (hit) return hit;
      throw e;
    }
  })());
});
