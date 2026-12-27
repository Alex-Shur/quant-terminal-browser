// Separate from disposable market history. All keys are scoped to this Pages installation.
import { prefix } from "./store.js";

const name = prefix + "bonds";
const empty = () => ({ favorites: [], positions: [], filterPresets: [], proposals: [], issuers: [] });
let opening, channel;
function open() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("records");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        db.onclose = () => {
          opening = null;
        };
        resolve(db);
      };
    }).catch((error) => {
      opening = null;
      throw error;
    });
  return opening;
}

// Run the mutation inside the final get callback while the transaction is active.
// A second tab must read the latest committed data before changing a position.
function transaction(db, keys, write, apply) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", write ? "readwrite" : "readonly");
    const store = tx.objectStore("records");
    let result, failure;
    tx.onabort = () => reject(failure || tx.error || Error("IndexedDB transaction aborted"));
    tx.oncomplete = () => resolve(result);
    const requests = keys.map((key) => store.get(key));
    requests.at(-1).onsuccess = () => {
      try {
        result = apply(store, ...requests.map((request) => request.result));
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}
// Include names from purchases made before the directory existed. Keep empty
// accounts and the user-defined order when holdings change.
function withAccounts(state) {
  const names = new Set(state.accounts ?? []);
  for (const p of state.positions) if (p.account) names.add(p.account);
  state.accounts = [...names];
  return state;
}
function putState(store, state) {
  const { directory = {}, ...personal } = withAccounts(state);
  store.put(personal, "personal");
  store.put(directory, "directory");
}

export async function readBonds() {
  return transaction(await open(), ["personal", "directory"], false, (_, personal, directory) =>
    withAccounts({
      ...empty(),
      ...personal,
      directory: directory ?? {},
    }),
  );
}
export async function panelSettings(settings) {
  return transaction(await open(), ["panel"], !!settings, (store, saved) => {
    if (settings) store.put(settings, "panel");
    return saved ?? {};
  });
}
function notify() {
  globalThis.dispatchEvent(new Event("qt-bonds-change"));
}
export function watchBonds(refresh) {
  window.addEventListener("qt-bonds-change", refresh);
  if (typeof BroadcastChannel !== "undefined" && !channel) {
    channel = new BroadcastChannel(name);
    channel.onmessage = notify;
  }
}
function changed() {
  notify();
  channel?.postMessage("refresh");
}
export async function updateBonds(mutate, includeDirectory = false) {
  const keys = includeDirectory ? ["personal", "directory"] : ["personal"];
  const result = await transaction(await open(), keys, true, (store, personal, directory) => {
    const state = withAccounts({ ...empty(), ...personal });
    if (includeDirectory) state.directory = directory ?? {};
    const value = mutate(state);
    if (includeDirectory) putState(store, state);
    else store.put(withAccounts(state), "personal");
    return value;
  });
  changed();
  return result;
}
export async function replaceBonds(state) {
  await transaction(await open(), ["personal"], true, (store) => putState(store, state));
  changed();
}
