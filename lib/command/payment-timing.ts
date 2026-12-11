import type { CashReport, ScheduleLine } from "../cash/model";
import { cashPosition, closeCashDays } from "../cash/position";
import { isLedgerDate } from "../ledger/model";
import { CommandError } from "./model";

export type PaymentDateMove = { id: string; to: string };

/** Only scheduled payments that have not passed and can still move within this window. */
export function movablePayments(report: CashReport, today: string) {
  return report.rows.flatMap(({ line, state, base }) =>
    line.kind === "payment" && state === "included" && base?.inHorizon && line.due >= today && line.due < report.through ? [line] : []);
}

function resolveMove(report: CashReport, today: string, move: PaymentDateMove) {
  const payment = movablePayments(report, today).find((line) => line.id === move.id);
  if (!payment) throw new CommandError("Choose an upcoming scheduled payment that can move within the forecast window.");
  if (!isLedgerDate(move.to) || move.to <= payment.due || !report.calendar.some(({ date }) => date === move.to)) {
    throw new CommandError("Choose a later date inside the same forecast window.");
  }
  return payment;
}

/** Change only the payment day. Do not re-evaluate, add, or drop a receipt or obligation. */
export function comparePaymentTiming(report: CashReport, today: string, move: PaymentDateMove) {
  const payment = resolveMove(report, today, move);
  const { settings } = report;
  const onDate = (to: string) => closeCashDays(settings.opening, report.calendar.map((day) => ({
    ...day, out: day.out + (day.date === to ? payment.amount : 0) - (day.date === payment.due ? payment.amount : 0),
  })));
  const calendar = onDate(move.to);
  const tracks = { base: cashPosition(settings, calendar, "base"), stress: cashPosition(settings, calendar, "stress") };
  // The window has at most 60 days. Check the whole window, not just the balance on the proposed day.
  const firstWithinBuffer = settings.opening >= settings.floor ? report.calendar.find(({ date }) =>
    date > payment.due && (date === move.to ? calendar : onDate(date)).every((d) => d.baseBalance >= settings.floor && d.stressBalance >= settings.floor))?.date ?? null : null;
  return { payment, calendar, tracks, firstWithinBuffer };
}

/** A draft must retain every leg of the trial. The English editor cannot carry a linked stock basket. */
export function paymentTimingSchedule(report: CashReport, today: string, move: PaymentDateMove): ScheduleLine[] {
  if (report.purchase) throw new CommandError("Open a plan without a linked stock payment to carry a timing change into an English draft.");
  const payment = resolveMove(report, today, move);
  return report.rows.flatMap(({ line }) => line.kind === "purchase" ? [] : [{ ...line, due: line.id === payment.id ? move.to : line.due }]);
}
