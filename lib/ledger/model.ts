import type { Channel } from "../commerce";

export const ledgerKinds = ["sale", "refund", "charge", "allocation", "statement", "transfer"] as const;
export type LedgerKind = (typeof ledgerKinds)[number];
export const expectedKinds = ["sale", "refund", "charge"] as const;
export type ExpectedKind = (typeof expectedKinds)[number];
export const chargeCategories = ["cogs", "commission", "shipping", "advertising", "tax", "operating", "reserve", "withholding"] as const;
export type ChargeCategory = (typeof chargeCategories)[number];
export const chargeLabels: Record<ChargeCategory, string> = {
  cogs: "Ürün maliyeti", commission: "Komisyon", shipping: "Kargo", advertising: "Reklam",
  tax: "Kayıtlı vergi gideri", operating: "Diğer işletme gideri", reserve: "Bloke / rezerv", withholding: "Mahsup edilecek kesinti",
};

// All monetary fields are signed integer TRY kuruş. The persisted representation is version 1.
export const ledgerRules = "TRY-LEDGER-1";
export const maxLedgerEvents = 30_000;
export const maxPackageEvents = 8_000;
export const maxPackageBytes = 1_400_000;
export const maxAmountCents = 99_999_999_999;

type Base<K extends LedgerKind> = { kind: K; id: string; date: string; channel: Channel };
export type Sale = Base<"sale"> & { orderId: string; lineId: string; sku: string; product: string; units: number; gross: number; discount: number };
export type Refund = Base<"refund"> & { saleId: string; units: number; amount: number; reverses?: string };
export type Charge = Base<"charge"> & { saleId?: string; category: ChargeCategory; amount: number; cash: "platform" | "external" };
export type Allocation = Base<"allocation"> & { batchId: string; sourceKind: ExpectedKind; sourceId: string; amount: number; reverses?: string };
export type Statement = Base<"statement"> & { batchId: string; sourceKind?: ExpectedKind; sourceId?: string; amount: number };
export type Transfer = Base<"transfer"> & { batchId: string; amount: number };
export type LedgerEvent = Sale | Refund | Charge | Allocation | Statement | Transfer;
export type SourceEvent = Sale | Refund | Charge;
export type LedgerRange = { from: string; to: string };
export type LedgerFile = { kind: LedgerKind; name: string; csv: string };
export type Origin = { file: string; row: number };
export type InputRow = { event: LedgerEvent; origin: Origin };
export type StoredRow = InputRow & { version: number };
export type FileReceipt = { kind: LedgerKind; name: string; sha256: string; count: number };
export type ImportReceipt = { version: number; createdAt: string; digest: string; count: number; duplicates: number; files: FileReceipt[] };

export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
export const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const eventKey = (kind: LedgerKind, channel: Channel, id: string) => `${kind}:${channel}:${id}`;
export const keyOf = (event: LedgerEvent) => eventKey(event.kind, event.channel, event.id);
export const groupKey = (channel: Channel, batchId: string) => `${channel}:${batchId}`;
export function isLedgerDate(value: string): boolean {
  if (!/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isSource(event: LedgerEvent): event is SourceEvent {
  return event.kind === "sale" || event.kind === "refund" || event.kind === "charge";
}
export const affectsProfit = (category: ChargeCategory) => category !== "reserve" && category !== "withholding";
export const refundDirection = (refund: Refund) => refund.reverses ? -1 : 1;
export function expectedCash(event: SourceEvent): number {
  switch (event.kind) {
    case "sale": return event.gross - event.discount;
    case "refund": return -refundDirection(event) * event.amount || 0;
    case "charge": return event.cash === "platform" ? -event.amount || 0 : 0;
  }
}

export class LedgerError extends Error {
  constructor(readonly code: string, message: string, readonly location?: { file: string; row?: number; field?: string }) { super(message); this.name = "LedgerError"; }
}
