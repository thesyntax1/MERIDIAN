import type { ChannelFilter } from "../commerce";
import type { ImportReceipt, LedgerKind, LedgerRange, StoredRow } from "./model";
import type { ProfitChannel, ProfitEvidence, ProfitSku, ProfitTotals } from "./profit";
import type { BatchStatus, BatchSummary, OpenCash, SourceDifference, reconcileLedger } from "./reconcile";

export type LedgerScope = LedgerRange & { version: number; channel: ChannelFilter };
export type Page<T> = { items: T[]; page: number; pages: number; count: number };
export type LedgerView = {
  scope: LedgerScope; head: number; bounds: LedgerRange; eventCount: number; rules: string;
  history: ImportReceipt[]; selectedReceipt: ImportReceipt | null;
  profit: { totals: ProfitTotals; channels: ProfitChannel[]; skus: Page<ProfitSku>; focusSku: string | null; focusRecords: Page<ProfitEvidence<StoredRow>> | null };
  cash: { totals: ReturnType<typeof reconcileLedger>["totals"]; batches: Page<BatchSummary>; open: Page<OpenCash<StoredRow>>; status: BatchStatus | "all" };
};
export type EvidenceRow = { role: "batch" | "source"; row: StoredRow };
export type LedgerEvidence = { scope: LedgerScope; summary: BatchSummary; lines: Page<SourceDifference>; rows: Page<EvidenceRow> };
export type LedgerPreview = {
  baseVersion: number; digest: string; added: number; duplicates: number; afterEvents: number;
  byKind: Record<LedgerKind, number>; affected: BatchSummary[]; affectedCount: number; through: string;
};
export type LedgerImportResult = { version: number; receipt: ImportReceipt | null; duplicates: number };
