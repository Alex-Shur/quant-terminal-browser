// Display only. Never substitute estimates for API usage or server timings.
export function streamRates(started) {
  const encoder = new TextEncoder();
  let bytes = 0, firstBytes = 0, first, last, streamedReasoning = false;
  function add(text) {
    if (typeof text === "string" && text) bytes += encoder.encode(text).length;
  }
  function observe(delta, now) {
    const before = bytes;
    const reasoning = delta.reasoning_content || delta.reasoning || delta.thinking;
    if (reasoning) add(reasoning);
    else if (Array.isArray(delta.reasoning_details))
      for (const part of delta.reasoning_details) add(part?.text);
    if (bytes > before) streamedReasoning = true;
    add(delta.content);
    add(delta.text);
    add(delta.partial_json);
    for (const call of delta.tool_calls || []) add(call.function?.arguments);
    if (bytes === before) return;
    if (first == null) {
      first = now;
      firstBytes = bytes;
    }
    last = now;
  }
  function apply(stats, usage, elapsed) {
    if (!stats.output && bytes) {
      stats.output = Math.ceil(bytes / 3);
      stats.estimatedTokens = true;
    }
    if (first == null) return stats;
    const hidden = usage?.completion_tokens_details?.reasoning_tokens ?? usage?.output_tokens_details?.reasoning_tokens;
    const unseen = !streamedReasoning && Number.isSafeInteger(hidden) && hidden > 0 ? hidden : 0;
    const fresh = stats.fresh ?? (stats.total - (stats.cached ?? 0));
    // Very short intervals often mean multiple events arrived in one network read.
    if (!stats.pp && fresh > 0 && first - started >= 20) {
      stats.pp = 1000 * fresh / (first - started);
      stats.estimatedPP = true;
    }
    if (stats.tg && !stats.estimated) return stats;
    // The first fragment is already present at the start of the observed interval.
    const tokens = stats.estimatedTokens ? (bytes - firstBytes) / 3 : stats.output - unseen - 1;
    if (last - first >= 20 && tokens > 0) {
      stats.tg = 1000 * tokens / (last - first);
      stats.estimated = stats.streamRate = true;
    } else if (stats.output && elapsed > 0) {
      stats.tg = 1000 * stats.output / elapsed;
      stats.estimated = true;
    }
    return stats;
  }
  return { observe, apply };
}
