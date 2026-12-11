import type { Channel } from "../commerce";
import type { BatchStatus } from "../ledger/reconcile";

export const cashRules = "CASH-CALENDAR-1";
export const cashHorizons = [14, 30, 60] as const;
export const cashDelays = [0, 3, 7, 14, 21] as const;
export const cashRates = [0, 50, 75, 100] as const;
export const maxScheduleRows = 1_200;
export const maxScheduleBytes = 320_000;
export const maxCalendarBodyBytes = 700_000;
export const maxCashDate = "2099-12-31";

export type CashSettings = {
  asOf: string;
  opening: number;
  floor: number;
  horizon: (typeof cashHorizons)[number];
  delay: (typeof cashDelays)[number];
  rate: (typeof cashRates)[number];
};
export type ScheduleFile = { name: string; csv: string };
export type ScheduleBasis = { name: string; sha256: string; count: number };
export type PurchaseInput = { plan: string; due: string };
export type PurchaseBasis = { id: string; revision: string; stockDate: string; due: string; cost: number; skuCount: number };
export type ScheduleLine = { id: string; due: string; amount: number; label: string; record: number } & (
  | { kind: "payout"; confidence: "expected"; channel: Channel; batch: string }
  | { kind: "receipt"; confidence: "committed" | "expected" }
  | { kind: "payment"; confidence: "committed" }
);
export type PurchaseLine = { kind: "purchase"; confidence: "committed"; id: string; due: string; amount: number; label: string; record: null };
export type CashLine = ScheduleLine | PurchaseLine;
export type PayoutBasis = { channel: Channel; batch: string; from: string; status: BatchStatus; posted: number | null; bank: number | null; eligible: number | null };
export const cashLineStates = ["included", "overdue_payment", "outside", "past_due", "unknown_batch", "missing_statement", "nonpositive_statement", "negative_bank", "fully_received", "exceeds_balance"] as const;
export type CashLineState = (typeof cashLineStates)[number];
export type CashFlow = { date: string; amount: number; inHorizon: boolean };
export type CashDecision = { line: CashLine; state: CashLineState; evidence: PayoutBasis | null; base: CashFlow | null; stress: CashFlow | null };
export type BalanceDay = { date: string; committed: number; baseExpected: number; stressExpected: number; out: number; baseBalance: number; stressBalance: number };
export type BalanceTrack = { closing: number; minimum: number; minDay: string; firstBelow: string | null; daysBelow: number; gap: number; expectedIn: number };
export type PaymentRoom = { limit: number | null; firstFit: string | null };
export type CashReport = {
  rules: typeof cashRules;
  settings: CashSettings;
  through: string;
  ledger: { version: number; latestBank: string | null; futureBankRows: number };
  purchase: PurchaseBasis | null;
  paymentRoom: { base: PaymentRoom; stress: PaymentRoom } | null;
  file: ScheduleBasis | null;
  calendar: BalanceDay[];
  tracks: { base: BalanceTrack; stress: BalanceTrack };
  rows: CashDecision[];
  exposure: { eligible: number; unscheduled: number; count: number; examples: (PayoutBasis & { undated: number })[] };
  totals: { committed: number; out: number; blocked: number; outside: number; overduePayments: number };
};
export type CashPreview = { report: CashReport; digest: string };
export type CashReceipt = { id: string; createdAt: string; digest: string; asOf: string; version: number; through: string; baseMin: number; stressMin: number };
export type SavedCalendar = CashPreview & { receipt: CashReceipt };
export type CashFocus = { id: string | null; revision: number };
export type PurchaseOption = { id: string; date: string; cost: number; createdAt: string };
export type CashView = { ledgerVersion: number; inventory: string | null; choices: PurchaseOption[]; focus: CashFocus; history: CashReceipt[]; selected: SavedCalendar | null };
export class CashInputError extends Error { constructor(message: string) { super(message); this.name = "CashInputError"; } }
