import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import { planHeaders } from "../replenishment/input";
import type { Incoming } from "../replenishment/model";
import { purchaseRules, type PurchaseDetail } from "./model";
export const purchaseExports = ["incoming", "order", "journal"] as const;
export type PurchaseExport = (typeof purchaseExports)[number];
const csv = (head: string[], rows: (string | number)[][]) => `\uFEFF${[head, ...rows].map((row) => row.join(",")).join("\r\n")}\r\n`;
export function incomingCsv(rows: Incoming[]) {
  return csv(planHeaders.incoming, rows.map((p) => [cell(p.orderId), cell(p.lineId), cell(p.sku), p.eta, p.units]));
}
export function purchaseCsv(p: PurchaseDetail, kind: "order" | "journal") {
  const { seed, revision } = p;
  const head = ["rules", "order_id", "view_revision", "plan_id", "plan_sha256", "inventory_revision", "inventory_cut", "supplier_code", "supplier"];
  const base = [purchaseRules, cell(seed.id), revision, cell(seed.source.plan), seed.source.digest, cell(seed.source.inventory), seed.source.cut, cell(seed.supplierCode), cell(seed.supplier)];
  if (kind === "order") return csv([...head, "state", "sku", "product", "planned_units", "unit_cost_try", "received", "cancelled", "open_units", "original_eta", "current_eta", "confirmed_ref"], p.rows.map((line) => [
    ...base, p.state, cell(line.sku), cell(line.product), line.units, tryText(line.unitCost), line.received, line.cancelled, p.confirmation ? line.remaining : "", p.confirmation?.eta ?? "", line.eta ?? "", p.confirmation ? cell(p.confirmation.document) : "",
  ]));
  return csv([...head, "event_revision", "kind", "recorded_utc", "effective_date", "sku", "units", "eta", "document", "actor", "note"], [
    [...base, 0, "draft", seed.createdAt, "", "", "", "", "", cell(seed.actor), cell(seed.note)],
    ...p.events.map(({ revision: rev, movement: m, at, actor }) => [...base, rev, m.kind, at, m.date, "sku" in m ? cell(m.sku) : "", "units" in m ? m.units : "", "eta" in m ? m.eta : "", "document" in m ? cell(m.document) : "", cell(actor), cell(m.note)]),
  ]);
}
