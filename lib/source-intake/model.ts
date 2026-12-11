import type { PlatformTargetId } from "../platform-targets";
import type { SourceCurrency, SourceMoney } from "./money";

export const sourceIntakeRules = "MERIDIAN-SOURCE-INTAKE-1";
export const sourceIntakeLimits = { scopes: 48, records: 8_000, controls: 1_000, selections: 32, fileBytes: 1_600_000 } as const;
export const recordedSourceKinds = ["order_line", "refund", "charge", "statement"] as const;
export const sourceKinds = [...recordedSourceKinds, "payment_order"] as const;
export type SourceKind = typeof sourceKinds[number];
export const sourceSheetHeaders = {
  sources: ["source_ref", "workspace_id", "store_id", "target", "market", "account_id"],
  records: ["source_ref", "kind", "record_id", "order_id", "line_id", "effective_on", "currency", "amount"],
  controls: ["source_ref", "kind", "currency", "record_count", "total_minor", "control_ref"],
  "payment-orders": ["source_ref", "payment_id", "page_file"],
  "record-controls": ["source_ref", "kind", "record_id", "order_id", "line_id", "effective_on", "currency", "amount_minor", "control_ref"],
} as const;
export type SourceSheet = keyof typeof sourceSheetHeaders;
export type SourceLocation = { sheet: SourceSheet; row?: number; field?: string };
export class SourceInputError extends Error {
  constructor(readonly code: string, readonly location: SourceLocation) { super(code); this.name = "SourceInputError"; }
}

export type SourceScope = { workspace: string; store: string; target: PlatformTargetId; market: string; account: string };
export type ScopedSource = SourceScope & { ref: string; position: number };
export type SourceFact = {
  source: ScopedSource; kind: SourceKind; id: string; orderId: string; lineId: string; on: string; money: SourceMoney; location: SourceLocation;
};
export type SourceControl = { source: ScopedSource; kind: SourceKind; currency: SourceCurrency; records: number; minor: bigint; location: SourceLocation };
export type SourcePackage = { sources: ScopedSource[]; facts: SourceFact[]; controls: SourceControl[] };

const scopeParts = (s: SourceScope) => [s.workspace, s.store, s.target, s.market, s.account];
export const sourceScopeKey = (scope: SourceScope) => JSON.stringify(scopeParts(scope));
export const scopedOrderKey = (scope: SourceScope, orderId: string) => JSON.stringify([...scopeParts(scope), orderId]);
export const scopedOrderLineKey = (scope: SourceScope, orderId: string, lineId: string) => JSON.stringify([...scopeParts(scope), "order_line", orderId, lineId]);
export function scopedFactKey({ source, kind, id, orderId, lineId }: SourceFact) {
  return kind === "order_line" ? scopedOrderLineKey(source, orderId, lineId) : JSON.stringify([...scopeParts(source), kind, id]);
}
