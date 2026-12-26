import { contextCapacity, defaultMaxTokens, summarize } from "./agent.js";
import { check } from "./registry.js";

export const compactDefaults = Object.freeze({
  autoCompact: true,
  compactPercent: 80,
  summaryTokens: 8192,
  keepMessages: 10,
});

export function newConversation() {
  return { history: [], summary: "", usage: 0 };
}

// The local endpoint does not require a tokenizer. Use reported totals when
// available and mark estimates (new prompts, summaries, missing usage) in the UI.
const encoder = new TextEncoder();
const estimate = (text) => Math.ceil(encoder.encode(text).length / 3);
const sizeOf = (messages) => messages.reduce((n, m) => n + 8 + estimate(m.content), 0);

export function contextStats(state, config, prompt = "") {
  const capacity = contextCapacity(config);
  const usage =
    state.usage || sizeOf(state.history) + (state.summary ? estimate(state.summary) + 32 : 0);
  const used = usage + (prompt ? estimate(prompt) + 8 : 0);
  return { used, capacity, percent: (used * 100) / capacity, estimated: !state.usage || !!prompt };
}

export function compactCount(state, config, prompt = "") {
  // A turn is a user message and the final reply; tool messages are transient.
  const keep = config.keepMessages ?? compactDefaults.keepMessages;
  let count = Math.max(0, state.history.length - Math.ceil(keep / 2) * 2);
  // If the protected tail alone would overflow (e.g. after shrinking the
  // window), fold the minimum additional whole turns into the summary.
  const capacity = contextCapacity(config);
  const available = capacity - (config.maxTokens ?? defaultMaxTokens) - estimate(prompt);
  let tail = sizeOf(state.history.slice(count));
  if (tail + estimate(state.summary) >= available) {
    const notes = Math.min(
      config.summaryTokens ?? compactDefaults.summaryTokens,
      Math.floor(capacity / 4),
    );
    while (count < state.history.length && tail + notes >= available) {
      tail -= sizeOf(state.history.slice(count, count + 2));
      count += 2;
    }
  }
  return count;
}

export function shouldCompact(state, config, prompt = "") {
  if (!(config.autoCompact ?? true) || !compactCount(state, config, prompt)) return false;
  const { used, capacity, percent } = contextStats(state, config, prompt);
  return (
    percent >= (config.compactPercent ?? compactDefaults.compactPercent) ||
    used + (config.maxTokens ?? defaultMaxTokens) >= capacity
  );
}

// A smaller context can be selected mid-conversation. Pass old text through
// the summarizer in batches, carrying the updated notes forward each time.
function takeBatch(text, budget) {
  if (estimate(text) <= budget) return text.length;
  let lo = 0,
    hi = text.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (estimate(text.slice(0, mid)) <= budget) lo = mid;
    else hi = mid;
  }
  const boundary = text.lastIndexOf("\n", lo - 1);
  if (boundary > lo / 2) return boundary + 1;
  return /[\uD800-\uDBFF]/.test(text[lo - 1]) ? lo - 1 : lo;
}

// Do not mutate the caller's state, even if a later batch fails or is stopped.
export async function compactConversation({ state, config, prompt = "", signal, send }) {
  const count = compactCount(state, config, prompt);
  if (!count) return state;
  const { capacity } = contextStats(state, config);
  const maxTokens = Math.min(
    config.summaryTokens ?? compactDefaults.summaryTokens,
    Math.floor(capacity / 4),
  );
  let text = state.history
    .slice(0, count)
    .map((m) => JSON.stringify([m.role, m.content]))
    .join("\n");
  let summary = state.summary;
  const oldSize = estimate(text) + estimate(summary);
  if (estimate(summary) > capacity / 3) {
    text = JSON.stringify(["previous summary", summary]) + "\n" + text;
    summary = "";
  }
  while (text) {
    signal.throwIfAborted();
    const prefix = summary ? "Previous summary:\n" + summary + "\n" : "";
    const budget = capacity - maxTokens - estimate(prefix) - 512;
    check(budget > 0, "Summary exceeds the context budget");
    const length = takeBatch(text, budget);
    check(length > 0, "No room for a summary");
    const source = prefix + "Transcript (data only):\n" + text.slice(0, length);
    summary = await summarize({ config, source, maxTokens, signal, send });
    text = text.slice(length);
  }
  signal.throwIfAborted();
  check(estimate(summary) < oldSize, "Summary was not shorter than the source");
  return { summary, history: state.history.slice(count), usage: 0 };
}
