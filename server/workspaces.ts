import { randomUUID } from "node:crypto";
import { importKinds, combineImports, normalizeImport, type ImportKind, type ImportPayload } from "../lib/imports";
import type { ImportReceipt, WorkspaceSnapshot } from "../lib/contracts";
import { channels, makeReport, type ChannelFilter, type WindowDays } from "../lib/commerce";
import { reportCsv } from "../lib/csv";
import { hash, ServiceError, type SessionIdentity } from "./auth";
import type { Database, Query } from "./database";

type ImportRow = {
  id: string; kind: ImportKind; file_name: string; sha256: string; canonical_sha256: string;
  row_count: number; created_at: string | Date; active: boolean; payload: ImportPayload | null;
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const receipt = (row: ImportRow): ImportReceipt => ({ id: row.id, kind: row.kind, name: row.file_name, sha256: row.sha256, canonicalSha256: row.canonical_sha256, count: row.row_count, createdAt: new Date(row.created_at).toISOString(), active: row.active });

export async function workspaceSnapshot(db: Query, identity: SessionIdentity): Promise<WorkspaceSnapshot> {
  // Resolve heads and their immutable receipts in a single consistent, tenant-scoped read.
  const { rows } = await db.query<ImportRow>(`
    WITH scope AS (
      SELECT id, kind, sequence FROM meridian.imports WHERE workspace_id = $1
    ), heads AS (
      SELECT DISTINCT ON (kind) id FROM scope ORDER BY kind, sequence DESC
    ), visible AS (
      SELECT id FROM heads UNION SELECT id FROM (SELECT id FROM scope ORDER BY sequence DESC LIMIT 40) r
    )
    SELECT i.id, i.kind, i.file_name, i.sha256, i.canonical_sha256, i.row_count, i.created_at,
           (heads.id IS NOT NULL) AS active, CASE WHEN heads.id IS NOT NULL THEN i.payload END AS payload
    FROM visible v JOIN meridian.imports i ON i.id = v.id AND i.workspace_id = $1
    LEFT JOIN heads ON heads.id = i.id ORDER BY i.sequence DESC`, [identity.workspace.id]);
  const active = rows.flatMap(({ payload }) => payload ? [payload] : []);
  return { workspace: identity.workspace, dataset: combineImports(active, new Date().toISOString().slice(0, 10)), history: rows.map(receipt) };
}

export async function saveImport(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  if (!importKinds.includes(raw.kind as ImportKind)) throw new ServiceError(400, "Geçerli bir dosya türü seçin.");
  const kind = raw.kind as ImportKind;
  const fileName = typeof raw.name === "string" ? raw.name.trim().normalize("NFC") : "";
  if (!/^[^\u0000-\u001f\u007f/\\]{1,156}\.csv$/i.test(fileName) || typeof raw.csv !== "string") throw new ServiceError(400, "Geçerli bir .csv dosyası seçin.");
  let payload: ImportPayload;
  try { payload = normalizeImport(kind, raw.csv); }
  catch (error) { throw new ServiceError(422, error instanceof Error ? error.message : "CSV doğrulanamadı."); }
  const canonical = JSON.stringify(payload);
  const digest = hash(canonical);
  const result = await db.transaction(async (tx) => {
    // Serialize writes per workspace and make an identical upload safe even under concurrent retries.
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [identity.workspace.id]);
    const { rows: [existing] } = await tx.query<{ id: string }>(
      "SELECT id FROM meridian.imports WHERE workspace_id = $1 AND kind = $2 AND canonical_sha256 = $3", [identity.workspace.id, kind, digest]);
    if (existing) return { duplicate: true, id: existing.id };
    const { rows: [limit] } = await tx.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.imports WHERE workspace_id = $1", [identity.workspace.id]);
    if (limit.count >= 100) throw new ServiceError(409, "Bu pilot alan 100 veri sürümüyle sınırlı. Yeni sürüm için yöneticinizle iletişime geçin.");
    const id = randomUUID();
    await tx.query(`INSERT INTO meridian.imports (id, workspace_id, account_id, kind, file_name, sha256, canonical_sha256, row_count, payload)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`, [id, identity.workspace.id, identity.accountId, kind, fileName, hash(raw.csv as string), digest, payload.count, canonical]);
    return { duplicate: false, id };
  });
  return { ...result, snapshot: await workspaceSnapshot(db, identity) };
}

export async function exportWorkspaceReport(db: Query, identity: SessionIdentity, filters: URLSearchParams) {
  const revision = filters.get("revision");
  const days = Number(filters.get("days") ?? 30) as WindowDays;
  const channel = (filters.get("channel") ?? "all") as ChannelFilter;
  if (![1, 7, 30, 90].includes(days) || (channel !== "all" && !channels.includes(channel)) || !revision || !uuid.test(revision)) {
    throw new ServiceError(400, "Geçerli bir satış sürümü, tarih aralığı ve kanal seçin.");
  }
  const { rows: [row] } = await db.query<{ payload: ImportPayload }>(
    "SELECT payload FROM meridian.imports WHERE workspace_id = $1 AND kind = 'sales' AND id = $2", [identity.workspace.id, revision]);
  if (!row || row.payload.kind !== "sales") throw new ServiceError(404, "Satış sürümü bulunamadı.");
  const report = makeReport(row.payload.data, days, channel);
  return { text: `\uFEFF${reportCsv(report)}`, name: `meridian-${report.period.start}-${report.period.end}.csv`, revision };
}
