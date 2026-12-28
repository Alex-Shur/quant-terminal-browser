function rate(perSecond, count, ms) {
  if (Number.isFinite(perSecond) && perSecond > 0) return perSecond;
  if (Number.isFinite(count) && count > 0 && Number.isFinite(ms) && ms > 0) return (count * 1000) / ms;
  return null;
}

export function generationStats(timings) {
  const t = timings || {};
  // wllama reports newly processed prompt tokens separately from the cached prefix.
  const { cache_n: cached, prompt_n: processed } = t;
  const valid = [cached, processed].every((n) => Number.isSafeInteger(n) && n >= 0);
  const total = valid ? cached + processed : 0;
  // llama.cpp generates the first token during prompt evaluation.
  const steps = Number.isSafeInteger(t.predicted_n) && t.predicted_n > 0 ? t.predicted_n - 1 : null;
  const genMs = Number.isFinite(t.predicted_ms) && t.predicted_ms > 0 ? t.predicted_ms : null;
  return {
    pp: rate(t.prompt_per_second, processed, t.prompt_ms),
    tg: rate(t.predicted_per_second, steps, genMs),
    steps,
    genMs,
    cache: total ? (100 * cached) / total : null,
    cached: valid ? cached : null,
    total,
  };
}

// Batch in the WebGPU worker so token callbacks never cause per-token UI messages.
export async function generate(runtime, request, interval, emit, signal, timeout = 600) {
  if (!interval) return runtime.createChatCompletion({ ...request, abortSignal: signal });
  const message = { role: "assistant", content: "" };
  const calls = [];
  let reason, timings, usage, startThinking, endThinking;
  let last = performance.now(), activity = last;
  let content = "", thinking = "";
  const period = [1, 3, 5].includes(interval) ? interval * 1000 : 1000;
  function flush(now) {
    // Measure before batching, including when thought and answer arrive in the same UI update.
    const thinkingMs = startThinking == null ? undefined : Math.round((endThinking ?? now) - startThinking);
    // Keep only the latest engine sample. No additional messages or tokenization.
    const stats = timings && !reason ? generationStats(timings) : undefined;
    emit({ content, thinking, thinkingMs, stats });
    content = thinking = "";
    activity = last = now;
  }
  await runtime.createChatCompletion({
    ...request, stream: true, timings_per_token: true, stream_options: { include_usage: true }, abortSignal: signal,
    onData(chunk) {
      signal.throwIfAborted();
      if (chunk.error) throw Error(chunk.error.message || "WebGPU generation failed");
      timings = chunk.timings ?? timings;
      usage = chunk.usage ?? usage;
      const choice = chunk.choices?.[0];
      if (!choice) return;
      reason = choice.finish_reason ?? reason;
      const part = choice.delta ?? choice.message ?? {};
      const hidden = part.reasoning_content ?? part.reasoning;
      const now = performance.now();
      if (typeof hidden === "string" && hidden) {
        startThinking ??= now;
        thinking += hidden;
        message.reasoning_content = (message.reasoning_content || "") + hidden;
      }
      if (startThinking != null && (part.content || part.tool_calls?.length || reason)) endThinking ??= now;
      if (part.content) {
        content += part.content;
        message.content += part.content;
      }
      for (const fragment of part.tool_calls || []) {
        const i = fragment.index ?? 0;
        if (!Number.isInteger(i) || i < 0 || i > calls.length || i >= 512) throw Error("Invalid tool index");
        const call = (calls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        call.id += fragment.id || "";
        call.function.name += fragment.function?.name || "";
        call.function.arguments += fragment.function?.arguments || "";
      }
      if (now - last >= period) flush(now);
      else if (now - activity >= timeout * 500) {
        emit({});
        activity = now;
      }
    },
  });
  signal.throwIfAborted();
  if (!reason) throw Error("Incomplete WebGPU stream");
  if (content || thinking) flush(performance.now());
  if (calls.length) message.tool_calls = calls;
  return { choices: [{ message, finish_reason: reason }], timings, usage };
}
