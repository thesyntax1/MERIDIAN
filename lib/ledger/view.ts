import type { LedgerBook } from "./book";
import type { LedgerEvidence, LedgerScope, LedgerView, Page } from "./contracts";
import { batchEvidence } from "./evidence";
import { ledgerRules, type ImportReceipt, type LedgerRange, type StoredRow } from "./model";
import { calculateProfit, skuProfitEvidence } from "./profit";
import { reconcileLedger, type Batch, type BatchStatus } from "./reconcile";

export function paginate<T>(items: T[], requested: number, size = 20): Page<T> {
  const count = items.length, pages = Math.max(1, Math.ceil(count / size)), page = Math.min(pages, Math.max(1, requested));
  return { items: items.slice((page - 1) * size, page * size), page, pages, count };
}
type ViewOptions = {
  head: number; bounds: LedgerRange; history: ImportReceipt[]; selectedReceipt: ImportReceipt | null;
  status: BatchStatus | "all"; sku?: string; batchPage: number; openPage: number; skuPage: number; skuRecordPage?: number;
};
export function makeLedgerView(book: LedgerBook<StoredRow>, scope: LedgerScope, options: ViewOptions): LedgerView {
  const { status, sku, batchPage, openPage, skuPage, skuRecordPage = 1, ...meta } = options;
  const { batches, open, totals } = reconcileLedger(book, scope, scope.channel);
  const { skus, ...profit } = calculateProfit(book, scope, scope.channel);
  const selected = [...batches.values()].map(({ summary }) => summary).filter((batch) => status === "all" || status === batch.status);
  return {
    ...meta, scope, eventCount: book.rows.length, rules: ledgerRules,
    profit: { ...profit, skus: paginate(sku ? skus.filter((row) => row.sku === sku) : skus, skuPage), focusSku: sku ?? null, focusRecords: sku ? paginate(skuProfitEvidence(book, scope, scope.channel, sku), skuRecordPage, 12) : null },
    cash: { totals, batches: paginate(selected, batchPage), open: paginate(open, openPage), status },
  };
}

export function makeLedgerEvidence(book: LedgerBook<StoredRow>, scope: LedgerScope, batch: Batch<StoredRow>, sourcePage: number, recordPage: number): LedgerEvidence {
  return { scope, summary: batch.summary, lines: paginate(batch.lines, sourcePage, 12), rows: paginate(batchEvidence(book, batch, scope.to), recordPage, 12) };
}
