import { planFeedCurrent, purchaseInbound } from "./purchase-store";
import { istanbulDay } from "../lib/purchases/model";
import { randomUUID } from "node:crypto";
import type { InventoryPayload } from "../lib/imports";
import { parsePlanFiles, readSettings } from "../lib/replenishment/input";
import { maxPlanSkus, PlanError, stockRules, type FileBasis, type PlanPreview, type PlanReceipt, type PlanSource, type PlanningView, type SavedPlan, type Settings, type Stock, type StockPlan } from "../lib/replenishment/model";
import { buildStockPlan } from "../lib/replenishment/plan";
import { hash, ServiceError, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";

export const uuidFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const digestFormat = /^[0-9a-f]{64}$/;
const limit = 80;

type StockRow = { id: string; file_name: string; payload: { kind: "inventory"; data: InventoryPayload } };
type PlanDbRow = { id: string; created_at: Date | string; digest: string; data_digest: string; source: PlanSource; report: StockPlan; files: FileBasis[] };
type PlanReceiptRow = Omit<PlanDbRow, "report" | "files" | "data_digest"> & { settings: Settings; spend: string | number };

export async function activeInventory(db: Query, identity: SessionIdentity): Promise<PlanSource | null> {
  const { rows: [row] } = await db.query<{ id: string; file_name: string; stock_date: string; sku_count: number }>(`
    SELECT id, file_name, payload->'data'->>'date' AS stock_date, row_count AS sku_count
    FROM meridian.imports WHERE workspace_id = $1 AND kind = 'inventory' ORDER BY sequence DESC LIMIT 1`, [identity.workspace.id]);
  return row ? { revision: row.id, file: row.file_name, date: row.stock_date, skuCount: row.sku_count } : null;
}

export async function stockSnapshot(db: Query, identity: SessionIdentity, revision: string) {
  const { rows: [row] } = await db.query<StockRow>(`
    SELECT id, file_name, payload FROM meridian.imports WHERE workspace_id = $1 AND id = $2 AND kind = 'inventory'`, [identity.workspace.id, revision]);
  if (!row) throw new ServiceError(404, "Stok kesimi bulunamadı.");
  const { date, products } = row.payload.data;
  if (products.length > maxPlanSkus) throw new ServiceError(422, `Planlayıcı bir kesimde en fazla ${maxPlanSkus} SKU alır. Planlanacak portföyü ayrı kesim olarak aktarın.`);
  const stock: Stock[] = products.map((p) => ({ sku: p.sku, product: p.name, lead: p.lead!, onHand: p.onHand!, unitCost: p.unitCost! }));
  return { stock, source: { revision: row.id, file: row.file_name, date, skuCount: stock.length } };
}

function saved(row: PlanDbRow): SavedPlan {
  const { id, source, digest, report, files, created_at } = row;
  return { source, digest, dataDigest: row.data_digest, report, files, receipt: { id, source, settings: report.settings, spend: report.totals.spend, createdAt: new Date(created_at).toISOString(), digest } };
}

export async function readStockPlan(db: Query, identity: SessionIdentity, id: string) {
  if (!uuidFormat.test(id)) throw new ServiceError(400, "Geçerli bir plan kimliği seçin.");
  const { rows: [row] } = await db.query<PlanDbRow>(`SELECT id, created_at, digest, data_digest, source, report, files FROM meridian.stock_plans WHERE workspace_id = $1 AND id = $2`, [identity.workspace.id, id]);
  if (!row) throw new ServiceError(404, "Stok planı bulunamadı.");
  return saved(row);
}

export async function latestStockPlan(db: Query, identity: SessionIdentity) {
  const { rows: [row] } = await db.query<PlanDbRow>(`SELECT id, created_at, digest, data_digest, source, report, files FROM meridian.stock_plans WHERE workspace_id = $1 ORDER BY sequence DESC LIMIT 1`, [identity.workspace.id]);
  return row ? saved(row) : null;
}

export async function planningView(db: Database, identity: SessionIdentity, id: string | null): Promise<PlanningView> {
  return readSnapshot(db, async (tx) => {
    const stock = await activeInventory(tx, identity);
    const { rows } = await tx.query<PlanReceiptRow>(`
      SELECT id, created_at, digest, source, report->'settings' AS settings, report->'totals'->>'spend' AS spend
      FROM meridian.stock_plans WHERE workspace_id = $1 ORDER BY sequence DESC LIMIT 20`, [identity.workspace.id]);
    const history = rows.map((p): PlanReceipt => ({ id: p.id, source: p.source, digest: p.digest, settings: p.settings, spend: Number(p.spend), createdAt: new Date(p.created_at).toISOString() }));
    const selected = id ? await readStockPlan(tx, identity, id) : null;
    const selectedFeedCurrent = selected?.files.some((f) => f.feed) ? await planFeedCurrent(tx, identity, selected) : null;
    return { stock, history, selected, selectedFeedCurrent };
  });
}

async function prepare(db: Query, identity: SessionIdentity, raw: Record<string, unknown>) {
  if (typeof raw.inventory !== "string" || !uuidFormat.test(raw.inventory)) throw new ServiceError(400, "Stok kesimi gerekli.");
  const settings = readSettings(raw.settings);
  const { source, stock } = await stockSnapshot(db, identity, raw.inventory);
  const skus = new Set(stock.map((p) => p.sku));
  if (raw.incomingSource !== undefined && raw.incomingSource !== "register") throw new ServiceError(400, "Geçerli bir açık geliş kaynağı seçin.");
  let inbound: Awaited<ReturnType<typeof purchaseInbound>> | null = null;
  if (raw.incomingSource === "register") {
    if (!Array.isArray(raw.files) || raw.files.some((f) => f && typeof f === "object" && f.kind === "incoming")) throw new ServiceError(422, "CSV ve tedarik defteri gelişleri birlikte kullanılamaz.");
    if (source.date > istanbulDay()) throw new ServiceError(422, "Tedarik defteri gelişleri gelecekteki stok kesimine bağlanamaz.");
    inbound = await purchaseInbound(db, identity, source.date, skus);
  }
  const { inputs, files, counts } = parsePlanFiles(inbound ? [...raw.files as unknown[], inbound.file] : raw.files, skus, source.date);
  const manifest: FileBasis[] = files.map(({ kind, name, csv }) => {
    const generated = kind === "incoming" ? inbound : null;
    return { kind, name, count: counts.get(kind)!, sha256: generated?.sha256 ?? hash(csv), ...(generated ? { feed: generated.basis } : {}) };
  });
  const basis = { rules: stockRules, inventory: source.revision, settings };
  const digest = hash(JSON.stringify({ ...basis, manifest }));
  const dataDigest = hash(JSON.stringify({ rules: stockRules, inventory: source.revision, inputs }));
  // Identical normalized inputs may be compared, but a manual file cannot stand in for a pinned register feed.
  const canonical = hash(JSON.stringify({ dataDigest, settings, ...(inbound ? { feed: inbound.basis.evidenceSha256 } : {}) }));
  const preview: PlanPreview = { source, files: manifest, digest, dataDigest, report: buildStockPlan(stock, source.date, inputs, settings) };
  return { preview, inputs, canonical, skus };
}

function preparePlan(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  return raw.incomingSource === "register" ? readSnapshot(db, (tx) => prepare(tx, identity, raw)) : prepare(db, identity, raw);
}

export async function previewStockPlan(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  try { return (await preparePlan(db, identity, raw)).preview; }
  catch (error) { if (error instanceof PlanError) throw new ServiceError(422, error.message); throw error; }
}

export async function saveStockPlan(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  if (typeof raw.digest !== "string" || !digestFormat.test(raw.digest)) throw new ServiceError(400, "Önce planı hesaplayın.");
  let prepared: Awaited<ReturnType<typeof prepare>>;
  try { prepared = await preparePlan(db, identity, raw); }
  catch (error) { if (error instanceof PlanError) throw new ServiceError(422, error.message); throw error; }
  const { preview, canonical, inputs, skus } = prepared;
  if (preview.digest !== raw.digest) throw new ServiceError(409, "Ayarlar, dosyalar veya tedarik dayanağı ön izlemeden sonra değişti. Planı tekrar hesaplayın.");
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const generated = preview.files.find((file) => file.feed)?.feed;
    if (generated) {
      const next = await purchaseInbound(tx, identity, preview.source.date, skus);
      if (next.basis.evidenceSha256 !== generated.evidenceSha256) throw new ServiceError(409, "Tedarik defteri dayanağı değişti. Planı tekrar hesaplayın.");
    }
    const { rows: [duplicate] } = await tx.query<PlanDbRow>(`SELECT id, created_at, digest, data_digest, source, report, files FROM meridian.stock_plans WHERE workspace_id = $1 AND canonical_sha256 = $2`, [workspace, canonical]);
    if (duplicate) return { plan: saved(duplicate), duplicate: true };
    if ((await activeInventory(tx, identity))?.revision !== preview.source.revision) throw new ServiceError(409, "Etkin stok kesimi değişti. Yeni kesimi yükleyip tekrar hesaplayın.");
    const { rows: [current] } = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM meridian.stock_plans WHERE workspace_id = $1`, [workspace]);
    if (current.n >= limit) throw new ServiceError(409, `Bu pilot alanda en fazla ${limit} stok planı saklanabilir.`);
    const { source, files, report, digest, dataDigest } = preview;
    const { rows: [row] } = await tx.query<PlanDbRow>(`INSERT INTO meridian.stock_plans (id, workspace_id, account_id, inventory_id, canonical_sha256, digest, data_digest, source, files, report, inputs)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)
      RETURNING id, created_at, digest, data_digest, source, report, files`, [randomUUID(), workspace, identity.accountId, source.revision, canonical, digest, dataDigest, JSON.stringify(source), JSON.stringify(files), JSON.stringify(report), JSON.stringify(inputs)]);
    return { plan: saved(row), duplicate: false };
  });
}
