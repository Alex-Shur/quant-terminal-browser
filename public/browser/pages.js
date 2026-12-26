// The grant stays in this tab, outside terminal settings and exported backups.
export const onPages = /^https:\/\/[a-z0-9-]+\.github\.io$/.test(globalThis.location?.origin);
const key = "qt-pages:" + new URL("../", import.meta.url).pathname;
export const features = ["markets", "news", "cache", "ai", "search", "fetch", "oauth"];
export function loopback(value) {
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/.exec(value.trim());
  if (!match || +match[1] > 65535) throw Error("Use http://127.0.0.1:PORT");
  return new URL(value.trim()).origin;
}

export async function probe({ address, token }) {
  const base = loopback(address);
  if (!onPages || !/^[a-f0-9]{64}$/.test(token)) throw Error("Invalid grant");
  const response = await fetch(base + "/__status", {
    headers: {"X-QT":"1", "X-QT-Token":token}, signal:AbortSignal.timeout(3500),
    credentials:"omit", cache:"no-store", redirect:"error", referrerPolicy:"no-referrer",
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const { runtime, scopes, markets, cache } = await response.json();
  if (!["Node.js","Python"].includes(runtime) || !Array.isArray(scopes)) throw Error("Invalid proxy");
  return { address:base, token, runtime, scopes:features.filter(f => scopes.includes(f)), markets, cache };
}

export function pair(address, scopes) {
  const base = loopback(address);
  const params = new URLSearchParams({features:scopes.join(","), lang:document.documentElement.lang});
  const popup = window.open(base + "/__pair?" + params, "_blank", "popup,width=540,height=650");
  if (!popup) throw Error("Allow pop-ups to connect.");
  return new Promise((resolve, reject) => {
    const expires = Date.now() + 120000;
    const timer = setInterval(() => {
      if (popup.closed || Date.now() > expires) finish();
    }, 500);
    function finish(token) {
      clearInterval(timer);
      window.removeEventListener("message", receive);
      if (token) resolve(probe({address:base, token}));
      else reject(Error("Connection cancelled or timed out."));
    }
    function receive(event) {
      if (event.source !== popup || event.origin !== base) return;
      if (event.data === "qt-ready") popup.postMessage("qt-connect", base);
      if (event.data?.type === "qt-grant") finish(event.data.token);
    }
    window.addEventListener("message", receive);
  });
}

export function saveGrant(value) {
  if (value) sessionStorage.setItem(key, JSON.stringify({address:value.address, token:value.token}));
  else sessionStorage.removeItem(key);
  if (grant && grant.token !== value?.token) {
    const url = grant.address + "/__disconnect";
    fetch(url, {method:"POST", headers:bridgeHeaders(url), keepalive:true,
      credentials:"omit", redirect:"error", referrerPolicy:"no-referrer"}).catch(() => {});
  }
}
async function restore() {
  if (!onPages) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved) return await probe(saved);
  } catch { /* Offline, expired grant or storage disabled. Use normal browser routes. */ }
}
export const grant = await restore();
export function enabled(feature) {
  if (!grant?.scopes.includes(feature)) return false;
  if (feature === "cache") return !!grant.cache;
  if (feature === "markets" || feature === "news") return !!grant.markets;
  return true;
}
export function bridgeURL(feature, path) {
  return enabled(feature) ? grant.address + "/" + path.replace(/^\.?\//, "") : path;
}
export function bridgeHeaders(url) {
  return grant && url.startsWith(grant.address + "/__")
    ? {"x-qt":"1", "x-qt-token":grant.token} : {};
}
