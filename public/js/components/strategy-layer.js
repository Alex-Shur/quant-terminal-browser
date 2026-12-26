// A price overlay, independent of indicator series and their automatic scaling.
export function strategyLayer(pane) {
  function draw({context:c,mediaSize:{width,height}}) {
    const data = pane.strategyVisuals;
    if (!data) return;
    const {bars,plots,backgrounds,shapes} = data;
    const scale = pane.chart.timeScale(), range = scale.getVisibleRange();
    if (!range) return;
    const spacing = scale.options().barSpacing;
    const y = price => pane.main.priceToCoordinate(price);
    const x = i => pane.timeToX(bars[i].time);
    const bound = value => {
      let lo = 0, hi = bars.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (pane.toChart(bars[mid].time) < value) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const first = Math.max(0,bound(range.from)-1);
    const limit = pane.replay ? pane.replay.index + 1 : bars.length;
    const end = Math.min(limit,bars.length,bound(range.to)+2);
    const xs = new Map();
    c.save();
    for (let i=first;i<end;i++) {
      xs.set(i,x(i));
      if (xs.get(i) != null && backgrounds[i]) {
        c.fillStyle = backgrounds[i];
        c.fillRect(xs.get(i)-spacing/2,0,spacing+0.3,height);
      }
    }
    for (const {values,color,kind} of plots) {
      c.strokeStyle = c.fillStyle = color;
      c.lineWidth = 1.6;
      let prev = null;
      c.beginPath();
      for (let i=first;i<end;i++) {
        const px = xs.get(i), py = Number.isFinite(values[i]) ? y(values[i]) : null;
        if (px == null || py == null) { prev = null; continue; }
        if (kind === "histogram") {
          c.fillRect(px-spacing*.4,py,spacing*.8,height-py);
        } else if (prev) {
          if (kind === "area") {
            c.save();
            c.globalAlpha = .18;
            const area = new Path2D();
            area.moveTo(prev.x,height);
            area.lineTo(prev.x,prev.y);
            area.lineTo(px,py);
            area.lineTo(px,height);
            c.fill(area);
            c.restore();
          }
          if (kind === "step") c.lineTo(px,prev.y);
          c.lineTo(px,py);
        } else c.moveTo(px,py);
        prev = {x:px,y:py};
      }
      c.stroke();
    }
    c.font = "bold 12px sans-serif";
    c.textAlign = "center";
    for (const {index,value,shape,text,color} of shapes) {
      const px = xs.get(index), py = y(value);
      if (px == null || py == null || px < 0 || px > width) continue;
      c.fillStyle = color;
      c.fillText(({arrowUp:"▲",arrowDown:"▼",circle:"●",square:"■"})[shape],px,py+4);
      c.fillText(text,px,py+(shape === "arrowUp" ? 18 : -10));
    }
    c.restore();
  }
  const view = {zOrder:() => "normal", renderer:() => ({draw:target => target.useMediaCoordinateSpace(draw)})};
  return {paneViews:() => [view]};
}
