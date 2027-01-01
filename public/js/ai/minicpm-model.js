import { runtimeProfile, contextSizes, qwenOptions, qwenProfileK } from "./runtime-settings.js";
import { gguf, ggufFiles } from "../../gemma/models.js";

const qwen = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
const qwenQ1 = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1";
const oldQwen = "Qwen4-35B-A3B-Tarkh-v2";
const qwenRepo = "https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/resolve/1f196cdcc5aa980c4d1f6e91452da6897c043a77/";
const udRepo = "https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/resolve/dacc755e1ea6890dbaa28123c987370a11f985ee/";
const iq1s = "Qwen4-35B-A3B-UD-IQ1_S";
const iq2xxs = "Qwen4-35B-A3B-UD-IQ2_XXS";
function qwenModel(id, folder, size, rating, ud) {
  const ram = +(size / 2**30).toFixed(2);
  const url = (ud ? udRepo : qwenRepo) + folder + "/" + id;
  return {
    label: ud ? "Qwen4-35B-A3B (UD-" + folder + ")" : "Qwen4-35B-A3B (IQ2-S  ple=" + (id === qwen ? "Q2-MSE" : "Q1") + ")", rating,
    url: url + "-00001-of-00002.gguf", size: ud?.bytes ?? 13386391840,
    gpuWeightsMiB: ud?.gpuWeightsMiB ?? 12291.53,
    ple: { url: url + "-00002-of-00002.gguf", size },
    projector: ud ? { url: udRepo + "mmproj-BF16.gguf", size: 902822144 }
      : { url: qwenRepo + "mmproj-Qwen4-35B-A3B-BF16.gguf", size: 902822048 },
    kvCache: "q8_0", thinking: true, threads: 6, batch: 512, ubatch: 512,
    efforts: ["off", "low", "high", "xhigh"], effort: "high", effortOff: "off",
    defaultContextK: 128, defaultBudget: 8192, defaultOutput: 32768,
    category: ["Tools and Vision", "Инструменты и Vision"],
    description: ud?.description ?? [
      "14/14 calculations correct. PLE uses " + ram + " GiB of RAM. May mix languages.",
      "Верны 14 из 14 расчётов. Для PLE нужно " + String(ram).replace(".", ",") + " ГиБ ОЗУ. Может смешивать языки.",
    ],
  };
}
const inkling = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
const inklingRepo = "https://huggingface.co/ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF/resolve/8b0c21abbd86a247864dfe7053506a0cd05441bb/";
const neutrino = "neutrino-2-packed";
const neutrinoRepo = "https://huggingface.co/shurenberg23/Neutrino-2-GGUF/resolve/";
const neutrinoWeights = neutrinoRepo + "018760ad692fe6d42f5f08b7dd4ca7379a74658a/";
// Keep the existing Vision URLs so cached projectors remain usable.
const neutrinoVision = neutrinoRepo + "e46a18d06103b83a066ded3bcf13d3b03342f135/";
const e2b = gguf.E2B.name + "-Q4_K_M";
const prefill1024 = { batch: 1024, ubatch: 1024 };
const [e2bWeights, e2bProjector] = ggufFiles("E2B", true);
const gemma = gguf.E4B.name + "-Q4_K_M";
const [gemmaWeights, projector] = ggufFiles("E4B", true);
export const miniId = gemma;

export const browserModels = {
  [gemma]: {
    label: "Gemma 4 E4B", thinking: true, ...gemmaWeights, ...prefill1024, projector, rating: 4.5,
    category: ["Multimodal", "Мультимодальная"],
    description: ["Supports screenshots. Correct tool selection and four correct follow-ups. Check arithmetic.",
      "Поддерживает снимки экрана. Верный выбор инструментов и четыре верных продолжения. Проверяйте арифметику."],
  },
  [inkling]: {
    label: "Inkling 2 Mini IQ2_S", url: inklingRepo + inkling + ".gguf",
    size: 8975863424, rating: 4.5,
    category: ["Multimodal", "Мультимодальная"],
    description: ["Full mode test: 14 of 14 calculations correct, two extra tool calls. Optional BF16 Vision.",
      "В тесте с режимом Full верны 14 из 14 расчётов. Два лишних вызова инструментов. Доступен Vision BF16."],
    thinking: true, effort: "high",
    efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
    kvCache: "q8_0", batch: 512, ubatch: 512, defaultContextK: 128,
    defaultVision: false,
    projector: { url: inklingRepo + "mmproj-Inkling-2-Mini-BF16.gguf", size: 641806176 },
  },
  [neutrino]: {
    url: neutrinoWeights + neutrino + ".gguf",
    efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
    label: "Neutrino 2", thinking: true, effort: "medium", size: 5230669216, rating: 4.3,
    category: ["Multimodal", "Мультимодальная"],
    description: ["Medium effort test: 14 of 14 calculations correct, one extra tool call.",
      "В тесте на уровне Medium верны 14 из 14 расчётов. Один лишний вызов инструмента."],
    projector: { url: neutrinoVision + "mmproj-Q8_0.gguf", size: 345911072 },
    alternateProjector: { url: neutrinoVision + "mmproj-BF16.gguf", size: 641805760 },
    // Bound the WASM compute buffer for the hybrid model at 64k and 128k.
    ubatch: 128,
    kvCache: "q8_0",
    defaultVision: false,
  },
  [e2b]: {
    label: "Gemma 4 E2B",
    thinking: true,
    ...e2bWeights, ...prefill1024,
    projector: e2bProjector,
    rating: 4,
    category: ["Compact multimodal", "Компактная мультимодальная"],
    description: ["Compact model with Vision. Lost the previous closing price when calculating profit.",
      "Компактная модель с Vision. При расчёте прибыли потеряла цену предыдущего закрытия."],
  },
  [qwen]: qwenModel(qwen, "Q2-MSE", 5760129216, 4.6),
  [qwenQ1]: qwenModel(qwenQ1, "Q1_0", 2880064704, 4.4),
  [iq1s]: qwenModel(iq1s, "IQ1_S", 2880064704, 4.5, {
    bytes: 10373881952, gpuWeightsMiB: 9882.82,
    description: [
      "14/14 calculations correct. Made extra quote requests and occasionally mixed languages.",
      "Верны 14 из 14 расчётов. Были лишние запросы котировок и смешение языков.",
    ],
  }),
  [iq2xxs]: qwenModel(iq2xxs, "IQ2_XXS", 2880064704, 4.6, {
    bytes: 12396617824, gpuWeightsMiB: 11811.85,
    description: [
      "14/14 calculations correct. One extra tool call. May mix languages.",
      "Верны 14 из 14 расчётов. Один лишний вызов инструмента. Может смешивать языки.",
    ],
  }),
};
export const miniWeights = browserModels[miniId];
export const miniDefaults = { miniModel: miniId, miniSource: "hf", miniCacheLocal: false, miniBudget: 0, miniContextK: 128, miniRuntime: null, miniKVCache: "auto", miniMaxTokens: 8192, miniOutputOverride: null, miniVision: true, miniProjector: "Q8_0", miniThinking: null, miniPreserve: null, miniStreamSeconds: 3, miniEffort: "" };

// Bytes per 32 values, including the scale for each quantized block.
const kvBlockBytes = { f16: 64, q8_0: 34, q4_0: 18 };
const cacheChoice = value => typeof value === "string" && Object.hasOwn(kvBlockBytes, value) ? value : "auto";

export function browserKVCache(id, choice, contextK = 128, runtime) {
  const format = cacheChoice(choice);
  if (format === "auto" && browserModels[id].ple) return qwenOptions(runtime, contextK).cache_type_k;
  return format === "auto" ? browserModels[id].kvCache ?? "f16" : format;
}

export function kvCacheMiB(id, contextK, choice, runtime) {
  // Both K and V. Only full-attention layers scale with context.
  // The fixed terms include the sliding window and the padded microbatch.
  let fp16;
  if (browserModels[id]?.ple) {
    // MTP adds one KV/indexer layer to the ten main layers.
    fp16 = (qwenOptions(runtime, contextK).spec_type ? 27.5 : 25) * contextK;
  }
  else if (id === inkling) fp16 = 32 * contextK + 240;
  else if (id === neutrino) fp16 = 32 * contextK + 200;
  else if (id === e2b) fp16 = 6 * contextK + 12;
  else fp16 = 16 * contextK + 40; // Gemma 4 E4B
  return fp16 * kvBlockBytes[browserKVCache(id, choice, contextK, runtime)] / kvBlockBytes.f16;
}

// Chrome WebGPU on RTX 4090 after warmup, excluding the KV cache and projector.
// Gemma keeps part of its weights on the CPU. Qwen4 keeps its PLE table in system RAM.
const baseVramMiB = {
  [gemma]: 3300,
  [e2b]: 1710,
};

// Neutrino's working buffers grow with context. FP16 uses different allocations
// at long contexts. The 16k value is interpolated between 8k and 32k.
// Above 128K extrapolate the 64K–128K slope for Neutrino and reuse
// the last scratch estimate for Inkling. These are not measurements.
const neutrinoFP16BaseMiB = { 8: 5800, 16: 6115, 32: 6744, 64: 8119, 128: 11036 };

export function estimatedVramMiB(id, contextK, choice, imageProjector, runtime) {
  const format = browserKVCache(id, choice, contextK, runtime);
  let base = baseVramMiB[id];
  if (browserModels[id].ple) {
    // Q1 text-only measurements from the wllama guide, including MTP when selected.
    const options = qwenOptions(runtime, contextK);
    const k = qwenProfileK(contextK);
    const mtp = !!options.spec_type;
    const reference = options.cache_type_k;
    const measured = options.moe_experts_in_ram
      ? {64: [10.90, 10.98], 128: [10.91, 10.57], 256: [10.92, 10.43]}
      : {64: [13.53, 14.13], 128: [14.31, 14.87],
         256: reference === "q4_0" ? [14.30, 15.06] : [15.86, 16.68],
         512: [19.23, 20.84], 1024: [19.95, 21.80]};
    base = measured[k][Number(mtp)] * 1024 - kvCacheMiB(id, k, reference, runtime);
    // Adjust the resident weight buffer only. The expert cache has its own fixed budget.
    if (!options.moe_experts_in_ram) base += browserModels[id].gpuWeightsMiB - browserModels[qwenQ1].gpuWeightsMiB;
    if (imageProjector) base += 248;
  }
  if (id === inkling) {
    // WebGPU buffers at warmup. wllama limits the internal microbatch as context grows.
    const scratchMiB = { 8: 810, 16: 705, 32: 653, 64: 626, 128: 613 };
    base = 8549 + scratchMiB[Math.min(contextK, 128)];
    if (imageProjector) base += 115;
  }
  if (id === neutrino) {
    const fp16Base = neutrinoFP16BaseMiB[contextK] ??
      neutrinoFP16BaseMiB[128] + (contextK - 128) * (neutrinoFP16BaseMiB[128] - neutrinoFP16BaseMiB[64]) / 64;
    base = format === "f16" ? fp16Base : 5475 + 18.75 * contextK;
    if (imageProjector) base += 115; // Vision compute buffer, in addition to projector weights.
  }
  const visionMiB = imageProjector ? imageProjector.size / 2 ** 20 : 0;
  return base + kvCacheMiB(id, contextK, format, runtime) + visionMiB;
}

export function browserWeights(id, vision, variant) {
  const entry = browserModels[id];
  const files = entry.ple ? [entry, entry.ple] : [entry];
  if (!vision || !entry.projector) return files;
  return [...files, variant === "BF16" && entry.alternateProjector ? entry.alternateProjector : entry.projector];
}

// The output budget includes reasoning. Keep room for input on smaller windows.
export const maxBrowserOutput = 65536;
export function browserOutputLimit(contextK, thinking, override = 0, model = miniId) {
  if (Number.isInteger(override) && override >= 64 && override <= maxBrowserOutput && override < contextK * 1024)
    return override;
  const output = browserModels[model]?.defaultOutput;
  if (output && output < contextK * 1024) return output;
  if (contextK === 8) return 2048;
  if (contextK === 16) return 8192;
  return thinking && contextK > 32 ? 32768 : 16384;
}

// Keep optional history out of saved messages, exports, summaries and other providers.
const reasoningByReply = new WeakMap();
export function rememberReasoning(entry, model, text, turn) {
  if (entry?.role !== "assistant") return;
  const reasoning = typeof text === "string" ? text : "";
  // Only keep the original text prompt and completed tool exchanges in memory.
  // Never replay images, interrupted requests or UI actions.
  const steps = turn?.steps;
  const keep = steps?.[0]?.role === "user" && typeof steps[0].content === "string" &&
    steps.slice(1).every(m => !m.image && (m.role === "tool" || m.role === "assistant"));
  const extra = keep ? steps : [];
  const bytes = new TextEncoder().encode(reasoning + JSON.stringify(extra)).length;
  if ((reasoning || keep) && bytes <= 1024 * 1024)
    reasoningByReply.set(entry, { model, reasoning, steps: extra, scope: turn?.scope, bytes });
}

export function withReasoning(history, model, budget, entries = history, scope) {
  const result = history.slice();
  for (let i = result.length - 1; i >= 0; i--) {
    const saved = reasoningByReply.get(entries[i]);
    if (!saved || saved.model !== model || result[i].role !== "assistant" || (saved.scope && saved.scope !== scope)) continue;
    budget -= saved.bytes;
    if (budget < 0) break;
    if (saved.reasoning) result[i] = { ...result[i], reasoning_content: saved.reasoning };
    if (saved.steps.length && result[i - 1]?.role === "user") {
      result.splice(i - 1, 1, ...saved.steps);
      i--;
    }
  }
  return result;
}

function thinkingHistory(model, mode) {
  if (["off", "tools", "full"].includes(mode)) return mode;
  return [inkling, qwen, qwenQ1, iq1s, iq2xxs].includes(model) ? "full" : "tools";
}

export const budgetPresets = [4096, 8192, 16384, 32768, 49152];

function normalizeBudget(value) {
  const tokens = Number(value);
  return Number.isInteger(tokens) && tokens > 0 && tokens < maxBrowserOutput ? tokens : 0;
}

// Leave room for closing tags and the answer, even for shorter summary requests.
export function reasoningBudget(value, limit) {
  if (!Number.isSafeInteger(limit) || limit < 2) return 0;
  const reserve = Math.min(1024, Math.ceil(limit / 4));
  return Math.min(normalizeBudget(value), limit - reserve);
}

export function browserProfile(id, data) {
  if (typeof id === "string" && id.startsWith("MiniCPM5-")) return browserProfile(miniId, { miniVision: false });
  if (id === oldQwen || id === oldQwen + "-M") id = qwen;
  const miniModel = id === "Inkling-2-Mini-GSQ-RCO-Q2_K_XL" ? inkling : Object.hasOwn(browserModels, id) ? id : miniId;
  const entry = browserModels[miniModel];
  const thinking = data?.miniThinking;
  const interval = data?.miniStreamSeconds;
  const miniStreamSeconds = ["0", "1", "3", "5"].includes(String(interval)) ? Number(interval) : miniDefaults.miniStreamSeconds;
  // Upgrade the old automatic Qwen profile once. Keep later manual choices, including Auto.
  const migrateQwen = (miniModel === qwen || miniModel === qwenQ1) && !data?.miniQwenLimits &&
    data?.miniMaxTokens === 16384 && data.miniOutputOverride === 0;
  const miniContextK = migrateQwen && data.miniContextK === 64 ? entry.defaultContextK :
    contextSizes(entry, data?.miniRuntime).includes(+data?.miniContextK)
    ? +data.miniContextK : entry.defaultContextK ?? miniDefaults.miniContextK;
  const enabled = thinking == null ? !!entry.thinking : String(thinking) === "true";
  const miniEffort = entry.efforts
    ? (entry.efforts.includes(data?.miniEffort) ? data.miniEffort : enabled ? entry.effort : (entry.effortOff ?? "none"))
    : "";
  const miniThinking = entry.efforts ? miniEffort !== (entry.effortOff ?? "none") : enabled;
  // Older profiles only stored the effective limit. Migrate the former defaults to auto.
  const legacy = +data?.miniMaxTokens;
  const previousDefault = miniContextK === 8 ? 2048 : miniDefaults.miniMaxTokens;
  const preferred = +(data?.miniOutputOverride ?? (legacy === previousDefault ? 0 : legacy));
  const miniOutputOverride = Number.isInteger(preferred) && preferred >= 64 && preferred <= maxBrowserOutput ? preferred : 0;
  return {
    miniModel, miniContextK,
    miniRuntime: runtimeProfile(data?.miniRuntime),
    miniKVCache: cacheChoice(data?.miniKVCache),
    miniStreamSeconds,
    ...(entry.ple && { miniQwenLimits: true }),
    miniBudget: normalizeBudget(migrateQwen && !data.miniBudget ? entry.defaultBudget : data?.miniBudget ?? entry.defaultBudget),
    miniPreserve: thinkingHistory(miniModel, data?.miniPreserve),
    miniThinking, miniEffort, miniOutputOverride,
    miniVision: !!entry.projector && String(data?.miniVision ?? entry.defaultVision ?? miniDefaults.miniVision) === "true",
    miniProjector: entry.alternateProjector && data?.miniProjector === "BF16" ? "BF16" : miniDefaults.miniProjector,
    miniCacheLocal: String(data?.miniCacheLocal) === "true",
    miniSource: data?.miniSource === "file" ? "file" : miniDefaults.miniSource,
    miniMaxTokens: browserOutputLimit(miniContextK, miniThinking, miniOutputOverride, miniModel),
  };
}

export function browserProfiles(saved) {
  const legacy = saved?.[oldQwen] ?? saved?.[oldQwen + "-M"];
  if (legacy && !saved[qwen]) saved = { ...saved, [qwen]: legacy };
  return Object.fromEntries(Object.keys(browserModels).filter(id => saved?.[id])
    .map(id => [id, browserProfile(id, saved[id])]));
}

export function miniGPUProblem(gpu) {
  if (gpu.issue) return gpu.issue;
  if (gpu.fallback) return "software";
  if (!gpu.f16) return "fp16";
  return null;
}

// The browser uses its own limits. It never inherits a server URL or API key.
export function activeModel(settings) {
  if (settings.provider !== "browser" && settings.protocol !== "minicpm") return settings;
  const profile = browserProfile(settings.miniModel, settings);
  return {
    ...settings,
    ...profile,
    provider: "browser",
    protocol: "minicpm",
    base: "",
    connection: "auto",
    model: profile.miniModel,
    key: "",
    supportsImages: profile.miniVision,
    reasoning: "server",
    streaming: false,
    contextK: profile.miniContextK,
    maxTokens: profile.miniMaxTokens,
  };
}

// The terminal supplies inline chart images. wllama expects binary image parts.
function contentPart(part) {
  if (part.type === "text") return part;
  const url = part.image_url?.url;
  if (part.type !== "image_url" || typeof url !== "string" || !/^data:image\/(png|jpeg);base64,/.test(url))
    throw Error("Expected an inline PNG or JPEG chart");
  const bytes = atob(url.slice(url.indexOf(",") + 1));
  return { type: "image", data: Uint8Array.from(bytes, c => c.charCodeAt(0)).buffer };
}

export function miniRequest({ messages, tools, max_tokens, miniBudget, overrides, seed }, model = miniId, vision = false, thinking = !!browserModels[model].thinking, effort = browserModels[model].effort, preserve) {
  const budget = thinking && reasoningBudget(miniBudget, max_tokens);
  const history = thinking ? thinkingHistory(model, preserve) : "off";
  // A captured chart/page is delivered as an extra user message in the same tool loop.
  const lastUser = messages.findLastIndex((m, i) => m.role === "user" &&
    !(messages[i - 1]?.role === "tool" && Array.isArray(m.content) &&
      m.content.some(part => part.type === "image_url")));
  const images = vision && !!browserModels[model].projector;
  return {
    messages: messages.map(({ role, content, tool_calls, tool_call_id, reasoning_content }, index) => ({
      role,
      content: Array.isArray(content)
        ? content.filter(part => images || part.type === "text").map(contentPart)
        : content ?? "",
      ...(role === "assistant" && typeof reasoning_content === "string" && reasoning_content &&
        (history === "full" || (history === "tools" && index > lastUser && tool_calls?.length)) &&
        { reasoning_content }),
      ...(tool_calls && { tool_calls }),
      ...(tool_call_id && { tool_call_id }),
    })),
    ...(tools?.length && { tools }),
    max_tokens,
    ...(budget && { reasoning_budget_tokens: budget }),
    stream: false,
    // Within a tool loop the next prompt repeats the tool schemas and the chart snapshot.
    cache_prompt: true,
    chat_template_kwargs: {
      enable_thinking: thinking,
      ...(history !== "off" && { preserve_thinking: true }),
      ...(browserModels[model].efforts && { reasoning_effort: thinking ? effort : (browserModels[model].effortOff ?? "none") }),
    },
    ...sampling(model, thinking),
    ...overrides,
    ...(Number.isInteger(seed) && seed >= 0 && seed <= 2147483647 && { seed }),
  };
}

export function sampling(model, thinking) {
  if (model === inkling) return {
    temperature: 1, top_p: 0.95, top_k: 0, min_p: 0.02,
    repeat_penalty: 1.05, presence_penalty: 0.1,
  };
  if (model === neutrino) return { temperature: 0.6, top_p: 0.95, repeat_penalty: 1 };
  if (browserModels[model]?.ple) return {
    temperature: thinking ? 1 : 0.7,
    top_p: thinking ? 0.95 : 0.8,
    top_k: 20,
    min_p: 0,
    presence_penalty: thinking ? 0 : 1.5,
    repeat_penalty: 1,
  };
  return { temperature: 1, top_p: 0.95, top_k: 64 };
}
