import { tr } from "./web-client.js";

export const maxSteps = 512;

const definitions = (tr) => ({
  loopGuard: [
    true,
    null,
    tr("Protection", "Защита"),
    tr(
      "Warn once, then stop on the next loop in this turn.",
      "При первом зацикливании попросить модель сменить подход, при следующем остановить выполнение.",
    ),
  ],
  streaming: [
    true,
    null,
    tr("Streaming", "Потоковый ответ"),
    tr(
      "Show text as it arrives. Turn off for servers without SSE.",
      "Показывать текст по мере получения. Отключите для серверов без SSE.",
    ),
  ],
  sameCalls: [
    3,
    [2, 16],
    tr("Identical calls", "Дубли вызовов"),
    tr(
      "Block the Nth consecutive call with the same name and arguments.",
      "Блокировать указанный по счёту вызов подряд с тем же именем и аргументами.",
    ),
  ],
  sameErrors: [
    3,
    [2, 16],
    tr("Identical errors", "Дубли ошибок"),
    tr(
      "Consecutive identical tool errors. Success resets the count.",
      "Одинаковые ошибки инструментов подряд. Успех обнуляет счётчик.",
    ),
  ],
  textCopies: [
    4,
    [2, 16],
    tr("Text copies", "Повторы текста"),
    tr(
      "Consecutive copies of a fragment, including the first.",
      "Сколько раз подряд встречается фрагмент, включая первое вхождение.",
    ),
  ],
  fragmentSize: [
    50,
    [10, 2000],
    tr("Min. characters", "Мин. символов"),
    tr(
      "Minimum fragment length. Also checks the whole reply against the previous answer.",
      "Минимальная длина фрагмента. Также проверяется совпадение всего ответа с предыдущим.",
    ),
  ],
  pairCycles: [
    3,
    [2, 8],
    tr("A/B cycles", "Циклы A/B"),
    tr(
      "Stop alternating calls with the same two argument sets, e.g. A B A B A B.",
      "Число циклов двух чередующихся вызовов с теми же аргументами, например A B A B A B.",
    ),
  ],
  modelRetries: [
    2,
    [0, 5],
    tr("Model retries", "Повторы запроса"),
    tr(
      "Extra generation attempts per turn for temporary failures. Zero disables retries.",
      "Дополнительные попытки генерации при временных ошибках на одно сообщение. Ноль отключает повторы.",
    ),
  ],
  modelTimeout: [
    600,
    [1, 21600],
    tr("Timeout (s)", "Тайм-аут (с)"),
    tr(
      "Seconds without new model data. Without streaming this limits the entire attempt. Maximum 21600 seconds (6 hours).",
      "Сколько секунд ждать новых данных от модели. Без потока лимит действует на всю попытку. Максимум 21600 секунд (6 часов).",
    ),
  ],
});
const fields = definitions(tr);
export function guardSettings(source = {}) {
  const values = {};
  for (const [key, [initial, range]] of Object.entries(fields)) {
    const value = source[key];
    values[key] = range
      ? Number.isInteger(+value) && +value >= range[0] && +value <= range[1]
        ? +value
        : initial
      : value === true || value === "true"
        ? true
        : value === false || value === "false"
          ? false
          : initial;
  }
  return values;
}

export function guardFields(translate = tr) {
  const fields = definitions(translate);
  let html = '<div class="ai-limits">';
  const hints = {};
  for (const [name, [, range, label, hint]] of Object.entries(fields)) {
    const attr = 'class="in" name="' + name + '"';
    hints[name] = hint;
    html +=
      "<label>" +
      label +
      (range
        ? '<input type="number" required min="' + range[0] + '" max="' + range[1] + '" ' + attr + ">"
        : "<select " +
          attr +
          '><option value="true">' +
          translate("On", "Вкл.") +
          '</option><option value="false">' +
          translate("Off", "Выкл.") +
          "</option></select>") +
      "</label>";
  }
  html +=
    "</div><p>" +
    translate(
      "One warning, then stop. Retries and timeouts apply even with protection off.",
      "При первом зацикливании модель получит просьбу сменить подход, при следующем выполнение остановится. Тайм-аут и повторы запроса действуют независимо от защиты.",
    ) +
    "</p>";
  return { html, hints };
}

export const reasons = {
  get call() { return tr("Identical tool calls", "Повтор вызовов инструмента"); },
  get cycle() { return tr("Alternating tool calls", "Цикл вызовов A/B"); },
  get error() { return tr("Identical tool errors", "Повтор ошибки инструмента"); },
  get text() { return tr("Repeating text", "Повтор фрагмента текста"); },
  get previous() { return tr("Duplicate of the previous answer", "Совпадение с предыдущим ответом"); },
};
export class LoopError extends Error {
  constructor(kind) {
    super(reasons[kind]);
    this.kind = kind;
  }
}

// Index suffixes incrementally, independently of SSE chunk boundaries.
// A fingerprint is only a lookup aid. Verify every character before stopping.
export function textDetector({ loopGuard, fragmentSize: min, textCopies: copies }) {
  if (!loopGuard) return () => {};
  const last = new Map(),
    prev = [],
    chars = [],
    hash = [0],
    powers = [1];
  const range = (end, len) => (hash[end] - Math.imul(hash[end - len], powers[len])) | 0;
  return (chunk) => {
    for (const ch of chunk) {
      const n = chars.push(ch);
      hash.push((Math.imul(hash[n - 1], 31) + ch.codePointAt(0)) | 0);
      powers.push(Math.imul(powers[n - 1], 31) | 0);
      if (n < min) continue;
      const key = range(n, min);
      let at = (prev[n] = last.get(key));
      last.set(key, n);
      // Bound the work on inputs with many identical short suffixes.
      for (let hits = 0; at && hits < 32; at = prev[at], hits++) {
        const step = n - at;
        const period = step < min ? step * Math.ceil(min / step) : step;
        const len = period * (copies - 1);
        if (n < len + period) continue;
        if (range(n, len) !== range(n - period, len)) continue;
        let i = n - len;
        while (i < n && chars[i] === chars[i - period]) i++;
        if (i === n) throw new LoopError("text");
      }
    }
  };
}

function signature({ name, arguments: raw }) {
  try {
    const args = JSON.parse(raw);
    return (
      name +
      " " +
      JSON.stringify(args, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      )
    );
  } catch {
    return name + " " + raw;
  }
}

export function toolGuard(settings) {
  const calls = [];
  let lastError,
    errors = 0;
  return {
    before(fn) {
      if (!settings.loopGuard) return;
      const key = signature(fn);
      calls.push(key);
      const same = calls.slice(-settings.sameCalls);
      if (same.length === settings.sameCalls && same.every((k) => k === key)) return "call";
      const cycle = calls.slice(-2 * settings.pairCycles);
      if (
        cycle.length === 2 * settings.pairCycles &&
        cycle[0] !== cycle[1] &&
        cycle.every((k, i) => k === cycle[i % 2])
      )
        return "cycle";
    },
    after(output) {
      if (!settings.loopGuard) return;
      const error = output?.error || (output?.isError && output.content);
      const key = error && JSON.stringify(error);
      errors = !key ? 0 : key === lastError ? errors + 1 : 1;
      lastError = key;
      if (errors >= settings.sameErrors) return "error";
    },
  };
}
