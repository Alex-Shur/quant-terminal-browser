import { events, generationError } from "./stream.js";
import { tr } from "./web-client.js";

// Responses reserves "terminal" for its own tools.
const toolNamespace = "quant_terminal";

// ChatGPT plan usage requires stateless, streamed Responses requests. Keep the
// original output items only for the current tool loop, including encrypted reasoning.
export function responsesBody({ model, messages, tools, reasoning_effort }) {
  const input = [],
    instructions = [];
  for (const message of messages) {
    const { role, content } = message;
    if (role === "system") instructions.push(content);
    else if (role === "tool") {
      input.push({ type: "function_call_output", call_id: message.tool_call_id, output: content });
    } else if (role === "assistant" && message.responseItems) input.push(...message.responseItems);
    else
      input.push({
        role,
        content: Array.isArray(content)
          ? content.map((part) =>
              part.type === "image_url"
                ? { type: "input_image", image_url: part.image_url.url }
                : { type: "input_text", text: part.text },
            )
          : content,
      });
  }
  const body = { model, input, instructions: instructions.join("\n\n"), store: false, stream: true };
  if (reasoning_effort) body.reasoning = { effort: reasoning_effort };
  if (tools?.length)
    body.tools = [
      {
        type: "namespace",
        name: toolNamespace,
        description: "Quant Terminal chart and trading tools",
        tools: tools.map(({ function: fn }) => ({ type: "function", ...fn, strict: false })),
      },
    ];
  return body;
}

export async function readResponses(body, receive = () => {}, activity, sample) {
  if (!body) throw generationError(tr("Empty ChatGPT response", "Пустой ответ ChatGPT"), false);
  let lastEvent = "";
  for await (const raw of events(body, { allowJSON: true })) {
    if (raw.trim() === "[DONE]") break;
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      throw generationError(tr("Invalid ChatGPT response JSON", "Ошибка JSON в ответе ChatGPT"), false);
    }
    if (!event || typeof event !== "object") break;
    if (typeof event.type === "string" && /^response\.[a-z._]{1,80}$/.test(event.type))
      lastEvent = event.type;
    if (event.type?.endsWith(".delta") && event.delta) activity?.();
    if (event.type === "response.output_text.delta") {
      sample?.({}, { content: event.delta });
      receive(event.delta);
    } else if (event.type === "response.function_call_arguments.delta") {
      sample?.({}, { partial_json: event.delta });
    }
    if (event.error || ["response.failed", "response.incomplete", "error"].includes(event.type)) {
      const error = event.response?.error || event.error || event;
      throw generationError(
        String(
          error.message || event.response?.incomplete_details?.reason || "Incomplete ChatGPT response",
        ).slice(0, 320),
        false,
      );
    }
    // Streaming events wrap the final response. A JSON response is already unwrapped.
    const result = event.type === "response.completed" ? event.response : !event.type ? event : null;
    if (!result) continue;
    const { output, usage, status } = result;
    if (status !== "completed" || !Array.isArray(output)) break;
    const message = { role: "assistant", content: "", tool_calls: [], responseItems: [] };
    for (const item of output) {
      if (item.type === "reasoning") {
        const summary = item.summary?.filter(part => part.type === "summary_text").map(part => part.text).join("\n");
        if (summary) message.reasoning = [message.reasoning, summary].filter(Boolean).join("\n");
        if (!item.encrypted_content) continue;
      }
      if (item.type === "function_call") {
        if (
          (item.namespace && item.namespace !== toolNamespace) ||
          !item.call_id ||
          (item.status && item.status !== "completed")
        )
          throw generationError("Invalid ChatGPT tool call", false);
        message.tool_calls.push({
          id: item.call_id,
          type: "function",
          function: { name: item.name, arguments: item.arguments },
        });
      } else if (item.type === "message") {
        for (const part of item.content) {
          if (part.type === "output_text") message.content += part.text;
          if (part.type === "refusal") message.refusal = part.refusal;
        }
      }
      if (["message", "reasoning", "function_call"].includes(item.type)) message.responseItems.push(item);
    }
    return {
      choices: [{ message, finish_reason: message.tool_calls.length ? "tool_calls" : "stop" }],
      usage,
    };
  }
  const reason = tr("Incomplete ChatGPT stream", "Поток ChatGPT завершился без полного ответа");
  throw generationError(lastEvent ? reason + " · " + lastEvent : reason, false);
}
