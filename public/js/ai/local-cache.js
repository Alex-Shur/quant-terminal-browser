// Local imports must never replace the trusted download for a Hugging Face URL.
const folder = id => "local-model-" + encodeURIComponent(id);
const saved = new Map();
const restored = new WeakSet();
export const isCachedCopy = file => restored.has(file);

export async function localFiles(id, entry, vision) {
  const files = {};
  const root = await navigator.storage.getDirectory();
  let dir;
  try {
    dir = await root.getDirectoryHandle(folder(id));
  } catch (e) {
    if (e.name === "NotFoundError") return files;
    throw e;
  }
  async function read(key, spec, alternate) {
    if (!spec) return;
    try {
      const file = await (await dir.getFileHandle(key)).getFile();
      const magic = spec.extension === ".tarkh" ? "TARKH001" : "GGUF";
      if ((file.size === spec.size || file.size === alternate?.size) &&
          await file.slice(0, magic.length).text() === magic) {
        files[key] = file;
        restored.add(file);
      }
    } catch (e) {
      if (e.name !== "NotFoundError") throw e;
    }
  }
  await read("file", entry);
  await read("ple", entry.ple);
  if (vision) await read("projector", entry.projector, entry.alternateProjector);
  return files;
}

export async function removeLocalFiles(id) {
  try {
    for (const key of ["file", "ple", "projector"]) saved.delete(id + ":" + key);
    await (await navigator.storage.getDirectory()).removeEntry(folder(id), { recursive: true });
  } catch (e) {
    if (e.name !== "NotFoundError") throw e;
  }
}

export async function cacheLocalFiles(id, files, progress, signal) {
  const inputs = Object.entries(files).filter(([key, file]) =>
    file && !isCachedCopy(file) && saved.get(id + ":" + key)?.deref() !== file);
  if (!inputs.length) return;
  const total = inputs.reduce((sum, [, file]) => sum + file.size, 0);
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder(id), { create: true });
  let done = 0, last = -1;
  for (const [key, file] of inputs) {
    signal?.throwIfAborted();
    const handle = await dir.getFileHandle(key, { create: true });
    // createWritable commits on close. A failed copy leaves the previous file intact.
    const stream = await handle.createWritable();
    try {
      for (let offset = 0; offset < file.size; offset += 8 * 1024 * 1024) {
        signal?.throwIfAborted();
        const chunk = file.slice(offset, offset + 8 * 1024 * 1024);
        await stream.write(chunk);
        done += chunk.size;
        const percent = Math.floor(100 * done / total);
        if (percent !== last) progress(percent);
        last = percent;
      }
      signal?.throwIfAborted();
      await stream.close();
      saved.set(id + ":" + key, new WeakRef(file));
    } catch (e) {
      await stream.abort().catch(() => {});
      throw e;
    }
  }
}
