import { enabled } from "./pages.js";
// GitHub Pages projects of the same owner share an origin. Keep data separate by path.
const scope = new URL("../", import.meta.url).pathname;
export const prefix = "quant-terminal:" + scope + ":";
// A test run on the same port may contain unverified ISS prices. Don't reuse
// these chart snapshots or history ranges in ordinary static mode.
const previewHistory = enabled("markets") ||
  typeof document !== "undefined" &&
  document.querySelector('meta[name="qt-local-preview"]')?.content === "moex";
const historyPrefix = previewHistory ? "preview:" : "direct:";
export function read(key, fallback) {
  try {
    const raw = localStorage.getItem(prefix + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
export function write(key, value) {
  // Synchronous so the last update on pagehide also survives a reload.
  localStorage.setItem(prefix + key, JSON.stringify(value));
}

let opening;
function openDatabase() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(prefix + "storage", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("history").createIndex("time", "at");
        db.createObjectStore("imports");
        db.createObjectStore("custom");
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((e) => {
      opening = null;
      throw e;
    });
  return opening;
}
async function run(name, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted"));
    const request = action(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
  });
}
export const get = (name, key) => run(name, "readonly", (s) => s.get(key));
export const all = (name) => run(name, "readonly", (s) => s.getAll());
export const put = (name, key, value) => run(name, "readwrite", (s) => s.put(value, key));
export const remove = (name, key) => run(name, "readwrite", (s) => s.delete(key));

// Keep the CSV series and their signal indicators together. Leave downloaded
// market data and browser model caches untouched.
export async function replaceLibrary({ imports, custom }) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["imports", "custom"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    try {
      for (const name of ["imports", "custom"]) tx.objectStore(name).clear();
      for (const item of imports) tx.objectStore("imports").add(item, item.info.name);
      for (const item of custom) tx.objectStore("custom").add(item, item.file);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
export let historyVersion = 0;
export function clearHistory() {
  historyVersion++;
  return run("history", "readwrite", (s) => s.clear());
}

// Keep only recent downloads. Storage pressure must never stop an online chart.
export async function remember(key, value) {
  if (!globalThis.indexedDB) return;
  try {
    await run("history", "readwrite", (s) => {
      const id = historyPrefix + key;
      function save(next) {
        if (!next) return;
        const request = s.put({ at: Date.now(), value: next }, id);
        const count = s.count();
        count.onsuccess = () => {
          let excess = count.result - 80;
          if (excess <= 0) return;
          const cursor = s.index("time").openKeyCursor();
          cursor.onsuccess = () => {
            const item = cursor.result;
            if (!item) return;
            s.delete(item.primaryKey);
            if (--excess > 0) item.continue();
          };
        };
        return request;
      }
      if (typeof value !== "function") return save(value);
      // Merge concurrent downloads from other charts or tabs within the same transaction.
      const previous = s.get(id);
      previous.onsuccess = () => save(value(previous.result?.value));
      return previous;
    });
  } catch (e) {
    console.warn("History cache unavailable", e);
  }
}
export const recall = (key) => get("history", historyPrefix + key).catch(() => undefined);
