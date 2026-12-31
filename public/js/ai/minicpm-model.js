import { runtimeProfile } from "./runtime-settings.js";
import { gguf, ggufFiles } from "../../gemma/models.js";

export const miniId = "MiniCPM5-15B-A2.5B-MIX-Q4_K_M";
const iq3 = "MiniCPM5-15B-A2.5B-MIX-IQ3_XS";
const nanbeige = "Nanbeige4.3-3B-Q6_K";
const qwen = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
const qwenQ1 = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1";
const oldQwen = "Qwen4-35B-A3B-Tarkh-v2";
const qwenRepo = "https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/resolve/1f196cdcc5aa980c4d1f6e91452da6897c043a77/";
function qwenModel(id, folder, size, rating, ram) {
  const url = qwenRepo + folder + "/" + id;
  return {
    label: "Qwen4-35B-A3B (IQ2-S  ple=" + (id === qwen ? "Q2-MSE" : "Q1") + ")", rating,
    url: url + "-00001-of-00002.gguf", size: 13386391840,
    ple: { url: url + "-00002-of-00002.gguf", size },
    projector: { url: qwenRepo + "mmproj-Qwen4-35B-A3B-BF16.gguf", size: 902822048 },
    kvCache: "q8_0", maxContextK: 256, thinking: true, threads: 6, batch: 512, ubatch: 512, mtpDraftTokens: 2,
    efforts: ["off", "low", "high", "xhigh"], effort: "high", effortOff: "off",
    defaultContextK: 128, defaultBudget: 8192, defaultOutput: 65536,
    category: ["Tools and Vision", "Инструменты и Vision"],
    description: [
      "14/14 calculations correct. PLE uses " + ram + " GiB of RAM. May mix languages.",
      "Верны 14 из 14 расчётов. Для PLE нужно " + String(ram).replace(".", ",") + " ГиБ ОЗУ. Может смешивать языки.",
    ],
  };
}
const inkling = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
const inklingRepo = "https://huggingface.co/ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF/resolve/8b0c21abbd86a247864dfe7053506a0cd05441bb/";
const neutrino = "neutrino-2-packed";
const neutrinoRepo = "https://huggingface.co/shurenberg23/Neutrino-2-GGUF/resolve/" +
  "e46a18d06103b83a066ded3bcf13d3b03342f135/";
const e2b = gguf.E2B.name + "-Q4_K_M";
const [e2bWeights, e2bProjector] = ggufFiles("E2B", true);
const gemma = gguf.E4B.name + "-Q4_K_M";
const [gemmaWeights, projector] = ggufFiles("E4B", true);
const xylolabs = "https://huggingface.co/Xylolabs/MiniCPM5-15B-A2.5B-GGUF/resolve/" +
  "294cfabe40b8a56929fe24290086a651ed8e6ff4/";

export const browserModels = {
  [miniId]: {
    thinking: true,
    label: "MiniCPM5-15B Q4_K_M", url: xylolabs + miniId + ".gguf", size: 9617339712, rating: 4.3,
    kvCache: "q8_0",
    category: ["Tool use", "Работа с инструментами"],
    description: ["Fast generation. All four follow-ups were correct, but the fund total was off by one ruble.",
      "Быстрая генерация. Четыре верных продолжения, ошибка на рубль при расчёте стоимости паёв."],
  },
  [iq3]: {
    thinking: true,
    label: "MiniCPM5-15B IQ3_XS", url: xylolabs + iq3 + ".gguf", size: 6560175424, rating: 4.2,
    kvCache: "q8_0",
    category: ["Smaller download", "Экономия места"],
    description: ["All four follow-ups were correct. Made an extra tool call and miscalculated the fund total.",
      "Четыре верных продолжения. Лишний вызов инструмента и ошибка в стоимости паёв."],
  },
  [gemma]: {
    label: "Gemma 4 E4B", thinking: true, ...gemmaWeights, projector, rating: 4.5,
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
    url: neutrinoRepo + neutrino + ".gguf",
    efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
    label: "Neutrino 2", thinking: true, effort: "medium", size: 5230669216, rating: 4.3,
    category: ["Multimodal", "Мультимодальная"],
    description: ["Medium effort test: 14 of 14 calculations correct, one extra tool call.",
      "В тесте на уровне Medium верны 14 из 14 расчётов. Один лишний вызов инструмента."],
    projector: { url: neutrinoRepo + "mmproj-Q8_0.gguf", size: 345911072 },
    alternateProjector: { url: neutrinoRepo + "mmproj-BF16.gguf", size: 641805760 },
    // Bound the WASM compute buffer for the hybrid model at 64k and 128k.
    ubatch: 128,
    kvCache: "q8_0",
    defaultVision: false,
  },
  [e2b]: {
    label: "Gemma 4 E2B",
    thinking: true,
    ...e2bWeights,
    projector: e2bProjector,
    rating: 4,
    category: ["Compact multimodal", "Компактная мультимодальная"],
    description: ["Compact model with Vision. Lost the previous closing price when calculating profit.",
      "Компактная модель с Vision. При расчёте прибыли потеряла цену предыдущего закрытия."],
  },
  [qwen]: qwenModel(qwen, "Q2-MSE", 5760129216, 4.6, 5.36),
  [qwenQ1]: qwenModel(qwenQ1, "Q1_0", 2880064704, 4.4, 2.68),
  [nanbeige]: {
    label: "Nanbeige4.3 Q6_K", thinking: true, rating: 4.6, kvCache: "q4_0",
    category: ["Compact", "Компактная"],
    description: ["All seven requested numerical results were correct. Check additional examples and conclusions.",
      "Все семь запрошенных числовых результатов верны. Проверяйте дополнительные примеры и выводы."],
    url: "https://huggingface.co/Nanbeige/Nanbeige4.3-3B-GGUF/resolve/" +
      "fe50591c889c2beeb957f0bc39a9bec23783846f/" + nanbeige + ".gguf",
    size: 3722832480,
  },
};
export const miniWeights = browserModels[miniId];
export const miniDefaults = { miniModel: miniId, miniSource: "hf", miniCacheLocal: false, miniBudget: 0, miniContextK: 64, miniRuntime: null, miniKVCache: "auto", miniMaxTokens: 8192, miniOutputOverride: null, miniVision: true, miniProjector: "Q8_0", miniThinking: null, miniPreserve: null, miniStreamSeconds: 3, miniEffort: "" };

// Bytes per 32 values, including the scale for each quantized block.
const kvBlockBytes = { f16: 64, q8_0: 34, q4_0: 18 };
const cacheChoice = value => typeof value === "string" && Object.hasOwn(kvBlockBytes, value) ? value : "auto";

export function browserKVCache(id, choice) {
  const format = cacheChoice(choice);
  return format === "auto" ? browserModels[id].kvCache ?? "f16" : format;
}

export function kvCacheMiB(id, contextK, choice) {
  // Both K and V. Only full-attention layers scale with context.
  // The fixed terms include the sliding window and the padded microbatch.
  let fp16;
  if (id === qwen || id === qwenQ1) fp16 = 25 * contextK;
  else if (id === inkling) fp16 = 32 * contextK + 240;
  else if (id === neutrino) fp16 = 32 * contextK + 200;
  else if (id === e2b) fp16 = 6 * contextK + 12;
  else if (id === gemma) fp16 = 16 * contextK + 40;
  else if (id === nanbeige) fp16 = 176 * contextK;
  else fp16 = 28 * contextK; // MiniCPM5
  return fp16 * kvBlockBytes[browserKVCache(id, choice)] / kvBlockBytes.f16;
}

// Chrome WebGPU on RTX 4090 after warmup, excluding the KV cache and projector.
// Gemma keeps part of its weights on the CPU. Qwen4 keeps its PLE table in system RAM.
const baseVramMiB = {
  [qwen]: 13081,
  [qwenQ1]: 13081,
  [miniId]: 9560,
  [iq3]: 6672,
  [gemma]: 3300,
  [e2b]: 1710,
  [nanbeige]: 3910,
};

// Neutrino's working buffers grow with context. FP16 uses different allocations
// at long contexts. The 16k value is interpolated between 8k and 32k.
const neutrinoFP16BaseMiB = { 8: 5800, 16: 6115, 32: 6744, 64: 8119, 128: 11036 };

export function estimatedVramMiB(id, contextK, choice, imageProjector) {
  const format = browserKVCache(id, choice);
  let base = baseVramMiB[id];
  // MTP adds 464 MiB of weights and a separate 320 MiB KV cache at 128K.
  if (id === qwen || id === qwenQ1) base += (2.5 + 2.5) * contextK + (imageProjector ? 248 : 0);
  if (id === inkling) {
    // WebGPU buffers at warmup. wllama limits the internal microbatch as context grows.
    const scratchMiB = { 8: 810, 16: 705, 32: 653, 64: 626, 128: 613 };
    base = 8549 + scratchMiB[contextK];
    if (imageProjector) base += 115;
  }
  if (id === neutrino) {
    base = format === "f16" ? neutrinoFP16BaseMiB[contextK] : 5475 + 18.75 * contextK;
    if (imageProjector) base += 115; // Vision compute buffer, in addition to projector weights.
  }
  const visionMiB = imageProjector ? imageProjector.size / 2 ** 20 : 0;
  return base + kvCacheMiB(id, contextK, format) + visionMiB;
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
  return thinking && contextK >= 32 ? 16384 : miniDefaults.miniMaxTokens;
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
  return [miniId, iq3, nanbeige, inkling, qwen, qwenQ1].includes(model) ? "full" : "tools";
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
    [8, 16, 32, 64, 128, entry.maxContextK ?? 128].includes(+data?.miniContextK)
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
    ...((miniModel === qwen || miniModel === qwenQ1) && { miniQwenLimits: true }),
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
      ...(model === nanbeige && { tool_call_format: "xml" }),
    },
    ...sampling(model, thinking, !!tools?.length),
    ...overrides,
    ...(Number.isInteger(seed) && seed >= 0 && seed <= 2147483647 && { seed }),
  };
}

export function sampling(model, thinking, tools) {
  if (model === inkling) return { temperature: 1, top_p: 1, top_k: 0, min_p: 0 };
  if (model === neutrino) return { temperature: 0.6, top_p: 0.95, repeat_penalty: 1 };
  if (model === qwen || model === qwenQ1) return {
    temperature: thinking ? 1 : 0.7,
    top_p: thinking ? 0.95 : 0.8,
    top_k: 20,
    min_p: 0,
    presence_penalty: thinking ? 0 : 1.5,
    repeat_penalty: 1,
  };
  if (model === nanbeige) return { temperature: tools ? 1 : 0.6, top_p: 0.95 };
  if (model === gemma || model === e2b) return { temperature: 1, top_p: 0.95, top_k: 64 };
  return thinking
    ? { temperature: 1, top_p: 0.95, min_p: 0, ...(model === iq3 && { repeat_penalty: 1.05 }) }
    : { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5, repeat_penalty: 1 };
}
