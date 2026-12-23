// A run belongs to one chart and one data set, even while lower timeframe bars load.
export function sameRun(run, pane) {
  return (
    !!run &&
    run.pane === pane &&
    run.symbol === pane.cfg.symbol &&
    run.tf === pane.cfg.tf &&
    run.token === pane.loadToken
  );
}
export function drawdown(equity) {
  let peak = -Infinity;
  return equity.map(({ time, value }) => {
    peak = Math.max(peak, value);
    return { time, value: peak > 0 ? (100 * (value - peak)) / peak : 0 };
  });
}
export function sparkPoints(values) {
  const low = Math.min(...values),
    span = Math.max(...values) - low;
  return values
    .map((v, i) => `${(i * 64) / (values.length - 1 || 1)},${span ? 18 - (16 * (v - low)) / span : 10}`)
    .join(" ");
}

export function timeLeft(start, duration, now) {
  const left = Math.ceil(start + duration - now);
  if (!Number.isFinite(left) || left <= 0 || left > duration) return "";
  return [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60]
    .slice(left >= 3600 ? 0 : 1)
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
