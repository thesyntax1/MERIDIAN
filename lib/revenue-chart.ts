import type { Report } from "./commerce";
import { areaPath, linePath, type Point } from "./chart-paths";

export const revenueSeries = [
  { key: "gross", label: "Brüt satış", color: "var(--chart-gross)" },
  { key: "profit", label: "Kayıtlı kâr", color: "var(--chart-profit)" },
] as const;
export type RevenueSeriesKey = typeof revenueSeries[number]["key"];
export type RevenuePoint = { date: string; end: string; gross: number; profit: number };

export function revenuePeriods(daily: Report["daily"], weekly: boolean): RevenuePoint[] {
  if (!weekly) return daily.map(({ date, gross, profit }) => ({ date, gross, profit, end: date }));
  const result: RevenuePoint[] = [];
  for (let i = 0; i < daily.length; i += 7) {
    const group = daily.slice(i, i + 7);
    result.push({ date: group[0].date, end: group.at(-1)!.date, gross: group.reduce((sum, d) => sum + d.gross, 0), profit: group.reduce((sum, d) => sum + d.profit, 0) });
  }
  return result;
}

export function revenuePlot(data: RevenuePoint[], selected: RevenueSeriesKey[], width: number, height: number) {
  const left = width < 420 ? 56 : 67;
  const right = width - 14, top = 13, bottom = height - 26;
  const values = data.flatMap((d) => selected.map((key) => d[key]));
  const lower = Math.min(0, ...values), upper = Math.max(0, ...values);
  const rough = Math.max(100, (upper - lower) / 5);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
  const start = Math.floor(lower / step) * step, stop = Math.max(start + step, Math.ceil(upper / step) * step);
  const y = (cents: number) => bottom - (cents - start) / (stop - start) * (bottom - top);
  const x = (i: number) => data.length <= 1 ? (left + right) / 2 : left + i / (data.length - 1) * (right - left);
  const nearest = (px: number) => data.length <= 1 ? 0 : Math.max(0, Math.min(data.length - 1, Math.round((px - left) / (right - left) * (data.length - 1))));
  const grid = Array.from({ length: Math.round((stop - start) / step) + 1 }, (_, i) => start + i * step);
  const tickCount = Math.min(data.length, width < 285 ? 3 : width < 460 ? 4 : width < 630 ? 5 : 6);
  const ticks = Array.from({ length: tickCount }, (_, i) => tickCount === 1 ? 0 : Math.round(i / (tickCount - 1) * (data.length - 1)));
  const series = revenueSeries.filter((s) => selected.includes(s.key)).map((item) => {
    const points = data.map((d, i): Point => [x(i), y(d[item.key])]);
    const path = linePath(points);
    return { ...item, path, area: item.key === "gross" ? areaPath(points, y(0), path) : "" };
  });
  return { left, right, top, bottom, x, y, grid, ticks, series, nearest };
}
