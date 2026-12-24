import { withOpacity } from "./indicator-style.js";

// Draw only between samples that exist on both edges. Split at the actual
// line intersection so that an Ichimoku cloud changes colour inside a bar.
export class PlotBand {
  constructor() {
    this.views = [{
      zOrder: () => "bottom",
      renderer: () => ({
        draw: target => target.useMediaCoordinateSpace(({ context }) => this.draw(context)),
      }),
    }];
  }

  attached({ chart, series }) { this.chart = chart; this.series = series; }
  detached() { this.chart = this.series = this.result = null; }
  paneViews() { return this.views; }
  updateAllViews() {}

  setData(result, timeAt, key, config, color, opacity) {
    this.result = result;
    this.timeAt = timeAt;
    this.key = key;
    this.config = config;
    this.high = withOpacity(color, config.fillOpacity);
    this.low = config.kind === "cloud" ? withOpacity(config.downColor, opacity * config.fillOpacity / 100) : this.high;
  }

  draw(ctx) {
    if (!this.series || !this.result || !this.config.fillOpacity) return;
    const a = this.result[this.key], b = this.result[this.config.fillTo];
    if (!Array.isArray(b)) return;
    const scale = this.chart.timeScale(), range = scale.getVisibleRange();
    if (!range) return;
    const size = Math.min(a.length, b.length);
    let lo = 0, hi = size;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.timeAt(mid) < range.from) lo = mid + 1;
      else hi = mid;
    }
    const points = [];
    let last = null, minY = Infinity, maxY = -Infinity;
    const flush = () => {
      if (points.length > 1) {
        const color = points.some(p => p.a < p.b) ? this.high : this.low;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].a);
        for (let j = 1; j < points.length; j++) ctx.lineTo(points[j].x, points[j].a);
        for (let j = points.length - 1; j >= 0; j--) ctx.lineTo(points[j].x, points[j].b);
        ctx.closePath();
        if (this.config.gradient && maxY > minY) {
          const gradient = ctx.createLinearGradient(0, minY, 0, maxY);
          gradient.addColorStop(0, color);
          gradient.addColorStop(1, "transparent");
          ctx.fillStyle = gradient;
        } else ctx.fillStyle = color;
        ctx.fill();
      }
      points.length = 0;
      minY = Infinity;
      maxY = -Infinity;
      last = null;
    };
    const append = p => {
      minY = Math.min(minY, p.a, p.b);
      maxY = Math.max(maxY, p.a, p.b);
      points.push(p);
      last = p;
    };
    ctx.save();
    for (let i = Math.max(0, lo - 1); i < size; i++) {
      if (i > lo && this.timeAt(i - 1) > range.to) break;
      if (this.result.breaks?.[i]) flush();
      if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) { flush(); continue; }
      const p = {
        x: scale.timeToCoordinate(this.timeAt(i)),
        a: this.series.priceToCoordinate(a[i]), b: this.series.priceToCoordinate(b[i]),
      };
      if (p.x == null || p.a == null || p.b == null) { flush(); continue; }
      if (last && (last.a - last.b) * (p.a - p.b) < 0) {
        const t = (last.a - last.b) / (last.a - last.b - p.a + p.b);
        const y = last.a + (p.a - last.a) * t;
        const cross = { x: last.x + (p.x - last.x) * t, a: y, b: y };
        append(cross);
        flush();
        append(cross);
      }
      append(p);
      if (p.a === p.b) { flush(); append(p); }
    }
    flush();
    ctx.restore();
  }
}
