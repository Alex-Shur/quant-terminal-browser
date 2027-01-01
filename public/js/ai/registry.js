export const modes = ["chat", "analyst", "agent", "developer", "bonds"];
// Bonds is a separate capability set, outside the chart privilege hierarchy.
function allowed(required, mode) {
  if (mode === "bonds") return required === "bonds" || required === "chat";
  return required !== "bonds" && modes.indexOf(required) <= modes.indexOf(mode);
}
export function needsMode(mode, required) {
  return !allowed(required, mode);
}
// randomUUID() is unavailable on some local HTTP origins.
export function randomId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
    x.toString(16).padStart(8, "0"),
  ).join("");
}
export const str = (maxLength = 100) => ({ type: "string", minLength: 1, maxLength });
export const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
export const number = { type: "number", minimum: -1e15, maximum: 1e15 };
export const object = (properties, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
export const array = (items, maxItems) => ({ type: "array", items, minItems: 1, maxItems });
export function check(ok, message) {
  if (!ok) throw new Error(message);
}
// Validate the same schema subset at the execution boundary, even for native calls.
function validate(s, v, path = "arguments") {
  const err = "Invalid " + path;
  if (s.type === "object") {
    check(v && typeof v === "object" && !Array.isArray(v), err);
    for (const key of s.required || []) check(Object.hasOwn(v, key), "Missing " + key);
    for (const [k, x] of Object.entries(v)) {
      check(!["__proto__", "prototype", "constructor"].includes(k), err);
      if (s.additionalProperties === false) {
        check(Object.hasOwn(s.properties, k), "Unknown argument " + k);
        validate(s.properties[k], x, path + "." + k);
      }
    }
  } else if (s.type === "array") {
    check(Array.isArray(v) && v.length >= s.minItems && v.length <= s.maxItems, err);
    v.forEach((x) => validate(s.items, x, path));
  } else if (s.type === "integer" || s.type === "number") {
    check(
      Number.isFinite(v) &&
        (s.type !== "integer" || Number.isSafeInteger(v)) &&
        v >= s.minimum &&
        v <= s.maximum,
      err,
    );
  } else {
    check(typeof v === s.type, err);
    if (s.type === "string")
      check((v.trim() || (v === "" && s.minLength === 0)) && v.length <= s.maxLength && (!s.pattern || new RegExp(s.pattern).test(v)), err);
  }
  if (s.enum) check(s.enum.includes(v), err);
}

export const isDrawingTool = name =>
  ["draw_horizontal_line", "draw_trendline", "draw_line", "draw_zone"].includes(name);

// Only repair optional web result sizes. Other arguments still require exact schema types.
function normalizeWebLimit(name, args, schema) {
  if ((name !== "web_search" && name !== "web_fetch") || !args || typeof args !== "object") return;
  const key = name === "web_fetch" ? "maxChars" : "limit";
  if (!Object.hasOwn(args, key)) return;
  const value = args[key];
  if (value === null) {
    delete args[key]; // Let the user's saved default apply.
    return;
  }
  const n = typeof value === "string" && /^[+-]?\d+$/.test(value.trim()) ? Number(value) : value;
  const rule = schema.properties[key];
  if (rule?.type === "integer" && Number.isSafeInteger(n))
    args[key] = Math.min(rule.maximum, Math.max(rule.minimum, n));
}

export function registry(app, approve, report = () => {}, onGrant = () => {}) {
  const tools = new Map();
  const bondVariants = new Map();
  const disabled = new Set();
  // Session grants are never stored in the model's settings or conversation.
  const sessions = new Map([
    ["run_javascript", new Set()],
    ["run_python", new Set()],
    ["set_timeframe", new Set()],
    ["drawings", new Set()],
  ]);
  const sessionFor = name => sessions.get(isDrawingTool(name) ? "drawings" : name);
  function add(name, description, properties, required, run, options = {}) {
    const { write = false, privateData = false, developer = false } = options;
    const mode = options.bonds ? "bonds" : developer ? "developer" : write ? "agent" : options.help ? "chat" : "analyst";
    tools.set(name, {
      name,
      permission: options.aliasOf ?? name,
      description,
      inputSchema: object(properties, required),
      run,
      mode,
      approval: write || privateData,
      approveWhen: options.approveWhen,
      preview: options.preview,
      annotations: { readOnlyHint: !write, consequentialHint: write, untrustedContentHint: true },
    });
    if (options.bondVariant) {
      const { description, fields } = options.bondVariant;
      const subset = Object.fromEntries(fields.map(key => [key, properties[key]]));
      bondVariants.set(name, { ...tools.get(name), mode: "bonds", description, inputSchema: object(subset, required) });
    }
  }
  const forMode = (tool, mode) => mode === "bonds" ? bondVariants.get(tool?.name) ?? tool : tool;
  const isEnabled = (name) => tools.has(name) && !disabled.has(tools.get(name).permission);
  function setEnabled(name, enabled) {
    const tool = tools.get(name);
    if (!tool) return;
    if (enabled) disabled.delete(tool.permission);
    else {
      disabled.add(tool.permission);
      sessionFor(tool.permission)?.clear();
    }
  }
  const list = (mode, { includeDisabled = false } = {}) =>
    [...tools.values()].map(tool => forMode(tool, mode)).filter(
      (t) => allowed(t.mode, mode) && (includeDisabled || isEnabled(t.name)),
    );
  async function execute(name, input, { mode, signal, origin = "AI" } = {}) {
    signal?.throwIfAborted();
    const tool = forMode(tools.get(name), mode);
    check(tool && allowed(tool.mode, mode), "Tool unavailable in this mode: " + name);
    check(isEnabled(name), "Tool disabled: " + name);
    const json = JSON.stringify(input);
    check(json && json.length <= 48000, "Invalid or oversized arguments");
    const args = JSON.parse(json);
    if (origin === "AI") normalizeWebLimit(name, args, tool.inputSchema);
    validate(tool.inputSchema, args);
    const standalone = tool.mode === "chat" || tool.mode === "bonds";
    const pane = standalone ? null : app.active;
    check(pane || standalone, "No active chart");
    const { cfg, loadToken } = pane ?? {};
    const chart = cfg ? cfg.symbol + " · " + cfg.tf : "";
    const event = { origin, name, chart, args };
    const done = report(event);
    try {
      const requestApproval = async (details = args) => {
        const accepted = await approve({ ...event, args: details, description: tool.description }, signal);
        signal?.throwIfAborted();
        check(isEnabled(name), "Tool disabled: " + name);
        check(
          standalone || app.active === pane &&
            pane.cfg === cfg &&
            pane.loadToken === loadToken &&
            chart === cfg.symbol + " · " + cfg.tf,
          "Active chart changed. Ask the user again.",
        );
        return accepted;
      };
      const grants = sessionFor(name);
      if ((tool.approval || tool.approveWhen?.(args)) && !grants?.has(origin)) {
        // Approval can outlive a change to the tester draft or a saved strategy.
        const preview = tool.preview ? await tool.preview(args) : undefined;
        const snapshot = JSON.stringify(preview);
        const accepted = await requestApproval(preview);
        const remember = grants && accepted === "session";
        check(accepted === true || remember, "Permission denied. Do not retry.");
        if (tool.preview)
          check(snapshot === JSON.stringify(await tool.preview(args)), tool.mode === "bonds" ? "Bond data changed. Ask the user again." : "Strategy changed. Ask the user again.");
        if (remember) {
          grants.add(origin);
          onGrant();
        }
      }
      const result = await tool.run(args, pane, signal, requestApproval);
      signal?.throwIfAborted();
      done?.(result);
      return result;
    } catch (e) {
      done?.(e.web ?? { error: e.message }, true);
      throw e;
    }
  }
  return {
    add,
    list,
    isEnabled,
    setEnabled,
    disabledNames: () => [...disabled],
    execute,
    hasSession: (name, origin) => sessionFor(name)?.has(origin) ?? false,
    revokeSession: (name, origin) => sessionFor(name)?.delete(origin),
  };
}

export function modelContext() {
  return globalThis.document?.modelContext ?? globalThis.navigator?.modelContext;
}

// One registration lifetime per opt-in. Stale handles fail closed after revocation.
export async function registerWebMCP(tools, mode, controller, context = modelContext()) {
  check(context?.registerTool, "WebMCP unavailable");
  const { signal } = controller;
  const names = [];
  signal.addEventListener(
    "abort",
    () => {
      for (const name of names) {
        try {
          context.unregisterTool?.(name);
        } catch {
          /* removed via signal */
        }
      }
    },
    { once: true },
  );
  try {
    await Promise.all(
      tools.list(mode).map(async ({ name, description, inputSchema, annotations }) => {
        signal.throwIfAborted();
        await context.registerTool(
          {
            name,
            description,
            inputSchema,
            annotations,
            async execute(args) {
              try {
                const data = await tools.execute(name, args, { mode, signal, origin: "WebMCP" });
                return JSON.stringify(data);
              } catch (e) {
                if (e.web) return JSON.stringify(e.web);
                throw e;
              }
            },
          },
          { signal },
        );
        if (signal.aborted) context.unregisterTool?.(name);
        else names.push(name);
      }),
    );
    return names.length;
  } catch (e) {
    controller.abort();
    throw e;
  }
}
