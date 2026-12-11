import { enDate, enMoney, type CustomerBoard } from "@/lib/customer";

export function ResultChart({ data, name, compact = false }: { data: CustomerBoard["chart"]; name: string; compact?: boolean }) {
  if (!data.length) return <div className="en-chart-empty">No result movements in this scope.</div>;
  const w = 570, h = compact ? 131 : 194, inset = 6;
  const lo = Math.min(0, ...data.map((d) => d.result)), hi = Math.max(0, ...data.map((d) => d.result));
  const earliest = Date.parse(data[0].on), latest = Date.parse(data[data.length - 1].on);
  const points = data.map(({ on, result }) => [latest === earliest ? w / 2 : inset + (Date.parse(on) - earliest) / (latest - earliest) * (w - 2 * inset), hi === lo ? h / 2 : inset + (hi - result) / (hi - lo) * (h - 2 * inset)]);
  const line = points.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
  const baseline = hi === lo ? h / 2 : inset + hi / (hi - lo) * (h - 2 * inset);
  const first = points[0], last = points[points.length - 1];
  // One text node: SVG title is an HTML integration point and split SSR text can fail to hydrate.
  const label = `Recorded result by posting date, ${enDate(data[0].on)} to ${enDate(data[data.length - 1].on)}. Values range from ${enMoney(Math.min(...data.map((d) => d.result)))} to ${enMoney(Math.max(...data.map((d) => d.result)))}.`;
  return <figure className="en-result-chart">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={`${name}-chart-title`}>
      <title id={`${name}-chart-title`}>{label}</title>
      <defs><linearGradient id={`${name}-chart-fill`} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stopColor="var(--plot-area, #58926a)" stopOpacity=".29"/><stop offset="1" stopColor="var(--plot-area, #58926a)" stopOpacity=".03"/></linearGradient></defs>
      {[.15, .42, .69, .96].map((f) => <path key={f} d={`M0 ${f * h}h${w}`} stroke="var(--plot-line, #dde6da)" strokeDasharray="3 5" />)}
      <line x1="0" x2={w} y1={baseline} y2={baseline} stroke="var(--plot-line, #dde6da)" />
      {points.length > 1 && <><polygon points={`${first[0]},${baseline} ${line} ${last[0]},${baseline}`} fill={`url(#${name}-chart-fill)`} /><polyline points={line} stroke="var(--plot-ink, #22784b)" strokeWidth={compact ? "2.2" : "2.6"} fill="none" strokeLinejoin="round" strokeLinecap="round" /></>}
      {(points.length <= 14 ? points : [last]).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={compact ? "3.3" : "4"} fill="var(--plot-ink, #22784b)" stroke="var(--plot-dot, #fff)" strokeWidth="1.4" />)}
    </svg><figcaption><span>{enDate(data[0].on)}</span><span>{data.length > 1 ? enDate(data[data.length - 1].on) : enMoney(data[0].result)}</span></figcaption>
  </figure>;
}
