import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, makeReport } from "./commerce";
import { demo } from "./demo";
import { linePath } from "./chart-paths";
import { revenuePeriods, revenuePlot } from "./revenue-chart";

const daily = makeReport(demo, 30, "all").daily;

test("weekly chart buckets preserve daily totals and label the partial final period", () => {
  const points = revenuePeriods(daily, true);
  assert.equal(points.length, 5);
  assert.equal(points[0].date, daily[0].date);
  assert.equal(points[0].end, addDays(daily[0].date, 6));
  assert.equal(points[4].date, daily[28].date);
  assert.equal(points[4].end, daily[29].date);
  for (const series of ["gross", "profit"] as const) {
    assert.equal(points.reduce((total, p) => total + p[series], 0), daily.reduce((total, p) => total + p[series], 0));
  }
  assert.deepEqual(revenuePeriods(daily, false)[0], { date: daily[0].date, end: daily[0].date, gross: daily[0].gross, profit: daily[0].profit });
});

test("plot scales to the selected series and retains the zero line with losses", () => {
  const points = [
    { date: "2026-11-17", end: "2026-11-17", gross: 120_000, profit: -3_400 },
    { date: "2026-11-18", end: "2026-11-18", gross: 180_000, profit: 1_200 },
  ];
  const both = revenuePlot(points, ["gross", "profit"], 264, 215);
  const profit = revenuePlot(points, ["profit"], 264, 215);
  assert.deepEqual(profit.series.map((s) => s.key), ["profit"]);
  assert.ok(profit.grid.includes(0));
  assert.ok(profit.y(-3_400) > profit.y(0));
  assert.ok(profit.y(1_200) < profit.y(0));
  assert.ok(profit.grid.at(-1)! < both.grid.at(-1)!);
  assert.equal(both.nearest(-300), 0);
  assert.equal(both.nearest(both.right + 30), 1);
  assert.deepEqual(both.ticks, [0, 1]);
});

test("single-day plots center the observation and flat series draw finite paths", () => {
  const plot = revenuePlot(revenuePeriods(daily.slice(0, 1), true), ["gross"], 265, 220);
  assert.equal(plot.x(0), (plot.left + plot.right) / 2);
  assert.equal(plot.nearest(1_000), 0);
  assert.deepEqual(plot.ticks, [0]);
  assert.match(plot.series[0].path, /^M [\d.]+ [\d.]+$/);
  assert.equal(linePath([[0, 5], [3, 5], [6, 5]]), "M 0 5 C 1.00 5.00 2.00 5.00 3.00 5.00 C 4.00 5.00 5.00 5.00 6.00 5.00");
  assert.deepEqual(revenuePeriods([], true), []);
});
