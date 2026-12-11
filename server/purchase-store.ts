import { hash, type SessionIdentity } from "./auth";
import type { Query } from "./database";
import { incomingAt, projectPurchase } from "../lib/purchases/journal";
import { incomingCsv } from "../lib/purchases/export";
import { purchaseRules, type PurchaseDetail, type PurchaseEvent, type PurchaseFeedBasis, type PurchaseMovement, type PurchaseSeed } from "../lib/purchases/model";
import { compareText } from "../lib/ledger/model";
import type { SavedPlan } from "../lib/replenishment/model";

export type SeedFields = Omit<PurchaseSeed, "id" | "createdAt" | "actor">;
export type OrderRow = { id: string; created_at: string | Date; details: SeedFields; actor: string };
type MovementRow = { order_id: string; revision: number; created_at: string | Date; movement: PurchaseMovement; actor: string };
const at = (d: string | Date) => new Date(d).toISOString();
export const seedOf = (r: OrderRow): PurchaseSeed => ({ ...r.details, id: r.id, createdAt: at(r.created_at), actor: r.actor });

export async function purchasePositions(db: Query, identity: SessionIdentity, id?: string, cut?: string) {
  const { rows } = await db.query<OrderRow>(`SELECT o.id, o.created_at, o.details, a.email AS actor FROM meridian.purchase_orders o
    JOIN meridian.accounts a ON a.workspace_id = o.workspace_id AND a.id = o.account_id
    WHERE o.workspace_id = $1 AND ($2::uuid IS NULL OR o.id = $2) ORDER BY o.sequence DESC`, [identity.workspace.id, id ?? null]);
  if (!rows.length) return [];
  const { rows: movements } = await db.query<MovementRow>(`SELECT e.order_id, e.revision, e.created_at, e.movement, a.email AS actor FROM meridian.purchase_events e
    JOIN meridian.accounts a ON a.workspace_id = e.workspace_id AND a.id = e.account_id
    WHERE e.workspace_id = $1 AND ($2::uuid IS NULL OR e.order_id = $2) AND ($3::date IS NULL OR e.effective_date <= $3)
    ORDER BY e.order_id, e.revision`, [identity.workspace.id, id ?? null, cut ?? null]);
  const events = new Map<string, PurchaseEvent[]>();
  for (const m of movements) {
    let list = events.get(m.order_id);
    if (!list) events.set(m.order_id, list = []);
    list.push({ revision: m.revision, at: at(m.created_at), actor: m.actor, movement: m.movement });
  }
  return rows.map((r) => projectPurchase(seedOf(r), events.get(r.id) ?? [], cut));
}

function feedAt(positions: PurchaseDetail[], skus: Set<string>, cut: string) {
  const { lines, excluded } = incomingAt(positions, skus);
  const csv = incomingCsv(lines), sha256 = hash(csv);
  // Pin every revision that contributed a positive residual, even if that SKU was excluded.
  const orders = positions.filter((p) => p.totals.remaining > 0).map((p) => ({ id: p.seed.id, revision: p.revision })).sort((a, b) => compareText(a.id, b.id));
  const evidenceSha256 = hash(JSON.stringify([purchaseRules, cut, sha256, excluded, orders.map((o) => [o.id, o.revision])]));
  const basis: PurchaseFeedBasis = { rules: purchaseRules, cut, excluded, orders, evidenceSha256 };
  return { file: { kind: "incoming" as const, name: "tedarik-defteri-acik.csv", csv }, sha256, basis, count: lines.length };
}

/** Call within a read snapshot or while holding the workspace writer lock. */
export async function purchaseInbound(db: Query, identity: SessionIdentity, cut: string, skus: Set<string>) {
  return feedAt(await purchasePositions(db, identity, undefined, cut), skus, cut);
}

export async function planFeedCurrent(db: Query, identity: SessionIdentity, plan: SavedPlan, allPositions?: PurchaseDetail[]) {
  const expected = plan.files.find((file) => file.feed)?.feed;
  if (!expected) return true;
  const cut = plan.source.date, skus = new Set(plan.report.rows.map(({ sku }) => sku));
  const feed = allPositions ? feedAt(allPositions.map((p) => projectPurchase(p.seed, p.events, cut)), skus, cut) : await purchaseInbound(db, identity, cut, skus);
  return feed.basis.evidenceSha256 === expected.evidenceSha256;
}
