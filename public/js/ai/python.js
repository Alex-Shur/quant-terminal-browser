import { check, integer, str } from "./registry.js";
import { ohlcv } from "./sandbox.js";

const version = "314.0.8";
const base = "https://cdn.jsdelivr.net/pyodide/v" + version + "/full/";
const cacheName = "qt-python-" + version;
const core = {
  "pyodide.mjs": "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
  "pyodide.asm.mjs": "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
  "pyodide.asm.wasm": "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
  "python_stdlib.zip": "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
  "pyodide-lock.json": "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010",
};
const lock = "pyodide-lock.json";
const defaults = ["numpy", "pandas", "matplotlib"];
const extras = ["scipy", "scikit-learn", "statsmodels"];
export const clearPythonCache = () => globalThis.caches?.delete(cacheName);
export function pythonPackages(extra) {
  return defaults.concat(extras.filter(name => Array.isArray(extra) && extra.includes(name)));
}

async function verified(bytes, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, x => x.toString(16).padStart(2, "0")).join("") === expected;
}

// Only the terminal downloads assets. Authenticate the lock before following any dependencies.
export async function pythonFiles(extra, signal, progress = () => {}) {
  check(globalThis.crypto?.subtle, "Python requires HTTPS or localhost");
  const packages = pythonPackages(extra);
  const files = {};
  let cache;
  try { cache = await caches.open(cacheName); } catch { /* private browsing */ }
  async function get(name, hash) {
    signal.throwIfAborted();
    const url = base + name;
    const hit = await cache?.match(url).catch(() => null);
    if (hit) {
      const bytes = await hit.arrayBuffer();
      if (await verified(bytes, hash)) return bytes;
    }
    const response = await fetch(url, {
      signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
    }).catch(error => {
      signal.throwIfAborted();
      throw new Error("jsDelivr · " + name + " · " + error.message);
    });
    check(response.ok, "Pyodide HTTP " + response.status + " · " + name);
    const bytes = await response.arrayBuffer();
    check(await verified(bytes, hash), "Pyodide checksum mismatch · " + name);
    signal.throwIfAborted();
    try { await cache?.put(url, new Response(bytes)); } catch { cache = null; }
    return bytes;
  }
  files[lock] = await get(lock, core[lock]);
  const index = JSON.parse(new TextDecoder().decode(files[lock])).packages;
  const hashes = { ...core };
  delete hashes[lock];
  function visit(name) {
    const { file_name, sha256, depends } = index[name];
    if (Object.hasOwn(hashes, file_name)) return;
    hashes[file_name] = sha256;
    depends.forEach(visit);
  }
  packages.forEach(visit);
  const queue = Object.entries(hashes);
  const total = queue.length + 1;
  progress(1, total);
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const [name, hash] = queue.shift();
      files[name] = await get(name, hash);
      signal.throwIfAborted();
      progress(Object.keys(files).length, total);
    }
  }));
  return { files, packages, cached: !!cache };
}

export function pythonInput({ code, barCount = 0 }, data, limit) {
  check(typeof code === "string" && code.trim() && code.length <= 16000, "Expected 1–16000 characters of Python");
  check(Number.isInteger(barCount) && barCount >= 0 && barCount <= limit, "Expected barCount between 0 and " + limit);
  const series = barCount ? data.series : [];
  const frames = Object.fromEntries(series.map(({tf, candles}) => [tf, candles.slice(-barCount).map(ohlcv)]));
  const tf = series[0]?.tf || "";
  return { code, data: { frames, symbol: barCount ? data.symbol : "", tf }, barCount: frames[tf]?.length ?? 0 };
}

async function executePython(input, assets, timeout, signal, ready) {
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.hidden = true;
  frame.referrerPolicy = "no-referrer";
  frame.src = new URL("./python-frame.html", import.meta.url).href;
  const { port1, port2 } = new MessageChannel();
  let timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const fail = () => reject(new Error("Python sandbox failed to start"));
      timer = setTimeout(fail, 90000);
      frame.onerror = fail;
      frame.onload = () => {
        frame.onload = null;
        frame.contentWindow.postMessage("qt-python", "*", [port2]);
      };
      let started = false;
      port1.onmessage = ({ data }) => {
        if (data === "ready" && !started) {
          started = true;
          clearTimeout(timer);
          timer = setTimeout(() => reject(new Error("Python timeout · " + timeout + " s")), timeout * 1000);
          ready();
          port1.postMessage(input);
        } else if (typeof data?.content === "string" && typeof data.isError === "boolean") {
          const result = { content: data.content.slice(0, 16384), isError: data.isError, barCount: input.barCount };
          if (typeof data.plot === "string" && data.plot.length <= 1400000 && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(data.plot))
            result.image = "data:image/png;base64," + data.plot;
          resolve(result);
        } else fail();
      };
      port1.postMessage(assets, Object.values(assets.files));
      document.body.append(frame);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    port1.close();
    frame.remove();
  }
}

export function pythonSandbox(status = () => {}) {
  const running = new Set();
  async function run(input, { extra, timeout = 60 }, signal, progress = status) {
    const ctrl = new AbortController();
    const stop = () => ctrl.abort(signal.reason);
    signal?.throwIfAborted();
    signal?.addEventListener("abort", stop, { once: true });
    running.add(ctrl);
    const timer = setTimeout(() => ctrl.abort(new Error("Pyodide download timeout")), 180000);
    try {
      progress("load");
      const assets = await pythonFiles(extra, ctrl.signal, (n, total) => progress("load", n, total));
      clearTimeout(timer);
      if (!input) return progress(assets.cached ? "cached" : "uncached");
      progress("init");
      return await executePython(input, assets, timeout, ctrl.signal, () => progress("run"));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      running.delete(ctrl);
      ctrl.abort();
    }
  }
  return { run, stop: () => running.forEach(ctrl => ctrl.abort()) };
}

export function pythonTool(tools, read, fields, limit, python) {
  tools.add("run_python",
    "Execute Python once after approval in a fresh offline Pyodide worker. NumPy as np, Pandas as pd, Matplotlib as plt. Print results or leave a final expression. One PNG figure is displayed in chat. No pip, network or terminal APIs. With barCount > 0, df contains OHLCV candles oldest first (time in UTC seconds, open, high, low, close, volume). symbol and tf default to active chart. frames['1h'] etc. are DataFrames for requested timeframes. df uses tf or first interval. Replay only allows active series. Check isError.",
    { ...fields, code: str(16000), barCount: { ...integer(0, 10000), get maximum() { return limit.maximum; }, description: "Bars per timeframe, default 0. Required with symbol, tf or timeframes." } },
    ["code"],
    async (args, pane, signal) => {
      const { barCount, symbol, tf, timeframes } = args;
      check(barCount || !(symbol || tf || timeframes), "Set barCount for candle data");
      const data = barCount ? await read(pane, args, barCount, signal) : null;
      check(tools.isEnabled("run_python"), "Python disabled");
      return python(pythonInput(args, data, limit.maximum), signal);
    },
    { privateData: true },
  );
  tools.setEnabled("run_python", false);
}
