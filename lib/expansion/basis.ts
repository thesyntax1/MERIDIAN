import { sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import { keyOf, ledgerRules, type StoredRow } from "../ledger/model";
import { saleCostRecords } from "../ledger/sale-cost";
import { salesIn } from "../planning/source";
import { basisParams, type BasisPin } from "./basis-location";
import { basisCost, currencies, emptyProofs, marketBasisRules, newPlan, planDay, readBasisSnapshot, readPlan, type BasisSnapshot, type Currency, type ExpansionPlan, type Rate } from "./model";
import { sampleExpansion } from "./sample";
export const marketProofLimit = 8;
export type CostProof = { id: string; sale: string; on: string; cents: number; file: string; record: number; version: number };
export type MarketBasis = {
  rules: typeof marketBasisRules; ledger: typeof ledgerRules; currency: "TRY"; pin: BasisPin; head: number;
  product: string | null; lines: number; units: number; covered: number; total: number | null; unit: number | null;
  state: "recorded" | "missing" | "no-sales" | "negative"; proofCount: number; proof: CostProof[];
};
const divide = (n: bigint, denominator: bigint) => Number((n + denominator / 2n) / denominator);
export function marketBasis(book: LedgerBook<StoredRow>, pin: BasisPin, head: number): MarketBasis {
  const cohort = salesIn(book, pin.scope).filter(({ event }) => event.sku === pin.sku);
  const { costsBySale, costs } = saleCostRecords(book, new Set(cohort.map(({ event }) => keyOf(event))), pin.scope.to);
  const units = cohort.reduce((sum, { event }) => sum + event.units, 0);
  const total = costs.length ? [...costsBySale.values()].reduce((sum, cents) => sum + cents, 0) : null;
  const covered = costsBySale.size;
  const state = !units ? "no-sales" : covered !== cohort.length || total === null ? "missing" : [...costsBySale.values()].some((cost) => cost < 0) ? "negative" : "recorded";
  // Explicit recorded zero can be used. Partial cost and no sale are never treated as zero.
  const unit = state === "recorded" ? divide(BigInt(total!), BigInt(units)) : null;
  const proof: CostProof[] = costs.sort(sourceSort).slice(0, marketProofLimit).flatMap(({ event, origin, version }) => event.kind === "charge" && event.saleId ? [{ id: event.id, sale: event.saleId, on: event.date, cents: event.amount, file: origin.file, record: origin.row, version }] : []);
  return { rules: marketBasisRules, ledger: ledgerRules, currency: "TRY", pin, head, product: cohort.at(-1)?.event.product ?? null,
    lines: cohort.length, units, covered, total, unit, state, proofCount: costs.length, proof };
}

export type AppliedCost = Pick<ExpansionPlan, "cost" | "base" | "on"> & { basis: BasisSnapshot };
export function applyMarketCost(basis: MarketBasis, base: Currency, on: string, rate: Rate | null): AppliedCost {
  if (basis.state !== "recorded" || basis.total === null || basis.covered !== basis.lines) throw new Error("Tam maliyet dayanağı olmadan bu tutar plana taşınmaz.");
  if (!Object.prototype.hasOwnProperty.call(currencies, base)) throw new Error("Geçerli bir rapor para birimi seçin.");
  const day = planDay(on, "Plan günü"), b = readBasisSnapshot({ rules: marketBasisRules, pin: basis.pin, lines: basis.lines, units: basis.units, totalTry: basis.total, rate });
  return { cost: basisCost(b, base, day), base, on: day, basis: b };
}

export function matchesSnapshot(data: MarketBasis, basis: BasisSnapshot) {
  return data.state === "recorded" && data.rules === basis.rules && basisParams(data.pin).toString() === basisParams(basis.pin).toString()
    && data.total === basis.totalTry && data.units === basis.units && data.lines === basis.lines && data.covered === basis.lines;
}

export function startLinkedPlan(basis: MarketBasis, applied: AppliedCost, syntheticTemplate: boolean, owner?: string) {
  // Never reinterpret a TRY budget as another base, or mix synthetic markets with private COGS.
  const template = !owner && syntheticTemplate && applied.base === "TRY";
  const start = template ? sampleExpansion() : newPlan(applied.base, applied.on);
  const product = (basis.product ?? basis.pin.sku).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, " ").trim().slice(0, 46).replace(/[\p{Cs}]$/u, "").trimEnd();
  return readPlan({ ...start, ...applied, ...(owner && { owner }), title: `${product || basis.pin.sku.slice(0, 46)} · Pazar planı`, sku: basis.pin.sku,
    // Assumptions are examples; selection and evidence must be made for this SKU.
    selected: [], markets: start.markets.map((market) => ({ ...market, proofs: emptyProofs() })) });
}
