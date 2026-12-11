import type { PlanPreview } from "./model";

export function comparePlans(a: PlanPreview, b: PlanPreview) {
  if (a.dataDigest !== b.dataDigest || a.source.revision !== b.source.revision || a.report.rules !== b.report.rules) return null;
  const others = new Map(b.report.rows.map((r) => [r.sku, r]));
  const change = (first: number | null, second: number | null) => first === null || second === null ? null : second - first;
  const rows = a.report.rows.flatMap((base) => {
    const next = others.get(base.sku);
    if (!next || (base.funded === next.funded && base.unfilled === next.unfilled && base.earlyShort === next.earlyShort)) return [];
    return [{ sku: base.sku, product: base.product, aQty: base.funded, bQty: next.funded,
      cashChange: change(base.funded === null ? null : base.spend, next.funded === null ? null : next.spend),
      openChange: change(base.unfilled, next.unfilled), earlyChange: change(base.earlyShort, next.earlyShort) }];
  });
  return {
    rows,
    onlyBudget: a.report.settings.reviewDays === b.report.settings.reviewDays && a.report.settings.percentile === b.report.settings.percentile,
    budgetChange: b.report.settings.budget - a.report.settings.budget,
    cashChange: b.report.totals.spend - a.report.totals.spend,
    earlySkuChange: b.report.totals.earlyRisk - a.report.totals.earlyRisk,
    unknownSkuChange: b.report.totals.unforecastable - a.report.totals.unforecastable,
  };
}
