// Opened as a file, the browser blocks the chart library and the app's scripts, so nothing works.
// Served, an ad blocker or browser shield can still stop the chart library loading.
if (location.protocol === "file:" || !window.LightweightCharts) {
  var chartBlocked = document.createElement("div");
  chartBlocked.id = "chartBlocked";
  chartBlocked.style.cssText =
    "position:fixed;left:50%;top:80px;transform:translateX(-50%);z-index:9999;max-width:480px;padding:14px 18px;border-radius:8px;background:#7a1f1f;color:#fff;font:14px/1.4 sans-serif";
  chartBlocked.textContent =
    location.protocol === "file:"
      ? "Open Quant Terminal from its GitHub Pages URL or a static web server. Browsers block modules opened directly as file://."
      : "The chart library didn't load, so charts can't draw. An ad blocker or browser shield is the usual cause. Turn it off for this page and reload.";
  document.body.appendChild(chartBlocked);
}

if (
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator &&
  window.isSecureContext &&
  location.protocol !== "file:" &&
  !document.querySelector('meta[name="qt-local-preview"]')
) {
  navigator.serviceWorker
    .register("./sw.js")
    .catch((error) => console.warn("Offline mode unavailable", error));
}
