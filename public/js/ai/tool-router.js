// Route only within the model's already filtered catalog. Never route on tool output.
const base = new Set("run_javascript get_help_contents search_help read_help_section get_chart_context get_indicator_values get_active_chart get_candles capture_chart search_bonds search_bonds_by_coupon get_bonds_cashflow get_bond_portfolio get_portfolio_cashflow build_bond_income_portfolio".split(" "));
const routes = [
  ["candles", /свеч|таймфрейм|мультитайм|(?:^|\s)тф(?=\s|$)|\d+\s*(?:[mhdw]\b|мин|час|дн)|candle|timeframe|multi.?tf|ohlcv|видим|visible/i,
    "get_visible_candles get_multi_timeframe"],
  ["market", /рын|скан|котиров|тикер|акци|инструмент|спис[ко]|оповещ|сигнал|market|scan|quote|symbol|stock|alert|watchlist/i,
    "get_watchlist get_alerts search_symbols get_quotes scan_market"],
  ["web", /https?:|интернет|найди|поищи|поиск|загрузи страницу|сайт|ссылк|таблиц|новост|отч[её]т|фундамент|web|search|fetch|news|financial|url|table/i,
    "web_search web_fetch extract_tables get_news get_financials"],
  ["indicators", /индикатор|осциллятор|скользящ|indicator|oscillator|\b(?:rsi|ema|sma|macd|atr|vwap|adx|stoch|bollinger)\b/i,
    "list_indicators get_indicator_info get_active_indicators calculate_indicator add_indicator update_indicator set_indicator_settings remove_indicator"],
  ["indicator_code", /код|скрипт|создай.*индикатор|напиши.*индикатор|code|script|custom indicator|create.*indicator/i,
    "get_indicator_source validate_indicator create_indicator update_indicator_source"],
  ["chart_controls", /откр|переключ|измени|покажи|таймфрейм|вкладк|open|switch|timeframe|zoom|range/i,
    "open_symbol open_tab set_timeframe set_visible_range search_symbols"],
  ["drawings", /рису|черт|нанес|отмет|лини|уровн|поддержк|сопротивлен|зон|draw|line|level|support|resistance|zone/i,
    "draw_trendline draw_line draw_zone draw_horizontal_line"],
  ["cycles", /цикл|фаз|х[её]рст|спектр|режим|эллерс|cycle|phase|hurst|spectrum|regime|ehlers/i,
    "get_dominant_cycle get_cycle_phase get_hurst_coefficient get_cycle_spectrum analyze_market_regime"],
  ["strategies", /стратег|тестер|б[эе]ктест|strategy|strategies|backtest|json/i,
    "list_strategies get_strategy validate_strategy create_strategy update_strategy save_strategy get_strategy_report run_backtest"],
  ["optimization", /оптимиз|сравни|устойчив|монте|optim|compare|walk.forward|monte/i,
    "compare_strategies optimize_parameters run_walk_forward run_monte_carlo"],
  ["js_strategies", /javascript|\bjs\b|стратег.*код|код.*стратег|strategy code/i,
    "get_js_strategy validate_js_strategy create_js_strategy update_js_strategy run_js_strategy optimize_js_strategy"],
  ["python", /python|питон|пайтон|numpy|pandas|matplotlib|scipy/i, "run_python"],
  ["bond_details", /облигац|офз|выпуск|купон|доходност|выплат|амортиз|погаш|bond|coupon|yield|cashflow|isin|secid/i,
    "get_bond_info get_bond_cashflow calculate_bond_yield"],
  ["issuers", /эмитент|инн|рейтинг|риск|issuer|rating|risk/i, "get_bond_issuers get_bond_issuer update_bond_issuer"],
  ["favorites", /избран|favou?rite/i, "get_bond_favorites add_bond_favorite remove_bond_favorite"],
  ["portfolio", /портфел|сч[её]т|дол[яию]|фонд|portfolio|account|allocation|fund|performance/i,
    "search_funds get_bond_accounts get_portfolio_performance get_bond_allocation"],
  ["proposals", /предлож|вариант|подбер|состав|сформир|проект|proposal|suggest|build|construct/i,
    "list_bond_proposals get_bond_proposal save_bond_proposal"],
];

const dispatcher = {
  name: "call_tool",
  description: "Run one loaded tool by exact name. Supply arguments matching its schema in the conversation.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["name", "arguments"],
    properties: { name: { type: "string" }, arguments: { type: "object", additionalProperties: true } },
  },
};

export function routeTools(catalog, mode, text = "", previous) {
  const groups = new Map(), selected = new Set(base);
  if (mode !== "all") {
    const names = new Set(catalog.map(t => t.name));
    const query = typeof text === "string" ? text : "";
    for (const [group, pattern, list] of routes) {
      const members = list.split(" ").filter(name => names.has(name));
      if (!members.length) continue;
      groups.set(group, members);
      if (pattern.test(query) || members.some(name => query.includes(name)))
        members.forEach(name => selected.add(name));
    }
  }
  // Keep ungrouped tools and small catalogs usable without an extra round trip.
  const grouped = new Set([...groups.values()].flat());
  // Only names survive between WebGPU turns. Always take schemas from the
  // current role and settings. Bound the extra context when switching topics.
  const prior = (previous ?? []).filter(name => grouped.has(name) && !base.has(name));
  const extra = prior.filter(name => !selected.has(name)).slice(-12);
  for (const name of extra) selected.add(name);
  const visible = () => catalog.filter(t => !grouped.has(t.name) || selected.has(t.name));
  const cached = mode === "hybridCache" && grouped.size > 0;
  if (!cached && visible().length + 1 >= catalog.length) return { list: () => catalog };
  const helper = {
    name: "load_tools",
    description: "Load missing tools by group for this turn. Call first, then use the returned tools in the next step.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["groups"],
      properties: { groups: { type: "array", minItems: 1, maxItems: groups.size,
        items: { type: "string", enum: [...groups.keys()] } } },
    },
  };
  // Keep the resolver and already exposed schemas in place on load_tools.
  const current = new Map(catalog.map(t => [t.name, t]));
  const ordered = new Map(catalog.filter(t => !grouped.has(t.name) || base.has(t.name)).map(t => [t.name, t]));
  const native = cached ? [...ordered.values(), helper, dispatcher] : undefined;
  const deferred = name => grouped.has(name) && !base.has(name);
  ordered.set(helper.name, helper);
  for (const name of prior) if (selected.has(name)) ordered.set(name, current.get(name));
  return {
    native,
    deferred,
    list() {
      if (!previous) return [...visible(), helper];
      for (const tool of visible()) ordered.set(tool.name, tool);
      return [...ordered.values()];
    },
    load(args) {
      const keys = args?.groups;
      if (!Array.isArray(keys) || Object.keys(args).length !== 1 || !keys.length ||
          keys.length > groups.size || !keys.every(key => groups.has(key)))
        throw Error("Choose groups from load_tools: " + [...groups.keys()].join(", "));
      const tools = [...new Set(keys.flatMap(key => groups.get(key)))];
      tools.forEach(name => selected.add(name));
      return { tools };
    },
  };
}
