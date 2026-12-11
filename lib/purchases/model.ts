import type { Page } from "../ledger/contracts";
import type { PlanSource } from "../replenishment/model";

export const purchaseRules = "PURCHASE-JOURNAL-1";
export const purchaseCap = 160;
export const maxPurchaseLines = 60;
export const maxPurchaseUnits = 999_999;
export const purchaseEventCap = 360;
export const purchaseWorkspaceEventCap = 12_000;
export const purchaseStatuses = ["draft", "ordered", "partial", "received", "closed", "void"] as const;
export type PurchaseStatus = (typeof purchaseStatuses)[number];
export type PurchaseLine = { sku: string; product: string; units: number; unitCost: number };
export type PurchaseFeedBasis = { rules: typeof purchaseRules; cut: string; excluded: number; evidenceSha256: string; orders: { id: string; revision: number }[] };
export type PurchaseSource = { plan: string; inventory: string; cut: string; digest: string };
export type PurchaseSeed = { id: string; source: PurchaseSource; supplierCode: string; supplier: string; note: string; lines: PurchaseLine[]; createdAt: string; actor: string };
export type PurchaseMovement = { date: string; note: string } & (
  | { kind: "confirm"; eta: string; document: string }
  | { kind: "receive" | "cancel"; sku: string; units: number; document: string }
  | { kind: "reschedule"; sku: string; eta: string; document: string }
  | { kind: "void" }
);
export type PurchaseEvent = { revision: number; at: string; actor: string; movement: PurchaseMovement };
export type PurchasePosition = PurchaseLine & { received: number; cancelled: number; remaining: number; eta: string | null; onTime: number; lastReceipt: string | null };
export type PurchaseDetail = { seed: PurchaseSeed; revision: number; head: number; state: PurchaseStatus; lastDate: string;
  confirmation: { date: string; eta: string; document: string } | null;
  rows: PurchasePosition[]; events: PurchaseEvent[]; totals: { units: number; received: number; cancelled: number; remaining: number; cost: number; openCost: number; onTime: number } };
export type PurchaseSummary = { id: string; ref: string; supplier: string; supplierCode: string; cut: string; date: string; state: PurchaseStatus; revision: number;
  units: number; received: number; cancelled: number; remaining: number; cost: number; openCost: number; overdue: number; nextEta: string | null };
export type VendorStats = { code: string; name: string; confirmed: number; received: number; onTime: number; cancelled: number; open: number; overdue: number };
export type DraftInput = { plan: string; skus: string[]; supplierCode: string; supplier: string; note: string; requestId: string };
export type DraftOption = { plan: string; cut: string; lines: PurchaseLine[]; unavailable: string[] };
export type PurchaseView = { today: string; inventory: PlanSource | null; items: Page<PurchaseSummary>; selected: PurchaseDetail | null; draft: DraftOption | null; stalePlan: boolean; vendors: VendorStats[];
  totals: { draft: number; open: number; late: number; openCost: number; received: number } };
export class PurchaseError extends Error { constructor(message: string) { super(message); this.name = "PurchaseError"; } }
export function purchaseRef(id: string) { return `ALM-${id.slice(0, 8).toUpperCase()}`; }
export function istanbulDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
