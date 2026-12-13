import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { hash, loginAccount, readSession, registerAccount, revokeSession } from "./auth";
import { exportWorkspaceReport, saveImport, workspaceSnapshot } from "./workspaces";
import { importTemplates } from "../lib/imports";

const password = "a-distinct-test-password";

async function exercise(db: Database) {
  const email = `test-${randomUUID()}@example.test`;
  const a = await registerAccount(db, { name: "Alan A", email, password });
  const b = await registerAccount(db, { name: "Alan B", email: `test-${randomUUID()}@example.test`, password });
  assert.notEqual(a.identity.workspace.id, b.identity.workspace.id);
  assert.equal((await readSession(db, a.token))?.workspace.id, a.identity.workspace.id);
  assert.equal(await readSession(db, "forged"), null);
  const { rows } = await db.query<{ digest: string }>("SELECT digest FROM meridian.sessions WHERE account_id = $1", [a.identity.accountId]);
  assert.deepEqual(rows, [{ digest: hash(a.token) }]);
  const { rows: [user] } = await db.query<{ password_hash: string }>("SELECT password_hash FROM meridian.accounts WHERE id = $1", [a.identity.accountId]);
  assert.match(user.password_hash, /^scrypt-v1\$/);
  assert.notEqual(user.password_hash, password);
  await assert.rejects(() => loginAccount(db, { email, password: "wrong" }), { status: 401 });
  const rotated = await loginAccount(db, { email: email.toUpperCase(), password }, a.token);
  assert.equal(await readSession(db, a.token), null);
  assert.equal((await readSession(db, rotated.token))?.workspace.id, a.identity.workspace.id);

  const sales = { kind: "sales", name: "orders.csv", csv: importTemplates.sales };
  const results = await Promise.all([saveImport(db, a.identity, sales), saveImport(db, a.identity, { ...sales, csv: sales.csv.replaceAll("\n", "\r\n") })]);
  assert.equal(results.filter((x) => x.duplicate).length, 1);
  assert.equal(results[0].id, results[1].id);
  const firstRevision = results[0].id;
  await saveImport(db, a.identity, { kind: "inventory", name: "stock.csv", csv: importTemplates.inventory });
  const completed = await saveImport(db, a.identity, { kind: "payments", name: "payouts.csv", csv: importTemplates.payments });
  assert.equal(completed.snapshot.dataset.entries.length, 5);
  assert.equal(completed.snapshot.history.filter((r) => r.active).length, 3);
  await assert.rejects(() => saveImport(db, a.identity, { ...sales, csv: sales.csv + sales.csv.split("\n")[1] }), { status: 422 });
  assert.equal((await workspaceSnapshot(db, a.identity)).history.length, 3);

  const updated = await saveImport(db, a.identity, { ...sales, csv: sales.csv.replace("6000,0", "6123,0") });
  assert.notEqual(updated.id, firstRevision);
  assert.equal(updated.snapshot.history.length, 4);
  assert.equal(updated.snapshot.history.find((r) => r.id === firstRevision)?.active, false);
  const replay = await saveImport(db, a.identity, sales);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.snapshot.history.find((r) => r.kind === "sales" && r.active)?.id, updated.id);

  const oldFilter = new URLSearchParams({ revision: firstRevision, days: "30", channel: "all" });
  const before = await exportWorkspaceReport(db, a.identity, oldFilter);
  const after = await exportWorkspaceReport(db, a.identity, new URLSearchParams({ revision: updated.id }));
  assert.notEqual(before.text, after.text);
  assert.match(before.text, /Örnek Termos/);
  assert.equal(before.revision, firstRevision);
  assert.deepEqual((await workspaceSnapshot(db, b.identity)).history, []);
  await assert.rejects(() => exportWorkspaceReport(db, b.identity, oldFilter), { status: 404 });
  await assert.rejects(() => exportWorkspaceReport(db, a.identity, new URLSearchParams({ revision: completed.id })), { status: 404 });

  const bUpload = await saveImport(db, b.identity, sales);
  assert.equal(bUpload.duplicate, false);
  assert.notEqual(bUpload.id, firstRevision);
  assert.equal((await workspaceSnapshot(db, b.identity)).history.length, 1);
  await revokeSession(db, b.token);
  assert.equal(await readSession(db, b.token), null);
  await db.query("UPDATE meridian.sessions SET expires_at = now() - interval '1 second' WHERE digest = $1", [hash(rotated.token)]);
  assert.equal(await readSession(db, rotated.token), null);
  return { ...a, email };
}

test("tenant isolation, durable revisions, authentication, and pinned CSV reports in PostgreSQL storage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-db-test-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const account = await exercise(db);
    await db.close();
    db = undefined;
    db = await embeddedDatabase(dir);
    const logged = await loginAccount(db, { email: account.email, password });
    const persisted = await workspaceSnapshot(db, logged.identity);
    assert.equal(persisted.history.length, 4);
    assert.equal(persisted.dataset.settlements.length, 2);
    assert.equal(persisted.dataset.products.find((p) => p.sku === "SKU-101")?.onHand, 3);
  } finally {
    try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test("real PostgreSQL connection preserves the same constraints", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});
