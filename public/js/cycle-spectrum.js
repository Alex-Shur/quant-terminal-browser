import { t } from "./i18n.js";

// Low power is dark blue, high power is gold. Use the same scale on both
// themes, independently of the visible time range or the current zoom.
const stops = ["#101b38", "#2d3989", "#156e9d", "#09a49e", "#c58d32", "#ffcb45"];
const rgb = stops.map(s => s.slice(1).match(/../g).map(v => parseInt(v, 16)));
const palette = Array.from({ length: 256 }, (_, i) => {
  const x = (rgb.length - 1) * i / 255, k = Math.min(rgb.length - 2, Math.floor(x));
  return rgb[k].map((v, j) => Math.round(v + (x - k) * (rgb[k + 1][j] - v)));
});

// Lightweight Charts series primitive. The series supplies both scales, so
// panning, replay, pane resizing and higher-interval shifts use the same axes.
export class CycleSpectrum {
  constructor(pane, index) {
    this.pane = pane;
    this.index = index;
    this.image = document.createElement("canvas");
    this.views = ["bottom", "top"].map((layer) => ({
      zOrder: () => layer,
      renderer: () => ({
        draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          if (layer === "bottom") this.drawMap(context);
          else this.drawLegend(context, mediaSize);
          context.restore();
        }),
      }),
    }));
  }

  attached({ series, requestUpdate }) {
    this.series = series;
    this.requestUpdate = requestUpdate;
    series.priceScale().applyOptions({ scaleMargins: { top: 0.16, bottom: 0.06 }, tickMarkDensity: 1.5 });
  }

  detached() {
    this.series = this.requestUpdate = null;
  }

  paneViews() { return this.views; }
  updateAllViews() {}

  setData(result) {
    this.result = result;
    this.hasSpectrum = result.power.some(Boolean);
    this.cache = null;
    this.readout = "";
  }

  range() {
    return { priceRange: { minValue: this.result.minPeriod - 0.5, maxValue: this.result.maxPeriod + 0.5 } };
  }

  pointer(event) {
    let next = "";
    if (event.paneIndex === this.index && event.point && event.time != null) {
      const row = this.pane.logicalOf(event.time - this.pane.shift);
      const period = Math.round(this.series.coordinateToPrice(event.point.y));
      const power = this.result.power[row]?.[period - this.result.minPeriod];
      if (Number.isFinite(power)) next = `${t("Period")} ${period}   ·   ${t("Power")} ${(power * 100).toFixed(1)}%`;
    }
    if (next !== this.readout) {
      this.readout = next;
      this.requestUpdate?.();
    }
  }

  drawMap(ctx) {
    if (!this.hasSpectrum) return;
    const { minPeriod, maxPeriod, power } = this.result;
    const time = this.pane.chart.timeScale(), range = time.getVisibleRange();
    if (!range) return;
    const first = Math.max(0, Math.floor(this.pane.logicalOf(range.from - this.pane.shift)) - 1);
    const last = Math.min(power.length - 1, Math.ceil(this.pane.logicalOf(range.to - this.pane.shift)) + 1);
    if (last < first) return;
    const top = this.series.priceToCoordinate(maxPeriod + 0.5);
    const bottom = this.series.priceToCoordinate(minPeriod - 0.5);
    if (top == null || bottom == null) return;
    const rows = maxPeriod - minPeriod + 1, width = last - first + 1;
    // Rasterise one pixel per sample and period, only for the visible bars.
    if (this.cache?.first !== first || this.cache.last !== last) {
      this.image.width = width;
      this.image.height = rows;
      const buffer = this.image.getContext("2d");
      const pixels = buffer.createImageData(width, rows);
      for (let i = first; i <= last; i++) {
        const col = power[i];
        if (!col) continue;
        for (let k = 0; k < rows; k++) {
          const offset = ((rows - k - 1) * width + i - first) * 4;
          const color = palette[Math.round(col[k] * 255)];
          pixels.data[offset] = color[0];
          pixels.data[offset + 1] = color[1];
          pixels.data[offset + 2] = color[2];
          pixels.data[offset + 3] = 255;
        }
      }
      buffer.putImageData(pixels, 0, 0);
      this.cache = { first, last };
    }
    ctx.imageSmoothingEnabled = false;
    const spacing = time.options().barSpacing;
    // A compared instrument may add extra timestamps between our bars.
    const draw = (start, end) => {
      const x = time.timeToCoordinate(this.pane.times[start]);
      if (x == null) return;
      const count = end - start + 1;
      ctx.drawImage(this.image, start - first, 0, count, rows,
        x - spacing / 2, top, count * spacing, bottom - top);
    };
    let start = first;
    if (this.pane.cfg.compare.length) {
      let prior = time.timeToIndex(this.pane.times[first]);
      for (let i = first + 1; i <= last; i++) {
        const current = time.timeToIndex(this.pane.times[i]);
        if (current !== prior + 1) { draw(start, i - 1); start = i; }
        prior = current;
      }
    }
    draw(start, last);
  }

  drawLegend(ctx, size) {
    if (size.height < 30) return;
    const color = this.pane.chart.options().layout.textColor;
    ctx.font = "11px Inter, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    if (!this.hasSpectrum) {
      ctx.fillText(t("Not enough samples for a spectrum"), 9, 12, Math.max(1, size.width - 18));
      return;
    }
    const text = this.readout || t("Period in bars");
    ctx.fillText(text, 9, 12);
    const x = size.width - 149;
    if (x < 20 + ctx.measureText(text).width) return;
    const gradient = ctx.createLinearGradient(x + 24, 0, x + 106, 0);
    stops.forEach((value, i) => gradient.addColorStop(i / (stops.length - 1), value));
    ctx.fillText("0%", x, 12);
    ctx.fillText("100%", x + 112, 12);
    ctx.fillStyle = gradient;
    ctx.fillRect(x + 24, 9, 82, 6);
  }
}
