// Render only provider-supplied display text. Never interpret markup or opaque signatures.
function reasoningText(message) {
  for (const value of [message.reasoning_content, message.reasoning]) {
    if (typeof value === "string" && value.trim()) return value;
  }
  const blocks = message.blocks ?? message.reasoning_details;
  if (!Array.isArray(blocks)) return "";
  return blocks.map((part) => {
    if (part?.type === "thinking") return part.thinking;
    if (part?.type === "reasoning.text") return part.text;
    if (part?.type === "reasoning.summary") return part.summary;
  }).filter((value) => typeof value === "string").join("\n");
}

export function thinkingCard(tr, text, ms) {
  const card = document.createElement("details");
  card.className = "ai-thinking";
  const title = document.createElement("summary");
  const body = document.createElement("div");
  card.append(title, body);
  title.textContent = tr("Thinking", "Рассуждения") +
    (ms >= 100 ? " · " + (ms / 1000).toFixed(1) + tr(" s", " с") : "");
  body.textContent = text;
  return card;
}

// One card per generation, including generations before tool calls.
export function thinkingView(tr, insert, commit) {
  let card, started, ended, workerMs, timer, text = "";
  function paint() {
    timer = null;
    if (card?.open) card.lastChild.textContent = text;
  }
  function reset() {
    clearTimeout(timer);
    timer = card = started = ended = workerMs = null;
    text = "";
  }
  return {
    chunk(part, hidden, elapsed) {
      if (Number.isFinite(elapsed)) workerMs = elapsed;
      if (!hidden) {
        if (card) ended ??= performance.now();
        return;
      }
      if (typeof part !== "string" || !part) return;
      if (!card) {
        started = performance.now();
        card = thinkingCard(tr, "");
        card.firstChild.textContent += "…";
        card.ontoggle = () => { clearTimeout(timer); paint(); };
        insert(card);
      }
      text += part;
      if (card.open && !timer) timer = setTimeout(paint, 120);
    },
    finish(message) {
      const value = text.trim() || reasoningText(message).trim();
      const ms = workerMs ?? (card ? Math.round((ended ?? performance.now()) - started) : 0);
      if (value) {
        const final = thinkingCard(tr, value, ms);
        if (card) {
          card.ontoggle = null;
          card.replaceChildren(...final.childNodes);
        } else {
          card = final;
          insert(card);
        }
        commit(card, value, ms);
      } else card?.remove();
      reset();
    },
    discard() {
      card?.remove();
      reset();
    },
  };
}
