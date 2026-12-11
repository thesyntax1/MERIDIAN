import type { Channel } from "../commerce";
import type { Page } from "../ledger/contracts";

export const opsRules = "OPS-EVIDENCE-1";
export const caseStates = ["open", "investigating", "waiting", "resolved"] as const;
export type CaseState = (typeof caseStates)[number];
export type QueueState = CaseState | "retired";
export type Severity = "critical" | "high" | "review";
export const opsDomains = ["finance", "stock", "cash", "purchase"] as const;
export type Domain = (typeof opsDomains)[number];
export const caseKeyPattern = /^[a-z_]{3,25}:(?:ty|hb|web|stock|cash|buy):[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
export const queueFilters = ["active", "all", "resolved", "retired"] as const;
export type QueueFilter = (typeof queueFilters)[number];
export type Source =
  | { type: "ledgerBatch"; version: number; from: string; to: string; channel: Channel; batch: string }
  | { type: "ledgerSku"; version: number; from: string; to: string; channel: Channel; sku: string }
  | { type: "stockPlan"; id: string | null; date: string; sku: string }
  | { type: "cashCalendar"; id: string; date: string | null; asOf: string }
  | { type: "purchaseOrder"; id: string; revision: number; sku: string; date: string };
export type Finding = {
  key: string; domain: Domain; title: string; subject: string; detail: string; action: string; severity: Severity;
  metric: { unit: "money" | "units" | "rows" | "days"; value: number } | null; source: Source;
};
export type Signal = { finding: Finding; material: unknown[] };
export type Fingerprinted = { finding: Finding; fingerprint: string };
export type CaseEvent = Fingerprinted & { revision: number; from: CaseState; status: CaseState; note: string; createdAt: string; actor: string };
export type CaseTail = Pick<CaseEvent, "finding" | "fingerprint" | "revision" | "status" | "createdAt">;
export type CaseItem = Fingerprinted & { revision: number; status: QueueState; evidenceChanged: boolean; updatedAt: string | null };
export type Sources = { ledgerVersion: number; ledgerCut: string | null; stock: { id: string | null; date: string; fresh: boolean } | null; hasStockSnapshot: boolean; cash?: { id: string; date: string; fresh: boolean }; purchases?: { open: number; late: number } };
export type QueueView = { items: Page<CaseItem>; counts: Record<QueueState, number> & { critical: number }; activeByDomain: Record<Domain, number>; sources: Sources; rules: string };
export type CaseDetail = { item: CaseItem; events: CaseEvent[] };
export type CaseCommand = { key: string; fingerprint: string; revision: number; status: CaseState; note: string; requestId: string };

export const allowedTransitions: Record<CaseState, CaseState[]> = {
  open: ["investigating", "waiting", "resolved"], investigating: ["waiting", "resolved", "open"],
  waiting: ["investigating", "resolved", "open"], resolved: ["open"],
};
