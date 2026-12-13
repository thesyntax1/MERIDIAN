import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { cashCsv } from "../lib/cash/export";
import { cashSampleDue, cashSampleFile, cashSampleSettings } from "../lib/cash/sample";
import { addDays } from "../lib/commerce";
import { readCsv } from "../lib/csv";
import { sampleFiles } from "../lib/ledger/sample";
import { cashSignals } from "../lib/ops/cash";
import { opsRules } from "../lib/ops/model";
import { purchaseCsv } from "../lib/purchases/export";
import { istanbulDay, purchaseRules, type PurchaseMovement } from "../lib/purchases/model";
import { comparePlans } from "../lib/replenishment/compare";
import { planCsv } from "../lib/replenishment/export";
import { samplePlanFiles, sampleSettings, sampleStockCsv, sampleStockDate } from "../lib/replenishment/sample";
import { hash, loginAccount, readSession, registerAccount, type SessionIdentity } from "./auth";
import { changeCase, exportCaseJournal, readBriefing, readCase, readCases } from "./cases";
import { cashView, previewCash, readCashCalendar, saveCash, setCashFocus } from "./cash";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { exportLedger } from "./ledger/reports";
import { commitLedger, ledgerHead, previewLedger } from "./ledger/store";
import { createPurchase, exportIncoming, movePurchase, readPurchaseExport, readPurchaseView } from "./purchases";
import { migrations } from "./schema";
import { planningView, previewStockPlan, readStockPlan, saveStockPlan, stockSnapshot } from "./stock-plans";
import { saveImport } from "./workspaces";

const password = "procurement-test-only-passphrase";
const params = (raw: Record<string, string> = {}) => new URLSearchParams(raw);
const sku = "SKU-101", otherSku = "SKU-201";
const day = (n: number) => addDays("2026-10-01", n);
const today = day(12);
const excludedSku = (line: string) => !new RegExp(`(?:^|,)${otherSku}(?:,|$)`).test(line);
function filesAt(cut: string, includeAll = true) {
  const delta = Math.round((Date.parse(cut) - Date.parse(sampleStockDate)) / 86400_000);
  return samplePlanFiles.map((f) => ({ ...f, csv: f.csv.replace(/\d{4}-\d{2}-\d{2}/g, (d) => addDays(d, delta)).split("\n").filter((l) => includeAll || excludedSku(l)).join("\n") }));
}
async function snapshot(db: Database, a: SessionIdentity, cut: string, includeAll = true) {
  const csv = sampleStockCsv.replaceAll(sampleStockDate, cut).split("\n").filter((l) => includeAll || excludedSku(l)).join("\n");
  return saveImport(db, a, { kind: "inventory", name: `count-${cut}.csv`, csv: includeAll ? csv : csv.replace("Termosu,5,", "Termosu,17,") });
}
const inboundRows = (r: Awaited<ReturnType<typeof exportIncoming>>) => readCsv(r.file.csv).slice(1);
const withRegister = (raw: { inventory: string; files: typeof samplePlanFiles; settings: typeof sampleSettings }) => ({ ...raw, incomingSource: "register", files: raw.files.filter((f) => f.kind !== "incoming") });
const save = async (db: Database, a: SessionIdentity, body: Record<string, unknown>) => {
  const { digest } = await previewStockPlan(db, a, body);
  return (await saveStockPlan(db, a, { ...body, digest })).plan;
};

async function exercise(db: Database) {
  const email = `buy-a-${randomUUID()}@example.test`;
  const a = (await registerAccount(db, { email, password, name: "Tedarik A" })).identity;
  const b = (await registerAccount(db, { email: `buy-b-${randomUUID()}@example.test`, password, name: "Tedarik B" })).identity;
  const cut = await snapshot(db, a, day(0));
  const manual = { inventory: cut.id, files: filesAt(day(0)), settings: sampleSettings };
  const seedPlan = await save(db, a, manual);
  const plan = seedPlan.receipt.id;
  const base = { plan, skus: [sku], requestId: randomUUID(), supplierCode: "kz", supplier: "Kuzey Ambalaj", note: "Yalnız fonlanan paket alınacak." };
  await assert.rejects(() => createPurchase(db, b, base, today), { status: 404 });
  await assert.rejects(() => readPurchaseView(db, b, params({ plan }), today), { status: 404 });
  await assert.rejects(() => createPurchase(db, a, { ...base, skus: [otherSku] }, today), { status: 422 });
  await assert.rejects(() => createPurchase(db, a, { ...base, skus: [sku, sku] }, today), { status: 422 });
  const rival = { ...base, requestId: randomUUID() };
  const draftRace = await Promise.allSettled([createPurchase(db, a, base, today), createPurchase(db, a, rival, today)]);
  const [won] = draftRace.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
  assert.equal(draftRace.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(draftRace.flatMap((r) => r.status === "rejected" ? [r.reason.status] : [])[0], 409);
  const winningBody = draftRace[0].status === "fulfilled" ? base : rival;
  const id = won.order.seed.id;
  assert.equal((await createPurchase(db, a, winningBody, today)).duplicate, true);
  await assert.rejects(() => createPurchase(db, a, { ...winningBody, supplier: "Başka firma" }, today), { status: 409 });
  assert.deepEqual(won.order.seed.source, { plan, inventory: cut.id, cut: day(0), digest: seedPlan.digest });
  assert.deepEqual(won.order.seed.lines, [{ sku, product: "Kamp Termosu", units: 36, unitCost: 22500 }]);
  assert.equal(won.order.totals.remaining, 0);
  const draftBoard = await readPurchaseView(db, a, params({ plan, order: id }), today);
  assert.deepEqual(draftBoard.draft?.unavailable, [sku]);
  assert.deepEqual(draftBoard.totals, { draft: 1, open: 0, late: 0, openCost: 0, received: 0 });
  assert.equal((await readPurchaseView(db, b, params(), today)).items.count, 0);
  await assert.rejects(() => readPurchaseView(db, b, params({ order: id, revision: "0" }), today), { status: 404 });
  await assert.rejects(() => readPurchaseExport(db, b, id, "0"), { status: 404 });
  await assert.rejects(() => readPurchaseExport(db, a, id, null), { status: 400 });
  await assert.rejects(() => readPurchaseExport(db, a, id, "1"), { status: 404 });
  await assert.rejects(() => exportIncoming(db, b, cut.id, today), { status: 404 });

  const register = withRegister(manual);
  await assert.rejects(() => previewStockPlan(db, a, { ...manual, incomingSource: "register" }), { status: 422 });
  await assert.rejects(() => previewStockPlan(db, b, register), { status: 404 });
  const emptyFeed = await previewStockPlan(db, a, register);
  assert.equal(emptyFeed.files.find((f) => f.feed)?.count, 0);
  assert.deepEqual(inboundRows(await exportIncoming(db, a, cut.id, today)), []);
  const body = (revision: number, movement: PurchaseMovement, order = id) => ({ order, revision, movement, requestId: randomUUID() });
  const confirm = { kind: "confirm", date: day(0), eta: day(4), document: "TEYIT-A", note: "Tedarikçi ilk tarihi doğruladı." } as const;
  const receipt = { kind: "receive", date: day(2), sku, units: 12, document: "IRS-A", note: "İlk 12 adet sayılarak alındı." } as const;
  await assert.rejects(() => movePurchase(db, b, body(0, confirm), today), { status: 404 });
  await assert.rejects(() => movePurchase(db, a, body(0, receipt), today), { status: 409 });
  const cmd = body(0, confirm);
  const confirmations = await Promise.all([movePurchase(db, a, cmd, today), movePurchase(db, a, cmd, today)]);
  assert.equal(confirmations.filter((p) => p.duplicate).length, 1);
  assert.equal(confirmations[0].order.revision, 1);
  await assert.rejects(() => movePurchase(db, a, { ...cmd, movement: { ...confirm, document: "TEYIT-X" } }, today), { status: 409 });
  await assert.rejects(() => saveStockPlan(db, a, { ...register, digest: emptyFeed.digest }), { status: 409 });
  const pinnedOrder = purchaseCsv(await readPurchaseExport(db, a, id, "1"), "order");
  const pinnedJournal = purchaseCsv(await readPurchaseExport(db, a, id, "1"), "journal");
  const r1 = await exportIncoming(db, a, cut.id, today);
  assert.deepEqual(inboundRows(r1), [[id, sku, sku, day(4), "36"]]);
  const external = await save(db, a, { ...manual, files: [...register.files, r1.file] });
  const fromRegister = await save(db, a, register);
  assert.equal(fromRegister.dataDigest, external.dataDigest);
  assert.notEqual(fromRegister.receipt.id, external.receipt.id, "canonical dedup may never substitute an uploaded file for the register basis");
  assert.ok(!external.files.some((f) => f.feed));
  const manifest = fromRegister.files.find((f) => f.feed)!;
  assert.deepEqual(manifest.feed, { rules: purchaseRules, cut: day(0), excluded: 0, evidenceSha256: r1.basis.evidenceSha256, orders: [{ id, revision: 1 }] });
  assert.equal(manifest.sha256, hash(r1.file.csv));
  assert.ok(comparePlans(fromRegister, external));
  assert.equal(fromRegister.report.rows.find((p) => p.sku === sku)?.incomingWithin, 36);
  const retry = await saveStockPlan(db, a, { ...register, digest: fromRegister.digest });
  assert.equal(retry.duplicate, true); assert.equal(retry.plan.receipt.id, fromRegister.receipt.id);

  const key = `late_purchase:buy:${id}.${sku}`;
  const late = await readCase(db, a, key);
  assert.equal(late.item.finding.metric?.value, 36);
  const result = await changeCase(db, a, { key, requestId: randomUUID(), fingerprint: late.item.fingerprint, revision: 0, status: "waiting", note: "Tedarikçi bir sonraki aramayı teyit etti." });
  assert.deepEqual(result.event.finding.source, { type: "purchaseOrder", id, revision: 1, sku, date: day(4) });
  const brief = await readBriefing(db, a);
  assert.deepEqual(brief.sources.purchases, { open: 1, late: 1 });
  assert.equal(brief.asOf, istanbulDay(new Date(brief.observedAt!)));
  assert.equal(brief.activeByDomain.purchase, 1);
  assert.equal(brief.decisions[0].key, key);
  assert.equal(brief.decisions[0].status, "waiting");
  assert.equal((await readBriefing(db, b)).sources.purchases, undefined);
  assert.equal((await readCases(db, b, params({ domain: "purchase" }))).items.count, 0);
  await assert.rejects(() => readCase(db, b, key), { status: 404 });
  const caseBytes = await exportCaseJournal(db, a, key);
  assert.match(caseBytes, /purchase_order_id,purchase_revision/);
  assert.deepEqual(readCsv(caseBytes)[1].slice(-2), [id, "1"]);

  await assert.rejects(() => movePurchase(db, a, body(1, { ...receipt, date: day(-1) }), today), { status: 409 });
  await assert.rejects(() => movePurchase(db, a, body(1, { ...receipt, date: day(13) }), today), { status: 422 });
  await assert.rejects(() => movePurchase(db, a, body(1, { ...receipt, units: 37 }), today), { status: 409 });
  const receipts = await Promise.allSettled([movePurchase(db, a, body(1, receipt), today), movePurchase(db, a, body(1, receipt), today)]);
  assert.equal(receipts.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(receipts.flatMap((r) => r.status === "rejected" ? [r.reason.status] : [])[0], 409);
  await assert.rejects(() => movePurchase(db, a, body(2, receipt), today), { status: 409 });
  assert.deepEqual(inboundRows(await exportIncoming(db, a, cut.id, today)), inboundRows(r1));
  assert.equal((await planningView(db, a, fromRegister.receipt.id)).selectedFeedCurrent, true, "a later-effective receipt is not related to the old cut");
  assert.equal((await readCase(db, a, key)).item.evidenceChanged, true);
  assert.equal((await readCase(db, a, key)).item.finding.metric?.value, 24);
  assert.equal((await stockSnapshot(db, a, cut.id)).stock.find((p) => p.sku === sku)?.onHand, 5);

  const full = await save(db, a, { ...manual, settings: { ...sampleSettings, budget: 4_000_000 } });
  const other = (await createPurchase(db, a, { ...base, plan: full.receipt.id, skus: [otherSku], requestId: randomUUID() }, today)).order.seed.id;
  await assert.rejects(() => movePurchase(db, a, body(0, { ...confirm, document: "teyit-a" }, other), today), { status: 409 });
  await movePurchase(db, a, body(0, { ...confirm, document: "TEYIT-B", eta: "2099-01-01" }, other), today);
  const cut2 = await snapshot(db, a, day(3), false);
  const fresh = { inventory: cut2.id, files: filesAt(day(3), false), settings: sampleSettings };
  const futureRegister = withRegister(fresh);
  const cutFeed = await exportIncoming(db, a, cut2.id, today);
  assert.deepEqual(inboundRows(cutFeed), [[id, sku, sku, day(4), "24"]]);
  assert.equal(cutFeed.basis.excluded, 1);
  assert.equal(cutFeed.basis.orders.length, 2);
  await assert.rejects(() => exportIncoming(db, a, cut.id, today), { status: 409 });
  await assert.rejects(() => createPurchase(db, a, { ...base, requestId: randomUUID() }, today), { status: 409 });
  const freshPlan = await save(db, a, futureRegister);
  const freshCsv = planCsv(freshPlan);
  assert.match(freshCsv, /inbound_evidence_sha256/);
  assert.match(freshCsv, new RegExp(cutFeed.basis.evidenceSha256));
  const line = freshPlan.report.rows.find((r) => r.sku === sku)!;
  assert.equal(line.onHand, 17);
  assert.equal(line.incomingWithin, 24);

  // A movement commits between preparation and the writer transaction. The guard must also run for canonical replays.
  const revise = body(2, { kind: "reschedule", date: day(3), eta: day(8), sku, document: "VADE-A", note: "Kalan sevk için yeni teyit." });
  let transactions = 0;
  const raced: Database = { ...db, async transaction(work) {
    if (++transactions === 2) await movePurchase(db, a, revise, today);
    return db.transaction(work);
  } };
  await assert.rejects(() => saveStockPlan(raced, a, { ...futureRegister, digest: freshPlan.digest }), { status: 409, message: /Tedarik defteri dayanağı değişti/ });
  assert.equal((await planningView(db, a, freshPlan.receipt.id)).selectedFeedCurrent, false);
  assert.equal((await readCases(db, a, params())).sources.stock?.fresh, false);
  assert.equal((await readPurchaseView(db, a, params({ plan: freshPlan.receipt.id }), today)).stalePlan, true);
  assert.equal(planCsv(await readStockPlan(db, a, freshPlan.receipt.id)), freshCsv);
  const after = await movePurchase(db, a, body(3, { kind: "cancel", date: day(3), sku, units: 6, document: "IPTAL-A", note: "Bir paket sevkten çıkarıldı." }), today);
  assert.equal(after.order.totals.remaining, 18);
  const adjusted = await save(db, a, futureRegister);
  assert.equal((await planningView(db, a, adjusted.receipt.id)).selectedFeedCurrent, true);
  assert.equal((await readCases(db, a, params())).sources.stock?.fresh, true);
  assert.deepEqual(inboundRows(await exportIncoming(db, a, cut2.id, today)), [[id, sku, sku, day(8), "18"]]);
  assert.equal((await readPurchaseView(db, a, params({ order: id, revision: "1" }), today)).selected?.head, 4);
  assert.equal(purchaseCsv(await readPurchaseExport(db, a, id, "1"), "order"), pinnedOrder);
  assert.equal(purchaseCsv(await readPurchaseExport(db, a, id, "1"), "journal"), pinnedJournal);

  const done = await movePurchase(db, a, body(4, { ...receipt, date: day(5), units: 18, document: "IRS-B" }), today);
  assert.equal(done.order.state, "closed"); assert.equal(done.order.totals.received, 30);
  assert.equal(done.order.totals.onTime, 12, "a delivery before revised ETA can still be late under the first ETA");
  assert.equal((await readCase(db, a, key)).item.status, "retired");
  assert.equal(await exportCaseJournal(db, a, key), caseBytes);
  const oldStill = await exportIncoming(db, a, cut2.id, today);
  assert.deepEqual(inboundRows(oldStill), [[id, sku, sku, day(8), "18"]]);
  const staleCountPlan = await save(db, a, fresh);
  await assert.rejects(() => createPurchase(db, a, { ...base, plan: staleCountPlan.receipt.id, requestId: randomUUID() }, today), { status: 409 });
  const cut3 = await snapshot(db, a, day(6), false);
  const last = { inventory: cut3.id, files: filesAt(day(6), false), settings: sampleSettings };
  const latest = await save(db, a, withRegister(last));
  assert.deepEqual(inboundRows(await exportIncoming(db, a, cut3.id, today)), []);
  const draft = (await createPurchase(db, a, { ...base, plan: latest.receipt.id, requestId: randomUUID() }, today)).order;
  const voided = await movePurchase(db, a, body(0, { kind: "void", date: day(6), note: "Sayıma göre teklif geri çekildi." }, draft.seed.id), today);
  assert.equal(voided.order.state, "void");
  assert.deepEqual((await readPurchaseView(db, a, params({ plan: latest.receipt.id }), today)).draft?.unavailable, []);
  const replaced = (await createPurchase(db, a, { ...base, plan: latest.receipt.id, requestId: randomUUID() }, today)).order.seed.id;
  await snapshot(db, a, day(7), false);
  await assert.rejects(() => movePurchase(db, a, body(0, { ...confirm, date: day(7), eta: day(9), document: "TEYIT-Z" }, replaced), today), { status: 409 });
  assert.equal((await movePurchase(db, a, body(0, { kind: "void", date: day(7), note: "Daha yeni sayım yüklenmiş." }, replaced), today)).order.state, "void");
  assert.equal(await ledgerHead(db, a), 0);
  assert.equal((await cashView(db, a, null, null)).history.length, 0);
  return { email, id, pinnedJournal };
}

test("PGlite procurement persists exact movement evidence and feeds only confirmed cut residuals", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-purchases-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { email, id, pinnedJournal } = await exercise(db);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const { identity } = await loginAccount(db, { email, password });
    assert.equal((await readPurchaseView(db, identity, params({ order: id }), today)).selected?.state, "closed");
    assert.equal(purchaseCsv(await readPurchaseExport(db, identity, id, "1"), "journal"), pinnedJournal);
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});

test("native PostgreSQL enforces concurrent purchase drafts, revisions, cut pins and workspace scope", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});

const cashKey = "cash_stress:cash:STRESS";

test("populated v4 → v5 preserves auth, stock, ledger, cash focus and evidence before enabling purchases", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-v4-to-v5-"));
  let db: Database | undefined;
  try {
    const old = new PGlite(dir);
    const legacy: Database = {
      query: (q, args) => old.query(q, args), exec: (q) => old.exec(q), close: () => old.close(),
      transaction: (fn) => old.transaction((tx) => fn({ query: (q, args) => tx.query(q, args), exec: (q) => tx.exec(q) })),
    };
    let token!: string, calendarId!: string, planId!: string, stockBytes!: string, cashBytes!: string, ledgerBytes!: string;
    const cut = sampleStockDate;
    const filter = new URLSearchParams({ report: "batches", version: "1", from: "2026-11-01", to: cut, channel: "all" });
    try {
      await old.waitReady;
      for (const m of migrations) if (m.version <= 4) await old.exec(m.sql);
      await old.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1),(2),(3),(4)");
      const account = await registerAccount(legacy, { email: "upgrade-v4@example.test", password, name: "V4 pilot" });
      token = account.token;
      const a = account.identity;
      const stock = await snapshot(legacy, a, cut);
      const plan = await save(legacy, a, { inventory: stock.id, files: samplePlanFiles, settings: sampleSettings });
      planId = plan.receipt.id; stockBytes = planCsv(plan);
      const preview = await previewLedger(legacy, a, { files: sampleFiles });
      await commitLedger(legacy, a, { files: sampleFiles, ...preview });
      ledgerBytes = (await exportLedger(legacy, a, filter)).text;
      const schedule = { version: 1, settings: cashSampleSettings, file: cashSampleFile, purchase: { plan: planId, due: cashSampleDue } };
      const proposal = await previewCash(legacy, a, schedule);
      const { calendar } = await saveCash(legacy, a, { ...schedule, digest: proposal.digest });
      calendarId = calendar.receipt.id; cashBytes = cashCsv(calendar.report, "daily", calendar);
      await setCashFocus(legacy, a, { scenario: calendarId, revision: 0 });
      const signal = cashSignals(calendar).find(({ finding }) => finding.key === cashKey)!;
      const fingerprint = hash(JSON.stringify([opsRules, cashKey, signal.material]));
      await legacy.query(`INSERT INTO meridian.case_events (workspace_id,case_key,revision,request_id,account_id,command_digest,fingerprint,from_status,status,note,finding)
        VALUES ($1,$2,1,$3,$4,$5,$6,'open','investigating','V4 nakit açığı inceleniyor.',$7::jsonb)`, [a.workspace.id,cashKey,randomUUID(),a.accountId,hash("v4-decision"),fingerprint,JSON.stringify(signal.finding)]);
    } finally { await legacy.close(); }
    db = await embeddedDatabase(dir);
    const a = (await readSession(db, token))!;
    assert.ok(a);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
    const historic = await readCashCalendar(db, a, calendarId);
    assert.deepEqual((await cashView(db, a, null, null)).focus, { id: calendarId, revision: 1 });
    assert.equal(cashCsv(historic.report, "daily", historic), cashBytes);
    assert.equal(planCsv(await readStockPlan(db, a, planId)), stockBytes);
    assert.equal((await exportLedger(db, a, filter)).text, ledgerBytes);
    assert.equal((await readCase(db, a, cashKey)).item.status, "investigating");
    assert.equal((await readCase(db, a, cashKey)).events[0].note, "V4 nakit açığı inceleniyor.");
    const created = await createPurchase(db, a, { plan: planId, skus: [sku], supplierCode: "MY", supplier: "Migration test", note: "Tedarik pilotu açık.", requestId: randomUUID() }, cut);
    assert.equal(created.order.seed.lines[0].units, 36);
    assert.equal((await readCase(db, a, cashKey)).item.status, "investigating", "draft creation must not distort monitored cash");
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});
