import { customerChannels, enDate, enMoney } from "../customer";
import type { LedgerBook } from "../ledger/book";
import { batchEvidence, walkBatchEvidence } from "../ledger/evidence";
import { compareText, eventKey, keyOf, ledgerRules, type ChargeCategory, type LedgerEvent, type StoredRow } from "../ledger/model";
import { reconcileLedger, type Batch, type BatchSummary, type LineIssue } from "../ledger/reconcile";
import { paginate } from "../ledger/view";
import { commandRules, laneCodes, type RecoveryCase, type RecoveryFilter, type RecoverySummary, type ReviewDetail, type ReviewLine, type ReviewLocation, type ReviewReason, type ReviewRecord, type Signal } from "./model";
import { matchesStatementLine, statementBridge, statementBridgeRules, statementCsv, statementLineNote, statementResidualNote } from "./statement-lines";

const lineMessages: Record<LineIssue, string> = {
  unlinked: "Statement row is not linked", unknown_source: "Source record is missing", before_source: "Statement predates its source",
  missing_allocation: "No matching allocation", missing_statement_line: "No matching statement line", amount_diff: "Amount differs from allocation",
};
const labels: Record<LedgerEvent["kind"], string> = { sale: "Sale", refund: "Refund", charge: "Fee / cost", allocation: "Allocation", statement: "Statement", transfer: "Bank observation" };
const chargeReasons: Record<ChargeCategory, string> = {
  commission: "Commission", shipping: "Shipping", advertising: "Advertising", cogs: "Product cost", tax: "Recorded taxes",
  operating: "Other costs", reserve: "Reserves", withholding: "Withholding",
};
const unmatched = "Unmatched or incomplete lines";
const reviewPage = 12;
// Net groups partition the same normalized comparisons as the signed bridge, not alleged causes.
function reviewReasons(lines: ReviewLine[]) {
  const groups = new Map<string, ReviewReason>();
  for (const { group: label, delta } of lines) {
    if (delta === null) continue;
    const row = groups.get(label) ?? { label, lines: 0, delta: 0 };
    row.lines++; row.delta += delta;
    groups.set(label, row);
  }
  return [...groups.values()].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || compareText(a.label, b.label));
}
function amount(e: LedgerEvent) { return e.kind === "sale" ? e.gross - e.discount : e.amount; }
function orderFor(book: LedgerBook<StoredRow>, event: LedgerEvent | undefined, to: string, chain = true): string | null {
  if (!event || event.date > to) return null;
  if (event.kind === "sale") return event.orderId;
  if ((event.kind === "refund" || event.kind === "charge") && event.saleId) return orderFor(book, book.byKey.get(eventKey("sale", event.channel, event.saleId))?.event, to, false);
  if (chain && (event.kind === "allocation" || event.kind === "statement") && event.sourceKind && event.sourceId) return orderFor(book, book.byKey.get(eventKey(event.sourceKind, event.channel, event.sourceId))?.event, to, false);
  return null;
}
function reference(e: LedgerEvent | undefined, id: string | undefined) {
  return e ? `${e.kind === "charge" ? `${e.category} fee / cost` : labels[e.kind]} · ${e.id}` : id ? `Unverified reference · ${id}` : "Unlinked statement";
}
export function recoveryCases(book: LedgerBook<StoredRow>, version: number, to: string) {
  const { batches, totals } = reconcileLedger(book, { from: book.rows[0]?.event.date ?? to, to }, "all");
  const entries = new Map<string, { item: RecoveryCase; batch: Batch<StoredRow> }>();
  for (const batch of batches.values()) {
    const s = batch.summary;
    if (s.status === "amounts_equal") continue;
    const key = `recovery:${laneCodes[s.channel]}:${s.id}`;
    const shortfall = (s.platformDelta ?? 0) < 0 || (s.bankDelta ?? 0) < 0;
    const missing = s.expected === null || s.posted === null || s.bank === null;
    const impact = Math.max(Math.abs(s.platformDelta ?? 0), Math.abs(s.bankDelta ?? 0)) || null;
    entries.set(key, { batch, item: { ...s, key, version, to, shortfall, missing, reviewRows: s.unresolvedLines > 0, impact } });
  }
  const items = [...entries.values()].map((e) => e.item);
  const summary: RecoverySummary = {
    cases: items.length, comparablePlatform: totals.comparablePlatform, comparableBank: totals.comparableBank,
    platformBelow: totals.comparablePlatform ? totals.platformBelow : null, bankBelow: totals.comparableBank ? totals.bankBelow : null,
    missing: items.filter((e) => e.missing).length, rowReview: items.filter((e) => e.reviewRows).length,
  };
  return { items, entries, summary };
}
export function recoveryItems(items: RecoveryCase[], filter: RecoveryFilter, page: number) {
  return paginate(items.filter((x) => filter === "all" || (filter === "shortfall" ? x.shortfall : filter === "missing" ? x.missing : x.reviewRows)), page, 8);
}
export function reviewChecks(item: BatchSummary) {
  return [
    ...(item.expected === null ? ["Add valid allocations before assessing what the platform was expected to pay."] : []),
    ...(item.posted === null ? ["Obtain the independent platform statement for this batch."] : []),
    ...(item.bank === null ? ["Check the independent bank record. A platform-paid label does not establish receipt."] : []),
    ...(item.platformDelta ? ["Compare the referenced sales, fee categories, refunds and unlinked statement rows with the original statement and fee terms."] : []),
    ...(item.bankDelta ? ["Check split transfers, reversals and the payout reference against the bank record. Do not add this difference to the platform-stage difference."] : []),
    ...(item.unresolvedLines ? ["Resolve mismatched or missing source links even if the totals balance. File records show evidence, not a confirmed cause."] : []),
  ];
}
export function recoverySignal(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>): Signal {
  const title = item.shortfall ? "Review a payout shortfall" : item.impact !== null ? "Explain a payout difference" : item.missing ? "Complete payout evidence" : "Review unmatched payout lines";
  return { task: {
    key: item.key, source: { type: "recovery", key: item.key, version: item.version, to: item.to }, title,
    subject: `${customerChannels[item.channel]} · ${item.id}`, why: item.impact !== null ? "Two recorded stages disagree. The difference is not a confirmed loss or recovery." : "Amounts alone do not establish which money reached the bank.",
    next: reviewChecks(item)[0], confidence: item.impact !== null ? "compared" : "missing", impact: item.impact,
    urgency: item.shortfall ? 19 : item.impact !== null ? 15 : 9, due: null,
  }, material: [ledgerRules, item.expected, item.posted, item.bank, item.unresolvedLines,
    [...walkBatchEvidence(book, batch.rows, item.to)].map(({ row }) => `${keyOf(row.event)}@${row.version}`).sort(compareText)] };
}
function reviewLines(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>): ReviewLine[] {
  return batch.lines.map(({ key, sourceKind, sourceId, expected, posted, delta, issues }) => {
    const e = book.byKey.get(key)?.event, source = e && e.date <= item.to ? e : undefined;
    const paired = !!source && expected !== null && posted !== null && !issues.includes("before_source");
    const group = !paired ? unmatched : source.kind === "charge" ? chargeReasons[source.category]
      : source.kind === "refund" ? "Refunds" : "Sales after seller discounts";
    return { key, sourceKind, sourceId, expected, posted, delta, paired, group,
      reference: reference(source, sourceId), order: orderFor(book, source, item.to), issues: issues.map((i) => lineMessages[i]) };
  });
}
function reviewData(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>) {
  const lines = reviewLines(book, item, batch);
  const records: ReviewRecord[] = batchEvidence(book, batch, item.to).map(({ row }) => ({ key: keyOf(row.event), kind: reference(row.event, undefined),
    reference: row.event.kind === "sale" ? `${row.event.orderId} / ${row.event.lineId} · ${row.event.sku}` : "sourceId" in row.event && row.event.sourceId ? `Source ${row.event.sourceId}` : "saleId" in row.event && row.event.saleId ? `Sale ${row.event.saleId}` : item.id,
    on: row.event.date, order: orderFor(book, row.event, item.to), amount: amount(row.event), origin: row.origin, version: row.version,
  }));
  const orders = [...new Set(records.flatMap((x) => x.order ? [x.order] : []))].sort(compareText);
  return { lines, records, orders, reasons: reviewReasons(lines), checks: reviewChecks(item) };
}
export function reviewDetail(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>, location: ReviewLocation): ReviewDetail {
  const { lines, records, orders, reasons, checks } = reviewData(book, item, batch);
  const lineFilter = location.lineFilter ?? "all";
  return { item, from: book.rows[0]?.event.date ?? item.to, reasons, statement: statementBridge(item, lines), lineFilter,
    lines: paginate(lines.filter((line) => matchesStatementLine(line, lineFilter)), location.linePage, reviewPage), records: paginate(records, location.proofPage, reviewPage),
    orders: orders.slice(0, 6), orderCount: orders.length, checks };
}
export function reviewStatementCsv(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>, source: "private" | "synthetic") {
  return statementCsv(item, reviewLines(book, item, batch), source);
}
export function reviewBrief(book: LedgerBook<StoredRow>, item: RecoveryCase, batch: Batch<StoredRow>, demo: boolean) {
  const { lines, records, orders, reasons, checks } = reviewData(book, item, batch);
  const { lower, higher, net, offset, counts } = statementBridge(item, lines);
  return ["MERIDIAN / PAYOUT REVIEW BRIEF", demo ? "SYNTHETIC EXAMPLE — not for submission" : "Review draft — Verify the originals before sharing.",
    `${customerChannels[item.channel]} · batch ${item.id} · ledger v${item.version} through ${item.to} · ${commandRules}`,
    "Amounts are TRY. Missing evidence is not zero. Differences are not verified errors, confirmed losses or recovered funds.", "",
    `Expected allocations: ${enMoney(item.expected)}`, `Platform statement: ${enMoney(item.posted)}`, `Bank observations: ${enMoney(item.bank)}`,
    `Statement minus expected: ${enMoney(item.platformDelta)}`, `Bank minus statement: ${enMoney(item.bankDelta)}`, "The two comparisons are not added.", "",
    `STATEMENT LINE BRIDGE — ${statementBridgeRules}`,
    ...(net === null ? ["Not comparable at this cutoff. Both expected allocations and the platform statement are needed."] : [
      `Lower total: ${enMoney(lower)} (${counts.lower} lines)`, `Higher total: ${enMoney(higher)} (${counts.higher} lines)`,
      `Net difference: ${enMoney(net)}`, `Offset on each side: ${enMoney(offset)}`,
    ]),
    `Unpaired or incomplete: ${counts.unpaired} of ${counts.all} lines`,
    ...(net !== null && counts.unpaired ? [statementResidualNote] : []), "",
    `Linked orders (${orders.length}): ${orders.join(", ") || "None linked"}`, "", "NEXT CHECKS", ...checks.map((v, i) => `${i + 1}. ${v}`), "",
    "STATEMENT DIFFERENCE BY SOURCE TYPE — net contributions, not confirmed causes",
    ...(reasons.length ? reasons.map(({ label, lines, delta }) => `${label}: ${enMoney(delta)} · ${lines} comparison lines`) : ["Not comparable at this cutoff."]), "",
    `SOURCE COMPARISONS (${lines.length})`, ...lines.map((x) => `${x.reference} · order ${x.order ?? "not linked"} · expected ${enMoney(x.expected)} · posted ${enMoney(x.posted)} · difference contribution ${enMoney(x.delta)} · ${statementLineNote(x)}`),
    "", `RECORD EVIDENCE (${records.length})`, ...records.map((r) => `${r.on} · ${r.kind} · ${r.reference}${r.order ? ` · order ${r.order}` : ""} · ${enMoney(r.amount)} · ${r.origin.file} record ${r.origin.row} (v${r.version})`),
    "", `Batch activity ${enDate(item.firstDate)} to ${enDate(item.lastDate)}. No dispute was sent and no ledger record was changed.`,
  ].join("\n") + "\n";
}
