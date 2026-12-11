import type { LedgerBook } from "./book";
import { compareText, eventKey, keyOf, type InputRow } from "./model";
import type { Batch } from "./reconcile";

export function* walkBatchEvidence<Row extends InputRow>(book: LedgerBook<Row>, rows: readonly Row[], asOf: string) {
  const queue = rows.filter((row) => row.event.date <= asOf).map((row) => ({ role: "batch" as "batch" | "source", row }));
  const visible = new Set(queue.map(({ row }) => keyOf(row.event)));
  function visit(key: string) {
    if (visible.has(key)) return;
    const row = book.byKey.get(key);
    if (!row || row.event.date > asOf) return;
    visible.add(key);
    queue.push({ role: "source", row });
  }
  for (const item of queue) {
    yield item;
    const { row: { event } } = item;
    if ((event.kind === "allocation" || event.kind === "statement") && event.sourceId && event.sourceKind) {
      visit(eventKey(event.sourceKind, event.channel, event.sourceId));
      if (event.kind === "allocation" && event.reverses) visit(eventKey("allocation", event.channel, event.reverses));
    }
    if (event.kind === "refund" || event.kind === "charge") {
      if (event.saleId) visit(eventKey("sale", event.channel, event.saleId));
      if (event.kind === "refund" && event.reverses) visit(eventKey("refund", event.channel, event.reverses));
    }
  }
}

export function batchEvidence<Row extends InputRow>(book: LedgerBook<Row>, batch: Batch<Row>, asOf: string) {
  return [...walkBatchEvidence(book, batch.rows, asOf)].sort((a, b) => compareText(a.role, b.role) || compareText(a.row.event.date, b.row.event.date) || compareText(keyOf(a.row.event), keyOf(b.row.event)));
}
