import { randomUUID } from "node:crypto";
import { hash, ServiceError, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { activeInventory, latestStockPlan, readStockPlan, stockSnapshot } from "./stock-plans";
import { planFeedCurrent, purchaseInbound, purchasePositions, type SeedFields } from "./purchase-store";
import { readDraft, readMovement, readPurchaseId } from "../lib/purchases/input";
import { fundedLines, projectPurchase, purchaseBoard } from "../lib/purchases/journal";
import { istanbulDay, purchaseCap, purchaseEventCap, purchaseStatuses, purchaseWorkspaceEventCap, PurchaseError, type DraftOption, type PurchaseDetail, type PurchaseStatus, type PurchaseView } from "../lib/purchases/model";

function errorAs(e: unknown, status: number): never {
  if (e instanceof PurchaseError) throw new ServiceError(status, e.message);
  throw e;
}
function idOf(raw: unknown) { try { return readPurchaseId(raw); } catch (e) { return errorAs(e, 400); } }
function requestedRevision(value: string | null) {
  if (value === null) return undefined;
  if (!/^\d{1,3}$/.test(value) || Number(value) > purchaseEventCap) throw new ServiceError(400, "Geçerli bir sipariş sürümü seçin.");
  return Number(value);
}
export async function readPurchase(db: Query, identity: SessionIdentity, order: string, rev?: number) {
  const [p] = await purchasePositions(db, identity, idOf(order));
  if (!p || (rev !== undefined && rev > p.head)) throw new ServiceError(404, "Sipariş veya sürüm bu alanda bulunamadı.");
  return rev === undefined ? p : projectPurchase(p.seed, p.events, undefined, rev);
}
function reserved(details: PurchaseDetail[], inventory: string, cut: string) {
  const skuSet = new Set<string>();
  for (const p of details) if (p.state !== "void") {
    for (const r of p.rows) if (p.state === "draft" || (p.confirmation && r.remaining > 0) || p.seed.source.inventory === inventory || (r.lastReceipt && r.lastReceipt >= cut)) skuSet.add(r.sku);
  }
  return skuSet;
}

export async function readPurchaseView(db: Database, identity: SessionIdentity, search: URLSearchParams, today = istanbulDay()): Promise<PurchaseView> {
  const filter = (search.get("filter") ?? "all") as PurchaseStatus | "all" | "open" | "late";
  const page = search.get("page") ?? "1", q = search.get("q") ?? "";
  if ((filter !== "all" && filter !== "open" && filter !== "late" && !purchaseStatuses.includes(filter)) || !/^[1-9]\d{0,3}$/.test(page) || q.length > 100) throw new ServiceError(400, "Geçerli tedarik filtresi seçin.");
  const revision = requestedRevision(search.get("revision")), order = search.get("order"), plan = search.get("plan");
  if (revision !== undefined && !order) throw new ServiceError(400, "Sürüm için sipariş seçin.");
  return readSnapshot(db, async (tx) => {
    const inventory = await activeInventory(tx, identity), details = await purchasePositions(tx, identity);
    const saved = plan !== null ? await readStockPlan(tx, identity, idOf(plan)) : inventory ? await latestStockPlan(tx, identity) : null;
    let selected: PurchaseDetail | null = null, draft: DraftOption | null = null;
    if (order !== null) {
      const orderId = idOf(order);
      const found = details.find((o) => o.seed.id === orderId);
      if (!found || (revision !== undefined && revision > found.head)) throw new ServiceError(404, "Sipariş veya sürüm bu alanda bulunamadı.");
      selected = revision === undefined ? found : projectPurchase(found.seed, found.events, undefined, revision);
    }
    const stalePlan = !!saved && (inventory?.revision !== saved.source.revision || saved.source.date > today || !await planFeedCurrent(tx, identity, saved, details));
    if (saved && !stalePlan) {
      const lines = fundedLines(saved.report.rows), held = reserved(details, saved.source.revision, saved.source.date);
      if (lines.length) draft = { plan: saved.receipt.id, cut: saved.source.date, lines, unavailable: lines.filter((p) => held.has(p.sku)).map((p) => p.sku) };
    }
    return { today, inventory, draft, selected, stalePlan, ...purchaseBoard(details, today, filter, Number(page), q) };
  });
}

export async function createPurchase(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  let input: ReturnType<typeof readDraft>;
  try { input = readDraft(raw); } catch (e) { return errorAs(e, 422); }
  const workspace = identity.workspace.id, digest = hash(JSON.stringify(input));
  const saved = await readStockPlan(db, identity, input.plan);
  const bySku = new Map(fundedLines(saved.report.rows).map((row) => [row.sku, row]));
  const lines = input.skus.flatMap((sku) => bySku.has(sku) ? [bySku.get(sku)!] : []);
  if (lines.length !== input.skus.length) throw new ServiceError(422, "Yalnız bu alım planındaki sınır dahilinde fonlanan kalemler seçilebilir.");
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const { rows: [duplicate] } = await tx.query<{ id: string; command_digest: string }>(`SELECT id, command_digest FROM meridian.purchase_orders WHERE workspace_id = $1 AND request_id = $2`, [workspace, input.requestId]);
    if (duplicate) {
      if (duplicate.command_digest !== digest) throw new ServiceError(409, "Bu işlem kimliği farklı bir taslakla kullanıldı.");
      return { order: await readPurchase(tx, identity, duplicate.id), duplicate: true };
    }
    const inventory = await activeInventory(tx, identity);
    if (inventory?.revision !== saved.source.revision || saved.source.date > today) throw new ServiceError(409, "Taslak için güncel ve gelecekte olmayan bir stok kesimi gerekli.");
    const existing = await purchasePositions(tx, identity);
    if (!await planFeedCurrent(tx, identity, saved, existing)) throw new ServiceError(409, "Planın tedarik dayanağı değişti. Yeni bir ön izleme hesaplayıp planı kaydedin.");
    if (existing.length >= purchaseCap) throw new ServiceError(409, `Pilot alan en fazla ${purchaseCap} satın alma kaydı saklar.`);
    const held = reserved(existing, saved.source.revision, saved.source.date);
    const conflicts = lines.filter(({ sku }) => held.has(sku));
    if (conflicts.length) throw new ServiceError(409, `Bu SKU’lar için açık/taslak sipariş veya daha yeni sayım gereği var: ${conflicts.slice(0, 5).map(({ sku }) => sku).join(", ")}.`);
    const id = randomUUID();
    const seed: SeedFields = { source: { plan: input.plan, inventory: inventory.revision, cut: inventory.date, digest: saved.digest }, supplierCode: input.supplierCode, supplier: input.supplier, note: input.note, lines };
    await tx.query(`INSERT INTO meridian.purchase_orders (workspace_id,id,account_id,plan_id,inventory_id,request_id,command_digest,details)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`, [workspace,id,identity.accountId,input.plan,inventory.revision,input.requestId,digest,JSON.stringify(seed)]);
    return { order: await readPurchase(tx, identity, id), duplicate: false };
  });
}

export async function movePurchase(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  const id = idOf(raw.order), requestId = idOf(raw.requestId), revision = raw.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > purchaseEventCap) throw new ServiceError(400, "Geçerli bir hareket sürümü gerekli.");
  let movement: ReturnType<typeof readMovement>;
  try { movement = readMovement(raw.movement, today); } catch (e) { return errorAs(e, 422); }
  const workspace = identity.workspace.id, digest = hash(JSON.stringify({ id, revision, movement }));
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const { rows: [dup] } = await tx.query<{ order_id: string; command_digest: string }>(`SELECT order_id,command_digest FROM meridian.purchase_events WHERE workspace_id=$1 AND request_id=$2`, [workspace,requestId]);
    if (dup) {
      if (dup.command_digest !== digest) throw new ServiceError(409, "Bu işlem kimliği farklı bir hareketle kullanıldı.");
      return { order: await readPurchase(tx, identity, dup.order_id), duplicate: true };
    }
    const p = await readPurchase(tx, identity, id);
    if (p.revision !== revision) throw new ServiceError(409, "Sipariş başka bir işlemle değişti. Güncel kaydı okuyun.");
    if (revision >= purchaseEventCap) throw new ServiceError(409, "Bu sipariş pilot hareket sınırına ulaştı.");
    if (movement.kind === "confirm") {
      if ((await activeInventory(tx, identity))?.revision !== p.seed.source.inventory) throw new ServiceError(409, "Taslağın stok kesimi artık etkin değil. Geri çekip yeni kesimden plan oluşturun.");
      const same = (await purchasePositions(tx, identity)).find((x) => x.seed.supplierCode === p.seed.supplierCode && x.confirmation?.document === movement.document);
      if (same) throw new ServiceError(409, "Bu tedarikçi ve teyit belgesi için zaten bir sipariş var.");
    }
    const { rows: [count] } = await tx.query<{ count: number }>(`SELECT count(*)::int AS count FROM meridian.purchase_events WHERE workspace_id=$1`, [workspace]);
    if (count.count >= purchaseWorkspaceEventCap) throw new ServiceError(409, "Bu alan pilot tedarik hareket sınırına ulaştı.");
    try { projectPurchase(p.seed, [...p.events, { movement, revision: revision + 1, at: "", actor: identity.workspace.email }]); }
    catch (e) { return errorAs(e, 409); }
    await tx.query(`INSERT INTO meridian.purchase_events (workspace_id,order_id,account_id,revision,request_id,command_digest,effective_date,movement)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`, [workspace,id,identity.accountId,revision+1,requestId,digest,movement.date,JSON.stringify(movement)]);
    return { order: await readPurchase(tx, identity, id), duplicate: false };
  });
}

export async function exportIncoming(db: Database, identity: SessionIdentity, revision: string, today = istanbulDay()) {
  return readSnapshot(db, async (tx) => {
    const { source, stock } = await stockSnapshot(tx, identity, idOf(revision));
    if ((await activeInventory(tx, identity))?.revision !== source.revision || source.date > today) throw new ServiceError(409, "Açık geliş CSV’si güncel, gelecekte olmayan stok kesimine bağlanır.");
    return { ...await purchaseInbound(tx, identity, source.date, new Set(stock.map(({ sku }) => sku))), cut: source.date };
  });
}

export async function readPurchaseExport(db: Database, identity: SessionIdentity, id: string, revision: string | null) {
  const rev = requestedRevision(revision);
  if (rev === undefined) throw new ServiceError(400, "CSV için ekrandaki kesin sipariş sürümünü seçin.");
  return readSnapshot(db, (tx) => readPurchase(tx, identity, id, rev));
}
