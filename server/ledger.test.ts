import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import sellerControls from "../fixtures/finance/seller-acceptance/controls.json";
import { openBook } from "../lib/ledger/book";
import { readControls } from "../lib/ledger/controls";
import { readLedgerPackage } from "../lib/ledger/input";
import { reconcileLedger } from "../lib/ledger/reconcile";
import { sampleFiles } from "../lib/ledger/sample";
import { compareSellerDelivery } from "../lib/ledger/seller-delivery";
import { importTemplates } from "../lib/imports";
import { acceptanceFixture } from "../scripts/acceptance-fixture";
import { hash, loginAccount, registerAccount } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { readLedgerAudit } from "./ledger/audit";
import { readSkuDecisions } from "./ledger/decisions";
import { readLedgerOrders } from "./ledger/orders";
import { exportLedger, readLedgerEvidence, readLedgerView } from "./ledger/reports";
import { commitLedger, ledgerHead, ledgerRows, previewLedger } from "./ledger/store";
import { initialMigration, migrations } from "./schema";
import { saveImport, workspaceSnapshot } from "./workspaces";

const secret = "ledger-test-only-passphrase";
const empty = () => new URLSearchParams();
const pinned = (version = 1) => new URLSearchParams({ version: String(version), from: "2026-11-06", to: "2026-11-18", channel: "Trendyol", batch: "TY-1117-C", batchChannel: "Trendyol" });
const orderLink = (version = 1) => new URLSearchParams({ version: String(version), from: "2026-11-06", to: "2026-11-18", channel: "Trendyol", order: "TY-61001", orderChannel: "Trendyol" });
const sellerCut = (version = 1) => new URLSearchParams({ version: String(version), channel: sellerControls.channel, from: sellerControls.from, to: sellerControls.to });
const auditCut = (version = 1) => new URLSearchParams({ version: String(version), from: "2026-11-06", to: "2026-11-18", channel: "Trendyol", before: "2026-11-15", beforeVersion: "1" });
const decisionPin = (version = 1) => new URLSearchParams({ version: String(version), from: "2026-11-12", to: "2026-11-18", channel: "all", sku: "SKU-T01", skuChannel: "Trendyol" });
const transfer = (id: string, amount: string, batch = "TY-1117-C") => [{ kind: "transfer", name: `bank-${id}.csv`, csv: `event_id,date,channel,batch_id,amount\n${id},2026-11-18,Trendyol,${batch},${amount}\n` }];

async function exercise(db: Database) {
  const email = `ledger-a-${randomUUID()}@example.test`;
  const { identity } = await registerAccount(db, { email, name: "Defter A", password: secret });
  const other = (await registerAccount(db, { email: `ledger-b-${randomUUID()}@example.test`, name: "Defter B", password: secret })).identity;
  const files = sampleFiles;
  const preview = await previewLedger(db, identity, { files });
  assert.equal(preview.baseVersion, 0);
  assert.equal(preview.added, readLedgerPackage(sampleFiles).rows.length);
  assert.equal(preview.affectedCount, 5);
  assert.equal(await ledgerHead(db, identity), 0); // preview is read only
  assert.equal((await readLedgerView(db, identity, empty())).profit.totals.result, null);
  await assert.rejects(() => commitLedger(db, identity, { files, baseVersion: 0, digest: "a".repeat(64) }), { status: 409 });

  const results = await Promise.all([commitLedger(db, identity, { files, ...preview }), commitLedger(db, identity, { files, ...preview })]);
  const committed = results.find((r) => r.receipt)!.receipt!;
  assert.equal(results.filter((r) => !!r.receipt).length, 1);
  assert.equal(results.find((r) => !r.receipt)!.duplicates, preview.added);
  assert.equal(committed.version, 1);
  assert.equal(committed.files[0].sha256, hash(files[0].csv));
  assert.equal(committed.digest, preview.digest);
  const view = await readLedgerView(db, identity, empty());
  assert.equal(view.eventCount, committed.count);
  assert.equal(view.profit.totals.result, 89900);
  assert.deepEqual(view.history.map((v) => v.version), [1]);
  assert.equal((await readLedgerView(db, other, empty())).eventCount, 0);
  const orders = await readLedgerOrders(db, identity, empty());
  assert.ok("orders" in orders);
  assert.equal(orders.totals.periodResult, view.profit.totals.result);
  const firstCut = await readLedgerView(db, identity, sellerCut());
  const cutOrders = await readLedgerOrders(db, identity, sellerCut());
  assert.equal(firstCut.profit.totals.result, sellerControls.profit.result);
  assert.ok("orders" in cutOrders);
  assert.equal(cutOrders.totals.periodResult, sellerControls.profit.result);
  assert.equal(firstCut.cash.totals.bankInPeriod, sellerControls.bankInPeriod);
  assert.equal(firstCut.cash.batches.count, 3);
  for (const [id, check] of Object.entries(sellerControls.batches)) {
    const actual = firstCut.cash.batches.items.find((b) => b.id === id);
    assert.equal(actual?.posted, check.posted);
    assert.equal(actual?.bank, check.bank);
    assert.equal(actual?.platformDelta, check.platformDelta);
    assert.equal(actual?.bankDelta, check.bankDelta);
  }
  const originalOrder = await readLedgerOrders(db, identity, orderLink());
  assert.ok("order" in originalOrder);
  assert.equal(originalOrder.order.result, 59885);
  assert.deepEqual(originalOrder.records.items.find(({ row }) => row.event.id === "S-01")?.row.origin, { file: "sales.csv", row: 2 });
  await assert.rejects(() => readLedgerOrders(db, other, orderLink()), { status: 404 });
  await assert.rejects(() => readLedgerOrders(db, identity, new URLSearchParams({ order: "TY-61001" })), { status: 400 });
  await assert.rejects(() => readLedgerEvidence(db, other, pinned()), { status: 404 });
  const owned = pinned(); owned.set("report", "evidence");
  await assert.rejects(() => exportLedger(db, other, owned), { status: 404 });
  await assert.rejects(() => exportLedger(db, identity, new URLSearchParams({ report: "evidence" })), { status: 400 });
  await assert.rejects(() => readLedgerView(db, identity, new URLSearchParams({ from: "2026-02-30" })), { status: 400 });
  const wrongChannel = pinned(); wrongChannel.set("channel", "Hepsiburada");
  await assert.rejects(() => readLedgerEvidence(db, identity, wrongChannel), { status: 404 });
  const initial = await exportLedger(db, identity, owned);
  assert.match(initial.text, /missing_bank/);
  assert.doesNotMatch(initial.text, /BANK-FINAL/);

  const decision = await readSkuDecisions(db, identity, decisionPin());
  assert.equal(decision.selected?.delta, -52390);
  assert.equal(decision.selected?.previous?.result, 49825);
  assert.equal(decision.selected?.current?.result, -2565);
  assert.equal(decision.pinned, true);
  assert.equal((await readSkuDecisions(db, other, empty())).products.count, 0);
  await assert.rejects(() => readSkuDecisions(db, other, decisionPin()), { status: 404 });
  await assert.rejects(() => readSkuDecisions(db, identity, new URLSearchParams("sku=SKU-T01")), { status: 400 });
  const beforeAudit = await readLedgerAudit(db, identity, auditCut());
  assert.equal(beforeAudit.format, "json");
  if (beforeAudit.format !== "json") throw new Error("Denetim görünümü bekleniyor.");
  assert.equal(beforeAudit.view.totals.result, view.profit.totals.result);
  assert.equal(beforeAudit.view.followUp?.netMovement, 29235);
  const exportCut = auditCut(); exportCut.set("format", "csv");
  const auditExport = await readLedgerAudit(db, identity, exportCut);
  assert.equal(auditExport.format, "csv");
  if (auditExport.format !== "csv") throw new Error("Denetim CSV’si bekleniyor.");
  assert.match(auditExport.csv, /,private,all,1,/);
  assert.match(auditExport.csv, new RegExp(`workspace=${identity.workspace.id}`));
  await assert.rejects(() => readLedgerAudit(db, other, exportCut), { status: 404 });
  await assert.rejects(() => readLedgerAudit(db, identity, new URLSearchParams("format=csv")), { status: 400 });
  const skuCut = sellerCut(); skuCut.set("to", "2026-11-18"); skuCut.set("sku", "SKU-T05");
  const skuEvidence = (await readLedgerView(db, identity, skuCut)).profit.focusRecords;
  assert.equal(skuEvidence?.count, 3);
  assert.equal(skuEvidence?.items.reduce((sum, entry) => sum + entry.impact, 0), -1000);
  assert.equal(skuEvidence?.items.find((r) => r.row.event.id === "F-04")?.row.origin.file, "charges.csv");

  const bank = transfer("BANK-FINAL", "150.00");
  const staleFiles = transfer("BANK-OTHER", "20.00", "TY-1118-D");
  const p1 = await previewLedger(db, identity, { files: bank });
  const p2 = await previewLedger(db, identity, { files: staleFiles });
  assert.equal(p1.affected[0].status, "amounts_equal");
  const v2 = await commitLedger(db, identity, { files: bank, ...p1 });
  assert.equal(v2.version, 2);
  await assert.rejects(() => commitLedger(db, identity, { files: staleFiles, ...p2 }), { status: 409 });
  const conflict = transfer("BANK-FINAL", "149.99");
  await assert.rejects(() => previewLedger(db, identity, { files: conflict }), { code: "conflict" });
  const extra = { ...bank[0], csv: bank[0].csv + "BANK-FAILED,2026-11-18,Trendyol,TY-1117-C,invalide\n" };
  await assert.rejects(() => previewLedger(db, identity, { files: [extra] }), { code: "row" });
  assert.equal(await ledgerHead(db, identity), 2);
  assert.equal((await ledgerRows(db, identity, 2)).length, preview.added + 1);
  assert.equal((await ledgerRows(db, identity, 1)).length, preview.added);
  assert.equal((await exportLedger(db, identity, owned)).text, initial.text);
  const evidence = await readLedgerEvidence(db, identity, pinned(2));
  assert.equal(evidence.summary.bankDelta, 0);
  const freeze = sellerCut(2); freeze.set("batch", "TY-1117-C"); freeze.set("batchChannel", "Trendyol");
  assert.equal((await readLedgerEvidence(db, identity, freeze)).summary.bank, null, "later bank date is outside the acceptance cutoff");

  // Compare the stored workspace export to the separately prepared, narrower local acceptance package.
  const controls = readControls(sellerControls);
  const sourceFiles = (await acceptanceFixture()).filter((file) => "kind" in file);
  const sourceBook = openBook(readLedgerPackage(sourceFiles).rows);
  const sourceSummaries = [...reconcileLedger(sourceBook, controls, controls.channel).batches.values()].map(({ summary }) => summary);
  const download = async (version: number) => {
    const params = sellerCut(version); params.set("report", "batches"); params.set("status", "all");
    return (await exportLedger(db, identity, params)).text;
  };
  const v1Download = await download(1), v2Download = await download(2);
  const delivery = compareSellerDelivery(v1Download, 1, controls, sourceSummaries);
  assert.deepEqual([delivery.ok, delivery.checkedFields, delivery.observedBankPayouts, delivery.pendingBankPayouts], [true, 36, 2, 1]);
  assert.equal(v2Download.replaceAll("TRY-LEDGER-1,2,", "TRY-LEDGER-1,1,"), v1Download, "totals alone cannot tell which version was downloaded");
  assert.deepEqual(compareSellerDelivery(v2Download, 1, controls, sourceSummaries).issues,
    [2, 3, 4].map((record) => ({ code: "scope_mismatch", record, field: "version" })));

  const receipt = evidence.rows.items.find(({ row }) => row.event.id === "BANK-FINAL")?.row;
  assert.equal(receipt?.version, 2);
  assert.deepEqual(receipt?.origin, { file: "bank-BANK-FINAL.csv", row: 2 });
  const v2Evidence = pinned(2); v2Evidence.set("report", "evidence");
  assert.match((await exportLedger(db, identity, v2Evidence)).text, /BANK-FINAL/);

  // This v0.2 operation creates its own revision and never alters the finance book.
  await saveImport(db, identity, { kind: "payments", name: "legacy-pay.csv", csv: importTemplates.payments });
  assert.equal((await workspaceSnapshot(db, identity)).history.length, 1);
  assert.equal((await readLedgerView(db, identity, empty())).head, 2);
  const afterBank = await readLedgerOrders(db, identity, orderLink(2));
  assert.ok("order" in afterBank);
  assert.equal(afterBank.order.result, originalOrder.order.result, "bank movement must not change order result");
  assert.deepEqual((await readSkuDecisions(db, identity, decisionPin(2))).selected, decision.selected, "bank transfer must not enter the SKU bridge");
  const afterAudit = await readLedgerAudit(db, identity, auditCut(2));
  assert.equal(afterAudit.format, "json");
  if (afterAudit.format !== "json") throw new Error("Denetim görünümü bekleniyor.");
  assert.equal(afterAudit.view.totals.result, beforeAudit.view.totals.result);
  assert.equal(afterAudit.view.followUp?.netMovement, 29235, "first missing bank is not treated as a prior measured gap");
  assert.equal(afterAudit.view.items.items.some((row) => row.id === "TY-1117-C"), false);
  assert.deepEqual(await readLedgerAudit(db, identity, exportCut), auditExport, "pinned CSV stable after a new transfer");
  const lateCost = [{ kind: "charge", name: "late-order-cost.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nLATE-01,2026-11-06,Trendyol,S-01,operating,2.00,external\n" }];
  const late = await previewLedger(db, identity, { files: lateCost });
  assert.equal((await commitLedger(db, identity, { files: lateCost, ...late })).version, 3);
  const latestDecision = await readSkuDecisions(db, identity, decisionPin(3));
  assert.equal(latestDecision.selected?.previous?.result, 49625);
  assert.equal(latestDecision.selected?.current?.result, -2565);
  assert.equal(latestDecision.selected?.delta, -52190);
  assert.deepEqual((await readSkuDecisions(db, identity, decisionPin())).selected, decision.selected);
  const updatedOrder = await readLedgerOrders(db, identity, orderLink(3));
  assert.ok("order" in updatedOrder);
  assert.equal(updatedOrder.order.result, 59685);
  assert.deepEqual(await readLedgerOrders(db, identity, orderLink()), originalOrder, "same cutoff, old version is byte-equivalent data");

  const separate = [{ kind: "sale", name: "separate-order.csv", csv: "event_id,date,channel,order_id,line_id,sku,product,units,gross,seller_discount\nS-01,2026-11-06,Trendyol,TY-61001,01,SKU-B,Diğer alan ürünü,1,10.00,0.00\n" }];
  const pOther = await previewLedger(db, other, { files: separate });
  await commitLedger(db, other, { files: separate, ...pOther });
  const otherDecision = await readSkuDecisions(db, other, decisionPin());
  assert.equal(otherDecision.selected, null);
  assert.deepEqual(otherDecision.products.items, [{ sku: "SKU-B", channel: "Trendyol", product: "Diğer alan ürünü", current: null, previous: 1000, missingCost: true }]);
  const otherAudit = await readLedgerAudit(db, other, exportCut);
  assert.equal(otherAudit.format, "csv");
  if (otherAudit.format !== "csv") throw new Error("Denetim CSV’si bekleniyor.");
  assert.match(otherAudit.csv, /Diğer alan ürünü/);
  assert.doesNotMatch(otherAudit.csv, /TY-1114-A|SKU-T05|292\.35/);
  assert.match(otherAudit.csv, new RegExp(`workspace=${other.workspace.id}`));
  assert.deepEqual(await readLedgerAudit(db, identity, exportCut), auditExport);
  const otherOrder = await readLedgerOrders(db, other, orderLink());
  assert.ok("order" in otherOrder);
  assert.equal(otherOrder.order.result, 1000);
  assert.equal(otherOrder.records.items[0].row.origin.file, "separate-order.csv");
  assert.equal(otherOrder.batches.count, 0);
  assert.deepEqual(await readLedgerOrders(db, identity, orderLink()), originalOrder);
  return { email, events: preview.added + 2 };
}

test("ledger atomic imports, concurrency, provenance, tenant isolation and persisted historical cuts in PGlite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-ledger-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { email, events } = await exercise(db);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const { identity } = await loginAccount(db, { email, password: secret });
    const current = await readLedgerView(db, identity, empty());
    assert.equal(current.eventCount, events);
    assert.equal(current.head, 3);
    assert.equal(current.cash.totals.bankInPeriod, 140235);
    assert.equal((await readLedgerEvidence(db, identity, pinned(1))).summary.bank, null);
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});

test("schema migration upgrades a real v1 file while preserving accounts, sessions and legacy imports", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-v1-"));
  let db: Database | undefined;
  try {
    const v1 = new PGlite(dir);
    let old: Awaited<ReturnType<typeof registerAccount>>;
    try {
      await v1.waitReady;
      await v1.exec(initialMigration);
      await v1.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1)");
      const legacy: Database = {
        query: (sql, params) => v1.query(sql, params), exec: (sql) => v1.exec(sql), close: () => v1.close(),
        transaction: (work) => v1.transaction((tx) => work({ query: (sql, params) => tx.query(sql, params), exec: (sql) => tx.exec(sql) })),
      };
      old = await registerAccount(legacy, { email: "old@example.test", password: secret, name: "Eski Pilot" });
      await saveImport(legacy, old.identity, { kind: "sales", name: "v1-sales.csv", csv: importTemplates.sales });
    } finally { await v1.close(); }
    db = await embeddedDatabase(dir);
    const { rows: versions } = await db.query("SELECT version FROM meridian.schema_versions ORDER BY version");
    assert.deepEqual(versions, migrations.map(({ version }) => ({ version })));
    const { readSession } = await import("./auth");
    const identity = (await readSession(db, old.token))!;
    assert.deepEqual(identity, old.identity);
    assert.equal((await workspaceSnapshot(db, identity)).history[0].name, "v1-sales.csv");
    assert.equal((await readLedgerView(db, identity, empty())).scope.version, 0);
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});

test("ledger protocol also works through a native PostgreSQL connection", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});
