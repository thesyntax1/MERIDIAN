import { purchaseSignals } from "../lib/ops/purchases";
import { overdueRows } from "../lib/purchases/journal";
import { istanbulDay } from "../lib/purchases/model";
import { planFeedCurrent, purchasePositions } from "./purchase-store";
import { freshCalendar } from "../lib/cash/calendar";
import { cashSignals } from "../lib/ops/cash";
import { focusedCalendar } from "./cash";
import { ledgerHead, validatedBook } from "./ledger/store";
import { hash, ServiceError, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { activeInventory, latestStockPlan, uuidFormat } from "./stock-plans";
import { briefingFromQueue, briefingLimit, type BriefingDecision } from "../lib/ops/briefing";
import { caseJournal } from "../lib/ops/export";
import { ledgerSignals, stockSignals } from "../lib/ops/findings";
import { allowedTransitions, caseKeyPattern, caseStates, opsDomains, opsRules, queueFilters, type CaseCommand, type CaseDetail, type CaseEvent, type CaseState, type CaseTail, type Domain, type Finding, type Fingerprinted, type QueueFilter, type Sources } from "../lib/ops/model";
import { liveCase, queue, retiredCase } from "../lib/ops/queue";

const fingerprintFormat = /^[0-9a-f]{64}$/;
const maxHistory = 150;
const maxEvents = 10_000;
type Row = { revision: number; fingerprint: string; from_status: CaseState; status: CaseState; note: string; created_at: string | Date; finding: Finding; actor: string; command_digest: string };
const event = (row: Row): CaseEvent => ({ revision: row.revision, fingerprint: row.fingerprint, from: row.from_status, status: row.status, note: row.note,
  createdAt: new Date(row.created_at).toISOString(), finding: row.finding, actor: row.actor });

async function liveFindings(db: Query, identity: SessionIdentity, today = istanbulDay()): Promise<{ current: Fingerprinted[]; sources: Sources }> {
  const version = await ledgerHead(db, identity);
  const stock = await activeInventory(db, identity);
  const plan = await latestStockPlan(db, identity);
  const calendar = await focusedCalendar(db, identity);
  const purchases = await purchasePositions(db, identity);
  const book = await validatedBook(db, identity, version);
  const fresh = !!plan && plan.source.revision === stock?.revision && await planFeedCurrent(db, identity, plan, purchases);
  const signals = ledgerSignals(book, version);
  if (plan && fresh) signals.push(...stockSignals(plan.report, plan.receipt.id, plan.files.some((p) => !!p.feed)));
  const cashFresh = !!calendar && freshCalendar(calendar.report, version, stock?.revision ?? null);
  if (calendar && cashFresh) signals.push(...cashSignals(calendar));
  signals.push(...purchaseSignals(purchases, today));
  return {
    current: signals.map(({ finding, material }) => ({ finding, fingerprint: hash(JSON.stringify([opsRules, finding.key, material])) })),
    sources: { ledgerVersion: version, ledgerCut: book.rows.at(-1)?.event.date ?? null,
      stock: plan ? { id: plan.receipt.id, date: plan.source.date, fresh } : null, hasStockSnapshot: !!stock,
      ...(purchases.length ? { purchases: { open: purchases.filter((p) => !!p.totals.remaining).length, late: purchases.filter((p) => overdueRows(p, today).length > 0).length } } : {}),
      ...(calendar ? { cash: { id: calendar.receipt.id, date: calendar.report.settings.asOf, fresh: cashFresh } } : {}) },
  };
}

const columns = "e.revision, e.fingerprint, e.from_status, e.status, e.note, e.created_at, e.finding, e.command_digest, a.email AS actor";
const caseFrom = "FROM meridian.case_events e JOIN meridian.accounts a ON a.workspace_id = e.workspace_id AND a.id = e.account_id";

async function allCaseTails(db: Query, identity: SessionIdentity) {
  const { rows } = await db.query<Pick<Row, "revision" | "fingerprint" | "status" | "created_at" | "finding">>(`SELECT DISTINCT ON (case_key) revision, fingerprint, status, created_at, finding
    FROM meridian.case_events WHERE workspace_id = $1 ORDER BY case_key, revision DESC`, [identity.workspace.id]);
  return rows.map((row): CaseTail => ({ revision: row.revision, fingerprint: row.fingerprint, status: row.status, createdAt: new Date(row.created_at).toISOString(), finding: row.finding }));
}
async function caseEvents(db: Query, identity: SessionIdentity, key: string, limit: number) {
  const { rows } = await db.query<Row>(`SELECT ${columns} ${caseFrom} WHERE e.workspace_id = $1 AND e.case_key = $2 ORDER BY e.revision DESC LIMIT $3`, [identity.workspace.id, key, limit]);
  return rows.map(event);
}
function validKey(key: unknown): key is string { return typeof key === "string" && caseKeyPattern.test(key); }

export async function readCases(db: Database, identity: SessionIdentity, search: URLSearchParams) {
  const filter = (search.get("filter") ?? "active") as QueueFilter;
  const domain = (search.get("domain") ?? "all") as Domain | "all";
  const page = search.get("page") ?? "1";
  if (!queueFilters.includes(filter) || (domain !== "all" && !opsDomains.includes(domain)) || !/^[1-9]\d{0,4}$/.test(page)) throw new ServiceError(400, "Geçerli bir kuyruk filtresi seçin.");
  return readSnapshot(db, async (tx) => {
    const { current, sources } = await liveFindings(tx, identity);
    return queue(current, await allCaseTails(tx, identity), sources, { filter, domain, page: Number(page) });
  });
}

export async function readBriefing(db: Database, identity: SessionIdentity) {
  return readSnapshot(db, async (tx) => {
    const now = new Date(), asOf = istanbulDay(now);
    const { current, sources } = await liveFindings(tx, identity, asOf);
    const active = queue(current, await allCaseTails(tx, identity), sources, { filter: "active", domain: "all", page: 1 });
    const { rows } = await tx.query<Omit<BriefingDecision, "createdAt"> & { created_at: string | Date }>(`SELECT case_key AS key, revision, status, created_at,
      finding->>'domain' AS domain, finding->>'title' AS title, finding->>'subject' AS subject
      FROM meridian.case_events WHERE workspace_id = $1
      ORDER BY created_at DESC, case_key, revision DESC LIMIT $2`, [identity.workspace.id, briefingLimit]);
    return briefingFromQueue(active, asOf, now.toISOString(), rows.map(({ created_at, ...row }) => ({ ...row, createdAt: new Date(created_at).toISOString() })));
  });
}

export async function readCase(db: Database, identity: SessionIdentity, key: string): Promise<CaseDetail> {
  if (!validKey(key)) throw new ServiceError(400, "Geçerli bir inceleme kaydı seçin.");
  return readSnapshot(db, async (tx) => {
    const { current } = await liveFindings(tx, identity);
    const live = current.find(({ finding }) => finding.key === key);
    const events = await caseEvents(tx, identity, key, maxHistory);
    if (live) return { item: liveCase(live, events[0]), events };
    if (!events.length) throw new ServiceError(404, "Bu inceleme kaydı bulunamadı.");
    return { item: retiredCase(events[0]), events };
  });
}

export async function exportCaseJournal(db: Query, identity: SessionIdentity, key: string) {
  if (!validKey(key)) throw new ServiceError(400, "Geçerli bir inceleme kaydı seçin.");
  const events = await caseEvents(db, identity, key, maxHistory);
  if (!events.length) throw new ServiceError(404, "Bu bulgu için karar geçmişi yok.");
  return caseJournal(events);
}

function command(raw: Record<string, unknown>): CaseCommand {
  const { key, fingerprint, revision, status, requestId } = raw;
  const note = typeof raw.note === "string" ? raw.note.trim().replace(/\r\n/g, "\n").normalize("NFC") : "";
  if (!validKey(key) || typeof fingerprint !== "string" || !fingerprintFormat.test(fingerprint) || typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > maxHistory
    || !caseStates.includes(status as CaseState) || typeof requestId !== "string" || !uuidFormat.test(requestId)) throw new ServiceError(400, "Geçerli bir inceleme durumu ve sürüm gerekli.");
  const n = [...note].length;
  if (n < 4 || n > 500 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(note.replaceAll("\n", ""))) throw new ServiceError(400, "İşlem için 4–500 karakter açıklama yazın.");
  return { key, fingerprint, revision, status: status as CaseState, note, requestId: requestId.toLowerCase() };
}

export async function changeCase(db: Database, identity: SessionIdentity, raw: Record<string, unknown>) {
  const input = command(raw);
  const digest = hash(JSON.stringify(input));
  return db.transaction(async (tx) => {
    const workspace = identity.workspace.id;
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const { rows: [duplicate] } = await tx.query<Row>(`SELECT ${columns} ${caseFrom} WHERE e.workspace_id = $1 AND e.request_id = $2`, [workspace, input.requestId]);
    if (duplicate) {
      if (duplicate.command_digest !== digest) throw new ServiceError(409, "Bu işlem kimliği farklı bir değişiklikle kullanıldı.");
      return { event: event(duplicate), duplicate: true };
    }
    const { current } = await liveFindings(tx, identity);
    const live = current.find(({ finding }) => finding.key === input.key);
    if (!live) throw new ServiceError(404, "Bu bulgu güncel kaynaklarda bulunmuyor. Kuyruğu yenileyin.");
    const [last] = await caseEvents(tx, identity, input.key, 1);
    const item = liveCase(live, last);
    if (item.revision !== input.revision || item.fingerprint !== input.fingerprint) throw new ServiceError(409, "Kayıt veya dayanak başka bir işlemle değişti. Güncel bulguyu tekrar inceleyin.");
    if (!allowedTransitions[item.status as CaseState].includes(input.status)) throw new ServiceError(409, "Bu durum geçişi geçerli değil.");
    const { rows: [count] } = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM meridian.case_events WHERE workspace_id = $1`, [workspace]);
    if (count.n >= maxEvents || item.revision >= maxHistory) throw new ServiceError(409, "Pilot inceleme geçmişi sınırına ulaşıldı.");
    const { rows: [row] } = await tx.query<Omit<Row, "actor">>(`INSERT INTO meridian.case_events
      (workspace_id, case_key, revision, request_id, account_id, command_digest, fingerprint, from_status, status, note, finding)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
      RETURNING revision,fingerprint,from_status,status,note,created_at,finding,command_digest`,
    [workspace, input.key, item.revision + 1, input.requestId, identity.accountId, digest, item.fingerprint, item.status, input.status, input.note, JSON.stringify(item.finding)]);
    return { event: event({ ...row, actor: identity.workspace.email }), duplicate: false };
  });
}
