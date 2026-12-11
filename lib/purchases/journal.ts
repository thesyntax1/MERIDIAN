import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import type { Incoming, PlanRow } from "../replenishment/model";
import { maxPurchaseUnits, PurchaseError, purchaseRef, type PurchaseDetail, type PurchaseEvent, type PurchaseLine, type PurchaseMovement, type PurchasePosition, type PurchaseSeed, type PurchaseStatus, type PurchaseSummary, type VendorStats } from "./model";

export function fundedLines(rows: PlanRow[]): PurchaseLine[] {
  return rows.flatMap((p) => p.funded && p.unitCost && p.funded <= maxPurchaseUnits ? [{ sku: p.sku, product: p.product, units: p.funded, unitCost: p.unitCost }] : []);
}

/** Only immutable lines and dated events determine a position. A delivery is not a stock count. */
export function projectPurchase(seed: PurchaseSeed, journal: PurchaseEvent[], cut?: string, revision = journal.at(-1)?.revision ?? 0): PurchaseDetail {
  const rows = seed.lines.map((line): PurchasePosition => ({ ...line, remaining: 0, received: 0, cancelled: 0, eta: null, onTime: 0, lastReceipt: null }));
  const bySku = new Map(rows.map((line) => [line.sku, line]));
  let confirmation: PurchaseDetail["confirmation"] = null, withdrawn = false;
  let lastDate = seed.source.cut;
  const events: PurchaseEvent[] = [];
  const documents = new Set<string>();
  for (const event of journal) {
    const m = event.movement;
    if (event.revision > revision || (cut && m.date > cut)) break;
    if (event.revision !== events.length + 1) throw new PurchaseError("Sipariş sürümünde eksik veya tekrarlı hareket var.");
    if (m.date < lastDate) throw new PurchaseError("İşlem günü kaynak kesiminden veya son işlemden önce olamaz.");
    if (withdrawn) throw new PurchaseError("Geri çekilmiş taslağa hareket eklenemez.");
    if (m.kind === "confirm" || m.kind === "void") {
      if (confirmation) throw new PurchaseError("Yalnız taslak teyit edilebilir veya geri çekilebilir.");
      if (m.kind === "confirm") {
        if (m.eta < m.date) throw new PurchaseError("Teyitli geliş, teyit tarihinden önce olamaz.");
        confirmation = { date: m.date, eta: m.eta, document: m.document };
        for (const row of rows) { row.eta = m.eta; row.remaining = row.units; }
      } else withdrawn = true;
    } else {
      if (!confirmation) throw new PurchaseError("Önce belgeli sipariş teyidi girin.");
      const line = bySku.get(m.sku);
      if (!line || line.remaining === 0) throw new PurchaseError("Bu SKU için işlenebilir açık adet yok.");
      const key = `${m.kind}:${m.sku}:${m.document}`;
      if (documents.has(key)) throw new PurchaseError("Bu belge ve SKU için hareket zaten kayıtlı.");
      documents.add(key);
      if (m.kind === "reschedule") {
        if (m.eta < m.date || m.eta === line.eta) throw new PurchaseError("Yeni vade farklı ve işlem gününden önce olmayan bir tarih olmalı.");
        line.eta = m.eta;
      } else {
        if (!Number.isInteger(m.units) || m.units < 1) throw new PurchaseError("İşlenen adet pozitif tam sayı olmalı.");
        if (m.units > line.remaining) throw new PurchaseError("Teslim veya iptal adedi kalan adedi aşamaz.");
        line.remaining -= m.units;
        if (m.kind === "receive") {
          line.received += m.units; line.lastReceipt = m.date;
          if (m.date <= confirmation.eta) line.onTime += m.units;
        } else line.cancelled += m.units;
      }
    }
    lastDate = m.date;
    events.push(event);
  }
  const totals = rows.reduce((acc, row) => ({ units: acc.units + row.units, received: acc.received + row.received, cancelled: acc.cancelled + row.cancelled,
    remaining: acc.remaining + row.remaining, cost: acc.cost + row.units * row.unitCost, openCost: acc.openCost + row.remaining * row.unitCost, onTime: acc.onTime + row.onTime,
  }), { units: 0, received: 0, cancelled: 0, remaining: 0, cost: 0, openCost: 0, onTime: 0 });
  const state: PurchaseStatus = withdrawn ? "void" : !confirmation ? "draft" : !totals.remaining ? totals.cancelled ? "closed" : "received" : totals.received || totals.cancelled ? "partial" : "ordered";
  return { seed, revision: events.at(-1)?.revision ?? 0, head: journal.at(-1)?.revision ?? 0, state, lastDate, confirmation, rows, events, totals };
}

export const overdueRows = (order: PurchaseDetail, today: string) => order.confirmation ? order.rows.filter(({ remaining, eta }) => remaining > 0 && eta && eta < today) : [];

export function incomingAt(orders: PurchaseDetail[], skus: Set<string>) {
  const lines: Incoming[] = [];
  let excluded = 0;
  for (const order of orders) if (order.confirmation) for (const r of order.rows) if (r.remaining > 0 && r.eta) {
    if (!skus.has(r.sku)) { excluded++; continue; }
    lines.push({ orderId: order.seed.id, lineId: r.sku, sku: r.sku, eta: r.eta, units: r.remaining });
  }
  lines.sort((a, b) => compareText(a.orderId, b.orderId) || compareText(a.lineId, b.lineId));
  return { lines, excluded };
}

export function purchaseBoard(details: PurchaseDetail[], today: string, filter: PurchaseStatus | "all" | "open" | "late", page: number, q: string) {
  const totals = { draft: 0, open: 0, late: 0, openCost: 0, received: 0 };
  const vendors = new Map<string, VendorStats>();
  const rows = details.map((order): PurchaseSummary => {
    const { seed, revision, state, totals: t } = order;
    const overdue = overdueRows(order, today).reduce((sum, r) => sum + r.remaining, 0);
    const ref = purchaseRef(seed.id);
    if (state === "draft") totals.draft++;
    if (t.remaining) totals.open++;
    if (overdue) totals.late++;
    totals.openCost += t.openCost; totals.received += t.received;
    if (order.confirmation) {
      const v = vendors.get(seed.supplierCode) ?? { code: seed.supplierCode, name: seed.supplier, confirmed: 0, received: 0, onTime: 0, cancelled: 0, open: 0, overdue: 0 };
      v.confirmed++; v.received += t.received; v.onTime += t.onTime; v.cancelled += t.cancelled; v.open += t.remaining; v.overdue += overdue;
      vendors.set(v.code, v);
    }
    return { id: seed.id, ref, supplier: seed.supplier, supplierCode: seed.supplierCode, cut: seed.source.cut, date: order.lastDate, revision, state,
      units: t.units, received: t.received, cancelled: t.cancelled, remaining: t.remaining, cost: t.cost, openCost: t.openCost, overdue,
      nextEta: order.rows.flatMap((p) => order.confirmation && p.remaining && p.eta ? [p.eta] : []).sort()[0] ?? null };
  });
  const query = q.trim().toLocaleLowerCase("tr-TR");
  const selected = rows.filter((r) => (filter === "all" || (filter === "open" ? r.remaining > 0 : filter === "late" ? r.overdue > 0 : r.state === filter)) && `${r.ref} ${r.supplier} ${r.supplierCode}`.toLocaleLowerCase("tr-TR").includes(query));
  return { items: paginate(selected, page, 14), totals, vendors: [...vendors.values()].sort((a, b) => b.overdue - a.overdue || b.confirmed - a.confirmed || compareText(a.code, b.code)) };
}
