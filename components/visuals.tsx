"use client";

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { ChartNoAxesCombined, Table2 } from "lucide-react";
import { dateLabel, preciseMoney, type Report } from "@/lib/commerce";
import { revenuePeriods, revenuePlot, revenueSeries, type RevenuePoint, type RevenueSeriesKey } from "@/lib/revenue-chart";
import { EmptyState, SectionTitle } from "./ui";

const axisNumber = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
function axisLabel(cents: number) {
  const value = cents / 100, absolute = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  return `${sign}₺${absolute >= 1_000_000 ? `${axisNumber.format(absolute / 1_000_000)} Mn` : absolute >= 1000 ? `${axisNumber.format(absolute / 1000)} bin` : axisNumber.format(absolute)}`;
}

export function TrendChart({ daily, hasData }: { daily: Report["daily"]; hasData: boolean }) {
  if (!hasData) return <section className="panel trend-panel"><SectionTitle title="Kârlılık trendi" />
    <EmptyState icon={ChartNoAxesCombined} title="Bu seçimde grafik verisi yok" text="Brüt satış ve kayıtlı kârı görmek için başka bir kanal veya tarih aralığı seçin." />
  </section>;
  return <TrendWithData daily={daily} />;
}

function TrendWithData({ daily }: { daily: Report["daily"] }) {
  const [weekly, setWeekly] = useState(false);
  const [visible, setVisible] = useState<RevenueSeriesKey[]>(["gross", "profit"]);
  const [inspection, setInspection] = useState<{ index: number; daily: Report["daily"] } | null>(null);
  const cursor = inspection?.daily === daily ? inspection.index : null;
  const resetCursor = () => setInspection(null);
  const [showTable, setShowTable] = useState(false);
  const [size, setSize] = useState({ width: 700, height: 270 });
  const ref = useRef<HTMLDivElement>(null);
  const gradient = useId(), table = useId();
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(200, Math.round(entry.contentRect.width));
      const height = Math.max(155, Math.round(entry.contentRect.height));
      setSize((old) => old.width === width && old.height === height ? old : { width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const data = useMemo(() => revenuePeriods(daily, weekly), [daily, weekly]);
  const model = useMemo(() => revenuePlot(data, visible, size.width, size.height), [data, visible, size]);
  const point = cursor !== null ? data[cursor] : undefined;
  const hover = point && cursor !== null ? model.x(cursor) : 0;
  const tooltipWidth = 176;
  const hoverLeft = Math.max(0, Math.min(size.width - tooltipWidth, hover + tooltipWidth + 10 > size.width ? hover - tooltipWidth - 8 : hover + 9));
  const end = data.at(-1);
  const partial = daily.length % 7;
  const periodAt = (d: RevenuePoint) => weekly && d.date !== d.end ? `${dateLabel(d.date)} – ${dateLabel(d.end)}` : dateLabel(d.date, true);
  function inspectPointer(event: PointerEvent<HTMLDivElement>) {
    const i = model.nearest(event.clientX - event.currentTarget.getBoundingClientRect().left);
    if (data.length && i !== cursor) setInspection({ daily, index: i });
  }
  return <section className="panel trend-panel">
    <SectionTitle title="Kârlılık trendi" caption="Brüt satış ve kayıtlı kârın dönem içindeki seyri">
      <div className="segmented chart-segmented" role="group" aria-label="Grafik aralığı">
        <button type="button" aria-pressed={!weekly} onClick={() => { setWeekly(false); resetCursor(); }}>Günlük</button><button type="button" aria-pressed={weekly} onClick={() => { setWeekly(true); resetCursor(); }}>Haftalık</button>
      </div>
    </SectionTitle>
    <div className="chart-legend" role="group" aria-label="Grafik serileri">
      {revenueSeries.map(({ key, label }) => <button key={key} type="button" aria-pressed={visible.includes(key)} onClick={() => setVisible((prev) => prev.includes(key) ? prev.length > 1 ? prev.filter((k) => k !== key) : prev : [...prev, key])}><span className={`legend-line legend-${key}`} />{label}</button>)}
    </div>
    <div ref={ref} className="trend-plot" tabIndex={0} role="group" aria-label="Satış ve kâr grafiği. Değerler arasında sol ve sağ ok tuşlarıyla ilerleyin."
      onPointerDown={inspectPointer} onPointerMove={(event) => { if (event.pointerType !== "touch") inspectPointer(event); }} onPointerLeave={(event) => { if (event.pointerType !== "touch") resetCursor(); }} onPointerCancel={resetCursor} onBlur={resetCursor}
      onKeyDown={(event) => {
        if (event.key === "Escape") resetCursor();
        if (!data.length || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        if (event.key === "Home" || event.key === "End") { setInspection({ daily, index: event.key === "Home" ? 0 : data.length - 1 }); return; }
        const next = event.key === "ArrowRight";
        const index = cursor === null ? next ? 0 : data.length - 1 : Math.max(0, Math.min(data.length - 1, cursor + (next ? 1 : -1)));
        setInspection({ daily, index });
      }}>
      <svg viewBox={`0 0 ${size.width} ${size.height}`} width="100%" height="100%" aria-hidden="true">
        <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor="var(--chart-gross)" stopOpacity=".22"/><stop offset="1" stopColor="var(--chart-gross)" stopOpacity=".025"/></linearGradient></defs>
        {model.grid.map((value) => <g key={value}><line x1={model.left} y1={model.y(value)} x2={model.right} y2={model.y(value)} className="chart-gridline" strokeDasharray={value === 0 ? undefined : "3 5"}/><text x={0} y={model.y(value) + 4}>{axisLabel(value)}</text></g>)}
        {model.ticks.map((i, j) => <text key={i} x={model.x(i)} y={size.height - 5} textAnchor={data.length > 1 && j === 0 ? "start" : data.length > 1 && j === model.ticks.length - 1 ? "end" : "middle"}>{dateLabel(data[i].date)}</text>)}
        {model.series.map(({ key, area }) => area && <path key={key} d={area} fill={`url(#${gradient})`} />)}
        {point && <line x1={hover} y1={model.top} x2={hover} y2={model.bottom} stroke="var(--chart-axis)" strokeDasharray="3 4" />}
        {model.series.map(({ key, color, path }) => <g key={key}>
          <path d={path} stroke={color} strokeWidth={key === "gross" ? "2.35" : "2.15"} strokeDasharray={key === "profit" ? "5 5" : undefined} strokeLinecap="round" fill="none" />
          {(point || end) && <circle cx={point ? hover : model.x(data.length - 1)} cy={model.y((point ?? end)![key])} r={point ? 4.8 : 3.5} fill={color} stroke="var(--surface)" strokeWidth="1.8" />}
        </g>)}
      </svg>
      {point && <div className="chart-tooltip" style={{ left: hoverLeft, width: tooltipWidth }} aria-hidden="true"><strong>{periodAt(point)}</strong>{model.series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label} <b>{preciseMoney(point[s.key])}</b></span>)}</div>}
      <span className="sr-only" aria-live="polite">{point && [periodAt(point), ...model.series.map((s) => `${s.label}: ${preciseMoney(point[s.key])}`)].join(", ")}</span>
    </div>
    <div className="trend-footer"><small>{weekly ? `Dönem başından itibaren 7 günlük gruplar${partial ? ` · Son grup ${partial} gün` : ""}` : "Bir tarihe dokunun veya ok tuşlarıyla ilerleyin"}</small><button type="button" className="button button-neutral button-compact" aria-expanded={showTable} aria-controls={table} onClick={() => setShowTable((prev) => !prev)}><Table2 size={15} />{showTable ? "Tabloyu kapat" : "Veri tablosu"}</button></div>
    <div id={table} hidden={!showTable}>{showTable && <div className="trend-data table-scroll" tabIndex={0} role="region" aria-label="Grafik verileri"><table>
      <thead><tr><th scope="col">Dönem</th><th scope="col" className="table-right">Brüt satış</th><th scope="col" className="table-right">Kayıtlı kâr</th></tr></thead>
      <tbody>{[...data].reverse().map((d) => <tr key={d.date}><td>{periodAt(d)}</td><td className="table-right">{preciseMoney(d.gross)}</td><td className={`table-right ${d.profit < 0 ? "negative-text" : "table-profit"}`}>{preciseMoney(d.profit)}</td></tr>)}</tbody>
    </table></div>}</div>
  </section>;
}
