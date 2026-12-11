import { spreadsheetText as cell } from "../csv";
import type { LedgerScope } from "../ledger/contracts";
import { tryText } from "../ledger/export";
import { ledgerRules, type LedgerRange } from "../ledger/model";
import { averageSoldPrice, bridgeRules, type SkuBridge } from "./bridge";
import { decisionHref, skuEvidenceHref, type DecisionBoundary, type SkuAnchor } from "./location";
import { comparePrices, priceChoices, priceRules, validatePriceInput, type PriceInput } from "./price";

const csv = (rows: string[][]) => `\uFEFF${rows.map((r) => r.join(",")).join("\r\n")}\r\n`;
const count = (n: number | null) => n === null ? "" : String(n);
const source = (boundary: DecisionBoundary) => boundary.demo ? "synthetic" : "private";
export function bridgeCsv(scope: LedgerScope, first: LedgerRange | null, boundary: DecisionBoundary, sku: SkuBridge) {
  const prefix = [bridgeRules, ledgerRules, source(boundary), String(scope.version), cell(sku.channel), cell(sku.sku), cell(sku.product),
    first?.from ?? "", first?.to ?? "", scope.from, scope.to, sku.blocked ?? "compared"];
  const proof = [first && sku.previous ? cell(skuEvidenceHref({ ...scope, ...first }, boundary, sku)) : "", sku.current ? cell(skuEvidenceHref(scope, boundary, sku)) : ""];
  const row = (key: string, kind: string, before: string, after: string, delta = "") => [...prefix, key, kind, before, after, delta, ...proof];
  return csv([["bridge_rules", "ledger_rules", "source_mode", "ledger_version", "channel", "sku", "product", "previous_from", "previous_to", "current_from", "current_to", "comparison_status",
    "component", "unit", "previous", "current", "effect", "previous_evidence_path", "current_evidence_path"],
  row("recorded_result", "TRY", tryText(sku.previous?.result ?? null), tryText(sku.current?.result ?? null), tryText(sku.delta)),
  ...sku.rows.map(({ key, before, after, delta }) => row(key, "TRY", tryText(before), tryText(after), tryText(delta))),
  row("average_sold_unit_after_discount", "TRY", tryText(averageSoldPrice(sku.previous)), tryText(averageSoldPrice(sku.current))),
  row("units_sold", "units", count(sku.previous?.soldUnits ?? null), count(sku.current?.soldUnits ?? null)),
  row("net_units_returned", "units", count(sku.previous?.returnedUnits ?? null), count(sku.current?.returnedUnits ?? null)),
  row("costed_lines", "rows", count(sku.previous?.costedLines ?? null), count(sku.current?.costedLines ?? null)),
  row("missing_cost_lines", "rows", count(sku.previous?.missingCostLines ?? null), count(sku.current?.missingCostLines ?? null))]);
}

export type PriceContext = { scope: LedgerScope; boundary: DecisionBoundary; focus: SkuAnchor };
const anchor = ({ scope, boundary, focus }: PriceContext) => ({ mode: source(boundary), workspace: boundary.workspace ?? null, version: scope.version, from: scope.from, to: scope.to, channel: focus.channel, sku: focus.sku });
export const maxSheetBytes = 12_000;
export function writePriceSheet(context: PriceContext, input: PriceInput) {
  return JSON.stringify({ rules: priceRules, basis: anchor(context), input: validatePriceInput(input) }, null, 2) + "\n";
}
export function readPriceSheet(context: PriceContext, text: string): PriceInput {
  if (new TextEncoder().encode(text).length > maxSheetBytes) throw new Error("Senaryo dosyası en fazla 12 KB olabilir.");
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error("Senaryo dosyası JSON biçiminde okunamadı."); }
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length !== 3 || !("rules" in data) || !("basis" in data) || !("input" in data) || data.rules !== priceRules)
    throw new Error("Bu senaryo dosyasının kural sürümü veya biçimi desteklenmiyor.");
  const expected = anchor(context), raw = data.basis;
  if (!raw || Array.isArray(raw) || typeof raw !== "object" || Object.keys(raw).length !== Object.keys(expected).length
    || Object.entries(expected).some(([key, val]) => (raw as Record<string, unknown>)[key] !== val))
    throw new Error("Dosya başka bir ürün, dönem, defter sürümü veya çalışma alanına ait. Kendi dayanağında açın.");
  return validatePriceInput(data.input);
}
export function priceCsv(context: PriceContext, raw: PriceInput) {
  const { scope, boundary, focus } = context;
  const p = comparePrices(raw);
  const meta = [priceRules, "scenario_not_actual", source(boundary), String(scope.version), scope.from, scope.to, cell(focus.channel), cell(focus.sku)];
  const path = cell(decisionHref({ ...boundary, scope, focus }));
  const rows = [["rules", "data_kind", "source_mode", "context_version", "context_from", "context_to", "channel", "sku", "alternative", "metric", "unit",
    "volume_case", "value", "limit_status", "context_path"]];
  const put = (alt: string, metric: string, unit: string, v: string, volume = "", status = "") => rows.push([...meta, alt, metric, unit, volume, v, status, path]);
  for (const alt of ["a", "b"] as const) {
    const plan = p.data[alt], r = p[alt]; if (!plan || !r) continue;
    for (const key of Object.keys(plan) as Array<keyof typeof plan>) {
      const isRate = key === "commission" || key === "refundReserve";
      put(alt, key, isRate ? "basis_points" : "TRY", isRate ? String(plan[key]) : tryText(plan[key]));
    }
    put(alt, "profit_goal", "TRY", tryText(p.data.volumes.goal));
    put(alt, "evaluated_unit_price", "TRY", tryText(r.evaluatedUnitPrice));
    put(alt, "deduction_per_unit", "TRY", tryText(r.deductionUnit));
    put(alt, "contribution_per_unit", "TRY", tryText(r.contribution));
    for (const key of ["breakEvenPrice", "targetPrice", "breakEvenUnits", "targetUnits"] as const) {
      const v = r[key], isPrice = key.endsWith("Price");
      put(alt, key, isPrice ? "TRY" : "units", isPrice ? tryText(v.value) : count(v.value), isPrice ? "base" : "", v.value === null ? "unreachable" : v.outside ? "outside_model_limit" : "");
    }
    for (const kind of priceChoices) {
      const row = r.quantities[kind];
      put(alt, "units", "units", String(row.units), kind);
      for (const key of ["turnover", "deductions", "variableCosts", "earnings"] as const) put(alt, key, "TRY", tryText(row[key]), kind);
      put(alt, "model_margin", "percent", row.margin === null ? "" : row.margin.toFixed(4), kind);
    }
  }
  if (p.delta !== null) put("b_minus_a", "base_earnings_delta", "TRY", tryText(p.delta), "base");
  return csv(rows);
}
export const decisionFilename = (report: "donem-kiyasi" | "fiyat-planlari", { scope, focus, boundary }: PriceContext, ext: "csv" | "json") =>
  `meridian-${report}-${boundary.demo ? "ornek-" : ""}${focus.sku}-v${scope.version}-${scope.to}.${ext}`;
