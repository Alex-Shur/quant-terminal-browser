import { all, get, put, remove } from "./store.js";
import { registerIndicator, BY_ID, INDICATORS } from "../lib/indicators.js";
import { cleanName, parseSignals, signalIndicatorSource, signalStrategy } from "./imports.js";

const idOf = (file) => "custom:" + file.replace(/\.js$/, "");
export const list = async () => (await all("custom")).map(({ file, mtime }) => ({ file, mtime }));
export async function source(file) {
  const item = await get("custom", file);
  if (!item) throw new Error("Indicator not found");
  return item.code;
}

// Only code entered by the user or produced by the local CSV signal parser is registered.
// Workspaces and settings imports cannot add executable indicators.
async function compile(file, code) {
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    const mod = await import(url);
    return registerIndicator({ ...mod.default, id: idOf(file) });
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function load(file) {
  return BY_ID[idOf(file)] || compile(file, await source(file));
}
function forget(id) {
  const index = INDICATORS.findIndex((d) => d.id === id);
  if (index >= 0) INDICATORS.splice(index, 1);
  delete BY_ID[id];
}
export async function erase(file) {
  await remove("custom", file);
  forget(idOf(file));
}
export async function save(name, code) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\d_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!slug) throw new Error("Give the indicator a name");
  const file = slug + ".js";
  const id = idOf(file);
  const old = BY_ID[id];
  if (!/export\s+default/.test(code)) code = code.replace(/module\.exports\s*=/, "export default");
  if (!/export\s+default/.test(code))
    throw new Error("Expected export default { name, calc(bars, params, ta) { … } }");
  await compile(file, code);
  try {
    await put("custom", file, { file, code, mtime: Date.now() });
  } catch (error) {
    if (old) registerIndicator(old);
    else forget(id);
    throw error;
  }
  return { file, id };
}
export async function importSignal(fileName, text) {
  const name = cleanName(fileName);
  const sig = parseSignals(text);
  const { file, id } = await save("signal-" + name, signalIndicatorSource(name, sig, fileName));
  return { file, name, id, changes: sig.changes.length, strategy: signalStrategy(id) };
}
