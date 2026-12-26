import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as I from '../public/lib/indicators.js';
import { plotKinds, preparePlots } from '../public/lib/plots.js';
import { projectIndicator } from '../public/lib/series.js';

const bars = JSON.parse(readFileSync(new URL('./fixtures/btc-1d.json', import.meta.url), 'utf8'));
const close = bars.map((b) => b.close);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// Independent, deliberately naive versions of the textbook formulas.
function naiveEma(src, n) {
  const out = []; let prev;
  for (let i = 0; i < src.length; i++) {
    if (i < n - 1) { out.push(NaN); continue; }
    if (i === n - 1) { prev = src.slice(0, n).reduce((a, b) => a + b) / n; out.push(prev); continue; }
    prev = (src[i] - prev) * (2 / (n + 1)) + prev; out.push(prev);
  }
  return out;
}
function naiveRsi(src, n) {
  // Wilder's original method: seed with simple averages, then smooth.
  const out = new Array(src.length).fill(NaN);
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = src[i] - src[i - 1]; g += Math.max(d, 0); l += Math.max(-d, 0); }
  g /= n; l /= n; out[n] = 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = 100 - 100 / (1 + g / l);
  }
  return out;
}
function naiveAtr(b, n) {
  const trs = b.map((x, i) => (i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low));
  const out = new Array(b.length).fill(NaN);
  let a = trs.slice(0, n).reduce((s, v) => s + v) / n; out[n - 1] = a;
  for (let i = n; i < b.length; i++) { a = (a * (n - 1) + trs[i]) / n; out[i] = a; }
  return out;
}

test('SMA matches a plain average', () => {
  const s = I.sma(close, 20);
  for (const i of [19, 100, 999]) assert.ok(near(s[i], close.slice(i - 19, i + 1).reduce((a, b) => a + b) / 20));
  assert.ok(Number.isNaN(s[18]));
});

test('EMA is seeded with the SMA and matches the textbook recursion', () => {
  const a = I.ema(close, 21), b = naiveEma(close, 21);
  for (const i of [20, 21, 500, 999]) assert.ok(near(a[i], b[i]), `i=${i}`);
});

test("RSI matches Wilder's method", () => {
  const a = I.compute('rsi', bars, { length: 14 }).value, b = naiveRsi(close, 14);
  assert.ok(Number.isNaN(a[13]));
  for (const i of [14, 15, 200, 999]) assert.ok(near(a[i], b[i]), `i=${i} ${a[i]} vs ${b[i]}`);
  assert.ok(a.slice(14).every((v) => v >= 0 && v <= 100));
});

test('ATR uses Wilder smoothing', () => {
  const a = I.atr(bars, 14), b = naiveAtr(bars, 14);
  for (const i of [13, 14, 500, 999]) assert.ok(near(a[i], b[i]), `i=${i}`);
});

test('MACD line is fast EMA minus slow EMA, histogram is MACD minus signal', () => {
  const m = I.compute('macd', bars);
  const f = naiveEma(close, 12), s = naiveEma(close, 26);
  assert.ok(near(m.macd[999], f[999] - s[999]));
  assert.ok(near(m.hist[999], m.macd[999] - m.signal[999]));
});

test('Bollinger bands use population standard deviation', () => {
  const r = I.compute('bb', bars, { length: 20, mult: 2 });
  const w = close.slice(980, 1000), mean = w.reduce((a, b) => a + b) / 20;
  const sd = Math.sqrt(w.reduce((a, v) => a + (v - mean) ** 2, 0) / 20);
  assert.ok(near(r.basis[999], mean));
  assert.ok(near(r.upper[999], mean + 2 * sd, 1e-5));
});

test('every built-in indicator runs on real data and returns full-length series', () => {
  for (const def of I.INDICATORS) {
    const out = I.compute(def.id, bars);
    for (const o of def.outputs) {
      assert.ok(Array.isArray(out[o.key]), `${def.id}.${o.key} missing`);
      assert.ok(out[o.key].length >= bars.length, `${def.id}.${o.key} too short`);
      const last = out[o.key].slice(0, bars.length).filter((v) => Number.isFinite(v));
      assert.ok(last.length > 0, `${def.id}.${o.key} has no values`);
    }
  }
  assert.ok(I.INDICATORS.length >= 50, `only ${I.INDICATORS.length} indicators`);
});

test('supertrend flips direction and stays on the right side of price', () => {
  const r = I.compute('supertrend', bars);
  const flips = r.direction.filter((d, i) => i && d !== r.direction[i - 1] && Number.isFinite(r.direction[i - 1])).length;
  assert.ok(flips > 3);
  bars.forEach((b, i) => { if (Number.isFinite(r.up[i])) assert.ok(r.up[i] <= b.high * 1.0001); });
});

test('custom indicators can be registered and computed', () => {
  I.registerIndicator({ id: 'custom:test', name: 'Test', calc: (b, p, ta) => ({ value: ta.sma(ta.source(b), 3) }) });
  const v = I.compute('custom:test', bars).value;
  assert.ok(near(v[2], (close[0] + close[1] + close[2]) / 3));
});

// ---------- custom indicator format (docs/custom-indicators.md) ----------
test('the template and the bundled example follow the custom indicator format', async () => {
  const tpl = (await import('../docs/indicator-template.js')).default;
  assert.deepEqual(I.indicatorProblems(tpl), []);
  const ex = (await import('../custom/ema-ribbon-squeeze.js')).default;
  assert.deepEqual(I.indicatorProblems(ex), []);
});

test('the trend signals example: B/S on EMA crosses, white when the bar is an impulse, L at fair value gaps', async () => {
  const ex = (await import('../custom/trend-signals.js')).default;
  assert.deepEqual(I.indicatorProblems(ex), []);
  const ta = { ...I.ta };
  const mk = (closes, gapAt) => closes.map((c, i) => ({ time: 1e9 + i * 60, open: c, high: c + 1, low: c - 1, close: c, volume: 1 }));
  // flat, then a sharp rise: one buy cross, on a wide bar
  const closes = [...Array(30).fill(100), 100, 130, 131, 132, 133];
  const b = mk(closes);
  b[31] = { ...b[31], open: 100, low: 99, high: 131 };
  const out = ex.calc(b, { fast: 3, slow: 8, impulse: 1.5, gap: 0 }, ta);
  const buys = out.markers.filter((m) => m.text === 'B');
  assert.equal(buys.length, 1);
  assert.equal(buys[0].color, '#ffffff', 'a cross on a bar 1.5x ATR wide is white');
  assert.equal(out.markers.filter((m) => m.text === 'S').length, 0);
  // bar 31 low 99 vs bar 29 high 101: no gap; bar 32 low 130 > bar 30 high 101: a gap up, purple L below
  const ls = out.markers.filter((m) => m.text === 'L');
  assert.ok(ls.some((m) => m.time === b[32].time && m.position === 'belowBar' && m.color === '#ab47bc'));
  for (let i = 1; i < out.markers.length; i++) assert.ok(out.markers[i].time >= out.markers[i - 1].time, 'markers sorted by time');
});

test('the alert example indicator follows the format and an alert on its output fires on its signal bars', async () => {
  const { conditionFn } = await import('../public/lib/backtest.js');
  const ex = (await import('../docs/alert-example.js')).default;
  assert.deepEqual(I.indicatorProblems(ex), []);
  I.registerIndicator({ ...ex, id: 'custom:alert-example' });
  const out = I.compute('custom:alert-example', bars);
  const fired = conditionFn(bars, { sig: { id: 'custom:alert-example', params: {} } })({ left: 'sig.buy', op: '>', right: 0 });
  const signalBars = out.buy.flatMap((v, i) => (v === 1 ? [i] : []));
  assert.ok(signalBars.length > 0, 'the fixture has at least one buy signal');
  assert.deepEqual(bars.flatMap((_, i) => (fired(i) ? [i] : [])), signalBars);
});

test('custom line styles use integer codes 0 through 4', () => {
  const problems = (lineStyle) => I.indicatorProblems({
    name: 'Styled line',
    outputs: [{ key: 'value', lineStyle }],
    calc: bars => ({ value: bars.map(b => b.close) }),
  });
  for (const style of [0, 1, 2, 3, 4]) assert.deepEqual(problems(style), []);
  for (const style of [-1, 5, 1.5, '2', null])
    assert.match(problems(style).join(' '), /output "value": `lineStyle`/);
});

test('custom plot opacity is an integer percentage including zero', () => {
  const problems = opacity => I.indicatorProblems({
    name: 'Muted line',
    outputs: [{ key: 'value', opacity }],
    calc: bars => ({ value: bars.map(b => b.close) }),
  });
  for (const opacity of [0, 37, 100]) assert.deepEqual(problems(opacity), []);
  for (const opacity of [-1, 101, 0.5, '50', null])
    assert.match(problems(opacity).join(' '), /output "value": `opacity`/);
});

test('all plot types and colour modes are accepted and malformed plot settings are rejected', () => {
  const check = plot => I.indicatorProblems({
    name: 'Plot',
    outputs: [{ key: 'main', ...plot }, { key: 'other' }],
    calc: b => ({ main: b.map(x => x.close), other: b.map(x => x.open) }),
  });
  for (const kind of Object.keys(plotKinds)) {
    for (const colorBy of ['auto', 'fixed', 'direction', 'value'])
      assert.deepEqual(check({ kind, colorBy, fillTo: 'other', baseValue: -2, gradient: true, fillOpacity: 50 }), []);
  }
  for (const plot of [{ kind: 'cloud' }, { kind: 'band', fillTo: 'main' }, { kind: 'band', fillTo: 'missing' },
    { baseValue: NaN }, { gradient: 'true' }, { downColor: '123' }, { fillOpacity: -10 },
    { fillOpacity: 101 }, { fillOpacity: 0.3 }, { colorBy: 'foo' }]) assert.ok(check(plot).length, JSON.stringify(plot));
});

test('OHLC preserves wicks for chart projections and yields closes to indicators and rules', async () => {
  const { resolveSeries } = await import('../public/lib/backtest.js');
  const id = 'custom:test-candles';
  const def = { id, name: 'Candles', outputs: [{ key: 'move', kind: 'candles' }], calc: b => ({ move: b }) };
  I.registerIndicator(def);
  assert.deepEqual(I.ta.compute(id, bars), { move: close });
  const get = resolveSeries(bars, { c: { id } });
  assert.equal(get('c.move')(35), close[35]);
  const raw = I.compute(id, bars, {}, {});
  const projected = projectIndicator(raw, bars, 1, [0, 0, 1, 1, 2]);
  assert.equal(projected['@ohlc:move'][2].high, bars[0].high);
  assert.equal(projected['@ohlc:move'][3].open, bars[0].open);
  assert.equal(projected['@ohlc:move'][4].low, bars[1].low);
  assert.equal(projected.move[4], close[1]);
  assert.deepEqual(I.compute(id, bars, {}, { plots: { move: { kind: 'line' } } }), { move: close });
  for (const bad of [{ low: 2, open: 1, close: 1, high: 4 }, { open: 1, low: 0, close: 2 }]) {
    const errors = I.indicatorProblems({ ...def, calc: b => ({ move: b.map(() => bad) }) });
    assert.match(errors.join(), /OHLC/);
  }
});

test('synthetic candles and direction use original intervals and restart after gaps', () => {
  const input = { v: [5, 2, 4, NaN, 1, 0], breaks: [false, false, false, false, false, true] };
  const raw = preparePlots(input, [{ key: 'v' }], { plots: { v: { kind: 'bars', colorBy: 'direction' } } });
  assert.deepEqual(raw['@ohlc:v'][1], { open: 5, high: 5, low: 2, close: 2 });
  assert.equal(raw['@ohlc:v'][3], null);
  assert.equal(raw['@ohlc:v'][4].open, 1);
  assert.equal(raw['@ohlc:v'][5].open, 0);
  const view = projectIndicator(raw, bars.slice(0, 6), 0, [0, 1, 1, 2]);
  assert.deepEqual(view['@down:v'], [false, true, true, false]);
  assert.deepEqual(view['@ohlc:v'][1], view['@ohlc:v'][2]);
  assert.deepEqual(Object.keys(input), ['v', 'breaks']);
});

test('all custom indicator examples in both HowTo guides pass validation', async () => {
  for (const file of ['HowTo.md', 'HowTo.en.md']) {
    const guide = readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
    const examples = [...guide.matchAll(/```js\n([\s\S]*?)\n```/g)];
    assert.equal(examples.length, 8);
    assert.equal(examples.filter(([,code])=>code.includes('export default')).length,6);
    for (const [, code] of examples) {
      if (!code.includes('export default')) continue;
      const { default: def } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
      assert.deepEqual(I.indicatorProblems(def), [], file + ': ' + def.name);
    }
  }
});

test('a malformed custom indicator is refused, with each problem named', () => {
  const good = {
    name: 'Ok',
    inputs: [{ key: 'length', type: 'int', default: 14 }],
    outputs: [{ key: 'value', kind: 'line', color: '#2962ff' }],
    calc: (bars, p, ta) => ({ value: ta.sma(ta.source(bars), p.length) }),
  };
  assert.deepEqual(I.indicatorProblems(good), []);
  const cases = [
    [{ ...good, calc: undefined }, /needs a `calc\(bars, p, ta\)` function/],
    [{ ...good, name: '' }, /needs a `name`/],
    [{ ...good, inputs: [{ key: 'length', type: 'int', default: 2.5 }] }, /input "length": an int input needs a whole-number default/],
    [{ ...good, inputs: [{ key: 'ma', type: 'select', options: ['SMA'], default: 'EMA' }] }, /input "ma": its default must be one of its options/],
    [{ ...good, inputs: [{ key: 'src', type: 'source', default: 'close' }] }, /a source input's key must be "source"/],
    [{ ...good, inputs: [{ key: 'on', type: 'bool', default: true }] }, /`type` must be one of int, float, select, source, time/],
    [{ ...good, outputs: [{ key: 'value', kind: 'unknown' }] }, /`kind` must be one of/],
    [{ ...good, outputs: [{ key: 'a' }, { key: 'a' }], calc: (b) => ({ a: b.map(() => 1) }) }, /output "a": the key is used twice/],
    [{ ...good, calc: (bars) => ({ value: bars.slice(1).map((b) => b.close) }) }, /output "value": calc\(\) returned 299 values, but there are 300 bars/],
    [{ ...good, calc: () => ({}) }, /output "value": calc\(\) returned no list for it/],
    [{ ...good, calc: () => { throw new Error('boom'); } }, /calc\(\) stopped with an error on test bars: boom/],
    [{ ...good, calc: (bars) => ({ value: bars.map((b) => b.close), markers: [{ time: bars[0].time, position: 'top', shape: 'arrowUp' }] }) }, /markers: each needs/],
    [{ ...good, levels: ['70'] }, /`levels` must be a list of numbers/],
    [{ ...good, calc: (bars) => ({ value: bars.map((b) => b.close), barColors: bars.slice(1).map(() => '#fff') }) }, /barColors: return one colour per bar/],
  ];
  for (const [def, re] of cases) assert.match(I.indicatorProblems(def).join('\n'), re);
  assert.throws(
    () => I.registerIndicator({ ...good, id: 'custom:test-broken', calc: () => ({}) }),
    /doesn't follow the format \(docs\/custom-indicators\.md\):\n- output "value"/,
  );
  assert.equal(I.BY_ID['custom:test-broken'], undefined, 'a refused indicator is not registered');
  assert.equal(I.registerIndicator({ ...good, id: 'custom:test-ok' }).id, 'custom:test-ok');
});

test('RSI Candle Colours: each candle takes the colour of the RSI zone it closed in', () => {
  const { barColors } = I.compute('rsibars', bars);
  const rsi = I.compute('rsi', bars, { maLength: 0 }).value;
  const zones = ['#1565c0', '#26c6da', '#ef9a9a', '#a5d6a7', '#ff9800', '#d500f9'];
  assert.equal(barColors.length, bars.length);
  assert.equal(barColors[0], null);
  rsi.forEach((v, i) => {
    if (!Number.isFinite(v)) return assert.equal(barColors[i], null);
    const z = v < 20 ? 0 : v < 30 ? 1 : v < 50 ? 2 : v < 70 ? 3 : v < 80 ? 4 : 5;
    assert.equal(barColors[i], zones[z], `bar ${i} rsi ${v}`);
  });
  assert.ok(new Set(barColors.filter(Boolean)).size >= 4, 'fixture should cross several zones');
  // custom indicators can colour candles the same way
  const ok = { name: 'Up red', outputs: [{ key: 'value' }], calc: (b) => ({ value: b.map((x) => x.close), barColors: b.map((x) => (x.close > x.open ? '#f00' : null)) }) };
  assert.deepEqual(I.indicatorProblems(ok), []);
});

test('chart tabs keep their own palette and custom output colours take precedence', () => {
  const tab = { indicators: [{ id: 'ema' }] };
  const other = { indicators: [] };
  I.appendIndicator(other, { id: 'ema' });
  I.appendIndicator(tab, { id: 'ema' });
  assert.notEqual(tab.indicators[1].autoColors.value, other.indicators[0].autoColors.value);
  const saved = JSON.parse(JSON.stringify(tab));
  const id = 'custom:palette-test';
  I.registerIndicator({ id, name: 'Palette', outputs: [{ key: 'a' }, { key: 'b', color: '#123456' }, { key: 'c' }],
    calc: bars => ({ a: bars.map(b => b.high), b: bars.map(b => b.low), c: bars.map(b => b.close) }) });
  I.appendIndicator(saved, { id });
  const colors = saved.indicators.at(-1).autoColors;
  assert.deepEqual(Object.keys(colors), ['a', 'c']);
  assert.notEqual(colors.a, colors.c);
  assert.equal(saved.indicatorColorIndex, 4);
  I.appendIndicator(tab, { id: 'sma' });
  assert.equal(tab.indicators.at(-1).autoColors.value, colors.a);
});
