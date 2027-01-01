import { generationStats } from "./generation.js";
import { tr } from "./web-client.js";

const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;

// Estimates are for display only. Context accounting uses the original API usage.
export function apiMeter(report, clock = () => performance.now()) {
  const started = clock(), encoder = new TextEncoder();
  let last = started, bytes = 0;
  function add(text) {
    if (typeof text === "string" && text) bytes += encoder.encode(text).length;
  }
  function update({ timings = {}, usage = {} }, now) {
    const stats = generationStats(timings);
    const cached = stats.cached ?? count(usage.prompt_tokens_details?.cached_tokens) ??
      count(usage.input_tokens_details?.cached_tokens) ?? count(usage.prompt_cache_hit_tokens) ??
      count(usage.cache_read_input_tokens) ?? count(timings.cache_n);
    let total = (stats.cached == null ? null : stats.total) ?? count(usage.prompt_tokens) ?? count(usage.input_tokens);
    // Messages reports cache reads and writes separately from uncached input.
    if (total != null && usage.cache_read_input_tokens != null)
      total += cached + (count(usage.cache_creation_input_tokens) ?? 0);
    if (total == null && cached != null && count(usage.prompt_cache_miss_tokens) != null)
      total = cached + usage.prompt_cache_miss_tokens;
    if (total) stats.total = total;
    if (total && cached != null && cached <= total)
      Object.assign(stats, { total, cached, cache: 100 * cached / total });
    const output = count(timings.predicted_n) || count(usage.completion_tokens) || count(usage.output_tokens);
    stats.estimatedTokens = !output && bytes > 0;
    stats.output = output || (bytes ? Math.ceil(bytes / 3) : null);
    if (!stats.pp && usage.prompt_time > 0 && stats.cache != null)
      stats.pp = (total - cached) / usage.prompt_time;
    if (!stats.tg && output && usage.completion_time > 0) stats.tg = output / usage.completion_time;
    if (!stats.tg && stats.output && now > started) {
      stats.tg = 1000 * stats.output / (now - started);
      stats.estimated = true;
    }
    report(stats);
  }
  return {
    sample(data, delta) {
      add(delta.content);
      add(delta.text);
      add(delta.partial_json);
      const reasoning = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
      if (reasoning) add(reasoning);
      else if (Array.isArray(delta.reasoning_details))
        for (const part of delta.reasoning_details) add(part?.text);
      for (const call of delta.tool_calls || []) add(call.function?.arguments);
      const now = clock();
      if (now - last < 3000) return;
      last = now;
      update(data, now);
    },
    finish(data) { update(data, clock()); },
  };
}

export function renderStats(row, stats) {
  const number = value => value.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 1 });
  const speed = value => value > 0 ? number(value) + " t/s" : "—";
  const tokens = stats.output ?? (stats.steps == null ? null : stats.steps + 1);
  row.hidden = false;
  row.textContent =
    "pp " + speed(stats.pp) + (stats.previousPP ? "*" : "") + " · tg " + (stats.estimated ? "≈" : "") + speed(stats.tg) +
    " · cache " + (stats.cache == null ? "—" : number(stats.cache) + "%") + (stats.previousCache ? "*" : "") +
    (tokens == null ? "" : " · " + (stats.estimatedTokens ? "≈" : "") + number(tokens) + tr(" tok", " ток."));
  row.title = tr("pp — prompt processing, tg — generation, cache — reused input tokens",
    "pp — обработка запроса, tg — генерация, cache — повторно использованные токены") +
    (stats.total && stats.cached != null ? " · " + stats.cached + " / " + stats.total : "") +
    (stats.previousPP || stats.previousCache ? tr("\n* Last measured value. No new measurement yet.",
      "\n* Последнее измеренное значение. Новых данных пока нет.") : "") +
    (stats.estimated ? tr("\n≈ includes latency and prompt processing", "\n≈ с учётом ожидания и обработки запроса") : "") +
    (stats.estimatedTokens ? tr("\nToken count estimated from the stream, including reasoning and tool arguments",
      "\nЧисло токенов оценено по потоку, включая рассуждения и аргументы инструментов") : "");
}

// Snapshots are cumulative within one request. Never add the previous sample
// or count reasoning separately from the model's completion token count.
export function streamContext(prompt, stats) {
  const output = stats.output ?? (stats.steps == null ? 0 : stats.steps + 1);
  const used = (stats.total || prompt.used) + output;
  return {
    used, capacity: prompt.capacity, percent: 100 * used / prompt.capacity,
    estimated: !stats.total || !!stats.estimatedTokens,
  };
}

// Keep the last measured prompt values for display only. Never reuse token counts
// or timings for context accounting or per-request totals.
export function promptDisplay(last, sample) {
  const pp = sample.pp > 0 ? sample.pp : null;
  const cache = sample.cache;
  return {
    pp: pp ?? last?.pp,
    cache: cache ?? last?.cache,
    previousPP: pp == null && last?.pp != null,
    previousCache: cache == null && last?.cache != null,
  };
}
