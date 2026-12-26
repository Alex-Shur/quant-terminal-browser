import { jsStrategyTools } from "./js-strategies.js";
import { EXAMPLE_STRATEGIES, OPS, STRATEGY_DEFAULTS } from "../../lib/backtest.js";
import { BY_ID } from "../../lib/indicators.js";
import { check, integer, str, array } from "./registry.js";

const templates = Object.keys(EXAMPLE_STRATEGIES);
const preset = { ...str(), enum: templates };
const name = { ...str(100), description: "Exact saved strategy name" };
const conditions = ["entryLong", "entryShort", "exitLong", "exitShort"];
const fields = ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "hlcc4"];
const strategy = {
  type: "object",
  description:
    'Tester JSON, up to 6 built-in indicators and 8 rules per group. Example: {"indicators":{"m":{"id":"ema","params":{"length":20}}},"entryLong":[{"left":"close","op":"crossesAbove","right":"m"}],"exitLong":[{"left":"close","op":"crossesBelow","right":"m"}]}',
};
const record = (v) => v && typeof v === "object" && !Array.isArray(v);

// Both UI drafts and supplied JSON must pass the same checks before worker execution.
function validate(input, parameters) {
  check(record(input), "Expected a strategy object");
  // Older tester saves contained an unused direction field. Entry groups define the sides.
  const { direction, indicators = {}, ...body } = input;
  check(direction === undefined || direction === "long", "Use entryLong and entryShort for direction");
  for (const [k, v] of Object.entries(body)) {
    if (conditions.includes(k)) continue;
    check(Object.hasOwn(STRATEGY_DEFAULTS, k), "Unsupported strategy field " + k);
    if (k === "intrabar") check(["worst", "ohlc", "magnifier"].includes(v), "Invalid intrabar");
    else if (k === "exitMatch") check(["all", "any"].includes(v), "Invalid exitMatch");
    else {
      const max = k === "initialCapital" ? 1e10 : k === "maxBarsInTrade" ? 50000 : 100;
      check(Number.isFinite(v) && v >= 0 && v <= max, "Invalid " + k);
      if (k === "initialCapital" || k === "positionPct") check(v > 0, "Invalid " + k);
      if (k === "maxBarsInTrade") check(Number.isInteger(v), "Invalid " + k);
    }
  }
  check(record(indicators) && Object.keys(indicators).length <= 6, "Up to six indicators");
  const operands = new Set(fields);
  for (const [alias, item] of Object.entries(indicators)) {
    check(
      /^[A-Za-z]\w{0,63}$/.test(alias) && !(alias in Object.prototype) && !operands.has(alias),
      "Invalid indicator alias: " + alias,
    );
    check(
      record(item) && Object.keys(item).every((k) => ["id", "params", "output"].includes(k)),
      "Expected id, optional params and output for " + alias,
    );
    parameters(item.id, item.params);
    const keys = BY_ID[item.id].outputs.map((o) => o.key);
    if (item.id === "supertrend") keys.push("direction");
    check(
      keys.length && (item.output === undefined || keys.includes(item.output)),
      "Invalid output for " + alias,
    );
    operands.add(alias);
    keys.forEach((k) => operands.add(alias + "." + k));
  }
  for (const key of conditions) {
    if (!Object.hasOwn(body, key)) continue;
    const rules = body[key];
    check(Array.isArray(rules) && rules.length <= 8, "Expected up to eight rules in " + key);
    rules.forEach((rule, i) => {
      const where = key + "[" + i + "]";
      check(
        record(rule) && Object.keys(rule).length === 3 && OPS.includes(rule.op),
        "Expected left, op and right in " + where + ". Operators: " + OPS.join(", "),
      );
      for (const x of [rule.left, rule.right]) {
        check(
          Number.isFinite(x) || operands.has(x),
          "Invalid operand in " + where + ": " + JSON.stringify(x),
        );
      }
    });
  }
  check(body.entryLong?.length || body.entryShort?.length, "Missing entry rules");
  return { ...STRATEGY_DEFAULTS, indicators, ...body };
}

export function strategyTools(add, app, parameters, compute) {
  jsStrategyTools(add, app);
  const saved = () => app.state.strategies || {};
  const read = ({ name, preset, strategy }, fallback = "draft") => {
    check(
      [name, preset, strategy].filter((x) => x !== undefined).length <= 1,
      "Choose one of name, preset or strategy",
    );
    if (name !== undefined) {
      check(Object.hasOwn(saved(), name), "Unknown saved strategy");
      return saved()[name];
    }
    if (strategy) return strategy;
    if (preset) return EXAMPLE_STRATEGIES[preset];
    if (fallback === "example") return EXAMPLE_STRATEGIES[templates[0]];
    check(fallback === "draft", "Supply strategy or preset");
    return app.panels.readStrategy();
  };
  const checked = (args, fallback) => validate(read(args, fallback), parameters);
  add("list_strategies", "List saved strategies and built-in presets separately", {}, [], () => ({
    saved: Object.keys(saved()),
    presets: templates,
  }));
  add(
    "get_strategy",
    "Read current tester draft, saved name or preset. No execution.",
    { name, preset },
    [],
    (args) => {
      const strategy = read(args);
      check(strategy.kind !== "js","Use get_js_strategy in developer mode");
      return { strategy };
    },
  );
  add(
    "validate_strategy",
    "Check JSON, a saved name, preset or current draft. Static check only. Use get_indicator_info for IDs, inputs and outputs.",
    { name, preset, strategy },
    [],
    (args) => {
      try {
        return { valid: true, strategy: editable(checked(args)), problems: [] };
      } catch (e) {
        return { valid: false, problems: [e.message] };
      }
    },
  );

  // The visual editor stores only indicators referenced by operands.
  const editable = (strategy) => {
    const used = new Set();
    for (const group of conditions)
      for (const { left, right } of strategy[group] || [])
        for (const x of [left, right])
          if (typeof x === "string") used.add(x.split(".")[0]);
    for (const alias of Object.keys(strategy.indicators))
      check(used.has(alias), "Unused indicator: " + alias);
    return strategy;
  };
  const draft = (args) => editable(checked(args, "required"));
  const update = ({ name, preset, changes }) => {
    check(Object.keys(changes).length, "Supply changes");
    return editable(validate({ ...read({ name, preset }), ...changes }, parameters));
  };
  for (const edit of [false, true]) {
    const prepare = edit ? update : draft;
    add(
      edit ? "update_strategy" : "create_strategy",
      (edit
        ? "Edit the current draft or a copy of a saved name or preset. Changes replace entire top-level fields, including indicators and rule arrays."
        : "Create a strategy from JSON or a preset.") +
        " Replaces the tester draft after confirmation. No save or execution.",
      edit ? { name, preset, changes: { type: "object" } } : { strategy, preset },
      edit ? ["changes"] : [],
      (args) => ({
        strategy: app.panels.openStrategyDraft(prepare(args)),
        saved: false,
        executed: false,
      }),
      {
        write: true,
        preview: (args) => ({
          ...(edit && { source: args.name ?? args.preset ?? "draft" }),
          strategy: prepare(args),
          previousDraft: app.panels.readStrategy(),
        }),
      },
    );
  }
  const save = ({ name, overwrite = false }) => {
    check(
      name.trim() === name && !(name in Object.prototype) && !/[\x00-\x1f\x7f]/.test(name),
      "Invalid strategy name",
    );
    const exists = Object.hasOwn(saved(), name);
    check(!exists || overwrite, "Name exists. Ask before setting overwrite=true.");
    return {
      name,
      overwrite: exists,
      strategy: read({}).kind === "js" ? read({}) : checked({}),
      ...(exists && { previous: saved()[name] }),
    };
  };
  add(
    "save_strategy",
    "Save the current tester draft by name after confirmation. Only set overwrite=true on explicit user request.",
    { name, overwrite: { type: "boolean" } },
    ["name"],
    (args) => {
      const { name, strategy, overwrite } = save(args);
      app.panels.saveStrategy(name, strategy);
      return { name, saved: true, overwritten: overwrite };
    },
    { write: true, preview: save },
  );

  function research(tool, description, options = { name, preset, strategy }) {
    add(
      tool,
      description + " on up to 3000 active chart bars.",
      { ...options, bars: integer(50, 3000) },
      [],
      (args, p, signal) => {
        const { runs, presets, limit, offset } = args;
        const strategy = checked(args, tool === "get_strategy_report" ? "draft" : "example");
        check(
          strategy.intrabar !== "magnifier",
          "Run bar magnifier in the tester or use intrabar=ohlc explicitly",
        );
        return compute({ name: tool, strategy, runs, presets, limit, offset }, p, args.bars, signal);
      },
    );
  }
  research(
    "get_strategy_report",
    "Recompute current tester draft (default), saved name, preset or JSON. Return stats and chronological trades (offset 0, limit 20, follow nextOffset)",
    { name, preset, strategy, offset: integer(0, 3000), limit: integer(1, 100) },
  );
  research("run_backtest", "Test JSON strategy, saved name or preset (default EMA cross)");
  research("compare_strategies", "Compare built-in strategies", {
    presets: array(preset, templates.length),
  });
  research("optimize_parameters", "Rank nearby parameter combinations by in-sample Sharpe");
  research("run_walk_forward", "Five anchored out-of-sample folds, needs tunable inputs and >101 bars");
  research("run_monte_carlo", "Resample closed trades with replacement (default 1000 runs)", {
    name,
    preset,
    strategy,
    runs: integer(100, 3000),
  });
}
