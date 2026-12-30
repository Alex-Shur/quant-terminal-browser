// Store read-only file handles, never the model bytes or the user's filesystem path.
const picked = new WeakMap();
export const canLinkFiles = () => typeof globalThis.showOpenFilePicker === "function" && !!globalThis.indexedDB;

export function enableFileLinks(...inputs) {
  if (!canLinkFiles()) return;
  for (const input of inputs) {
    async function choose(event) {
      if (!event.isTrusted) return;
      event.preventDefault();
      try {
        const [handle] = await showOpenFilePicker({
          types: [{ description: "WebGPU", accept: { "application/octet-stream": [input.accept] } }],
        });
        const transfer = new DataTransfer();
        transfer.items.add(await handle.getFile());
        input.files = transfer.files;
        picked.set(input.files[0], handle);
        input.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (e) {
        if (e.name === "AbortError") return;
        // Some embedded pages expose the API but prohibit the picker.
        input.removeEventListener("click", choose);
        input.click();
      }
    }
    input.addEventListener("click", choose);
  }
}

function links(id, change) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("webgpu-local-links", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("models");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("models", change ? "readwrite" : "readonly");
      db.close();
      const store = tx.objectStore("models");
      const read = store.get(id);
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(read.result || {});
      if (change) read.onsuccess = () => {
        const updated = change(read.result || {});
        if (updated && Object.keys(updated).length) store.put(updated, id);
        else store.delete(id);
      };
    };
  });
}

export async function savedLinks(id) {
  return canLinkFiles() ? links(id).catch(() => ({})) : {};
}

export async function forgetLinks(id) {
  await links(id, () => null);
}

export async function rememberLinks(id, files) {
  if (!canLinkFiles()) return;
  const choices = Object.entries(files).filter(([, file]) => picked.has(file));
  if (!choices.length) return;
  await links(id, previous => {
    for (const [key, file] of choices) previous[key] = picked.get(file);
    return previous;
  });
  for (const [, file] of choices) picked.delete(file);
}

// Explicit selections and enabled OPFS copies take priority. Never prompt during
// background loading. Settings can request renewed access on a user gesture.
export async function resolveLinks(id, entry, vision, files, prompt = false) {
  if (files.file && (!vision || files.projector) && (!entry.ple || files.ple)) return files;
  const handles = await savedLinks(id);
  for (const key of ["file", "ple", "projector"]) {
    if (files[key] || !handles[key] || (key === "ple" && !entry.ple) || (key === "projector" && !vision)) continue;
    const handle = handles[key];
    try {
      let access = await handle.queryPermission({ mode: "read" });
      if (access === "prompt" && prompt) access = await handle.requestPermission({ mode: "read" });
      if (access !== "granted") continue;
      const file = await handle.getFile();
      const spec = key === "file" ? entry : entry[key];
      const magic = spec.extension === ".tarkh" ? "TARKH001" : "GGUF";
      if ((file.size === spec.size || (key === "projector" && file.size === entry.alternateProjector?.size)) &&
          await file.slice(0, magic.length).text() === magic) files[key] = file;
    } catch {
      // Moved, deleted or revoked. Let the usual file validation ask for a replacement.
    }
  }
  return files;
}

export async function showLinks(id, info, forget, tr, current) {
  const handles = Object.values(await savedLinks(id));
  if (!current()) return;
  forget.hidden = !handles.length;
  info.hidden = false;
  info.textContent = handles.length
    ? tr("Saved links", "Сохранённые ссылки") + " · " + handles.map(h => h.name).join(", ")
    : canLinkFiles()
      ? tr("Remembers file links without copying. The browser may ask for access again.",
        "Ссылки сохраняются без копирования. Браузер может повторно запросить доступ.")
      : tr("Select files again after restart or enable caching.",
        "После перезапуска выберите файлы заново или включите кеширование.");
}
