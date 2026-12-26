import { tr, webDefaults } from "./web-client.js";
import { languages, ranges, regions, safeModes, domainList } from "./search.js";

const definitions = (tr) => ({
  webLimit: [
    tr("Results", "Ссылок"),
    [1, 10],
    tr("Results per page, 1–10.", "Ссылок на странице, от 1 до 10."),
  ],
  safeSearch: [
    "SafeSearch",
    safeModes,
    tr(
      "Ask DuckDuckGo to filter explicit results.",
      "Фильтрация результатов для взрослых на стороне DuckDuckGo.",
    ),
  ],
  region: [
    tr("Region", "Регион"),
    regions,
    tr(
      "Preferred search region. wt-wt removes region preference.",
      "Предпочитаемый регион поиска. wt-wt отключает приоритет региона.",
    ),
  ],
  language: [
    tr("Language", "Язык"),
    languages,
    tr(
      "Preferred language via Accept-Language. Sources may ignore it.",
      "Предпочтительный язык через Accept-Language. Источник может его игнорировать.",
    ),
  ],
  timeRange: [
    tr("Period", "Период"),
    ranges,
    tr("Ask DuckDuckGo for recent publications.", "Период публикации для DuckDuckGo."),
  ],
  webInterval: [
    tr("Interval (s)", "Интервал (с)"),
    [0, 10],
    tr(
      "Minimum seconds between web requests in this tab, including retries.",
      "Минимум секунд между веб-запросами в этой вкладке, включая повторы.",
    ),
  ],
  webRetries: [
    tr("Retries", "Повторов"),
    [0, 3],
    tr(
      "Retry network errors and HTTP 502, 503 or 504. Zero disables retries.",
      "Повторы при сетевых ошибках или HTTP 502, 503, 504. Ноль отключает повторы.",
    ),
  ],
  webCache: [
    tr("Cache", "Кеш"),
    ["true", "false"],
    tr(
      "Keep results in memory until expiry, New or reload.",
      "Хранить результаты в памяти до истечения срока, нового чата или перезагрузки.",
    ),
  ],
  searchTTL: [
    tr("Search (min)", "Поиск (мин)"),
    [1, 60],
    tr("Search cache lifetime in minutes.", "Срок хранения результатов поиска в минутах."),
  ],
  fetchTTL: [
    tr("Pages (min)", "Страницы (мин)"),
    [1, 60],
    tr("Cache lifetime for page text and tables.", "Срок хранения текста страниц и таблиц."),
  ],
  webDomains: [
    tr("Search domains", "Домены поиска"),
    null,
    tr(
      "Up to five domains separated by commas. Includes subdomains. Leave blank for all sites.",
      "До пяти доменов через запятую, включая поддомены. Пустое поле — все сайты.",
    ),
  ],
});
const optionLabels = (tr) => ({
  auto: tr("Auto", "Авто"),
  all: tr("Any time", "Любой"),
  day: tr("Day", "Сутки"),
  week: tr("Week", "Неделя"),
  month: tr("Month", "Месяц"),
  year: tr("Year", "Год"),
  true: tr("On", "Вкл."),
  false: tr("Off", "Выкл."),
  moderate: tr("Moderate", "Умеренный"),
  strict: tr("Strict", "Строгий"),
  off: tr("Off", "Выкл."),
});
const fields = definitions(tr);
export function webFields(translate = tr) {
  const fields = definitions(translate);
  const labels = optionLabels(translate);
  const hints = {};
  let html = '<div class="ai-limits">';
  for (const [name, [caption, options, hint]] of Object.entries(fields)) {
    hints[name] = hint;
    if (!options) html += "</div>";
    html += "<label>" + caption;
    const attr = 'class="in" name="' + name + '"';
    if (!options) html += "<input " + attr + ' maxlength="510" placeholder="moex.com, cbr.ru">';
    else if (typeof options[0] === "number")
      html +=
        "<input " + attr + ' required type="number" min="' + options[0] + '" max="' + options[1] + '">';
    else
      html +=
        "<select " +
        attr +
        ">" +
        options.map((v) => '<option value="' + v + '">' + (labels[v] || v) + "</option>").join("") +
        "</select>";
    html += "</label>";
  }
  return { html, hints };
}
export function readWebSettings(source) {
  const values = {};
  for (const [name, initial] of Object.entries(webDefaults)) {
    const value = source[name] ?? initial;
    const options = fields[name][1];
    if (!options) values[name] = domainList(value).join(", ");
    else if (typeof initial === "boolean") values[name] = String(value) === "true";
    else if (typeof initial === "number")
      values[name] =
        Number.isInteger(+value) && +value >= options[0] && +value <= options[1] ? +value : initial;
    else values[name] = options.includes(value) ? value : initial;
  }
  return values;
}
