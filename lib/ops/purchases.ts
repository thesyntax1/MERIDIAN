import { overdueRows } from "../purchases/journal";
import { purchaseRef, purchaseRules, type PurchaseDetail } from "../purchases/model";
import type { Signal } from "./model";

export function purchaseSignals(orders: PurchaseDetail[], today: string): Signal[] {
  return orders.flatMap((order) => overdueRows(order, today).map((row): Signal => ({
    finding: { key: `late_purchase:buy:${order.seed.id}.${row.sku}`, domain: "purchase", title: "Teyitli alım gecikti", subject: `${purchaseRef(order.seed.id)} · ${row.sku}`,
      detail: `Son teyitli geliş ${row.eta}. ${row.remaining} adet hâlâ açık; teslim veya iptal dayanağı yok.`,
      action: "Tedarikçiden kalan adet ve yeni vade alın; stok sayımına girmeyen malı teslim edilmiş saymayın.",
      severity: "high", metric: { unit: "units", value: row.remaining }, source: { type: "purchaseOrder", id: order.seed.id, revision: order.revision, sku: row.sku, date: row.eta! },
    },
    material: [purchaseRules, row.eta, row.remaining, row.received, row.cancelled, order.confirmation?.document,
      order.events.flatMap(({ movement: m }) => "sku" in m && m.sku === row.sku ? [[m.kind, m.date, m.document, "eta" in m ? m.eta : m.units]] : [])],
  })));
}
