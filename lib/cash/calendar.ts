import { addDays } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { compareText, groupKey, type InputRow } from "../ledger/model";
import { reconcileLedger } from "../ledger/reconcile";
import { cashRules, type BalanceDay, type CashDecision, type CashFlow, type CashLine, type CashLineState, type CashReport, type CashSettings, type PayoutBasis, type PaymentRoom, type PurchaseBasis, type ScheduleBasis, type ScheduleLine } from "./model";
import { cashPosition, closeCashDays, type CashDayFlows } from "./position";

const payoutKey = (p: { channel: PayoutBasis["channel"]; batch: string }) => groupKey(p.channel, p.batch);
function payoutEvidence<T extends InputRow>(book: LedgerBook<T>, asOf: string) {
  const statement = reconcileLedger(book, { from: "2000-01-01", to: asOf }, "all");
  return new Map([...statement.batches].map(([key, { summary: { id, channel, firstDate, status, posted, bank } }]) => [key, {
    channel, batch: id, from: firstDate, status, posted, bank,
    eligible: posted === null || (bank !== null && bank < 0) ? null : Math.max(0, posted - (bank ?? 0)),
  } satisfies PayoutBasis]));
}
function payoutBlock(reason: PayoutBasis | null, future: number): CashLineState | null {
  if (!reason) return "unknown_batch";
  if (reason.posted === null) return "missing_statement";
  if (reason.posted <= 0) return "nonpositive_statement";
  if (reason.bank !== null && reason.bank < 0) return "negative_bank";
  if (!reason.eligible) return "fully_received";
  // Do not silently choose which installment to count if their sum exceeds the recorded open amount.
  return future > reason.eligible ? "exceeds_balance" : null;
}

/** End-of-day feasibility for one payment date. Restore the basket first, then test each alternative date. */
function paymentRoom(settings: CashSettings, days: BalanceDay[], purchase: PurchaseBasis, track: "base" | "stress"): PaymentRoom {
  const beforePurchase = days.map((d) => (track === "base" ? d.baseBalance : d.stressBalance) + (d.date >= purchase.due ? purchase.cost : 0));
  const minimumFrom = [...beforePurchase];
  for (let i = minimumFrom.length - 2; i >= 0; i--) minimumFrom[i] = Math.min(minimumFrom[i], minimumFrom[i + 1]);
  let minimumBefore = settings.opening, limit: number | null = null, firstFit: string | null = null;
  for (const [i, { date }] of days.entries()) {
    const room = minimumBefore >= settings.floor ? Math.max(0, minimumFrom[i] - settings.floor) : null;
    if (date === purchase.due) limit = room;
    if (room !== null && room >= purchase.cost) firstFit ??= date;
    minimumBefore = Math.min(minimumBefore, beforePurchase[i]);
  }
  return { limit, firstFit };
}

export function buildCashCalendar<T extends InputRow>({ book, version, settings, schedule, file = null, purchase = null }: {
  book: LedgerBook<T>; version: number; settings: CashSettings; schedule: ScheduleLine[]; file?: ScheduleBasis | null; purchase?: PurchaseBasis | null;
}): CashReport {
  const { asOf, horizon, delay, rate } = settings;
  const first = addDays(asOf, 1), through = addDays(asOf, horizon);
  const evidence = payoutEvidence(book, asOf);
  let latestBank: string | null = null, futureBankRows = 0;
  for (const { event } of book.rows) if (event.kind === "transfer") {
    if (event.date > asOf) futureBankRows++;
    else latestBank = event.date;
  }
  const scheduled = new Map<string, number>();
  for (const line of schedule) if (line.kind === "payout" && line.due > asOf) {
    const key = payoutKey(line);
    scheduled.set(key, (scheduled.get(key) ?? 0) + line.amount);
  }
  const lines: CashLine[] = [...schedule];
  if (purchase) lines.push({ id: `purchase:${purchase.id}`, kind: "purchase", confidence: "committed", due: purchase.due,
    amount: purchase.cost, label: "Alım sepeti · varsayılan ödeme", record: null });
  const flow = (date: string, amount: number): CashFlow => ({ date, amount, inHorizon: date >= first && date <= through });
  const totals: CashReport["totals"] = { committed: 0, out: 0, blocked: 0, outside: 0, overduePayments: 0 };
  const rows: CashDecision[] = lines.sort((a, b) => compareText(a.due, b.due) || compareText(a.id, b.id)).map((line) => {
    const key = line.kind === "payout" ? payoutKey(line) : null;
    const basis = key ? evidence.get(key) ?? null : null;
    const past = line.due <= asOf;
    const out = line.kind === "payment" || line.kind === "purchase";
    const block = past && !out ? "past_due" : key ? payoutBlock(basis, scheduled.get(key) ?? 0) : null;
    if (block) { totals.blocked++; return { line, state: block, evidence: basis, base: null, stress: null }; }
    if (line.due > through) { totals.outside++; return { line, state: "outside", evidence: basis, base: null, stress: null }; }
    if (out) totals.out += line.amount;
    else if (line.confidence === "committed") totals.committed += line.amount;
    if (past) totals.overduePayments++;
    const base = flow(past ? first : line.due, out ? -line.amount : line.amount);
    const stress = line.confidence === "expected" ? flow(addDays(line.due, delay), Math.floor(line.amount * rate / 100)) : base;
    return { line, state: past ? "overdue_payment" : "included", evidence: basis, base, stress };
  });

  const dated = new Map<string, CashDayFlows>();
  const flows = Array.from({ length: horizon }, (_, i): CashDayFlows => {
    const day = { date: addDays(asOf, i + 1), committed: 0, baseExpected: 0, stressExpected: 0, out: 0 };
    dated.set(day.date, day);
    return day;
  });
  for (const { base, stress, line } of rows) {
    if (!base?.inHorizon || !stress) continue;
    const b = dated.get(base.date)!;
    if (base.amount < 0) b.out -= base.amount;
    else if (line.confidence === "committed") b.committed += base.amount;
    else {
      b.baseExpected += base.amount;
      if (stress.inHorizon) dated.get(stress.date)!.stressExpected += stress.amount;
    }
  }
  const calendar = closeCashDays(settings.opening, flows);

  let eligible = 0, unscheduled = 0;
  const undated = [...evidence].flatMap(([key, basis]) => {
    if (!basis.eligible) return [];
    const specified = scheduled.get(key) ?? 0;
    const open = basis.eligible - (specified > basis.eligible ? 0 : specified);
    eligible += basis.eligible;
    unscheduled += open;
    return open ? [{ ...basis, undated: open }] : [];
  }).sort((a, b) => b.undated - a.undated || compareText(payoutKey(a), payoutKey(b)));
  return {
    rules: cashRules, settings, through, ledger: { version, latestBank, futureBankRows }, purchase, file, rows, calendar,
    paymentRoom: purchase && purchase.due >= first && purchase.due <= through && purchase.cost > 0 ? { base: paymentRoom(settings, calendar, purchase, "base"), stress: paymentRoom(settings, calendar, purchase, "stress") } : null,
    totals, tracks: { base: cashPosition(settings, calendar, "base"), stress: cashPosition(settings, calendar, "stress") },
    exposure: { eligible, unscheduled, count: undated.length, examples: undated.slice(0, 20) },
  };
}

export function freshCalendar(report: CashReport, head: number, inventory: string | null) {
  return head === report.ledger.version && report.ledger.futureBankRows === 0 && (!report.purchase || report.purchase.revision === inventory);
}
