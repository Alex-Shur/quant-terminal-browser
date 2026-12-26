import { STRATEGY_DEFAULTS } from "../../lib/backtest.js";
import { inspectStrategy, runJS } from "../strategy-runner.js";
import { check, str, integer } from "./registry.js";

export function jsStrategyTools(add, app) {
  const name = str(100), code = str(40000), inputs = {type:"object"};
  const read = ({name}) => {
    const s = name === undefined ? app.panels.readStrategy() : app.state.strategies?.[name];
    check(s?.kind === "js","Select a JavaScript draft or saved strategy");
    return s;
  };
  const prepare = (args, base = args.code ? STRATEGY_DEFAULTS : read(args)) => {
    const source = args.code ?? base.code;
    const {specs} = inspectStrategy(source);
    const values = {...base.inputs,...args.inputs};
    const labels = new Set(specs.map(s => s.label));
    for (const k of Object.keys(args.inputs || {})) check(labels.has(k),"Unknown input " + k);
    const selected = {};
    for (const {label,type,min,max} of specs) {
      if (!Object.hasOwn(values,label)) continue;
      const v = values[label];
      check(type === "bool" ? typeof v === "boolean" :
        Number.isFinite(v) && (type !== "int" || Number.isSafeInteger(v)) &&
        !(v < min || v > max),"Invalid input " + label);
      Object.defineProperty(selected,label,{value:v,enumerable:true});
    }
    return {...base,kind:"js",code:source,inputs:selected};
  };
  add("get_js_strategy","Read a JavaScript tester draft or saved script with approval.",{name},[],
    args => ({strategy:read(args)}),{developer:true,privateData:true,preview:args => read(args)});
  add("validate_js_strategy","Check JavaScript syntax and input declarations without execution.",{code,inputs},["code"],
    args => {
      try { return {valid:true,...inspectStrategy(prepare(args).code)}; }
      catch (e) { return {valid:false,error:e.message}; }
    },{developer:true});
  for (const edit of [false,true]) {
    const change = args => {
      const base = edit ? read(args) : STRATEGY_DEFAULTS;
      return prepare(args,args.code ? {...base,inputs:{}} : base);
    };
    add(edit ? "update_js_strategy" : "create_js_strategy",
      (edit ? "Replace code or change input values of a JavaScript draft or saved copy." : "Create a JavaScript strategy.") +
      " Open in tester after approval. No execution. Use save_strategy separately.",
      edit ? {name,code,inputs} : {code,inputs},edit ? [] : ["code"],
      args => { app.panels.openStrategyDraft(change(args)); return {opened:true,saved:false,executed:false}; },
      {developer:true,write:true,preview:args => ({...change(args),previousDraft:app.panels.readStrategy()})});
  }
  for (const optimize of [false,true]) {
    const preview = args => {
      check(!(args.name && args.code),"Choose name or code");
      const s = prepare(args);
      check(s.intrabar !== "magnifier","Run bar magnifier in the tester");
      return {...s,bars:args.bars ?? 3000};
    };
    add(optimize ? "optimize_js_strategy" : "run_js_strategy",
      (optimize ? "Check nearby numeric inputs, walk-forward and Monte Carlo" : "Backtest JavaScript and return statistics and last 20 trades") +
      " on the active chart with approval. Use draft, name or code. No network.",
      {name,code,inputs,bars:integer(50,50000)},[],
      async (args,p,signal) => {
        const {bars:count,...strat} = preview(args);
        check(!p.loading && p.shown?.length >= 50,"Need 50 chart bars");
        const bars = p.bars.slice(0,p.replay ? p.replay.index+1 : p.bars.length).slice(-count);
        const info = {symbol:p.cfg.symbol,tf:p.cfg.tf};
        const r = await runJS({...info,bars,strat,checks:optimize},signal);
        return {...info,bars:bars.length,from:bars[0].time,to:bars.at(-1).time,
          ...(optimize ? {checks:r} : {stats:r.stats,trades:r.trades.slice(-20),logs:r.logs.slice(-20)})};
      },{developer:true,write:true,preview});
  }
}
