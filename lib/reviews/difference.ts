import { eventName, inPeriod, sourceRecord, sourceSort, type AnalysisSource } from "../analysis/source";
import type { CloseCheck } from "../control/close";
import type { BatchAnchor } from "../control/query";
import type { LedgerBook } from "../ledger/book";
import type { LedgerScope, Page } from "../ledger/contracts";
import { chargeLabels, keyOf, type StoredRow } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { reviewBasis, type EvidenceRole } from "./basis";
import { differencePageSize, type ChangeFilter, type DifferenceOptions, type DifferencePins } from "./location";
import { ReviewError, type ReviewBasis, type ReviewFile } from "./model";

export const differenceRules = "DAYANAK-FARKI-TRY-1";
export type EvidenceChange = "imported" | "context";
export type DifferenceRecord = AnalysisSource & { change: EvidenceChange; reason: EvidenceRole; batch: BatchAnchor | null };
export type DifferenceMeasure = { key: "result" | "bank" | "costs" | "batches" | "batchReview" | "open" | "openCredits" | "openDebits"; unit: "try" | "count";
  before: number | null; after: number | null; delta: number | null };
export type CheckDifference = { before: CloseCheck; after: CloseCheck; changed: boolean };
export type ReviewDifference = {
  kind: "difference"; rules: typeof differenceRules; file: ReviewFile; pins: DifferencePins; basis: ReviewBasis; compared: ReviewBasis;
  state: "same" | "unrelated" | "changed"; counts: Record<ChangeFilter, number>; controls: CheckDifference[]; measures: DifferenceMeasure[];
  change: ChangeFilter; q: string; items: Page<DifferenceRecord>;
};

type Digest = (material: string) => string | Promise<string>;
type Anchor = { file: ReviewFile; basis: ReviewBasis };
export function differenceVersion(base: ReviewBasis, target: number) {
  if (target < base.scope.version) throw new ReviewError(400, "Karşılaştırılan defter sürümü sabit sürümden eski olamaz.");
  return target;
}

const metric = (key: DifferenceMeasure["key"], unit: DifferenceMeasure["unit"], before: number | null, after: number | null): DifferenceMeasure => ({
  key, unit, before, after, delta: before === null || after === null ? null : after - before,
});
function measures(a: ReviewBasis, b: ReviewBasis) {
  return [metric("result", "try", a.result, b.result), metric("bank", "try", a.bank, b.bank), metric("costs", "count", a.costsMissing, b.costsMissing),
    metric("batches", "count", a.batches, b.batches), metric("batchReview", "count", a.batchesToReview, b.batchesToReview), metric("open", "count", a.allocation.count, b.allocation.count),
    metric("openCredits", "try", a.allocation.credits, b.allocation.credits), metric("openDebits", "try", a.allocation.debits, b.allocation.debits)];
}
function prefix(book: LedgerBook<StoredRow>, version: number): LedgerBook<StoredRow> {
  // The ledger commit validates the append-only prefix at every import. Rebuild its lookup, not just its rows.
  const rows = book.rows.filter((r) => r.version <= version);
  return { rows, byKey: new Map(rows.map((r) => [keyOf(r.event), r])) };
}
function controls(a: ReviewBasis, b: ReviewBasis) {
  const byKey = new Map(b.checks.map((x) => [x.key, x]));
  return a.checks.map((before): CheckDifference => {
    const after = byKey.get(before.key);
    if (!after) throw mismatch();
    return { before, after, changed: before.state !== after.state || before.count !== after.count || before.amount !== after.amount };
  });
}
const mismatch = () => new ReviewError(409, "Sabit dayanak aynı kurallarla yeniden doğrulanamadı. Bu kıyas gösterilmedi.");
// jsonb does not preserve keys' order: compare the complete calculated summary as well as the digest.
const identity = (value: ReviewBasis) => JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);

/** Verify the complete saved summary and prove membership before projecting any downloadable view. */
export async function compareReviewCuts(book: LedgerBook<StoredRow>, basis: ReviewBasis, targetVersion: number, digest: Digest, savedTarget?: ReviewBasis) {
  const pinned = differenceVersion(basis, targetVersion), scope: LedgerScope = { ...basis.scope, version: pinned };
  const prior = reviewBasis(pinned === basis.scope.version ? book : prefix(book, basis.scope.version), basis.scope);
  if (identity({ ...prior.summary, digest: await digest(prior.material) }) !== identity(basis)) throw mismatch();
  const next = pinned === basis.scope.version ? prior : reviewBasis(book, scope);
  const compared: ReviewBasis = { ...next.summary, digest: pinned === basis.scope.version ? basis.digest : await digest(next.material) };
  if (savedTarget && identity(savedTarget) !== identity(compared)) throw mismatch();
  const previousKeys = new Set(prior.evidence.map(({ event }) => keyOf(event))), currentKeys = new Set(next.evidence.map(({ event }) => keyOf(event)));
  // Under these rules evidence membership can only grow for a fixed cutoff. Do not present a partial diff if this invariant fails.
  for (const key of previousKeys) if (!currentKeys.has(key)) throw mismatch();
  const additions = next.tagged.filter(({ row }) => !previousKeys.has(keyOf(row.event))).sort((a, b) => sourceSort(a.row, b.row));
  if ((basis.digest !== compared.digest) !== Boolean(additions.length)) throw mismatch();
  const state: ReviewDifference["state"] = additions.length ? "changed" : pinned === basis.scope.version ? "same" : "unrelated";
  return { compared: savedTarget ?? compared, state, controls: controls(basis, compared), measures: measures(basis, compared),
    additions: additions.map((a) => ({ ...a, change: a.row.version > basis.scope.version ? "imported" as const : "context" as const })) };
}

/** Compare precisely the evidence sets used by KONTROL-DOSYA-TRY-1, not all ledger additions. */
export async function reviewDifference(book: LedgerBook<StoredRow>, { file, basis }: Anchor, targetVersion: number, options: DifferenceOptions, digest: Digest, savedTarget?: ReviewBasis) {
  const { compared, state, controls, measures, additions } = await compareReviewCuts(book, basis, targetVersion, digest, savedTarget);
  const q = searchKey(options.q), counts = { all: additions.length, imported: 0, context: 0 }, filtered: DifferenceRecord[] = [];
  for (const { row, role, batch, change } of additions) {
    counts[change]++;
    if (options.change !== "all" && options.change !== change) continue;
    const e = row.event, source = sourceRecord(book, row);
    if (q && !searchKey([e.id, e.channel, e.kind, e.kind === "charge" ? chargeLabels[e.category] : eventName[e.kind], e.date, row.origin.file, "sourceId" in e && e.sourceId, "reverses" in e && e.reverses,
      source.sale?.id, source.sale?.sku, source.sale?.product, source.sale?.orderId, batch?.id].filter(Boolean).join(" ")).includes(q)) continue;
    filtered.push({ ...source, impact: inPeriod(e.date, compared.scope) ? source.impact : null, reason: role, batch, change });
  }
  const view = { kind: "difference", rules: differenceRules, file, pins: { id: options.id, revision: options.revision, target: options.target }, basis,
    compared, state, controls, measures, counts, change: options.change, q: options.q, items: paginate(filtered, options.page, differencePageSize) } satisfies ReviewDifference;
  return { view, filtered };
}
