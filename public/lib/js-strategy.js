// Loaded only by the disposable sandbox worker and the Node test suite.
import { backtest } from "./backtest.js";
import { ta as library, compute, registerIndicator } from "./indicators.js";
import { parseTf, resample, barEnd } from "./series.js";
import { quantChecks } from "./strategy-checks.js";

const fields = ["open","high","low","close","volume","time"];
const barMethods = new Set(["atr","tr","supertrend","psar","dmi","source"]);
const colorOf = color => {
  if (typeof color !== "string" || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(color)) throw Error("Use #RRGGBB or #RRGGBBAA");
  return color;
};
function parameters(specs, values) {
  return specs.map(spec => {
    const {label,type,min,max} = spec;
    const base = Object.hasOwn(values,label) ? values[label] : spec.base;
    if (type === "bool" ? typeof base !== "boolean" :
        !Number.isFinite(base) || (type === "int" && !Number.isSafeInteger(base)) || base < min || base > max)
      throw Error("Invalid input · " + label);
    return {...spec, base};
  });
}

export function simulateJS({bars, strat, specs, tf, symbol, subBars, checks, now = Date.now()/1000}) {
  const params = parameters(specs, strat.inputs ?? {});
  const input = Object.fromEntries(["int","float","bool"].map(type => [type, label => {
    const spec = params.find(s => s.label === label && s.type === type);
    if (!spec) throw Error("Unknown input · " + label);
    return spec.base;
  }]));
  let index = -1, serial = 0;
  const growing = new WeakSet();
  const refs = new WeakMap(), cache = new Map(), frames = new Map();
  function series(frame, data, outputs = {}) {
    const read = offset => {
      const v = data[frame.cursor - offset];
      return typeof v === "number" ? v : NaN;
    };
    const proxy = new Proxy(Object.create(null), {
      get(_,key) {
        if (key === Symbol.toPrimitive) return () => read(0);
        if (typeof key === "string" && /^\d+$/.test(key)) return read(Number(key));
        if (Object.hasOwn(outputs,key)) return outputs[key];
        return undefined;
      },
      set: () => false,
    });
    refs.set(proxy,{frame,data,id:++serial});
    return proxy;
  }
  function frameOf(rows) {
    const frame = {rows,cursor:-1, view:{}};
    for (const key of fields) frame.view[key] = series(frame,rows.map(b => b[key]));
    frame.view.bars = Object.freeze({});
    refs.set(frame.view.bars,{frame,data:rows,id:++serial});
    Object.freeze(frame.view);
    return frame;
  }
  const main = frameOf(bars);
  function timeframe(name) {
    if (name === tf) return main.view;
    if (frames.has(name)) return frames.get(name).view;
    const base = parseTf(tf), target = parseTf(name);
    if (typeof name !== "string" || target.seconds <= base.seconds || frames.size >= 8 ||
        (target.unit === "M" && base.unit !== "M" ? 86400 % base.seconds : target.seconds % base.seconds))
      throw Error("Expected a higher multiple of " + tf);
    const offset = /^MOEX:/i.test(symbol) && base.seconds < 86400 ? 10800 : 0;
    const rows = resample(offset ? bars.map(b => ({...b,time:b.time+offset})) : bars,name);
    if (offset) for (const b of rows) b.time -= offset;
    const frame = frameOf(rows);
    frame.advance = () => {
      frame.previous = frame.cursor;
      const end = Math.min(now,barEnd(bars[index].time,tf));
      while (frame.cursor + 1 < rows.length && barEnd(rows[frame.cursor+1].time+offset,name)-offset <= end)
        frame.cursor++;
    };
    frame.advance();
    frames.set(name,frame);
    return frame.view;
  }

  function cached(key, create) {
    if (!cache.has(key)) {
      if (cache.size >= 128) throw Error("Too many series. Use fixed periods.");
      cache.set(key,create());
    }
    return cache.get(key);
  }
  function wrap(frame, result) {
    if (Array.isArray(result)) return series(frame,result);
    const outputs = Object.fromEntries(Object.entries(result).filter(([,v]) => Array.isArray(v)));
    const first = outputs.value ?? Object.values(outputs)[0];
    if (!first) throw Error("No numeric output");
    return series(frame,first,Object.fromEntries(Object.entries(outputs).map(([k,v]) => [k,series(frame,v)])));
  }
  function indicator(id, options = {}, source = main.view) {
    const frame = refs.get(source.bars ?? source)?.frame;
    if (!frame || typeof id !== "string") throw Error("Expected indicator(id, params, timeframe)");
    const p = JSON.parse(JSON.stringify(options));
    const key = JSON.stringify([id,p,refs.get(frame.view.bars).id]);
    const entry = cached(key,() => {
      if (["ema","sma","rsi","macd","atr"].includes(id)) return {view:wrap(frame,compute(id,frame.rows,p))};
      return {cursor:-1, data:Object.create(null)};
    });
    // Record only the latest output of each prefix, including repainting/custom studies.
    if (entry.data) {
      while (entry.cursor < frame.cursor) {
        const i = ++entry.cursor;
        const out = compute(id,frame.rows.slice(0,i+1).map(b => ({...b})),p);
        for (const [k,v] of Object.entries(out)) if (Array.isArray(v)) {
          const values = entry.data[k] ??= [];
          growing.add(values);
          values[i] = v[i];
        }
        entry.view ??= wrap(frame,entry.data);
      }
    }
    return entry.view ?? (entry.empty ??= series(frame,[]));
  }
  function calculate(name,args) {
    if (barMethods.has(name) && !refs.has(args[0])) args.unshift(main.view.bars);
    const frame = args.map(a => refs.get(a)?.frame).find(Boolean);
    if (!frame) throw Error("ta." + name + " needs a series, e.g. close");
    const signature = args.map(a => {
      const ref = refs.get(a);
      if (ref) {
        if (ref.frame !== frame) throw Error("Use one timeframe per calculation");
        return {series:ref.id};
      }
      if (!Number.isFinite(a) && typeof a !== "string" && typeof a !== "boolean") throw Error("Invalid ta." + name + " argument");
      return a;
    });
    const key = JSON.stringify(["ta",name,signature]);
    const raw = args.map(a => refs.get(a)?.data ?? a);
    if (!raw.some(a => growing.has(a)))
      return cached(key,() => wrap(frame,library[name](...raw)));
    // A custom indicator grows one prefix at a time. Never reuse a derived
    // series calculated only on the first prefix.
    const entry = cached(key,() => ({cursor:-1, data:Object.create(null)}));
    if (entry.cursor !== frame.cursor) {
      const out = library[name](...raw.map(a => Array.isArray(a) ? a.slice(0,frame.cursor+1) : a));
      for (const [k,v] of Object.entries(Array.isArray(out) ? {value:out} : out)) {
        if (!Array.isArray(v)) continue;
        const values = entry.data[k] ??= [];
        growing.add(values);
        for (let i=entry.cursor+1;i<=frame.cursor;i++) values[i] = v[i];
      }
      entry.cursor = frame.cursor;
      entry.view ??= wrap(frame,entry.data);
    }
    return entry.view ?? (entry.empty ??= series(frame,[]));
  }
  const at = (a,i) => refs.has(a) ? a[i] : a;
  const cross = (a,b) => {
    const prev = v => {
      const f = refs.get(v)?.frame;
      return at(v,f && f !== main && f.previous === f.cursor ? 0 : 1);
    };
    return at(a,0) > at(b,0) && prev(a) <= prev(b);
  };
  const ta = Object.fromEntries(Object.keys(library).map(name => [name,(...args) => calculate(name,args)]));
  Object.assign(ta,{crossover:cross,crossunder:(a,b) => cross(b,a),compute:indicator});
  const plots = new Map(), shapes = [], backgrounds = [], logs = [];
  function plot(value,name = "Plot",color = "#2962ff",kind = "line") {
    if (checks) return;
    if (!["line","step","histogram","area"].includes(kind)) throw Error("Unsupported plot type");
    name = String(name).slice(0,80);
    if (!plots.has(name)) {
      if (plots.size >= 24) throw Error("Maximum 24 plots");
      plots.set(name,{name,color:colorOf(color),kind,values:[]});
    }
    const n = Number(value);
    if (Number.isFinite(n)) plots.get(name).values[index] = n;
  }
  function plotshape(text,value,shape = "arrowUp",color = "#089981") {
    if (checks || !Number.isFinite(+value)) return;
    if (shapes.length >= 10000 || !["arrowUp","arrowDown","circle","square"].includes(shape)) throw Error("Invalid shape or too many markers");
    shapes.push({index,text:String(text).slice(0,40),value:+value,shape,color:colorOf(color)});
  }
  function log(...args) {
    if (!checks && logs.length < 200) logs.push(index + " · " + args.map(String).join(" ").slice(0,300));
  }
  let action;
  const risk = key => n => {
    if (!Number.isFinite(n) || n < 0) throw Error(key + " must be a nonnegative percentage");
    action[key] = n;
  };
  const strategy = {
    long:() => { action.order = 1; }, short:() => { action.order = -1; }, close:() => { action.order = 0; },
    stopLoss:risk("stopLossPct"), takeProfit:risk("takeProfitPct"), trailingStop:risk("trailingStopPct"),
  };
  const env = {...main.view, input, ta, indicator, timeframe, strategy, state:{}, plot, hline:plot, plotshape,
    bgcolor:c => { if (!checks && c != null) backgrounds[index] = colorOf(c); }, log, console:{log}};
  const execute = new Function(...Object.keys(env),"barIndex",'"use strict";\n'+strat.code+'\n//# sourceURL=qt-user-strategy.js');
  const args = Object.values(env);
  const result = backtest(bars,strat,{subBars,onBar(i,snapshot) {
    index = main.cursor = i;
    for (const frame of frames.values()) frame.advance();
    action = {};
    Object.assign(strategy,snapshot);
    try { execute(...args,i); }
    catch (e) {
      const line = /qt-user-strategy\.js:(\d+)/.exec(e?.stack)?.[1];
      throw Error((line ? "Line " + (line-3) + " · " : "") + "Bar " + i + " · " + (e?.message ?? String(e)));
    }
    return action;
  }});
  return {...result, visuals:{plots:[...plots.values()], shapes, backgrounds}, logs};
}

export function checkJS(job) {
  const {bars,strat,subBars,specs} = job;
  const now = Date.now()/1000;
  return quantChecks(bars,strat,{
    subBars,
    parameters:parameters(specs,strat.inputs ?? {}).filter(p => p.type !== "bool").slice(0,2),
    vary:(s,changes) => ({...s,inputs:{...s.inputs,...Object.fromEntries(changes.map(c => [c.label,c.value]))}}),
    simulate:(_,s) => simulateJS({...job,now,strat:s,checks:true}),
  });
}

if (typeof self !== "undefined" && typeof document === "undefined") {
  self.onmessage = async ({data,ports}) => {
    self.onmessage = null;
    const send = ports[0].postMessage.bind(ports[0]);
    try {
      for (const key of ["fetch","XMLHttpRequest","WebSocket","EventSource","Worker","SharedWorker","BroadcastChannel","WebTransport","indexedDB","caches"])
        Object.defineProperty(self,key,{value:undefined});
      for (const [id,code] of data.scripts) {
        const def = new Function('"use strict";\n'+code)();
        registerIndicator({...def,id});
      }
      send({result:data.checks ? checkJS(data) : simulateJS(data)});
    } catch (e) { send({error:String(e?.message || e || "Strategy failed").slice(0,1000)}); }
  };
}
