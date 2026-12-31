import { gguf, ggufFiles, wModule, wAsset, savedGGUF } from "./models.js";

// Stream into browser-managed storage, never a multi-GB JS array.
async function download(file, cache, signal, progress, connections) {
  let blob;
  if (cache) {
    await cache.download(file.url, {
      signal,
      connections,
      progressCallback: ({ loaded }) => progress(loaded),
    });
    blob = await cache.open(file.url);
  } else {
    const response = await fetch(file.url, { signal });
    if (!response.ok) throw Error("Hugging Face HTTP " + response.status);
    let loaded = 0;
    const body = response.body.pipeThrough(
      new TransformStream({
        transform(bytes, out) {
          loaded += bytes.byteLength;
          progress(loaded);
          out.enqueue(bytes);
        },
      }),
    );
    blob = await new Response(body).blob();
  }
  if (blob?.size !== file.size) throw Error("Файл модели загружен не полностью. Повторите загрузку.");
  return blob;
}

export async function loadWllama({ id, file, weights, context, vision, cache, cpu, runtimeOptions, kvCache, connections = 2 }, signal, emit) {
  const started = performance.now();
  emit("stage", { text: "Запуск wllama и WebAssembly…" });
  const { Wllama } = await wModule();
  signal.throwIfAborted();
  let usesGPU = false,
    usesCPU = false;
  const log = (...args) => {
    const line = args.join(" ");
    // llama.cpp also counts CPU RPC workers as offloaded layers. Check where weights actually landed.
    if (/WebGPU.*model buffer size/i.test(line)) usesGPU = true;
    if (/(CPU|RPC).*model buffer size/i.test(line)) usesCPU = true;
    if (/model buffer size|ggml_webgpu: adapter_info/i.test(line)) console.debug(line);
  };
  const runtime = new Wllama(
    { default: wAsset("wllama.wasm") },
    {
      logger: { log, debug: log, warn: log, error: log },
    },
  );
  // The upstream compatibility build on the CDN does not include this fork's kernels.
  runtime.setCompat(null);
  const store = cache && !file ? runtime.cacheManager : null;
  const files = file || weights || ggufFiles(id, vision);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const blobs = [];
  let via = file ? "Файл" : "Кеш",
    offset = 0,
    last = -Infinity;
  for (const [index, entry] of files.entries()) {
    signal.throwIfAborted();
    if (file) blobs.push(entry);
    else if (store && (await savedGGUF(store, entry))) blobs.push(await store.open(entry.url));
    else {
      via = "Сеть";
      emit("stage", { projector: index > 0 && entry !== weights?.[0]?.ple, text: entry === weights?.[0]?.ple ? "Загрузка второй части GGUF…" : index ? "Загрузка модуля изображений…" : "Подключение к Hugging Face…" });
      blobs.push(
        await download(entry, store, signal, (loaded) => {
          if (performance.now() - last < 140) return;
          last = performance.now();
          emit("progress", { via, loaded: Math.min(loaded, entry.size) + offset, total });
        }, connections),
      );
    }
    offset += entry.size;
    emit("progress", { via, loaded: offset, total });
  }
  signal.throwIfAborted();
  const { batch, ubatch } = weights?.[0] ?? {};
  await runtime.loadModel(blobs, {
    n_ctx: context,
    ...(weights?.[0]?.ple && { n_batch: 512, n_ubatch: 512, n_ctx_checkpoints: 1, tarkh_ple_in_ram: true, tarkh_indexer_top_k: 2048 }),
    ...(batch && { n_batch: batch }),
    ...(ubatch && { n_ubatch: ubatch }),
    ...(kvCache && { cache_type_k: kvCache, cache_type_v: kvCache, flash_attn: true }),
    n_gpu_layers: cpu ? 0 : 999,
    // Shared WASM memory lets wllama allocate extra workers for the host
    // part of large models. Keep requesting all supported layers on WebGPU.
    n_threads: cpu || (globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined") ? (weights?.[0]?.threads ?? 4) : 1,
    ...runtimeOptions,
    n_parallel: 1,
    jinja: true,
    reasoning_format: "deepseek",
    warmup: true,
  });
  signal.throwIfAborted();
  const backend = usesGPU ? (usesCPU ? "WebGPU + CPU" : "WebGPU") : usesCPU ? "CPU" : "не определено";
  const info = runtime.getLoadedContextInfo();
  if (vision && !info.has_image_input) throw Error("Не удалось подключить модуль изображений GGUF.");
  emit("ready", { via, loadMs: performance.now() - started, backend });
  return runtime;
}

export async function runWllama(
  runtime,
  { model, text, image, tools, stream, thinking, output },
  signal,
  emit,
  system,
  tool,
) {
  const start = performance.now();
  const content = image
    ? [
        { type: "image", data: await image.arrayBuffer() },
        { type: "text", text },
      ]
    : text;
  const messages = [
    { role: "system", content: system },
    { role: "user", content },
  ];
  const { execute, ...schema } = tool;
  let firstMs = null,
    thinkingStarted = false;
  // Only the local TEST quote fixture is callable. No arbitrary function dispatch.
  while (true) {
    const params = {
      messages,
      stream,
      max_tokens: output,
      abortSignal: signal,
      cache_prompt: false,
      ...gguf[model]?.sampling,
      ...(gguf[model]?.fixedThinking == null && {
        chat_template_kwargs: { enable_thinking: thinking },
      }),
      ...(tools && { tools: [{ type: "function", function: schema }] }),
    };
    let answer = "",
      usage,
      timings,
      finish;
    const calls = [];
    function consume(chunk) {
      // Let the iterator deliver its own abort so its pending promise is always consumed.
      if (signal.aborted) return;
      usage = chunk.usage ?? usage;
      timings = chunk.timings ?? timings;
      const choice = chunk.choices?.[0];
      if (!choice) return;
      finish = choice.finish_reason ?? finish;
      const part = choice.delta ?? choice.message;
      if (!part) return;
      if (part.reasoning_content && !thinkingStarted) {
        thinkingStarted = true;
        emit("thinking");
      }
      if (part.content) {
        firstMs ??= performance.now() - start;
        answer += part.content;
        emit("delta", { part: part.content });
      }
      for (const [i, c] of (part.tool_calls ?? []).entries()) {
        const index = c.index ?? i;
        const call = (calls[index] ??= {
          type: "function",
          id: "call_" + index,
          function: { name: "", arguments: "" },
        });
        if (c.id) call.id = c.id;
        call.function.name += c.function?.name ?? "";
        call.function.arguments += c.function?.arguments ?? "";
      }
    }
    const result = await runtime.createChatCompletion(params);
    if (stream) for await (const chunk of result) consume(chunk);
    else consume(result);
    signal.throwIfAborted();
    if (!calls.length) {
      const elapsedMs = performance.now() - start;
      const count = usage?.completion_tokens ?? timings?.predicted_n;
      const speed = timings?.predicted_per_second;
      emit("done", {
        stats: {
          elapsedMs,
          finish,
          firstMs: stream ? firstMs : timings?.prompt_ms,
          input: usage?.prompt_tokens ?? timings?.prompt_n,
          output: count,
          speed: Number.isFinite(speed) && speed > 0 ? speed : null,
        },
      });
      return;
    }
    messages.push({ role: "assistant", content: answer, tool_calls: calls });
    for (const call of calls) {
      if (!tools || call?.function.name !== schema.name)
        throw Error("Модель запросила недоступную функцию.");
      const result = execute(JSON.parse(call.function.arguments || "{}"));
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
}
