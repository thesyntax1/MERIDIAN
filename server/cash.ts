import { randomUUID } from "node:crypto";
import { addDays } from "../lib/commerce";
import { maxLedgerEvents } from "../lib/ledger/model";
import { buildCashCalendar, freshCalendar } from "../lib/cash/calendar";
import { readCashDate, readCashSettings, readSchedule } from "../lib/cash/input";
import { CashInputError, cashRules, type CashFocus, type CashPreview, type CashReceipt, type CashReport, type CashView, type PurchaseBasis, type PurchaseOption, type SavedCalendar } from "../lib/cash/model";
import { hash, ServiceError, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";
import { activeInventory, readStockPlan, uuidFormat } from "./stock-plans";

const digestPattern = /^[a-f0-9]{64}$/;
const maxCalendars = 60;
const versionPattern = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= maxLedgerEvents;
const idOf = (id: unknown) => {
  if (typeof id !== "string" || !uuidFormat.test(id)) throw new ServiceError(400, "Geçerli bir takvim veya stok planı seçin.");
  return id.toLowerCase();
};
const timing = (e: unknown): never => {
  if (e instanceof CashInputError) throw new ServiceError(422, e.message);
  throw e;
};
type DbRow = { id: string; digest: string; created_at: Date | string; report: CashReport };
type HistoryRow = Omit<DbRow, "report"> & { as_of: string; through: string; base_min: string; stress_min: string; ledger_version: number | null };
const timestamp = (date: Date | string) => new Date(date).toISOString();
function stored(row: DbRow): SavedCalendar {
  const { report, digest } = row;
  return { report, digest, receipt: { id: row.id, digest, asOf: report.settings.asOf, through: report.through, createdAt: timestamp(row.created_at), version: report.ledger.version,
    baseMin: report.tracks.base.minimum, stressMin: report.tracks.stress.minimum } };
}
export async function readCashCalendar(db: Query, identity: SessionIdentity, id: string) {
  const { rows: [row] } = await db.query<DbRow>(`SELECT id, digest, created_at, report FROM meridian.cash_calendars WHERE workspace_id = $1 AND id = $2`, [identity.workspace.id, idOf(id)]);
  if (!row) throw new ServiceError(404, "Nakit senaryosu bulunamadı.");
  return stored(row);
}
export async function cashFocus(db: Query, identity: SessionIdentity): Promise<CashFocus> {
  const { rows: [row] } = await db.query<{ id: string | null; revision: number }>(`SELECT calendar_id AS id, revision FROM meridian.cash_focus WHERE workspace_id = $1`, [identity.workspace.id]);
  return row ?? { id: null, revision: 0 };
}
export async function focusedCalendar(db: Query, identity: SessionIdentity) {
  const focus = await cashFocus(db, identity);
  return focus.id ? readCashCalendar(db, identity, focus.id) : null;
}
export async function cashView(db: Database, identity: SessionIdentity, id: string | null, purchaseId: string | null): Promise<CashView> {
  if (id !== null) id = idOf(id);
  if (purchaseId !== null) purchaseId = idOf(purchaseId);
  return readSnapshot(db, async (tx) => {
    const workspace = identity.workspace.id;
    const version = await ledgerHead(tx, identity), focus = await cashFocus(tx, identity);
    const inventory = (await activeInventory(tx, identity))?.revision ?? null;
    const { rows: receipts } = await tx.query<HistoryRow>(`SELECT id, digest, created_at, ledger_version, report#>>'{settings,asOf}' AS as_of, report->>'through' AS through,
      report#>>'{tracks,base,minimum}' AS base_min, report#>>'{tracks,stress,minimum}' AS stress_min
      FROM meridian.cash_calendars WHERE workspace_id = $1 ORDER BY sequence DESC LIMIT 20`, [workspace]);
    const history = receipts.map((r): CashReceipt => ({ id: r.id, digest: r.digest, createdAt: timestamp(r.created_at), asOf: r.as_of, through: r.through,
      version: r.ledger_version ?? 0, baseMin: Number(r.base_min), stressMin: Number(r.stress_min) }));
    const { rows: plans } = await tx.query<{ id: string; date: string; cost: string; created_at: Date | string }>(`SELECT id, source->>'date' AS date, report#>>'{totals,spend}' AS cost, created_at
      FROM meridian.stock_plans WHERE workspace_id = $1 AND inventory_id = $2 AND (report#>>'{totals,spend}')::bigint > 0
      ORDER BY (id = $3) DESC NULLS LAST, sequence DESC LIMIT 20`, [workspace, inventory, purchaseId]);
    const choices = plans.map((r): PurchaseOption => ({ id: r.id, date: r.date, cost: Number(r.cost), createdAt: timestamp(r.created_at) }));
    const selection = id ?? (purchaseId ? null : focus.id);
    const selected = selection ? await readCashCalendar(tx, identity, selection) : null;
    return { ledgerVersion: version, inventory, focus, choices, history, selected };
  });
}

async function prepare(db: Query, identity: SessionIdentity, raw: Record<string, unknown>) {
  const version = raw.version;
  if (!versionPattern(version)) throw new ServiceError(400, "Geçerli bir defter sürümü gerekli.");
  const settings = readCashSettings(raw.settings), { file, lines } = readSchedule(raw.file);
  if (version > await ledgerHead(db, identity)) throw new ServiceError(404, "Defter sürümü bulunamadı.");
  let purchase: PurchaseBasis | null = null;
  if (raw.purchase !== null && raw.purchase !== undefined) {
    if (typeof raw.purchase !== "object" || Array.isArray(raw.purchase)) throw new CashInputError("Plan ve ödeme günü gerekli.");
    const { plan, due: rawDue } = raw.purchase as Record<string, unknown>;
    const id = idOf(plan), due = readCashDate(rawDue);
    if (due <= settings.asOf || due > addDays(settings.asOf, settings.horizon)) throw new CashInputError("Sepet ödeme günü kesimden sonra ve seçilen ufukta olmalı.");
    const saved = await readStockPlan(db, identity, id);
    if (saved.source.date > settings.asOf) throw new CashInputError("Sepetin stok kesimi, nakit kesiminden sonra olamaz.");
    const { totals } = saved.report;
    if (totals.spend <= 0) throw new CashInputError("Boş alım sepeti ödeme olarak eklenemez.");
    purchase = { id, due, revision: saved.source.revision, stockDate: saved.source.date, cost: totals.spend, skuCount: totals.fundedCount };
  }
  const manifest = file ? { name: file.name, sha256: hash(file.csv), count: lines.length } : null;
  const basis = { rules: cashRules, version, settings, purchase };
  const digest = hash(JSON.stringify({ ...basis, file: manifest }));
  const canonical = hash(JSON.stringify({ ...basis, schedule: lines.map(({ record: _record, ...line }) => line) }));
  const report = buildCashCalendar({ book: await validatedBook(db, identity, version), version, settings, schedule: lines, file: manifest, purchase });
  return { preview: { digest, report }, canonical };
}

async function checkSource(db: Query, identity: SessionIdentity, report: CashReport) {
  if (await ledgerHead(db, identity) !== report.ledger.version) throw new ServiceError(409, "Finans defteri değişti. Kaynakları yenileyip nakit planını tekrar hesaplayın.");
  if (report.purchase && (await activeInventory(db, identity))?.revision !== report.purchase.revision) throw new ServiceError(409, "Sepetin stok kesimi artık etkin değil. Yeni kesime bağlı bir plan seçin.");
}
export async function previewCash(db: Database, identity: SessionIdentity, raw: Record<string, unknown>): Promise<CashPreview> {
  try { return await readSnapshot(db, async (tx) => {
    const { preview } = await prepare(tx, identity, raw);
    await checkSource(tx, identity, preview.report);
    return preview;
  }); } catch (e) { return timing(e); }
}
export async function saveCash(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  if (typeof raw.digest !== "string" || !digestPattern.test(raw.digest)) throw new ServiceError(400, "Önce nakit planını hesaplayın.");
  let prepared: Awaited<ReturnType<typeof prepare>>;
  try { prepared = await prepare(db, identity, raw); }
  catch (e) { return timing(e); }
  const { preview: { digest, report }, canonical } = prepared;
  if (digest !== raw.digest) throw new ServiceError(409, "Takvim, kaynak veya ayarlar ön izlemeden sonra değişti.");
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const { rows: [duplicate] } = await tx.query<DbRow>(`SELECT id, digest, created_at, report FROM meridian.cash_calendars WHERE workspace_id = $1 AND canonical_sha256 = $2`, [workspace, canonical]);
    if (duplicate) return { calendar: stored(duplicate), duplicate: true };
    await checkSource(tx, identity, report);
    const { rows: [count] } = await tx.query<{ count: number }>(`SELECT count(*)::int AS count FROM meridian.cash_calendars WHERE workspace_id = $1`, [workspace]);
    if (count.count >= maxCalendars) throw new ServiceError(409, `Pilot alan en fazla ${maxCalendars} nakit senaryosu saklar.`);
    const { rows: [row] } = await tx.query<DbRow>(`INSERT INTO meridian.cash_calendars (id, workspace_id, account_id, ledger_version, stock_plan_id, digest, canonical_sha256, report)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING id,digest,created_at,report`, [randomUUID(), workspace, identity.accountId, report.ledger.version || null, report.purchase?.id ?? null, digest, canonical, JSON.stringify(report)]);
    return { calendar: stored(row), duplicate: false };
  });
}

export async function setCashFocus(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, validate?: (report: CashReport) => void) {
  const id = raw.scenario === null ? null : idOf(raw.scenario);
  const { revision } = raw;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision >= 2_147_483_647) throw new ServiceError(400, "Geçerli bir takip sürümü gerekli.");
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const current = await cashFocus(tx, identity);
    if (id === current.id && !validate) return current;
    if (id !== current.id && revision !== current.revision) throw new ServiceError(409, "Takip seçimi değişti. Kaynakları yenileyin.");
    if (id) {
      const { report } = await readCashCalendar(tx, identity, id);
      await checkSource(tx, identity, report);
      validate?.(report);
      if (!freshCalendar(report, report.ledger.version, report.purchase?.revision ?? null)) throw new ServiceError(409, "Kesimden sonraki banka kayıtları nedeniyle bu geçmiş senaryo takibe alınamaz.");
    }
    if (id === current.id) return current;
    const { rows: [row] } = await tx.query<CashFocus>(`INSERT INTO meridian.cash_focus (workspace_id, account_id, calendar_id, revision) VALUES ($1,$2,$3,$4)
      ON CONFLICT (workspace_id) DO UPDATE SET account_id = excluded.account_id, calendar_id = excluded.calendar_id, revision = excluded.revision, updated_at = now()
      RETURNING calendar_id AS id, revision`, [workspace, identity.accountId, id, current.revision + 1]);
    return row;
  });
}
