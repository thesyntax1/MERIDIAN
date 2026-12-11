import { hash, ServiceError, type SessionIdentity } from "../auth";
import type { Database, Query } from "../database";
import { mergeLedger, openBook } from "../../lib/ledger/book";
import type { LedgerImportResult, LedgerPreview } from "../../lib/ledger/contracts";
import { readLedgerPackage } from "../../lib/ledger/input";
import { eventKey, groupKey, keyOf, ledgerKinds, maxLedgerEvents, type FileReceipt, type ImportReceipt, type InputRow, type LedgerEvent, type LedgerKind, type StoredRow } from "../../lib/ledger/model";
import { reconcileLedger } from "../../lib/ledger/reconcile";

type EventRow = { payload: LedgerEvent; version: number; file_name: string; record_no: number };
type ReceiptRow = { version: number; created_at: string | Date; digest: string; row_count: number; duplicate_count: number; files: FileReceipt[] };
const encodedHash = /^[0-9a-f]{64}$/;
const receipt = (row: ReceiptRow): ImportReceipt => ({
  version: row.version, createdAt: new Date(row.created_at).toISOString(), digest: row.digest,
  count: row.row_count, duplicates: row.duplicate_count, files: row.files,
});

export async function ledgerHead(db: Query, identity: SessionIdentity) {
  const { rows: [head] } = await db.query<{ version: number }>("SELECT coalesce(max(version), 0) AS version FROM meridian.ledger_imports WHERE workspace_id = $1", [identity.workspace.id]);
  return head.version;
}

export async function ledgerHistory(db: Query, identity: SessionIdentity, head: number, selected: number) {
  const { rows } = await db.query<ReceiptRow>(`SELECT version, created_at, digest, row_count, duplicate_count, files
    FROM meridian.ledger_imports WHERE workspace_id = $1 AND version <= $2 AND (version > $2 - 20 OR version = $3)
    ORDER BY version DESC`, [identity.workspace.id, head, selected]);
  const result = rows.map(receipt);
  return { history: result.filter(({ version }) => version > head - 20), selectedReceipt: result.find(({ version }) => version === selected) ?? null };
}

export async function ledgerRows(db: Query, identity: SessionIdentity, version: number): Promise<StoredRow[]> {
  if (version === 0) return [];
  const { rows } = await db.query<EventRow>(`SELECT payload, version, file_name, record_no FROM meridian.ledger_events
    WHERE workspace_id = $1 AND version <= $2`, [identity.workspace.id, version]);
  return rows.map((row) => ({ event: row.payload, version: row.version, origin: { file: row.file_name, row: row.record_no } }));
}

function readPackage(raw: unknown, through?: string) {
  const { files, rows } = readLedgerPackage(raw, through);
  const counts = new Map<LedgerKind, number>();
  for (const { event } of rows) counts.set(event.kind, (counts.get(event.kind) ?? 0) + 1);
  const manifest: FileReceipt[] = files.map(({ kind, name, csv }) => ({ kind, name, sha256: hash(csv), count: counts.get(kind)! }));
  return { rows, manifest, digest: hash(JSON.stringify(manifest)) };
}

export async function previewLedger(db: Query, identity: SessionIdentity, raw: Record<string, unknown>, through?: string): Promise<LedgerPreview> {
  const input = readPackage(raw.files, through);
  const baseVersion = await ledgerHead(db, identity);
  const { added, duplicates, book } = mergeLedger(await ledgerRows(db, identity, baseVersion), input.rows);
  const byKind = Object.fromEntries(ledgerKinds.map((kind) => [kind, 0])) as Record<LedgerKind, number>;
  const touch = new Set<string>();
  for (const { event } of added) {
    byKind[event.kind]++;
    if ("batchId" in event) touch.add(groupKey(event.channel, event.batchId));
  }
  // A new source can also resolve a previously unknown statement reference without changing that statement.
  const newSources = new Set(added.map(({ event }) => keyOf(event)));
  for (const { event } of book.rows) if (event.kind === "statement" && event.sourceKind && event.sourceId && newSources.has(eventKey(event.sourceKind, event.channel, event.sourceId))) touch.add(groupKey(event.channel, event.batchId));
  const range = { from: book.rows[0].event.date, to: book.rows[book.rows.length - 1].event.date };
  const affected = touch.size ? [...reconcileLedger(book, range, "all").batches.entries()]
    .filter(([key]) => touch.has(key)).slice(0, 8).map(([, batch]) => batch.summary) : [];
  return { baseVersion, digest: input.digest, added: added.length, duplicates, afterEvents: book.rows.length, byKind, affected, affectedCount: touch.size, through: range.to };
}

export async function commitLedger(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, through?: string): Promise<LedgerImportResult> {
  const { baseVersion, digest } = raw;
  if (typeof baseVersion !== "number" || !Number.isInteger(baseVersion) || baseVersion < 0 || baseVersion > maxLedgerEvents || typeof digest !== "string" || !encodedHash.test(digest)) throw new ServiceError(400, "Önce paketi doğrulayın.");
  const input = readPackage(raw.files, through);
  if (input.digest !== digest) throw new ServiceError(409, "Dosyalar ön izlemeden sonra değişti. Paketi tekrar doğrulayın.");
  return db.transaction(async (tx) => {
    const workspace = identity.workspace.id;
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const head = await ledgerHead(tx, identity);
    if (baseVersion > head) throw new ServiceError(409, "Ön izleme sürümü geçersiz. Paketi tekrar doğrulayın.");
    const { added, duplicates } = mergeLedger(await ledgerRows(tx, identity, head), input.rows);
    if (!added.length) return { version: head, receipt: null, duplicates };
    if (baseVersion !== head) throw new ServiceError(409, "Defter başka bir işlemle güncellendi. Paketi tekrar doğrulayın.");
    const next = head + 1;
    const { rows: [row] } = await tx.query<ReceiptRow>(`INSERT INTO meridian.ledger_imports
      (workspace_id, account_id, version, digest, row_count, duplicate_count, files) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
      RETURNING version, created_at, digest, row_count, duplicate_count, files`, [workspace, identity.accountId, next, input.digest, added.length, duplicates, JSON.stringify(input.manifest)]);
    await insertEvents(tx, workspace, next, added);
    return { version: next, receipt: receipt(row), duplicates };
  });
}

async function insertEvents(tx: Query, workspace: string, version: number, rows: InputRow[]) {
  const payload = JSON.stringify(rows.map(({ event, origin }) => ({
    kind: event.kind, channel: event.channel, event_id: event.id, payload: event, file_name: origin.file, record_no: origin.row,
  })));
  await tx.query(`INSERT INTO meridian.ledger_events (workspace_id, version, kind, channel, event_id, payload, file_name, record_no)
    SELECT $1, $2, p.kind, p.channel, p.event_id, p.payload, p.file_name, p.record_no
    FROM jsonb_to_recordset($3::jsonb) AS p(kind text, channel text, event_id text, payload jsonb, file_name text, record_no integer)`, [workspace, version, payload]);
}

export const validatedBook = async (db: Query, identity: SessionIdentity, version: number) => openBook(await ledgerRows(db, identity, version));
