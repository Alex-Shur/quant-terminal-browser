import test from "node:test";
import assert from "node:assert/strict";
import { inspectStrategy } from "../public/js/strategy-runner.js";
import { simulateJS, checkJS } from "../public/lib/js-strategy.js";
import { backtest,EXAMPLE_STRATEGIES } from "../public/lib/backtest.js";

const bars = Array.from({length:300},(_,i) => {
  const close = 100+Math.sin(i/8)*10;
  return {time:i*300,open:close,high:close+1,low:close-1,close,volume:i};
});
const run = (code,extra={}) => simulateJS({bars,tf:"5m",strat:{code,kind:"js"},...inspectStrategy(code),...extra});

test("JS orders use shared next-open fills, state and risk",()=>{
  const r = run(`if (!barIndex) strategy.long();
    if (barIndex === 1) {log(strategy.position,strategy.barsInTrade);strategy.short();}
    if (barIndex === 2) strategy.close();`);
  assert.deepEqual(r.logs,["1 · 1 1"]);
  assert.deepEqual(r.trades.map(t=>[t.side,t.entryTime,t.exitTime]),[["long",300,600],["short",600,900]]);
  assert.equal(run("strategy.long(); strategy.takeProfit(0.1)").trades[0].exitReason,"Target");
  assert.equal(run("strategy.long(); strategy.stopLoss(0.1)").trades[0].exitReason,"Stop");
});
test("EMA crossing uses the same trades as JSON rules",()=>{
  const json = EXAMPLE_STRATEGIES["EMA cross (9/21)"];
  const code = `const a=ta.ema(close,input.int("Fast",9)), b=indicator("ema",{length:21});
    if (ta.crossover(a,b)) strategy.long();
    if (ta.crossunder(a,b)) strategy.${json.entryShort?.length?"short":"close"}();`;
  assert.deepEqual(run(code).trades,backtest(bars,json).trades);
});
test("Only completed higher bars and numeric series are visible, including on replay",()=>{
  const code = `const h=timeframe("1h");
    plot(h.close,"hour");plot(h.close[1],"previous");plot(ta.ema(h.close,2),"average");
    plot(ta.superSmoother(close,10),"dsp");
    if (close[-1] !== undefined || close.data !== undefined) throw Error("future");
    if (barIndex===11) plotshape("BUY",low[0]); bgcolor("#12345611");`;
  const {plots,shapes,backgrounds} = run(code).visuals;
  assert.equal(plots[0].values[10],undefined);
  assert.equal(plots[0].values[11],bars[11].close);
  assert.equal(plots[0].values[22],bars[11].close);
  assert.equal(plots[1].values[23],bars[11].close);
  assert.ok(Number.isFinite(plots[2].values[23]));
  assert.equal(shapes[0].index,11);
  assert.equal(backgrounds.length,bars.length);
  const replay = run(code,{bars:bars.slice(0,40)}).visuals;
  plots.forEach((p,i)=>assert.deepEqual(p.values.slice(0,40),replay.plots[i].values));
  assert.equal(run(code,{now:3599}).visuals.plots[0].values.length,0);
});
test("Input diagnostics, script exceptions and invalid timeframes",()=>{
  assert.throws(()=>inspectStrategy('input.int("N",1.3)'));
  assert.throws(()=>inspectStrategy('input.int("N",1);input.bool("N",true)'));
  assert.throws(()=>inspectStrategy('import("https://example.com")'));
  assert.throws(()=>run('timeframe("1m")'),/higher/);
  assert.throws(()=>run('\nthrow Error("broken")'),/Line 2 .*Bar 0/);
});
test("JS quant checks reset state, use first two numeric parameters and retain the base",()=>{
  const code = `const n=input.int("N",9,1,50), t=input.float("Stop",1.3,0,10,0.1);
    if(barIndex% n===0) strategy.long(); else if(barIndex% n===3) strategy.close();
    strategy.stopLoss(t);`;
  const q = checkJS({bars,tf:"5m",strat:{code,kind:"js"},...inspectStrategy(code)});
  assert.equal(q.variants.length,25);
  assert.equal(q.variants.filter(x=>x.isBase).length,1);
  assert.equal(q.walkForward.folds.length,5);
  assert.equal(q.base.trades,run(code).trades.length);
  assert.ok(q.monteCarlo);
});

test("Both guides contain two working JavaScript strategies", async () => {
  const {readFile} = await import("node:fs/promises");
  for (const file of ["HowTo.md","HowTo.en.md"]) {
    const guide = await readFile(new URL("../public/"+file,import.meta.url),"utf8");
    const scripts = [...guide.matchAll(/```js\n([\s\S]*?)\n```/g)].filter(([,code])=>!code.includes("export default"));
    assert.equal(scripts.length,2);
    for (const [,code] of scripts) assert.ok(run(code).visuals.plots.length);
  }
});

test("Custom study gets only history through the current bar and can feed another TA function", async ()=>{
  const {registerIndicator} = await import("../public/lib/indicators.js");
  registerIndicator({id:"custom:prefix",name:"Prefix",calc(rows){
    return {value:rows.map(()=>rows.length)};
  }});
  const code = 'const v=indicator("custom:prefix");plot(v,"study");plot(ta.sma(v,2),"mean");';
  const [values,mean] = run(code,{bars:bars.slice(0,20)}).visuals.plots;
  assert.equal(values.values[9],10);
  assert.equal(mean.values[9],9.5);
  assert.equal(mean.values[19],19.5);
});
