import { source, cdn, inspectGPU, modelCache, adapterName } from "./models.js";
import { loadWllama, runWllama } from "./wllama.js";

const system = "Отвечай по-русски, кратко и точно. Не выдумывай данные.";
let engine, conversation, controller, wllama;
const emit = (type, data = {}) => self.postMessage({ type, ...data });
const now = () => performance.now();

async function load({ id, file, context, vision, cache }) {
  controller = new AbortController();
  const { signal } = controller;
  const start = now();
  await inspectGPU();
  emit("stage", { text: "Запуск LiteRT-LM и WebAssembly…" });
  const { Engine, Backend, getOrLoadGlobalLiteRtLm } = await import(cdn + "/+esm");
  signal.throwIfAborted();
  const lib = await getOrLoadGlobalLiteRtLm();
  const device = await lib.ensureWebGpuDevice();
  signal.throwIfAborted();
  if (device.adapterInfo) emit("device", { name: adapterName(device.adapterInfo) });
  device.lost.then((info) => emit("lost", { error: "WebGPU потерял устройство. " + info.message }));
  const storage = cache && !file ? await modelCache() : false;
  const model = file || source(id);
  let via = file ? "Файл" : "Сеть";
  let last = -Infinity;
  emit("stage", { text: file ? "Открытие файла…" : "Подготовка загрузки…" });
  engine = await Engine.create({
    backend: Backend.GPU,
    model,
    modelCache: storage,
    maxNumTokens: context,
    benchmarkEnabled: true,
    signal,
    ...(vision && { visionBackend: Backend.GPU, maxNumImages: 1 }),
    onModelLoadProgress({ source, loadedBytes, totalBytes }) {
      via = source === "cache" ? "Кеш" : "Сеть";
      const total = totalBytes || model.size;
      if (now() - last < 140 && loadedBytes < total) return;
      last = now();
      emit("progress", { via, loaded: loadedBytes, total });
    },
  });
  signal.throwIfAborted();
  emit("ready", { loadMs: now() - start, via });
}

// This is the only function offered to the model. It has no network or terminal access.
function sampleTool(signal) {
  let calls = 0;
  return {
    name: "get_test_quote",
    description:
      "Return the synthetic last price, previous close and volume of TEST. Use for TEST quotes.",
    parameters: {
      type: "object",
      properties: { symbol: { type: "string", enum: ["TEST"] } },
      required: ["symbol"],
    },
    execute({ symbol }) {
      signal.throwIfAborted();
      if (++calls > 3) throw Error("Лимит теста — 3 вызова функции.");
      const result =
        symbol === "TEST"
          ? { symbol, previousClose: 200, last: 206, volume: 12500, simulated: true }
          : { error: "Expected TEST" };
      emit("tool", { symbol, result });
      return result;
    },
  };
}

async function generate({ text, image, thinking, tools, stream, output }) {
  controller = new AbortController();
  const { signal } = controller;
  const start = now();
  let firstMs = null,
    finish,
    answer = "",
    reasoning = false;
  try {
    conversation = await engine.createConversation({
      systemMessage: system,
      sessionConfig: { maxOutputTokens: output },
      thinkingConfig: {
        enableThinking: thinking,
        ...(thinking && { thinkingTokenBudget: Math.floor(output / 2) }),
      },
      ...(tools && { tools: [sampleTool(signal)], automaticToolCalling: true }),
    });
    signal.throwIfAborted();
    const message = image
      ? {
          role: "user",
          content: [
            { type: "image", data: image },
            { type: "text", text },
          ],
        }
      : text;
    function consume(chunk) {
      signal.throwIfAborted();
      if (chunk.finish_reason) finish = chunk.finish_reason;
      if (!reasoning && chunk.channels && !answer) {
        reasoning = true;
        emit("thinking");
      }
      const part =
        typeof chunk.content === "string"
          ? chunk.content
          : (chunk.content || [])
              .filter((p) => p.type === "text")
              .map((p) => p.text)
              .join("");
      if (!part) return;
      firstMs ??= now() - start;
      answer += part;
      if (stream) emit("delta", { part });
    }
    if (stream) {
      for await (const chunk of conversation.sendMessageStream(message)) consume(chunk);
    } else {
      consume(await conversation.sendMessage(message));
      emit("delta", { part: answer });
    }
    const elapsedMs = now() - start;
    const info = await conversation.getBenchmarkInfo().catch(() => ({}));
    const positive = (n) => (Number.isFinite(n) && n > 0 ? n : null);
    const stats = {
      elapsedMs,
      finish,
      firstMs: positive(info.timeToFirstTokenInSecond * 1000) || (stream ? firstMs : null),
      speed: positive(info.lastDecodeTokensPerSecond),
      input: positive(info.lastPrefillTokenCount),
      output: positive(info.lastDecodeTokenCount),
    };
    signal.throwIfAborted();
    await conversation.close();
    conversation = undefined;
    emit("done", { stats });
  } finally {
    if (conversation) {
      await conversation.close().catch(() => {});
      conversation = undefined;
    }
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "cancel") {
      controller?.abort();
      conversation?.cancel();
    } else if (data.type === "load" && data.engine === "wllama") {
      controller = new AbortController();
      wllama = await loadWllama(data, controller.signal, emit);
    } else if (data.type === "run" && wllama) {
      controller = new AbortController();
      await runWllama(wllama, data, controller.signal, emit, system, sampleTool(controller.signal));
    } else if (data.type === "load") await load(data);
    else if (data.type === "run") await generate(data);
    else if (data.type === "close") {
      await wllama?.exit();
      await engine?.close();
      emit("closed");
    }
  } catch (e) {
    emit("failed", { cancelled: !!controller?.signal.aborted, error: e?.message || String(e) });
  }
};
