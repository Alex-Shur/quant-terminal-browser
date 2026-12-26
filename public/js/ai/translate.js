import { tr } from "./web-client.js";

// Bind the fixed UI before any user content, tool results or chat history is added.
// Only translated text and attributes change. Controls and event handlers stay mounted.
export function bindLabels(root, build) {
  const labels = [];
  build((en, ru) => "{{qt" + (labels.push([en, ru]) - 1) + "}}");
  const bindings = [];
  function bind(node) {
    const source = node.nodeValue;
    if (source.includes("{{qt"))
      bindings.push(() => {
        node.nodeValue = source.replace(/\{\{qt(\d+)\}\}/g, (_, i) => tr(...labels[i]));
      });
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) bind(node);
    else for (const attr of node.attributes) bind(attr);
  }
  const translate = () => bindings.forEach(update => update());
  translate();
  return translate;
}

// These are display descriptions only. Tool names, schemas and model instructions
// are shared with WebMCP and must not change when the user switches languages.
const toolDescriptions = {
  get_help_contents: "Оглавление HowTo и подразделы выбранного раздела на русском или английском языке.",
  search_help: "Поиск по руководству HowTo, настройкам, функциям API и примерам кода.",
  read_help_section: "Чтение раздела HowTo с разметкой Markdown, примерами кода и постраничной навигацией.",
  run_javascript: "Выполняет JavaScript в изолированной песочнице с вашего разрешения.",
  run_python: "Запускает Python с NumPy, Pandas и Matplotlib в изолированной песочнице без сети. Требует разрешения.",
  get_active_chart: "Возвращает параметры активного графика, последнюю свечу, источник, режим повтора и видимый диапазон времени в UTC.",
  get_chart_context: "Возвращает данные графика и видимых индикаторов, включая настройки, таймфреймы, сдвиги и последние значения.",
  get_visible_candles: "Получает последние видимые свечи с объёмами. Время указано в секундах UTC.",
  get_candles: "Получает последние свечи выбранного инструмента и таймфрейма. По умолчанию использует активный график.",
  get_multi_timeframe: "Получает свечи за несколько интервалов и отдельно пересчитывает видимые индикаторы для каждого интервала.",
  get_watchlist: "Показывает активный список наблюдения и его инструменты.",
  get_alerts: "Показывает состояние сигналов без текста сообщений и адресов вебхуков.",
  search_symbols: "Ищет тикеры с указанием биржи.",
  get_quotes: "Получает последние котировки для списка из 12 инструментов или меньше.",
  scan_market: "Отбирает котировки по изменению в процентах и сортирует их по убыванию.",
  web_search: "Ищет в DuckDuckGo с вашего разрешения. Возвращает заголовки, ссылки и фрагменты страниц. Запрос отправляется во внешний сервис.",
  web_fetch: "С вашего разрешения читает текст общедоступной страницы HTTPS по ссылке из запроса или результатов поиска.",
  extract_tables: "Извлекает таблицы с общедоступной страницы HTTPS с вашего разрешения.",
  get_news: "Показывает до десяти последних новостных заголовков. Для MOEX это новости всего рынка.",
  get_financials: "Получает финансовую отчётность, если она доступна.",
  list_indicators: "Ищет встроенные и пользовательские индикаторы по группе, идентификатору или названию.",
  get_indicator_info: "Показывает группу, параметры, значения по умолчанию и выходные серии индикатора.",
  get_active_indicators: "Показывает индикаторы активного графика, их настройки и идентификаторы для изменения.",
  get_indicator_values: "Возвращает последние значения индикаторов с учётом их таймфрейма и сдвига на графике.",
  calculate_indicator: "Вычисляет индикатор для выбранного инструмента и интервала, сохраняя открытый график.",
  add_indicator: "Добавляет встроенный индикатор на график. Можно выбрать старший таймфрейм и цвет основной линии.",
  update_indicator: "Меняет параметры, цвет, таймфрейм, сдвиг или видимость индикатора по его идентификатору.",
  remove_indicator: "Удаляет выбранный экземпляр индикатора с графика.",
  open_symbol: "Меняет инструмент на активном графике и связанных панелях.",
  open_tab: "Открывает инструмент в новой вкладке.",
  set_timeframe: "Меняет таймфрейм активного графика.",
  set_visible_range: "Задаёт видимый диапазон графика по времени в секундах UTC.",
  draw_trendline: "Рисует линию тренда.",
  draw_zone: "Выделяет прямоугольную область на графике.",
  draw_horizontal_line: "Рисует горизонтальный ценовой уровень.",
  capture_chart: "Создаёт снимок графика в формате JPEG для модели с поддержкой изображений. Можно указать другой инструмент или таймфрейм.",
  get_dominant_cycle: "Оценивает период доминирующего цикла в свечах с помощью преобразования Гильберта.",
  get_cycle_phase: "Показывает текущую фазу цикла в градусах и период в свечах.",
  get_hurst_coefficient: "Возвращает сглаженный коэффициент Хёрста с параметрами 30 и 20.",
  get_cycle_spectrum: "Вычисляет относительную мощность циклов от 10 до 48 свечей по автокорреляционной периодограмме.",
  analyze_market_regime: "Оценивает текущее состояние рынка по коэффициенту Хёрста. Результат не является прогнозом.",
  list_strategies: "Показывает отдельно сохранённые стратегии и встроенные примеры.",
  get_js_strategy: "Читает код JavaScript-стратегии после подтверждения.",
  create_js_strategy: "Открывает новый JavaScript-код в тестере без запуска.",
  update_js_strategy: "Изменяет код и параметры черновика JavaScript.",
  validate_js_strategy: "Проверяет синтаксис и параметры JavaScript без запуска.",
  run_js_strategy: "Запускает JavaScript-стратегию в песочнице на текущем графике.",
  optimize_js_strategy: "Проверяет параметры JavaScript-стратегии, Walk-forward и Монте-Карло.",
  get_strategy: "Читает черновик тестера, сохранённую стратегию или встроенный пример без запуска.",
  validate_strategy: "Проверяет структуру стратегии по JSON, имени, примеру или текущему черновику без запуска.",
  create_strategy: "Создаёт стратегию из JSON или примера. После подтверждения заменяет текущий черновик тестера.",
  update_strategy: "Редактирует черновик или копию стратегии. После подтверждения заменяет черновик тестера.",
  save_strategy: "Сохраняет текущий черновик тестера под заданным именем после подтверждения.",
  get_strategy_report: "Пересчитывает результаты для черновика, сохранённой стратегии, примера или JSON и возвращает отчёт.",
  run_backtest: "Тестирует стратегию на истории активного графика до 3000 свечей.",
  compare_strategies: "Сравнивает встроенные стратегии на истории активного графика до 3000 свечей.",
  optimize_parameters: "Сравнивает близкие наборы параметров по коэффициенту Шарпа на обучающей выборке.",
  run_walk_forward: "Проверяет стратегию на пяти последовательных контрольных участках. Нужны настраиваемые параметры и более 101 свечи.",
  run_monte_carlo: "Оценивает разброс результатов по повторным выборкам закрытых сделок. По умолчанию выполняет 1000 прогонов.",
  get_indicator_source: "С вашего разрешения показывает список файлов индикаторов или читает исходный код одного файла JavaScript.",
  validate_indicator: "Проверяет синтаксис и метаданные индикатора без импорта и выполнения кода.",
  create_indicator: "Открывает новый черновик JavaScript в редакторе индикаторов без сохранения и запуска.",
  update_indicator_source: "Открывает изменённый код индикатора в редакторе без сохранения и запуска.",
};

export function toolDescription(name, original) {
  if (name === "set_indicator_settings") name = "update_indicator";
  if (name === "draw_line") name = "draw_trendline";
  return tr(original, toolDescriptions[name] ?? original);
}
