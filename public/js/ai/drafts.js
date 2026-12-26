import { indicatorProblems, ta } from "../../lib/indicators.js";
import { str, check } from "./registry.js";

// Only inspect literal metadata. Never import, evaluate or run submitted code.
function literal(node) {
  if (node.type === "Literal" && ["number", "boolean", "string"].includes(typeof node.value))
    return node.value;
  if (node.type === "UnaryExpression" && node.operator === "-" && node.argument.type === "Literal")
    return -node.argument.value;
  if (node.type === "ArrayExpression") return node.elements.map(literal);
  if (node.type === "ObjectExpression")
    return Object.fromEntries(
      node.properties.map((p) => {
        check(p.type === "Property" && !p.computed && p.kind === "init", "Use plain properties");
        const key = p.key.name ?? p.key.value;
        if (key === "calc" && ["FunctionExpression", "ArrowFunctionExpression"].includes(p.value.type))
          return [key, () => {}];
        return [key, literal(p.value)];
      }),
    );
  throw new Error("Use literal inputs/outputs and a calc method");
}
export async function inspectDraft(code) {
  try {
    const { parse } = await import("../../vendor/acorn.js");
    const ast = parse(code, { sourceType: "module", ecmaVersion: 2024 });
    check(
      ast.body.length === 1 && ast.body[0].type === "ExportDefaultDeclaration",
      "Expected only export default { name, inputs, outputs, calc(bars, p, ta) { ... } }",
    );
    const def = literal(ast.body[0].declaration);
    const problems = indicatorProblems(def, { run: false });
    return { valid: !problems.length, problems, executed: false };
  } catch (e) {
    return { valid: false, problems: [e.message], executed: false };
  }
}
export function draftTools(add, app, api) {
  const developer = { developer: true };
  const code = str(32000);
  const filename = { ...str(70), pattern: "^[^/\\\\]+\\.js$" };
  const files = async () =>
    (api.custom ? await api.custom.list() : await api.get("/api/custom")).map((x) => x.file);
  add(
    "get_indicator_source",
    "List custom files or read one .js file, with permission",
    { file: filename },
    [],
    async ({ file }, p, signal) => {
      const names = await files();
      if (!file) return { files: names };
      check(names.includes(file), "Unknown file");
      if (api.custom) return { file, code: await api.custom.source(file) };
      const response = await fetch("/custom/" + encodeURIComponent(file), { signal, cache: "no-store" });
      check(response.ok, "Cannot read file");
      return { file, code: await response.text() };
    },
    { ...developer, privateData: true },
  );
  add(
    "validate_indicator",
    "Static syntax and metadata check only. No imports, no execution. Omit code for API help",
    { code },
    [],
    ({ code }) =>
      code
        ? inspectDraft(code)
        : {
            helpers: Object.keys(ta),
            example:
              "export default { name:'EMA', overlay:true, inputs:[{key:'length',type:'int',default:20}], outputs:[{key:'value',kind:'line',label:'EMA',color:'#2962ff'}], calc(bars,p,ta){return {value:ta.ema(ta.source(bars,'close'),p.length)}} }",
          },
    developer,
  );
  for (const edit of [false, true]) {
    const props = edit
      ? { file: filename, code }
      : { name: { ...str(60), pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" }, code };
    add(
      edit ? "update_indicator_source" : "create_indicator",
      "Open a " +
        (edit ? "replacement" : "new") +
        " JavaScript draft in the indicator editor. No save or execution.",
      props,
      Object.keys(props),
      async (args, p, signal) => {
        const result = await inspectDraft(args.code);
        if (!result.valid) return result;
        const name = args.name ?? args.file.slice(0, -3);
        const names = await files();
        check(
          names.includes(name + ".js") === edit,
          edit ? "Unknown file" : "File exists. Use update_indicator_source.",
        );
        signal?.throwIfAborted();
        app.panels.openIndicatorDraft(name, args.code);
        return { draft: name, saved: false, executed: false };
      },
      { ...developer, write: true },
    );
  }
}
