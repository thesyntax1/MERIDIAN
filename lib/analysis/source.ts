import type { ChannelFilter } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { compareText, eventKey, keyOf, refundDirection, type LedgerEvent, type LedgerKind, type LedgerRange, type StoredRow } from "../ledger/model";
import { recordedImpact } from "../ledger/profit";

export const matchesChannel = (event: LedgerEvent, channel: ChannelFilter) => channel === "all" || event.channel === channel;
export const inPeriod = (date: string, period: LedgerRange) => date >= period.from && date <= period.to;
export const sourceSort = (a: StoredRow, b: StoredRow) => compareText(b.event.date, a.event.date) || compareText(keyOf(a.event), keyOf(b.event));

export const eventName: Record<LedgerKind, string> = { sale: "Satış", refund: "İade", charge: "Gider / kesinti", allocation: "Hakediş dağıtımı", statement: "Ekstre", transfer: "Banka hareketi" };
export function faceAmount(event: LedgerEvent) {
  if (event.kind === "sale") return event.gross - event.discount;
  if (event.kind === "refund") return refundDirection(event) * event.amount || 0;
  return event.amount;
}
export function sourceRecord(book: LedgerBook<StoredRow>, row: StoredRow, impact = recordedImpact(row.event)) {
  const event = row.event;
  const anchor = event.kind === "sale" ? row : (event.kind === "refund" || event.kind === "charge") && event.saleId ? book.byKey.get(eventKey("sale", event.channel, event.saleId)) : undefined;
  const sale = anchor?.event.kind === "sale" ? { ...anchor.event, version: anchor.version, origin: anchor.origin } : null;
  return { row, sale, impact };
}
export type AnalysisSource = ReturnType<typeof sourceRecord>;
