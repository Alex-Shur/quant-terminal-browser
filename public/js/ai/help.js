import { check, integer, str } from "./registry.js";

const cache = new Map();
const files = { ru: "HowTo.md", en: "HowTo.en.md" };
const stop = new Set("a an and the of to on for with in how do i is can my use как на от по во для или что это есть где мне мой из свои свой между при через".split(" "));
const aliases = new Map();
for (const group of [
  "заливка заливкой заливки закрасить закрашивать облако облака cloud band fill shading",
  "линия линии линиями линию линий line lines",
  "индикатор индикатора индикаторов индикаторы indicator indicators study",
  "стратегия стратегию стратегий стратегии strategy strategies",
  "таймфрейм таймфрейма таймфрейме тф интервал timeframe tf interval",
  "объем объемы объема volume", "свечи свечей свеча candles bars candle",
  "напарник напарника ассистент ассистента buddy assistant ai ии",
  "сжатие сжатия компрессия компрессии compress compression compact автосжатие",
  "настройки настройка настроить settings setup configure",
  "тестер тестирование бэктест бектест backtest backtesting",
  "вход авторизация авторизации логин oauth login", "кэш кеш кэша кеша кэширование кеширование cache caching",
  "оповещение оповещения алерт алерты alert alerts", "сдвиг сдвига shift offset",
]) {
  const words = group.split(" ");
  for (const word of words) aliases.set(word, words[0]);
}

function words(text) {
  const result = [];
  for (const token of text.toLowerCase().replaceAll("ё", "е").match(/[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*/gu) ?? []) {
    if (stop.has(token)) continue;
    result.push(aliases.get(token) ?? token);
    if (token.includes(".")) result.push(token.split(".").at(-1));
  }
  return result;
}

function pages(text) {
  const parts = [];
  while (text.length > 4800) {
    const newline = text.lastIndexOf("\n", 4799);
    const end = newline > 2400 ? newline + 1 : 4800;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  parts.push(text);
  return parts;
}

function describe(section) {
  const { id, title } = section;
  return { id, title, link: "#howto-" + id };
}

function buildIndex(text, lang) {
  const sections = [], stack = [], frequency = new Map();
  let fenced = false, total = 0;
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const match = !fenced && /^(#{1,6})\s+(.+)/.exec(line);
    if (match) {
      const level = match[1].length;
      stack.length = level - 1;
      const title = match[2].trim();
      const section = { id: lang + "-" + sections.length, level, title, parent: stack.at(-1), lines: [] };
      stack.push(section);
      sections.push(section);
    }
    sections.at(-1)?.lines.push(line);
  }
  check(sections.length && sections[0].level === 1, "Invalid HowTo document");
  for (const s of sections) {
    s.text = s.lines.join("\n");
    s.pages = pages(s.text);
    s.terms = new Map();
    const tokens = words(s.text);
    s.length = tokens.length;
    total += tokens.length;
    for (const term of tokens) s.terms.set(term, (s.terms.get(term) ?? 0) + 1);
    for (const term of s.terms.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    s.heading = new Set(words(s.title));
    s.signatures = new Set([...s.text.matchAll(/^\|\s*`(ta\.\w+)\(/gmi)].map(m => m[1].toLowerCase()));
    s.description = (s.lines.slice(1).find(line => line.trim() && !/^(?:```|\|)/.test(line)) ?? "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`]/g, "").slice(0, 110);
  }
  const average = total / sections.length;
  function lookup(id) {
    const section = sections.find(s => s.id === id);
    check(section, "Unknown HowTo section. Use get_help_contents or search_help.");
    return section;
  }
  function search(query, limit) {
    const terms = [...new Set(words(query))].filter(t => frequency.has(t));
    const weights = terms.map(t => Math.log(1 + (sections.length - frequency.get(t) + .5) / (frequency.get(t) + .5)));
    const results = [];
    for (const s of sections) {
      // BM25 with a heading boost and extra weight for qualified API identifiers.
      let score = 0;
      const norm = 1.2 * (.25 + .75 * s.length / average);
      terms.forEach((term, i) => {
        const tf = s.terms.get(term) || 0;
        if (tf) score += weights[i] * (term.includes(".") ? 3 : 1) *
          (tf * 2.2 / (tf + norm) + (s.heading.has(term) ? 2 : 0) + (s.signatures.has(term) ? 3 : 0));
      });
      if (score) results.push({ s, score });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit).map(({ s }) => {
      let best = -1, snippet = "", page = 1;
      for (const [i, part] of s.pages.entries()) {
        for (const line of part.split("\n")) {
          const set = new Set(words(line));
          const value = terms.reduce((sum, t, j) => sum + (set.has(t) ? weights[j] : 0), 0);
          if (value <= best) continue;
          best = value;
          page = i + 1;
          snippet = line.slice(0, 320);
        }
      }
      return { ...describe(s), parent: s.parent?.title, page, snippet };
    });
  }
  return { sections, lookup, search };
}

async function guide(language) {
  const lang = language ?? (globalThis.document?.documentElement?.lang === "ru" ? "ru" : "en");
  if (!cache.has(lang)) {
    const url = new URL("../../" + files[lang], import.meta.url);
    cache.set(lang, fetch(url, { redirect: "error" }).then(async response => {
      check(response.ok, "HowTo HTTP " + response.status);
      return buildIndex(await response.text(), lang);
    }).catch(error => { cache.delete(lang); throw error; }));
  }
  return cache.get(lang);
}

export function helpTools(add) {
  const language = { ...str(2), enum: ["ru", "en"], description: "Defaults to the UI language" };
  const section = { ...str(12), pattern: "^(ru|en)-[0-9]+$", description: "Section id returned by the help tools" };
  const options = { help: true };
  add("get_help_contents", "List HowTo chapters or direct children of a section. Use section ids to drill down.",
    { language, section }, [], async args => {
      const index = await guide(args.section?.slice(0, 2) ?? args.language);
      const parent = args.section ? index.lookup(args.section) : index.sections[0];
      return { ...describe(parent), sections: index.sections.filter(s => s.parent === parent).map(s => ({
        ...describe(s), description: s.description, children: index.sections.filter(child => child.parent === s).length,
      })) };
    }, options);
  add("search_help", "Search Quant Terminal HowTo for settings, features, indicator API names and code examples. Returns ranked excerpts and page numbers.",
    { query: str(240), language, limit: integer(1, 10) }, ["query"],
    async ({ query, language, limit = 5 }) => (await guide(language)).search(query, limit), options);
  add("read_help_section", "Read a HowTo section as Markdown. Follow next_page for long sections. Cite its link.",
    { section, page: integer(1, 1000), include_subsections: { type: "boolean" } }, ["section"],
    async ({ section, page = 1, include_subsections = false }) => {
      const index = await guide(section.slice(0, 2));
      const s = index.lookup(section);
      let parts = s.pages;
      if (include_subsections) {
        const subtree = [s.text];
        for (const child of index.sections.slice(index.sections.indexOf(s) + 1)) {
          if (child.level <= s.level) break;
          subtree.push(child.text);
        }
        parts = pages(subtree.join("\n"));
      }
      check(page <= parts.length, "Page outside HowTo section");
      return { ...describe(s), page, pages: parts.length, next_page: page < parts.length ? page + 1 : null,
        markdown: parts[page - 1] };
    }, options);
}
