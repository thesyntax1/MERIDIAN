import { channels, type Channel, type ChannelFilter } from "../../lib/commerce";
import type { LedgerEvidence, LedgerScope, LedgerView } from "../../lib/ledger/contracts";
import { batchEvidence } from "../../lib/ledger/evidence";
import { batchCsv, evidenceCsv, openCsv, profitCsv } from "../../lib/ledger/export";
import { groupKey, identifierPattern, isLedgerDate, maxLedgerEvents } from "../../lib/ledger/model";
import { calculateProfit } from "../../lib/ledger/profit";
import { batchStatuses, reconcileLedger, type BatchStatus } from "../../lib/ledger/reconcile";
import { makeLedgerEvidence, makeLedgerView } from "../../lib/ledger/view";
import { ServiceError, type SessionIdentity } from "../auth";
import type { Query } from "../database";
import { ledgerHead, ledgerHistory, validatedBook } from "./store";

function integer(filters: URLSearchParams, name: string, fallback: number, min = 1) {
  const value = filters.get(name);
  if (value === null) return fallback;
  if (!/^\d{1,5}$/.test(value) || Number(value) < min || Number(value) > maxLedgerEvents) throw new ServiceError(400, "Geçerli bir sürüm veya sayfa numarası seçin.");
  return Number(value);
}
function statusOf(filters: URLSearchParams) {
  const status = (filters.get("status") ?? "all") as "all" | BatchStatus;
  if (status !== "all" && !batchStatuses.includes(status)) throw new ServiceError(400, "Geçerli bir hakediş durumu seçin.");
  return status;
}

async function reportBook(db: Query, identity: SessionIdentity, filters: URLSearchParams, pinned: boolean) {
  if (pinned && (!filters.has("version") || !filters.has("from") || !filters.has("to") || !filters.has("channel"))) throw new ServiceError(400, "Rapor için ekrandaki sürüm, tarih ve kanal gerekli.");
  const head = await ledgerHead(db, identity);
  const version = integer(filters, "version", head, 0);
  if (version > head) throw new ServiceError(404, "Finans defteri sürümü bulunamadı.");
  const channel = (filters.get("channel") ?? "all") as ChannelFilter;
  if (channel !== "all" && !channels.includes(channel)) throw new ServiceError(400, "Geçerli bir kanal seçin.");
  const book = await validatedBook(db, identity, version);
  const today = new Date().toISOString().slice(0, 10);
  const bounds = { from: book.rows[0]?.event.date ?? today, to: book.rows[book.rows.length - 1]?.event.date ?? today };
  const from = filters.get("from") ?? bounds.from, to = filters.get("to") ?? bounds.to;
  if (!isLedgerDate(from) || !isLedgerDate(to) || from > to) throw new ServiceError(400, "Başlangıç ve kesim tarihleri geçerli ve sıralı olmalı.");
  const scope: LedgerScope = { version, from, to, channel };
  return { book, head, bounds, scope };
}

export async function readLedgerView(db: Query, identity: SessionIdentity, filters: URLSearchParams): Promise<LedgerView> {
  const status = statusOf(filters), sku = filters.get("sku") ?? undefined;
  if (sku !== undefined && !identifierPattern.test(sku)) throw new ServiceError(400, "Geçerli bir SKU seçin.");
  const batchPage = integer(filters, "batchPage", 1), openPage = integer(filters, "openPage", 1), skuPage = integer(filters, "skuPage", 1), skuRecordPage = integer(filters, "skuRecordPage", 1);
  const { book, head, bounds, scope } = await reportBook(db, identity, filters, false);
  const { history, selectedReceipt } = await ledgerHistory(db, identity, head, scope.version);
  return makeLedgerView(book, scope, { head, bounds, history, selectedReceipt, status, sku, batchPage, openPage, skuPage, skuRecordPage });
}

function getBatch(book: Awaited<ReturnType<typeof reportBook>>["book"], scope: LedgerScope, filters: URLSearchParams) {
  const id = filters.get("batch"), channel = filters.get("batchChannel") as Channel;
  if (!id || !identifierPattern.test(id) || !channels.includes(channel)) throw new ServiceError(400, "Geçerli bir hakediş ve kanal seçin.");
  const batch = reconcileLedger(book, scope, scope.channel).batches.get(groupKey(channel, id));
  if (!batch) throw new ServiceError(404, "Hakediş seçilen sürüm ve tarihlerde bulunamadı.");
  return batch;
}

export async function readLedgerEvidence(db: Query, identity: SessionIdentity, filters: URLSearchParams): Promise<LedgerEvidence> {
  const sourcePage = integer(filters, "sourcePage", 1), recordPage = integer(filters, "recordPage", 1);
  const { book, scope } = await reportBook(db, identity, filters, true);
  const batch = getBatch(book, scope, filters);
  return makeLedgerEvidence(book, scope, batch, sourcePage, recordPage);
}

export async function exportLedger(db: Query, identity: SessionIdentity, filters: URLSearchParams) {
  const kind = filters.get("report");
  if (kind !== "profit" && kind !== "batches" && kind !== "evidence" && kind !== "open") throw new ServiceError(400, "Geçerli bir rapor türü seçin.");
  const { book, scope } = await reportBook(db, identity, filters, true);
  let text: string;
  if (kind === "profit") text = profitCsv(scope, calculateProfit(book, scope, scope.channel));
  else if (kind === "evidence") {
    const batch = getBatch(book, scope, filters);
    text = evidenceCsv(scope, batch, batchEvidence(book, batch, scope.to));
  } else {
    const { batches, open } = reconcileLedger(book, scope, scope.channel);
    if (kind === "open") text = openCsv(scope, open);
    else {
      const status = statusOf(filters);
      text = batchCsv(scope, [...batches.values()].map(({ summary }) => summary).filter((batch) => status === "all" || status === batch.status));
    }
  }
  return { text, name: `meridian-${kind}-v${scope.version}-${scope.to}.csv`, version: scope.version };
}
