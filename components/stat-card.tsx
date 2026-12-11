import { useId } from "react";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { areaPath, linePath, type Point } from "@/lib/chart-paths";

function Sparkline({ data, tone }: { data: number[]; tone: "positive" | "negative" }) {
  const id = useId();
  const min = Math.min(...data), spread = Math.max(1, Math.max(...data) - min);
  const points: Point[] = data.map((value, i) => [2 + i / Math.max(1, data.length - 1) * 72, 23 - (value - min) / spread * 18]);
  const color = tone === "negative" ? "var(--danger-fg)" : "var(--chart-gross)";
  const path = linePath(points);
  return <svg className="sparkline" viewBox="0 0 77 29" width="77" height="29" aria-hidden="true">
    <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor={color} stopOpacity=".19"/><stop offset="1" stopColor={color} stopOpacity=".01"/></linearGradient></defs>
    <path d={areaPath(points, 27, path)} fill={`url(#${id})`} /><path d={path} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
  </svg>;
}

export function StatCard({ label, value, icon: Icon, hint, tone = "positive", caption, data, featured = false }: {
  label: string; value: string; icon: LucideIcon; hint?: string; tone?: "positive" | "negative" | "neutral"; caption?: string; data?: number[]; featured?: boolean | "warning";
}) {
  return <article className={`stat-card${featured ? " stat-featured" : ""}${featured === "warning" ? " stat-warning" : ""}`}>
    <div className="stat-head"><span className="stat-icon"><Icon size={17} strokeWidth={1.8} /></span><span>{label}</span></div>
    <div className="stat-value" title={value}>{value}</div>
    <div className="stat-bottom">
      {hint && <span className={`delta delta-${tone}`}>{tone === "positive" ? <ArrowUpRight size={12} strokeWidth={2.3} /> : tone === "negative" ? <ArrowDownRight size={12} strokeWidth={2.3} /> : null}{hint}</span>}
      {caption && <span className="stat-caption">{caption}</span>}
    </div>
    {!!data && data.length > 1 && <Sparkline data={data} tone={tone === "negative" ? "negative" : "positive"} />}
  </article>;
}
