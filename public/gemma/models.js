export const version = "0.21.0";
export const cdn = "https://cdn.jsdelivr.net/npm/@litert-lm/core@" + version;
export const models = {
  E2B: { size: 2386877044, revision: "c6a1202a829ddd234650c1adaebfa7215c935c8b" },
  E4B: { size: 3357796980, revision: "b36a48015f01c40eb6f973fc4dd3b7e67d1f734e" },
};
export function source(id) {
  const { size, revision } = models[id];
  const name = "gemma-4-" + id + "-it";
  return {
    url:
      "https://huggingface.co/litert-community/" +
      name +
      "-litert-lm/resolve/" +
      revision +
      "/" +
      name +
      "-gpu.litertlm",
    size,
    cacheKey: name + "-" + revision,
  };
}
export async function modelCache() {
  const { createCacheApiModelCache } = await import(cdn + "/model-cache/+esm");
  return createCacheApiModelCache({ cacheName: "qt-gemma-lab", persistentStorage: false });
}
export const number = (v, digits = 1) =>
  Number.isFinite(v) ? v.toFixed(digits).replace(".", ",") : "—";
export const gb = (bytes) => number(bytes / 1e9, 2) + " ГБ";

export function adapterName(info) {
  return (
    info?.description ||
    [info?.vendor, info?.architecture].filter(Boolean).join(" ") ||
    "Имя скрыто браузером"
  );
}

// Probe the adapter without allocating a device or loading any model weights.
export async function probeGPU(env = globalThis) {
  if (!env.isSecureContext) return { issue: "insecure" };
  let adapter;
  try {
    const gpu = env.navigator?.gpu;
    if (!gpu?.requestAdapter) return { issue: "unavailable" };
    adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch {
    return { issue: "request" };
  }
  if (!adapter) return { issue: "adapter" };
  let info;
  try {
    info = adapter.info ?? (await adapter.requestAdapterInfo?.());
  } catch {
    // Some browsers expose features but withhold adapter identification.
  }
  return {
    info,
    fallback: !!(info?.isFallbackAdapter || adapter.isFallbackAdapter),
    f16: !!adapter.features?.has("shader-f16"),
    subgroups: !!adapter.features?.has("subgroups"),
    maxBuffer: adapter.limits?.maxBufferSize,
  };
}

export async function inspectGPU() {
  const { issue, info, ...features } = await probeGPU();
  if (issue === "insecure") throw Error("Откройте страницу через HTTPS или http://127.0.0.1.");
  if (issue === "unavailable") throw Error("В этом браузере нет доступа к WebGPU.");
  if (issue) throw Error("Браузер не нашёл доступный адаптер WebGPU.");
  return { name: adapterName(info), ...features };
}

// Keep the worker JS and WASM on the same local build, including in browser caches.
export const wVersion = "4.1.0+0da1a4e.tarkh-tools.neutrino-kv";
export const wAsset = file => new URL("../vendor/wllama/" + file + "?v=" + wVersion, import.meta.url).href;
export const wModule = () => import(wAsset("index.js"));
export const gguf = {
  E2B: {
    repo: "unsloth/gemma-4-E2B-it-GGUF",
    name: "gemma-4-E2B-it",
    revision: "0314792d7f1f7e229411f620751375812bb9faf2",
    size: 3106738272,
    projector: 985654080,
  },
  E4B: {
    repo: "unsloth/gemma-4-E4B-it-GGUF",
    name: "gemma-4-E4B-it",
    revision: "bfc15c382204943c3a8fff0c750b94ae2364d7a3",
    size: 4977171584,
    projector: 990372672,
  },
  LFM2: {
    repo: "LiquidAI/LFM2-8B-A1B-GGUF",
    name: "LFM2-8B-A1B",
    revision: "145e98524a2ed11d35a45e0080febcee063749b6",
    size: 5044779712,
    fixedThinking: false,
  },
  "LFM2.5": {
    repo: "LiquidAI/LFM2.5-8B-A1B-GGUF",
    name: "LFM2.5-8B-A1B",
    revision: "49c14831707011e64d70b2ebd8462ba08d608434",
    size: 5155564768,
    fixedThinking: true,
    defaultOutput: 2048,
    sampling: { temperature: 0.2, top_k: 80, repeat_penalty: 1.05 },
  },
  MiniCPM5: {
    repo: "openbmb/MiniCPM5-15B-A2.5B-GGUF",
    name: "MiniCPM5-15B-A2.5B",
    revision: "b88a7997e986940c7c55bb6f584ff73d2322ae66",
    size: 9115883936,
  },
};

// Keep only the weight format in exported comparisons, never the user's file name.
export function ggufQuantization(name) {
  const suffix = name.match(/(?:^|[-.])((?:UD-|MIX-)?(?:I?Q\d[\dA-Z_]*|BF16|F16|F32))\.gguf$/i);
  return suffix?.[1].toUpperCase() ?? null;
}

export function ggufFiles(id, vision) {
  const { name, repo, revision, size, projector } = gguf[id];
  const base = "https://huggingface.co/" + repo + "/resolve/" + revision + "/";
  const files = [{ url: base + name + "-Q4_K_M.gguf", size }];
  if (vision && projector) files.push({ url: base + "mmproj-F16.gguf", size: projector });
  return files;
}
export async function savedGGUF(cache, file) {
  const key = await cache.getNameFromURL(file.url);
  const meta = await cache.getMetadata(key);
  return (
    meta?.originalURL === file.url &&
    meta.originalSize === file.size &&
    (await cache.getSize(key)) === file.size
  );
}
