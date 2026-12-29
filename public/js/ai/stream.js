import { maxSteps } from "./guard.js";
import { tr } from "./web-client.js";

export function generationError(message, retryable = true) {
  return Object.assign(new Error(message), { retryable });
}

// Decode SSE as UTF-8 lines. A network chunk may split a character or
// contain many events. Never dispatch tools until the full stream is valid.
export async function* events(body, { allowJSON = false } = {}) {
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let format = allowJSON ? null : "sse",
    buffer = "",
    data = [],
    size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if ((size += value?.length || 0) > 32 * 1024 * 1024)
        throw generationError("Model stream too large", false);
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop();
      if (done) lines.push("");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!format) {
          if (!trimmed) continue;
          // A single formatted JSON document, JSON lines, or an SSE stream.
          format = !trimmed.startsWith("{") ? "sse" : trimmed.endsWith("}") ? "jsonl" : "json";
        }
        if (format === "json") data.push(line);
        else if (format === "jsonl") {
          if (trimmed) yield trimmed;
        } else if (!trimmed) {
          if (data.length) yield data.join("\n");
          data = [];
        } else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (done) {
        if (format === "json") yield data.join("\n");
        break;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readModelStream(body, anthropic, receive = () => {}, activity, sample) {
  const message = { role: "assistant", content: "" };
  const blocks = [],
    openBlocks = new Set(),
    inputs = new Map(),
    calls = [];
  let usage, timings,
    reason,
    ended = false;
  for await (const raw of events(body)) {
    if (raw.trim() === "[DONE]") {
      ended = !anthropic;
      break;
    }
    let item;
    try {
      item = JSON.parse(raw);
    } catch {
      throw generationError("Invalid model stream JSON");
    }
    if (item?.error)
      throw generationError(
        String(item.error.message || "Model stream error").slice(0, 320),
        ![
          "invalid_request_error",
          "authentication_error",
          "permission_error",
          "rate_limit_error",
        ].includes(item.error.type),
      );
    const fragment = anthropic ? item.delta : item.choices?.[0]?.delta;
    if (fragment && (fragment.content || fragment.reasoning_content || fragment.reasoning ||
        fragment.reasoning_details?.length || fragment.tool_calls?.length || fragment.text ||
        fragment.thinking || fragment.partial_json)) activity?.();
    if (anthropic) {
      const { type, index, delta } = item;
      if (type === "message_start") {
        usage = item.message?.usage;
        continue;
      }
      if (type === "message_delta") {
        reason = delta?.stop_reason ?? reason;
        usage = { ...usage, ...item.usage };
      }
      if (type === "message_stop") {
        ended = true;
        break;
      }
      if (type === "content_block_start" || type === "content_block_delta")
        sample?.({ usage }, item.content_block ?? delta ?? {});
      if (type === "content_block_start") {
        if (index !== blocks.length || !item.content_block)
          throw generationError("Invalid content block");
        const block = item.content_block;
        blocks.push(block);
        openBlocks.add(index);
        if (block.type === "text" && block.text) receive(block.text);
        if (block.type === "thinking" && block.thinking) receive(block.thinking, true);
      }
      if (type === "content_block_delta") {
        const block = blocks[index];
        if (!block || !delta || !openBlocks.has(index)) throw generationError("Missing content block");
        if (delta.type === "text_delta") {
          block.text = (block.text || "") + delta.text;
          receive(delta.text);
        } else if (delta.type === "thinking_delta") {
          block.thinking = (block.thinking || "") + delta.thinking;
          receive(delta.thinking, true);
        } else if (delta.type === "signature_delta")
          block.signature = (block.signature || "") + delta.signature;
        else if (delta.type === "input_json_delta")
          inputs.set(index, (inputs.get(index) || "") + delta.partial_json);
      }
      if (type === "content_block_stop") openBlocks.delete(index);
      if (type === "content_block_stop" && inputs.has(index)) {
        try {
          blocks[index].input = JSON.parse(inputs.get(index) || "{}");
        } catch {
          throw generationError("Invalid streamed tool arguments");
        }
        inputs.delete(index);
      }
    } else {
      if (item.usage) usage = { ...usage, ...item.usage };
      if (item.timings) timings = { ...timings, ...item.timings };
      const choice = item.choices?.[0];
      sample?.({ usage, timings }, choice?.delta ?? choice?.message ?? {});
      if (!choice) continue;
      reason = choice.finish_reason ?? reason;
      const delta = choice.delta || choice.message || {};
      if (delta.content) {
        message.content += delta.content;
        receive(delta.content);
      }
      const thinking = delta.reasoning_content ?? delta.reasoning;
      if (Array.isArray(delta.reasoning_details))
        (message.reasoning_details ??= []).push(...delta.reasoning_details);
      if (thinking) {
        message.reasoning_content = (message.reasoning_content || "") + thinking;
        receive(thinking, true);
      }
      for (const part of delta.tool_calls || []) {
        const i = part.index ?? 0;
        if (!Number.isInteger(i) || i < 0 || i > calls.length || i >= maxSteps)
          throw generationError("Invalid tool index", false);
        const call = (calls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (part.id) call.id = part.id;
        if (part.extra_content?.google?.thought_signature) call.extra_content = part.extra_content;
        call.function.name += part.function?.name || "";
        call.function.arguments += part.function?.arguments || "";
      }
    }
  }
  if ((!ended && (anthropic || !reason)) || openBlocks.size || inputs.size || (calls.length && !reason))
    throw generationError("Incomplete model stream");
  if (anthropic) return { content: blocks, stop_reason: reason, usage };
  if (calls.length) message.tool_calls = calls;
  return { choices: [{ message, finish_reason: reason }], usage, ...(timings && { timings }) };
}

export async function timedGeneration(signal, seconds, run) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  // Only reschedule when the deadline is reached, not on every token.
  const limit = seconds * 1000;
  let last = performance.now();
  function checkIdle() {
    const remaining = limit - (performance.now() - last);
    if (remaining > 0) timer = setTimeout(checkIdle, remaining);
    else abort();
  }
  let timer = setTimeout(checkIdle, limit);
  try {
    const reply = await run(controller.signal, () => { last = performance.now(); });
    controller.signal.throwIfAborted();
    return reply;
  } catch (e) {
    signal.throwIfAborted();
    if (controller.signal.aborted)
      throw generationError(
        tr("Model response timed out", "Истекло время ожидания модели") +
          " · " +
          seconds +
          tr(" s", " с"),
      );
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
