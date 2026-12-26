import { parse } from "../vendor/acorn.js";

export function inspectStrategy(code) {
  if (typeof code !== "string" || !code.trim() || code.length > 60000) throw Error("Expected 1–60000 characters of JavaScript");
  const tree = parse(code, {ecmaVersion:"latest", locations:true, allowReturnOutsideFunction:true, sourceType:"module"});
  const specs = [], custom = new Set(), stack = [tree];
  const literal = n => n?.type === "Literal" ? n.value :
    n?.type === "UnaryExpression" && n.operator === "-" && typeof n.argument.value === "number" ? -n.argument.value : undefined;
  while (stack.length) {
    const n = stack.pop();
    const fail = msg => { throw Error("Line " + (n.loc.start.line) + " · " + msg); };
    if (n.async || ["ImportExpression","AwaitExpression","ImportDeclaration","ExportDefaultDeclaration","ExportNamedDeclaration","ExportAllDeclaration"].includes(n.type)) fail("Use synchronous code");
    if (n.type === "CallExpression") {
      const c = n.callee, args = n.arguments.map(literal);
      if (c.name === "indicator" && typeof args[0] === "string" && args[0].startsWith("custom:")) custom.add(args[0]);
      if (c.object?.name === "input") {
        const type = c.property.name;
        const [label, base, min, max, step = type === "int" ? 1 : 0.01] = args;
        if (typeof label !== "string" || !label.trim() || label.length > 80 || specs.some(x => x.label === label))
          fail("Use a unique literal input name");
        if (!["int","float","bool"].includes(type) || n.arguments.length > (type === "bool" ? 2 : 5) ||
            (type === "bool" ? typeof base !== "boolean" :
              !args.slice(1).every(type === "int" ? Number.isSafeInteger : Number.isFinite) ||
              !Number.isFinite(base) || base < min || base > max || !(step > 0)))
          fail('Use input.int("Period", 9, 1, 100), input.float("Stop", 2) or input.bool("Enabled", true)');
        specs.push({label, type, base, min, max, step, line:n.start});
        if (specs.length > 40) fail("Maximum 40 inputs");
      }
    }
    for (const v of Object.values(n)) {
      if (Array.isArray(v)) { for (const item of v) if (item?.type) stack.push(item); }
      else if (v?.type) stack.push(v);
    }
  }
  return { specs:specs.sort((a,b) => a.line-b.line), custom:[...custom] };
}

let sources;
async function libraries() {
  const names = ["series","plots","ehlers","indicators","backtest","strategy-checks","js-strategy"];
  // Opaque origins cannot reliably import other blob URLs. Bundle the fixed local
  // modules into one classic worker, keeping each module in its own closure.
  const chunks = await Promise.all(names.map(async name => {
    const response = await fetch(new URL("../lib/" + name + ".js", import.meta.url));
    if (!response.ok) throw Error("Cannot load " + name);
    const src = await response.text();
    const exported = [];
    const body = src.replace(/^import (.+) from "\.\/([\w-]+)\.js";/gm,
      (_,names,dep) => "const " + names.replace("* as ","").replaceAll(" as ",": ") + " = modules['"+dep+"'];")
      .replace(/^export (const|function) (\w+)/gm,(_,kind,key) => {
        exported.push(key);
        return kind + " " + key;
      });
    return `modules["${name}"] = (()=>{\n${body}\nreturn {${exported.join(",")}};})();`;
  }));
  return '"use strict";(()=>{const modules={};\n' + chunks.join("\n") + '\n})();';
}

export async function runJS({bars, strat, tf, symbol, subBars, checks = false}, signal) {
  const {specs, custom} = inspectStrategy(strat.code);
  const scripts = [];
  if (custom.length) {
    const { api } = await import("./api.js");
    for (const id of custom) {
      const code = await api.custom.source(id.slice(7) + ".js");
      const ast = parse(code,{ecmaVersion:"latest",sourceType:"module"});
      const def = ast.body.find(n => n.type === "ExportDefaultDeclaration");
      if (!def) throw Error("Missing export default · " + id);
      scripts.push([id,code.slice(0,def.start) + "const __qtDefault = " + code.slice(def.declaration.start,def.declaration.end) + ";\n" + code.slice(def.end) + "\nreturn __qtDefault;"]);
    }
  }
  const modules = await (sources ??= libraries().catch(e => { sources = null; throw e; }));
  signal?.throwIfAborted();
  const job = {bars, strat, tf, symbol, subBars, checks, specs, scripts};
  return new Promise((resolve,reject) => {
    const frame = document.createElement("iframe");
    const {port1, port2} = new MessageChannel();
    const timeout = checks ? 60000 : 12000;
    const timer = setTimeout(() => finish({error:"Strategy sandbox timed out"}), timeout + 3000);
    const cancel = () => finish({error:"Cancelled"});
    function finish({error, result}) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      frame.remove();
      port1.close();
      if (error) reject(Error(error));
      else resolve(result);
    }
    signal?.addEventListener("abort", cancel, {once:true});
    frame.hidden = true;
    frame.sandbox = "allow-scripts";
    frame.src = new URL("./strategy-frame.html", import.meta.url);
    frame.onload = () => frame.contentWindow.postMessage("qt-strategy","*",[port2]);
    port1.onmessage = ({data}) => {
      if (data === "ready") {
        try { port1.postMessage({modules, job, timeout}); }
        catch (e) { finish({error:e.message}); }
      } else finish(data);
    };
    document.body.append(frame);
  });
}
