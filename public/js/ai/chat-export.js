import { tr } from "./web-client.js";

// Keep tool data literal, including code or fetched text containing Markdown fences.
function block(text, language = "") {
  let length = 3;
  for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
  const fence = "`".repeat(length);
  return fence + language + "\n" + text + "\n" + fence;
}

function dataBlock(value) {
  if (typeof value === "string") return block(value);
  return block(JSON.stringify(value ?? null, null, 2), "json");
}

// Keep structured entries for replay. Format large tool results only on export.
export function chatTranscript(entries = []) {
  function tool({ name, args, origin, command }) {
    const entry = { name, origin, args, command };
    entries.push(entry);
    // Reserve the position at the start of the call, even for concurrent WebMCP calls.
    return (out, failed) => {
      entry.failed = !!(failed || out?.isError);
      entry.output = structuredClone(out);
    };
  }

  function markdown(date, partial = "") {
    const headings = {
      user: tr("You", "Вы"),
      intermediate: tr("Trading Buddy · Progress", "Напарник · Ход работы"),
      reply: tr("Trading Buddy", "Напарник"),
      summary: tr("Conversation summary", "Резюме чата"),
      notice: tr("Notice", "Уведомление"),
      error: tr("Error", "Ошибка"),
    };
    const parts = ["# Quant Terminal · " + tr("Trading Buddy", "Напарник"), date.toISOString()];
    const images = [];
    for (const entry of entries) {
      if (entry.role === "thinking") continue;
      if (entry.role) {
        parts.push("## " + headings[entry.role], entry.text);
        continue;
      }
      const { name, args, command } = entry;
      const language = name === "run_python" ? "python" : name === "run_javascript" ? "js" : "";
      parts.push("## " + tr("Tool", "Инструмент") + " · `" + name + "` · " + entry.origin);
      if (command) parts.push(block(command));
      else if (language) {
        const { code, ...params } = args;
        if (Object.keys(params).length) parts.push(dataBlock(params));
        parts.push(block(code, language));
      } else parts.push(dataBlock(args));
      if (entry.output === undefined) {
        parts.push(tr("*In progress*", "*Выполняется*"));
        continue;
      }
      let out = entry.output;
      const image = out?.image;
      const plot = typeof image === "string" && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image);
      if (plot) {
        out = { ...out };
        delete out.image;
      }
      parts.push("**" + (entry.failed ? headings.error : tr("Result", "Результат")) + "**",
        dataBlock(language ? (out?.content ?? out?.error ?? out) : out));
      if (plot) {
        const id = "qt-plot-" + (images.length + 1);
        parts.push("![" + tr("Chart", "График") + "][" + id + "]");
        images.push("[" + id + "]: " + image);
      }
    }
    if (partial) parts.push("## " + headings.reply + tr(" (in progress)", " (ответ не завершён)"), partial);
    return parts.concat(images).join("\n\n") + "\n";
  }

  return {
    entries,
    message: (role, text, count) => entries.push({ role, text, count }),
    tool,
    markdown,
    clear: () => { entries.length = 0; },
  };
}
