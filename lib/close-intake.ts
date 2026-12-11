import { casePattern, laneCodes, type ReviewLocation, type ReviewScope } from "./command/model";
import { CsvSyntaxError, csvLimit, readCsvHeader } from "./csv";
import { describeLedgerIssue } from "./customer-errors";
import type { LedgerImportResult, LedgerPreview } from "./ledger/contracts";
import { matchesLedgerHeader, readLedgerFile, validLedgerFilename } from "./ledger/input";
import { isLedgerDate, LedgerError, ledgerKinds, maxLedgerEvents, maxPackageBytes, maxPackageEvents, type LedgerFile, type LedgerKind } from "./ledger/model";
import type { BatchSummary } from "./ledger/reconcile";

export type ImportPayout = ReviewScope & Pick<BatchSummary, "id" | "channel" | "status">;
export type IntakePreview = Pick<LedgerPreview, "baseVersion" | "digest" | "added" | "duplicates" | "afterEvents" | "byKind" | "affectedCount"> & { payout?: ImportPayout | null };
export type IntakeResult = { message: string; payoutHref?: string };
export type CsvSelection = { name: string; csv: string | null };
export type DropIssue = { message: string; record?: number; field?: string };
export type DropEntry = { name: string; kind: LedgerKind | null; records: number | null; issue?: DropIssue };
export type DropReview = { entries: DropEntry[]; files: LedgerFile[] | null; issue?: string };

const bytes = new TextEncoder();
const templateIssue = "Header not recognized. Use an exact Meridian CSV template; columns and their order must match.";

/** Inspect file type and syntax only; cross-record rules and the current basis still need a separate validation. */
export function inspectCloseFiles(inputs: readonly CsvSelection[], allow?: (csv: string) => boolean): DropReview {
  if (!inputs.length || inputs.length > ledgerKinds.length) return { entries: [], files: null, issue: "Select one to six CSV files." };
  const sizes = inputs.map(({ csv }) => csv === null ? 0 : bytes.encode(csv).byteLength);
  if (sizes.some((n) => n > csvLimit) || sizes.reduce((sum, n) => sum + n, 0) > maxPackageBytes) return { entries: [], files: null, issue: "Use at most 580 KB per file and 1.4 MB per selection." };
  const files: LedgerFile[] = [];
  const entries = inputs.map(({ name, csv }): DropEntry => {
    const row: DropEntry = { name, kind: null, records: null };
    if (!validLedgerFilename(name) || csv === null) return { ...row, issue: { message: "Choose a .csv file encoded as UTF-8, with a valid file name." } };
    let header: string[] | undefined;
    try { header = readCsvHeader(csv); }
    catch (error) { return { ...row, issue: { message: templateIssue, ...(error instanceof CsvSyntaxError ? { record: error.record } : {}) } }; }
    const kind = ledgerKinds.find((candidate) => matchesLedgerHeader(header, candidate));
    if (!kind) return { ...row, issue: { record: 1, message: templateIssue } };
    if (allow && !allow(csv)) return { ...row, kind, issue: { message: "This public practice accepts only the supplied synthetic statement. Do not use business files here." } };
    const file = { name: name.normalize("NFC"), kind, csv };
    try {
      const records = readLedgerFile(file).length;
      files.push(file);
      return { ...row, kind, records };
    } catch (error) {
      if (!(error instanceof LedgerError)) throw error;
      const { error: message, location } = describeLedgerIssue(error);
      return { ...row, kind, issue: { message, record: location?.row, field: location?.field } };
    }
  });
  const counts = new Map<LedgerKind, number>();
  for (const { kind } of entries) if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  for (const entry of entries) {
    if (entry.kind && counts.get(entry.kind)! > 1 && !entry.issue) entry.issue = { message: "More than one file matched this type. Keep one file per template and select the set again." };
  }
  const issue = entries.reduce((sum, row) => sum + (row.records ?? 0), 0) > maxPackageEvents ? "Use at most 8,000 data records per selection." : undefined;
  return { entries, files: issue || entries.some((entry) => entry.issue) ? null : files, issue };
}

/** Result order comes from the ledger's reconciliation severity order. Never route to an unrelated batch. */
export function payoutAfterImport(affected: readonly BatchSummary[], added: number, version: number, to: string): ImportPayout | null {
  const batch = added > 0 ? affected.find(({ status }) => status !== "amounts_equal") : undefined;
  if (!batch) return null;
  const { id, status, channel } = batch;
  return { key: `recovery:${laneCodes[channel]}:${id}`, version, to, id, channel, status };
}
export type ImportLink = { workspace: string; review: ReviewLocation };
const workspacePattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const importPayoutHref = ({ key, version, to }: ReviewScope, workspace: string) =>
  `/workspace/command?${new URLSearchParams({ review: key, version: String(version), to, workspace })}`;

/** A replay has no receipt. Only the exact reviewed package committed to the next version gets a link. */
export function approvedPayoutHref(proof: IntakePreview, saved: LedgerImportResult, workspace: string) {
  const { payout, baseVersion, digest, added } = proof, { receipt, version } = saved;
  if (!payout || !receipt || payout.version !== version || version !== baseVersion + 1 ||
    receipt.version !== version || receipt.digest !== digest || receipt.count !== added) return undefined;
  return importPayoutHref(payout, workspace);
}

/** This workspace value is a stale-link precondition only; the review API still gets identity from the session. */
export function readImportLink(values: Record<string, string | string[] | undefined>, today: string): ImportLink | "invalid" | null {
  const names = ["review", "version", "to", "workspace"];
  if (!names.some((k) => Object.hasOwn(values, k))) return null;
  const { review: key, version, to, workspace } = values;
  if (Object.keys(values).some((k) => !names.includes(k)) || typeof key !== "string" || !casePattern.test(key) ||
    typeof version !== "string" || !/^[1-9]\d{0,4}$/.test(version) || Number(version) > maxLedgerEvents ||
    typeof to !== "string" || !isLedgerDate(to) || to > today || typeof workspace !== "string" || !workspacePattern.test(workspace)) return "invalid";
  return { workspace, review: { key, version: Number(version), to, linePage: 1, proofPage: 1 } };
}
