// Only same-project application assets. Never intercept external market data or proxies.
const scope = self.registration.scope;
const prefix = "qt-shell:" + scope + ":";
const version = prefix + "262";
const assets = [
  "LICENSE",
  "LICENSE.ru.md",
  "LICENSE-MIT",
  "NOTICE",
  "lib/js-strategy.js",
  "js/strategy-frame.html",
  "js/strategy-runner.js",
  "js/components/strategy-editor.js",
  "js/components/strategy-layer.js",
  "js/ai/js-strategies.js",
  "js/ai/bonds.js",
  "js/ai/bond-income.js",
  "HowTo.md",
  "HowTo.en.md",
  "browser/alerts.js",
  "browser/bond-store.js",
  "browser/custom.js",
  "browser/history.js",
  "browser/imports.js",
  "browser/market-info.js",
  "browser/moex.js",
  "browser/news.js",
  "browser/providers.js",
  "browser/sources.js",
  "browser/pages.js",
  "js/components/pages.js",
  "browser/store.js",
  "browser/terminal.js",
  "css/app.css",
  "css/bonds.css",
  "css/ai.css",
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
  "icons/bormotunchik.png",
  "icons/bormotunchik-en.png",
  "icons/lucide.svg",
  "index.html",
  "js/api.js",
  "js/ai/agent.js",
  "js/ai/sampling.js",
  "js/ai/runtime-settings.js",
  "js/ai/qwen4-config.js",
  "js/ai/api-stats.js",
  "js/ai/stream-rates.js",
  "js/ai/tool-router.js",
  "js/ai/help.js",
  "js/ai/responses.js",
  "js/ai/chatgpt.js",
  "js/ai/chatgpt-model.js",
  "js/ai/translate.js",
  "js/ai/minicpm.js",
  "js/ai/minicpm-model.js",
  "js/ai/minicpm-worker.js",
  "js/ai/generation.js",
  "gemma/models.js",
  "gemma/wllama.js",
  "js/ai/model-url.js",
  "js/ai/model-picker.js",
  "js/ai/guard.js",
  "js/ai/markdown.js",
  "js/ai/market.js",
  "js/ai/stream.js",
  "js/ai/thinking.js",
  "js/ai/compact.js",
  "js/ai/copy.js",
  "js/ai/chat-export.js",
  "js/ai/chat-sessions.js",
  "js/ai/examples.js",
  "js/ai/prompt-collection.js",
  "js/ai/analysis.js",
  "js/ai/indicator-context.js",
  "js/ai/drafts.js",
  "js/ai/panel.js",
  "js/ai/resend.js",
  "js/ai/artifacts.js",
  "js/ai/artifact-frame.html",
  "js/ai/prompts.js",
  "js/ai/registry.js",
  "js/ai/research.js",
  "js/ai/strategies.js",
  "js/ai/search.js",
  "js/ai/sandbox.js",
  "js/ai/sandbox-frame.html",
  "js/ai/python.js",
  "js/ai/python-frame.html",
  "js/ai/web-client.js",
  "js/ai/web-settings.js",
  "js/ai/web-fetch.js",
  "js/ai/tools.js",
  "js/app.js",
  "js/terminal-backup.js",
  "js/boot.js",
  "js/chart.js",
  "js/components/chart-loading.js",
  "js/components/color-picker.js",
  "js/components/confirmation.js",
  "js/components/connections.js",
  "js/components/howto.js",
  "js/components/indicator-style.js",
  "js/components/instrument-tabs.js",
  "js/components/metrics.js",
  "js/components/plot-band.js",
  "js/components/plot-series.js",
  "js/components/rules.js",
  "js/components/drawing-settings.js",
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
  "js/panels/bonds.js",
  "js/panels/bond-payments.js",
  "js/bond-grid.js",
  "vendor/bond-grid/grid.js",
  "vendor/bond-grid/columnControl.css",
  "vendor/bond-grid/zip.js",
  "js/bond-analysis.js",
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
  "vendor/acorn.js",
];
const checks = ["browser/quant-worker.js", "lib/strategy-checks.js"];
// Cache the inference engine only when requested.
const optional = ["vendor/wllama/index.js", "vendor/wllama/wllama.wasm"].map(path => path + "?v=4.1.0+3be7da8.90e0d523.7a8844fe");
const files = new Set([...assets, ...checks, ...optional].map((path) => new URL(path, scope).href));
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
  const isolated = request.mode === "navigate" && url.searchParams.get("webgpu") === "1";
  if (request.mode === "navigate") url.search = "";
  if (url.href === scope) url.pathname += "index.html";
  if (!files.has(url.href)) return;
  // GitHub Pages cannot set isolation headers. Apply them only on delivery,
  // never store the opt-in page under the normal terminal cache key.
  const page = url.href === new URL("index.html", scope).href;
  const worker = url.href === new URL("js/ai/minicpm-worker.js", scope).href;
  // Firefox also checks COEP on sandboxed subframes, including cached previews.
  const sandbox = url.pathname.endsWith("-frame.html");
  function deliver(response) {
    if (!response.ok || !(worker || sandbox || (page && isolated))) return response;
    const headers = new Headers(response.headers);
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    if (sandbox) headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    return new Response(response.body, { status: response.status, headers });
  }
  event.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(page && isolated ? url.href : request);
      if (response.ok && response.type === "basic") {
        try { await cache.put(url.href, response.clone()); } catch { /* quota */ }
      }
      return deliver(response);
    } catch (e) {
      const hit = await cache.match(url.href);
      if (hit) return deliver(hit);
      throw e;
    }
  })());
});
