// Causal DSP filters. Restart recursive state after a gap, e.g. the warm-up
// of an upstream indicator. A period is always measured in input samples.
const tau = 2 * Math.PI;
const blank = n => new Array(n).fill(NaN);
const finite = Number.isFinite;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function checkLength(n, min = 2) {
  if (!Number.isSafeInteger(n) || n < min) throw new RangeError(`Length must be an integer ≥ ${min}`);
}

// These smoothers have the same pair of poles. Ultimate subtracts a
// high-pass response from the input. Difference form preserves a flat price.
function smooth(s, n, mode = "super") {
  const w = Math.SQRT2 * Math.PI / n;
  const r = Math.exp(-w), b = 2 * r * Math.cos(w), c = -r * r;
  const gain = (1 - b - c) / 2, hp = (1 + b - c) / 4;
  const out = blank(s.length);
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (!finite(x)) { count = 0; continue; }
    if (++count <= 2) { out[i] = x; continue; }
    const prior = s[i - 1];
    const input = mode === "butterworth" ? (x - prior + (s[i - 2] - prior)) / 2 : x - prior;
    out[i] = mode === "ultimate"
      ? x - (hp * ((x - prior) - (prior - s[i - 2])) +
          b * (prior - out[i - 1]) + c * (s[i - 2] - out[i - 2]))
      : prior + gain * input + b * (out[i - 1] - prior) + c * (out[i - 2] - prior);
  }
  return out;
}

export function superSmoother(s, length = 10) {
  checkLength(length);
  return smooth(s, length);
}

export function ultimateSmoother(s, length = 20) {
  checkLength(length);
  return smooth(s, length, "ultimate");
}

function highPass(s, alpha, cyber, periods) {
  const out = blank(s.length);
  const delta = j => (s[j] - s[j - 1]) - (s[j - 1] - s[j - 2]);
  let count = 0, last = 0, prev = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = last = prev = 0; continue; }
    if (++count < 3) continue;
    const k = periods ? 2 / (periods[i] + 1) : alpha;
    if (!finite(k)) continue;
    const a = (1 - k / 2) ** 2, b = 1 - k;
    const d = delta(i);
    // Cyber Cycle applies a symmetric 1:2:2:1 FIR before the second
    // difference. These operations commute, so filter the differences.
    const input = cyber && count >= 7
      ? (d + 2 * delta(i - 1) + 2 * delta(i - 2) + delta(i - 3)) / 6 : d;
    out[i] = cyber && count < 7 ? d / 4 : a * input + b * (2 * last - b * prev);
    prev = last;
    last = out[i];
  }
  return out;
}

function highPass2(s, length) {
  const w = Math.SQRT2 * Math.PI / length;
  return highPass(s, 1 - Math.cos(w) / (1 + Math.sin(w)), false);
}

export function roofingFilter(s, shortPeriod = 10, longPeriod = 48) {
  checkLength(shortPeriod);
  checkLength(longPeriod);
  if (shortPeriod >= longPeriod) throw new RangeError("Short period must be below long period");
  return superSmoother(highPass2(s, longPeriod), shortPeriod);
}

export function cyberCycle(s, alpha = 0.07) {
  if (!finite(alpha) || alpha <= 0 || alpha > 1) throw new RangeError("Use 0 < alpha ≤ 1");
  return highPass(s, alpha, true);
}

export const laguerreRsi = (s, gamma = 0.5) => laguerre(s, gamma, true);
export const laguerreFilter = (s, gamma = 0.5) => laguerre(s, gamma, false);

function laguerre(s, gamma, rsi) {
  if (!finite(gamma) || gamma < 0 || gamma >= 1) throw new RangeError("Use 0 ≤ gamma < 1");
  const out = blank(s.length);
  let l0, l1, l2, l3, count = 0;
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (!finite(x)) { count = 0; continue; }
    if (++count === 1) l0 = l1 = l2 = l3 = x;
    const v0 = l0 + (1 - gamma) * (x - l0);
    const v1 = l0 + gamma * (l1 - v0);
    const v2 = l1 + gamma * (l2 - v1);
    const v3 = l2 + gamma * (l3 - v2);
    l0 = v0; l1 = v1; l2 = v2; l3 = v3;
    if (count < 4) continue;
    if (!rsi) {
      out[i] = (l0 + 2 * l1 + 2 * l2 + l3) / 6;
      continue;
    }
    const total = Math.abs(l0 - l1) + Math.abs(l1 - l2) + Math.abs(l2 - l3);
    const up = Math.max(0, l0 - l1) + Math.max(0, l1 - l2) + Math.max(0, l2 - l3);
    out[i] = total ? up / total : 0.5;
  }
  return out;
}

// FRAMA. Supply high and low for candle ranges, or use one scalar series
// for all three arguments when smoothing another indicator.
export function frama(s, length = 16, high = s, low = s) {
  checkLength(length, 4);
  if (length % 2) throw new RangeError("FRAMA requires an even length");
  if (high.length !== s.length || low.length !== s.length) throw new RangeError("FRAMA series lengths differ");
  return fractal(s, length, high, low, false);
}

export function hurstCoefficient(s, length = 30, smoothing = 20) {
  checkLength(length, 4);
  if (length % 2) throw new RangeError("Hurst requires an even length");
  return superSmoother(fractal(s, length, s, s, true), smoothing);
}

function fractal(s, length, high, low, hurst) {
  const out = blank(s.length), half = length / 2;
  // Monotone queues give the range of each half in amortized constant time.
  const highs = [], lows = [], hi = [], lo = [];
  let count = 0, hiStart = 0, loStart = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i]) || !finite(high[i]) || !finite(low[i])) {
      count = hiStart = loStart = highs.length = lows.length = 0;
      continue;
    }
    while (highs.length > hiStart && high[highs.at(-1)] <= high[i]) highs.pop();
    while (lows.length > loStart && low[lows.at(-1)] >= low[i]) lows.pop();
    highs.push(i); lows.push(i);
    if (highs[hiStart] <= i - half) hiStart++;
    if (lows[loStart] <= i - half) loStart++;
    hi[i] = high[highs[hiStart]];
    lo[i] = low[lows[loStart]];
    if (++count < length) {
      if (!hurst) out[i] = s[i];
      continue;
    }
    const j = i - half;
    const range = Math.max(hi[i], hi[j]) - Math.min(lo[i], lo[j]);
    const halves = (hi[i] - lo[i]) + (hi[j] - lo[j]);
    const dim = range && halves ? Math.log2(2 * halves / range) : 1;
    if (hurst) {
      const h = !range ? 0.5 : clamp(2 - dim, 0, 1);
      out[i] = count === length ? h : (h + out[i - 1]) / 2;
      continue;
    }
    const alpha = clamp(Math.exp(-4.6 * (dim - 1)), 0.01, 1);
    out[i] = out[i - 1] + alpha * (s[i] - out[i - 1]);
  }
  return out;
}

// Reflex measures departure from a straight chord across the window.
// TrendFlex retains the slope. Both use a running mean square for scale.
function flex(s, n, detrend) {
  checkLength(n, 4);
  const f = smooth(s, n / 2), out = blank(f.length);
  let count = 0, sum = 0, ms = 0, origin = 0;
  for (let i = 0; i < f.length; i++) {
    if (!finite(f[i])) { count = sum = ms = 0; continue; }
    if (!count) origin = f[i];
    const x = f[i] - origin;
    if (count++ >= n) {
      const slope = detrend ? (f[i - n] - f[i]) / n : 0;
      let v = x + slope * (n + 1) / 2 - sum / n;
      if (Math.abs(v) <= 1e-13 * Math.max(Math.abs(f[i]), Math.abs(origin))) v = 0;
      ms = 0.96 * ms + 0.04 * v * v;
      out[i] = ms > 0 ? v / Math.sqrt(ms) : 0;
      sum -= f[i - n] - origin;
    }
    sum += x;
  }
  return out;
}

export const reflex = (s, length = 20) => flex(s, length, true);
export const trendFlex = (s, length = 20) => flex(s, length, false);

// Ehlers' quadrature approximation and homodyne discriminator. The phase
// change drives MAMA, the smoothed period also sets the Sine Wave window.
function hilbert(s, mode, fast, slow) {
  const n = s.length, first = blank(n);
  const second = mode === "period" || mode === "homodyne" ? null : blank(n);
  const smoothPrice = new Float64Array(64);
  const detrended = new Float64Array(8), inPhase = new Float64Array(8), quad = new Float64Array(8);
  let count = 0, period, smoothed, lastI, lastQ, re, im, phase, avg, follow;
  for (let i = 0; i < n; i++) {
    const price = s[i];
    if (!finite(price)) { count = 0; continue; }
    if (++count === 1) {
      period = smoothed = 0;
      lastI = lastQ = re = im = phase = 0;
      avg = follow = price;
      detrended.fill(0); inPhase.fill(0); quad.fill(0);
    }
    if (count < 4) continue;
    smoothPrice[i & 63] = (4 * price + 3 * s[i - 1] + 2 * s[i - 2] + s[i - 3]) / 10;
    if (count < 10) continue;
    const gain = 0.54 + 0.075 * period;
    const ht = (a, mask) => gain * (0.0962 * (a[i & mask] - a[(i - 6) & mask]) +
      0.5769 * (a[(i - 2) & mask] - a[(i - 4) & mask]));
    detrended[i & 7] = ht(smoothPrice, 63);
    const I = inPhase[i & 7] = detrended[(i - 3) & 7];
    const Q = quad[i & 7] = ht(detrended, 7);
    const ii = 0.8 * lastI + 0.2 * (I - ht(quad, 7));
    const qq = 0.8 * lastQ + 0.2 * (Q + ht(inPhase, 7));
    re = 0.8 * re + 0.2 * (ii * lastI + qq * lastQ);
    im = 0.8 * im + 0.2 * (ii * lastQ - qq * lastI);
    lastI = ii;
    lastQ = qq;
    const estimate = im && re ? tau / Math.atan(im / re) : period;
    const limited = clamp(estimate, 0.67 * period, 1.5 * period);
    period = 0.8 * period + 0.2 * clamp(limited, 6, 50);
    smoothed = 0.67 * smoothed + 0.33 * period;

    if (mode === "mama") {
      const angle = I ? Math.atan(Q / I) * 360 / tau : 0;
      const alpha = Math.max(slow, fast / Math.max(1, phase - angle));
      phase = angle;
      avg += alpha * (price - avg);
      follow += alpha / 2 * (avg - follow);
      if (count >= 33) { first[i] = avg; second[i] = follow; }
    } else if (mode === "period" || mode === "homodyne") {
      if (count >= 33 && (re || im)) first[i] = clamp(mode === "period" ? smoothed : period, 6, 50);
    } else if (count >= 64) {
      const length = Math.round(smoothed);
      let sin = 0, cos = 0;
      for (let j = 0; j < length; j++) {
        const angle = tau * j / length;
        const x = smoothPrice[(i - j) & 63] - smoothPrice[i & 63];
        sin += Math.sin(angle) * x;
        cos += Math.cos(angle) * x;
      }
      if (!sin && !cos) continue;
      // Restore the quarter cycle and compensate one sample of WMA delay.
      const angle = Math.atan2(sin, cos) + Math.PI / 2 + tau / smoothed;
      if (mode === "hilbert") {
        first[i] = (angle * 360 / tau + 360) % 360;
        second[i] = clamp(smoothed, 6, 50);
        continue;
      }
      first[i] = Math.sin(angle);
      second[i] = Math.sin(angle + Math.PI / 4);
    }
  }
  if (mode === "mama") return { mama: first, fama: second };
  if (mode === "sine") return { sine: first, leadSine: second };
  if (mode === "hilbert") return { phase: first, period: second };
  return first;
}

export function mama(s, fastLimit = 0.5, slowLimit = 0.05) {
  if (!finite(fastLimit) || !finite(slowLimit) || !(0 < slowLimit && slowLimit <= fastLimit && fastLimit <= 1))
    throw new RangeError("Use 0 < slow limit ≤ fast limit ≤ 1");
  return hilbert(s, "mama", fastLimit, slowLimit);
}

export const dominantCycle = s => hilbert(s, "period");
export const mesaSineWave = s => hilbert(s, "sine");
export const hilbertTransform = s => hilbert(s, "hilbert");
export const homodyneDiscriminator = s => hilbert(s, "homodyne");

// Only chart instances provide an identity. Scripts and strategy runs do
// not retain a spectrum after the caller releases it.
const checkpoints = new WeakMap();

// Autocorrelation periodogram (Cycle Analytics for Traders). Column i is
// the spectrum known at bar i. Normalising against a *decaying* running
// maximum keeps earlier columns unchanged on live data and in replay.
export function autocorrelationPeriodogram(s, minPeriod = 10, maxPeriod = 48, window = 3, chartKey) {
  if (!Number.isInteger(minPeriod) || !Number.isInteger(maxPeriod) ||
      minPeriod < 4 || maxPeriod <= minPeriod || maxPeriod > 96)
    throw new RangeError("Use integer periods 4 ≤ min < max ≤ 96");
  if (!Number.isInteger(window) || window < 3 || window > 48)
    throw new RangeError("Use a correlation window of 3 to 48 bars");
  const f = roofingFilter(s, minPeriod, maxPeriod);
  const period = blank(s.length), power = new Array(s.length).fill(null);
  const bins = maxPeriod - minPeriod + 1, lags = maxPeriod - 2;
  const energy = new Float64Array(bins), corr = new Float64Array(lags);
  // Precompute the Fourier basis for all integer candidate periods.
  const cos = new Float64Array(bins * lags), sin = new Float64Array(bins * lags);
  for (let k = 0; k < bins; k++) {
    for (let j = 0; j < lags; j++) {
      const angle = tau * (j + 3) / (minPeriod + k);
      cos[k * lags + j] = Math.cos(angle);
      sin[k * lags + j] = Math.sin(angle);
    }
  }

  // Reuse standardised windows across all lags instead of recalculating
  // the two means and variances for every pair.
  const rows = maxPeriod + 1, z = new Float64Array(rows * window);
  let count = 0, peak = 0, start = 0;
  // The last candle is mutable. Reuse earlier columns only after checking
  // the complete prefix, including historical corrections and replay.
  const saved = checkpoints.get(chartKey);
  if (saved && saved.minPeriod === minPeriod && saved.maxPeriod === maxPeriod &&
      saved.window === window && f.length >= saved.input.length) {
    const end = saved.input.length - 1;
    let i = 0;
    while (i < end && Object.is(f[i], saved.input[i])) i++;
    if (i === end) {
      start = end;
      count = saved.count;
      peak = saved.peak;
      z.set(saved.z);
      energy.set(saved.energy);
      for (let j = 0; j < start; j++) {
        period[j] = saved.period[j];
        power[j] = saved.power[j];
      }
    }
  }
  for (let i = start; i < f.length; i++) {
    if (chartKey && i === f.length - 1) {
      checkpoints.set(chartKey, { input: f, minPeriod, maxPeriod, window, period, power,
        count, peak, z: z.slice(), energy: energy.slice() });
    }
    if (!finite(f[i])) { count = peak = 0; energy.fill(0); continue; }
    if (++count < window) continue;
    const base = (i % rows) * window;
    let mean = 0, variance = 0;
    for (let j = 0; j < window; j++) mean += f[i - j] / window;
    for (let j = 0; j < window; j++) {
      const d = f[i - j] - mean;
      z[base + j] = d;
      variance += d * d;
    }
    const scale = variance ? 1 / Math.sqrt(variance) : 0;
    for (let j = 0; j < window; j++) z[base + j] *= scale;
    if (count < maxPeriod + window) continue;
    for (let j = 0; j < lags; j++) {
      const past = ((i - j - 3) % rows) * window;
      let dot = 0;
      for (let m = 0; m < window; m++) dot += z[base + m] * z[past + m];
      corr[j] = dot;
    }
    peak *= 0.995;
    for (let k = 0; k < bins; k++) {
      let x = 0, y = 0;
      for (let j = 0, t = k * lags; j < lags; j++, t++) {
        x += corr[j] * cos[t];
        y += corr[j] * sin[t];
      }
      energy[k] = 0.8 * energy[k] + 0.2 * (x * x + y * y) ** 2;
      peak = Math.max(peak, energy[k]);
    }
    const column = power[i] = new Float32Array(bins);
    if (!peak) continue;
    let total = 0, weighted = 0;
    for (let k = 0; k < bins; k++) {
      const v = energy[k] / peak;
      column[k] = v;
      if (v >= 0.5) { total += v; weighted += (minPeriod + k) * v; }
    }
    if (total) period[i] = weighted / total;
  }
  return { period, power, minPeriod, maxPeriod };
}

// Trend filters
export function decycler(s, length = 125) {
  checkLength(length, 4);
  return highPass2(s, length).map((v, i) => s[i] - v);
}

export function decyclerOscillator(s, length = 125) {
  const band = highPass2(decycler(s, length), length / 2);
  return band.map((v, i) => s[i] ? 100 * v / s[i] : NaN);
}

export function instantaneousTrendline(s, alpha = 0.07) {
  if (!finite(alpha) || alpha <= 0 || alpha > 1) throw new RangeError("Use 0 < alpha ≤ 1");
  const trend = blank(s.length), trigger = blank(s.length);
  const a = alpha * (1 - alpha / 4), b = alpha * alpha / 2, c = 1 - alpha;
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = 0; continue; }
    if (++count < 3) continue;
    const base = s[i - 2];
    trend[i] = count < 7 ? (s[i] + 2 * s[i - 1] + base) / 4 :
      base + a * (s[i] - base) + b * (s[i - 1] - base) +
      c * (2 * (trend[i - 1] - base) - c * (trend[i - 2] - base));
    if (count >= 5) trigger[i] = 2 * trend[i] - trend[i - 2];
  }
  return { trend, trigger };
}

export function butterworthFilter(s, length = 15) {
  checkLength(length);
  return smooth(s, length, "butterworth");
}

export function gaussianFilter(s, length = 20, poles = 4) {
  checkLength(length);
  if (!Number.isInteger(poles) || poles < 1 || poles > 9) throw new RangeError("Use 1 to 9 poles");
  const beta = 2 * Math.sin(Math.PI / length) ** 2 / (2 ** (1 / poles) - 1);
  const alpha = Math.sqrt(beta * (beta + 2)) - beta;
  const state = new Float64Array(poles), out = blank(s.length);
  let ready = false;
  for (let i = 0; i < s.length; i++) {
    let v = s[i];
    if (!finite(v)) { ready = false; continue; }
    if (!ready) { state.fill(v); ready = true; }
    for (let j = 0; j < poles; j++) {
      state[j] += alpha * (v - state[j]);
      v = state[j];
    }
    out[i] = v;
  }
  return out;
}

// Nonlinear distance coefficient filter. Cache each coefficient so that
// the two nested windows cost O(length) per bar instead of O(length²).
export function ehlersFilter(s, length = 15) {
  checkLength(length);
  if (length > 512) throw new RangeError("Maximum length is 512");
  const out = blank(s.length), price = blank(s.length), weight = blank(s.length);
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = 0; continue; }
    if (++count < 4) continue;
    price[i] = (s[i] + 2 * s[i - 1] + 2 * s[i - 2] + s[i - 3]) / 6;
    if (count < length + 3) continue;
    let distance = 0;
    for (let j = 1; j < length; j++) distance += (price[i] - price[i - j]) ** 2;
    weight[i] = distance;
    if (count < 2 * length + 2) continue;
    let sum = 0, total = 0;
    for (let j = i - length + 1; j <= i; j++) {
      total += weight[j];
      sum += weight[j] * price[j];
    }
    out[i] = total ? sum / total : price[i];
  }
  return out;
}

export function inverseFisherTransform(s, center = 0, scale = 1) {
  if (!finite(center) || !finite(scale)) throw new RangeError("Invalid centre or scale");
  return Array.from(s, x => finite(x) ? Math.tanh(scale * (x - center)) : NaN);
}

export function bandPassFilter(s, length = 20, bandwidth = 0.3) {
  checkLength(length, 4);
  if (!finite(bandwidth) || bandwidth <= 0 || bandwidth > 1) throw new RangeError("Use 0 < bandwidth ≤ 1");
  const w = tau / length, a = Math.cos(w * bandwidth) / (1 + Math.sin(w * bandwidth));
  const b = Math.cos(w) * (1 + a), out = blank(s.length);
  let count = 0, last = 0, prev = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = last = prev = 0; continue; }
    if (++count < 3) continue;
    out[i] = (1 - a) * (s[i] - s[i - 2]) / 2 + b * last - a * prev;
    prev = last;
    last = out[i];
  }
  return out;
}

export function superPassbandFilter(s, shortPeriod = 40, longPeriod = 60, rmsLength = 50) {
  checkLength(shortPeriod, 5);
  checkLength(longPeriod, 6);
  checkLength(rmsLength);
  if (shortPeriod >= longPeriod) throw new RangeError("Short period must be below long period");
  const band = blank(s.length), upper = blank(s.length), lower = blank(s.length);
  let fast, slow, count = 0, sum = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = sum = 0; continue; }
    if (++count === 1) fast = slow = s[i];
    fast += 5 / shortPeriod * (s[i] - fast);
    slow += 5 / longPeriod * (s[i] - slow);
    band[i] = fast - slow;
    if (count > rmsLength) sum -= band[i - rmsLength] ** 2;
    sum += band[i] ** 2;
    if (count >= rmsLength) {
      upper[i] = Math.sqrt(Math.max(0, sum / rmsLength));
      lower[i] = -upper[i];
    }
  }
  return { band, upper, lower };
}

export function evenBetterSinewave(s, length = 40, smoothing = 10) {
  checkLength(length, 4);
  const w = tau / length, feedback = Math.cos(w) / (1 + Math.sin(w));
  const hp = blank(s.length);
  for (let i = 1; i < s.length; i++) {
    if (!finite(s[i]) || !finite(s[i - 1])) continue;
    hp[i] = (1 + feedback) / 2 * (s[i] - s[i - 1]) + feedback * (hp[i - 1] || 0);
  }
  const f = superSmoother(hp, smoothing);
  return f.map((v, i) => {
    const power = v * v + f[i - 1] ** 2 + f[i - 2] ** 2;
    return power === 0 ? 0 : (v + f[i - 1] + f[i - 2]) / Math.sqrt(3 * power);
  });
}

// Half-cycle windows share the same causal period estimate as MESA.
// Require a full window of valid input, including the first change for RSI.
function windowSeries(s, length, kind, periods) {
  if (!periods) {
    checkLength(length);
    if (length > 512) throw new RangeError("Maximum length is 512");
  }
  const out = blank(s.length);
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = 0; continue; }
    count++;
    const n = periods ? Math.round(periods[i] / 2) : length;
    if (!finite(n) || count < n + (kind === "rsi" ? 1 : 0)) continue;
    if (kind === "rsi") {
      let up = 0, down = 0;
      for (let j = i; j > i - n; j--) {
        const d = s[j] - s[j - 1];
        if (d > 0) up += d;
        else down -= d;
      }
      out[i] = up + down ? 100 * up / (up + down) : 50;
    } else if (kind === "stochastic") {
      let lo = s[i], hi = s[i];
      for (let j = 1; j < n; j++) {
        lo = Math.min(lo, s[i - j]);
        hi = Math.max(hi, s[i - j]);
      }
      out[i] = hi > lo ? (s[i] - lo) / (hi - lo) : 0.5;
    } else {
      let total = 0, moment = 0;
      for (let j = 0; j < n; j++) {
        total += s[i - j];
        moment += (j + 1) * s[i - j];
      }
      out[i] = total ? (n + 1) / 2 - moment / total : 0;
    }
  }
  return out;
}

export const centerOfGravity = (s, length = 10) => windowSeries(s, length, "gravity");
export const adaptiveCenterOfGravity = s => windowSeries(s, null, "gravity", dominantCycle(s));
export const adaptiveRsi = s => windowSeries(s, null, "rsi", dominantCycle(s));
export const adaptiveCyberCycle = s => highPass(s, null, true, dominantCycle(s));

export function ehlersStochastic(s, length = 20, shortPeriod = 10, longPeriod = 48) {
  const f = roofingFilter(s, shortPeriod, longPeriod);
  return superSmoother(windowSeries(f, length, "stochastic"), shortPeriod);
}

export function adaptiveStochastic(s, smoothing = 3) {
  return superSmoother(windowSeries(s, null, "stochastic", dominantCycle(s)), smoothing);
}

// One cycle of momentum, followed by Ehlers' three-pole low-pass filter.
export function adaptiveMomentum(s, cutoff = 8) {
  checkLength(cutoff, 3);
  const periods = dominantCycle(s), out = blank(s.length);
  const a = Math.exp(-Math.PI / cutoff), b = 2 * a * Math.cos(1.738 * Math.PI / cutoff), c = a * a;
  const k2 = b + c, k3 = -c * (1 + b), k4 = c * c, k1 = 1 - k2 - k3 - k4;
  let count = 0, ready = 0;
  for (let i = 0; i < s.length; i++) {
    if (!finite(s[i])) { count = ready = 0; continue; }
    const lag = Math.floor(periods[i] - 1);
    if (++count <= lag || !finite(lag)) { ready = 0; continue; }
    const diff = s[i] - s[i - lag];
    out[i] = ++ready <= 3 ? diff : k1 * diff + k2 * out[i - 1] + k3 * out[i - 2] + k4 * out[i - 3];
  }
  return out;
}
