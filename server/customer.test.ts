import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { ledgerHeaders } from "../lib/ledger/input";
import { customerCsv } from "../lib/customer";
import type { LedgerFile, LedgerKind } from "../lib/ledger/model";
import { hash, loginAccount, readSession, revokeSession } from "./auth";
import { readCustomerCommand } from "./command";
import { issueCustomerInvite, redeemCustomerInvite, revokeCustomerInvites } from "./customer-invites";
import { customerIntake, readCustomerLedger, readCustomerSelection } from "./customer-ledger";
import { customerEnabled } from "./customer-policy";
import { embeddedDatabase, signupAllowed, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";

const flags = { MERIDIAN_CUSTOMER_UPLOADS: "1", MERIDIAN_ORIGIN: "https://staging.example.com", DATABASE_URL: "postgresql://localhost/test", MERIDIAN_ALLOW_SIGNUP: "0" };
test("customer access is opt-in for a configured HTTPS deployment, never a default or Arena preview", () => {
  assert.equal(customerEnabled({}), false);
  assert.equal(customerEnabled(flags), true);
  for (const patch of [{ MERIDIAN_CUSTOMER_UPLOADS: "0" }, { DATABASE_URL: "" }, { MERIDIAN_ALLOW_SIGNUP: "1" }, { MERIDIAN_PREVIEW_SITE: "1" }, { MERIDIAN_ORIGIN: "https://3005-test.e2b.app" }, { MERIDIAN_ORIGIN: "http://localhost:3005" }, { MERIDIAN_ORIGIN: "https://staging.example.com/path" }]) assert.equal(customerEnabled({ ...flags, ...patch }), false);
});

test("Vercel non-production and custom targets fail closed even if signup or intake flags are set to one", () => {
  const opened = { ...flags, MERIDIAN_ALLOW_SIGNUP: "1", MERIDIAN_CUSTOMER_UPLOADS: "1" };
  for (const target of [{ VERCEL_ENV: "preview" }, { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "staging" },
    { VERCEL_TARGET_ENV: "staging" }, { VERCEL_ENV: "development" }]) {
    const env = { ...opened, ...target };
    assert.equal(signupAllowed(env), false);
    assert.equal(customerEnabled(env), false);
  }
  const production = { ...opened, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" };
  assert.equal(signupAllowed(production), true);
  assert.equal(customerEnabled({ ...production, MERIDIAN_ALLOW_SIGNUP: "0" }), true);
  assert.equal(signupAllowed({ ...production, MERIDIAN_ALLOW_SIGNUP: "0" }), false);
});

test("report filters are explicit and cannot choose a workspace or use a well-formed duplicate", () => {
  assert.deepEqual(readCustomerSelection(new URLSearchParams("days=7&channel=Trendyol&version=2")), { days: 7, channel: "Trendyol", version: 2 });
  for (const raw of ["workspace=some-id", "days=7&days=14", "days=7.0", "version=0", "version=30001", "version=1e3", "channel=unknown"]) assert.throws(() => readCustomerSelection(new URLSearchParams(raw)), { status: 400 });
});

const file = (kind: LedgerKind, ...rows: string[]): LedgerFile => ({ kind, name: `test-${kind}.csv`, csv: `${ledgerHeaders[kind].join(",")}\n${rows.join("\n")}\n` });
const day = "2026-11-18", pick = (q = "") => new URLSearchParams(q);
async function exercise(db: Database, native: boolean) {
  const key = randomUUID(), email = `s-${key}@example.invalid`, otherEmail = `t-${key}@example.invalid`, password = "qa-Passphrase-24-only";
  const oldInvite = await issueCustomerInvite(db, { email, name: "Synthetic A" });
  const invite = await issueCustomerInvite(db, { email, name: "Synthetic A" });
  const row = (await db.query("SELECT email, digest, used_at FROM meridian.customer_invites WHERE digest = $1", [hash(invite.code)])).rows[0];
  assert.deepEqual(row, { email, digest: hash(invite.code), used_at: null });
  assert.notEqual(row.digest, invite.code);
  await assert.rejects(redeemCustomerInvite(db, { email, code: oldInvite.code, password }), { status: 403 });
  await assert.rejects(redeemCustomerInvite(db, { email: otherEmail, code: invite.code, password }), { status: 403 });
  await assert.rejects(redeemCustomerInvite(db, { email, code: invite.code, password: "short" }), { status: 400 });
  const auth = () => redeemCustomerInvite(db, { email, code: invite.code, password });
  const session = native ? await (async () => {
    const outcomes = await Promise.allSettled([auth(), auth()]);
    assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
    const passed = outcomes.find((r) => r.status === "fulfilled")!;
    return passed.value;
  })() : await auth();
  const a = session.identity;
  await assert.rejects(redeemCustomerInvite(db, { email, code: invite.code, password }), { status: 403 });
  await assert.rejects(issueCustomerInvite(db, { email, name: "No new access" }), { status: 409 });

  const otherInvite = await issueCustomerInvite(db, { email: otherEmail, name: "Synthetic B" });
  assert.equal(await revokeCustomerInvites(db, otherEmail), 1);
  await assert.rejects(redeemCustomerInvite(db, { email: otherEmail, code: otherInvite.code, password }), { status: 403 });
  const expiring = await issueCustomerInvite(db, { email: otherEmail, name: "Synthetic B" });
  await db.query("UPDATE meridian.customer_invites SET expires_at = now() - interval '1 hour', created_at = now() - interval '2 hours' WHERE digest = $1", [hash(expiring.code)]);
  await assert.rejects(redeemCustomerInvite(db, { email: otherEmail, code: expiring.code, password }), { status: 403 });
  const second = await issueCustomerInvite(db, { email: otherEmail, name: "Synthetic B" });
  const b = (await redeemCustomerInvite(db, { email: otherEmail, code: second.code, password })).identity;
  assert.notEqual(a.workspace.id, b.workspace.id);

  const get = (qs = "") => readCustomerLedger(db, a, pick(qs), day);
  const create = (files: LedgerFile[]) => ({ action: "preview", consent: true, currency: "TRY", files });
  const firstSale = file("sale", "X-01,2026-11-06,Trendyol,A-01,1,ITEM-01,Test product alpha,2,345.56,5.06");
  const first = [firstSale, file("charge", "COGS-01,2026-11-06,Trendyol,X-01,cogs,135.25,external", "C-01,2026-11-07,Trendyol,X-01,commission,20.50,platform"),
    file("allocation", "A-01,2026-11-08,Trendyol,BATCH-1,sale,X-01,340.50,"), file("statement", "ST-01,2026-11-09,Trendyol,BATCH-1,sale,X-01,332.04"),
    file("transfer", "BK-01,2026-11-10,Trendyol,BATCH-1,329.90")];
  const read = await get();
  assert.equal(read.head, 0); assert.equal(read.totals.net, null); assert.deepEqual(read.chart, []);
  await assert.rejects(customerIntake(db, a, create([{ ...firstSale, csv: "bad,header\n1,2" }]), day), { code: "header", location: { file: firstSale.name } });
  await assert.rejects(customerIntake(db, a, create([{ ...firstSale, csv: firstSale.csv.replace("2026-11-06", "2026-11-19") }]), day), { code: "future", location: { file: firstSale.name, row: 2 } });
  await assert.rejects(customerIntake(db, a, { ...create(first), currency: "EUR" }, day), { status: 400 });
  await assert.rejects(customerIntake(db, a, { ...create(first), consent: false }, day), { status: 400 });
  async function approval(files: LedgerFile[]) {
    const res = await customerIntake(db, a, create(files), day);
    assert.equal(res.action, "preview");
    return { ...create(files), action: "commit", approve: true, baseVersion: res.preview.baseVersion, digest: res.preview.digest };
  }
  const firstCheck = await customerIntake(db, a, create(first), day);
  assert.equal(firstCheck.action, "preview");
  const target = firstCheck.preview.payout;
  assert.deepEqual(target, { key: "recovery:ty:BATCH-1", version: 1, to: "2026-11-10", id: "BATCH-1", channel: "Trendyol", status: "platform_gap" });
  const handoff = pick(`review=${target!.key}&version=${target!.version}&to=${target!.to}`);
  await assert.rejects(readCustomerCommand(db, a, handoff, day), { status: 404 });
  const receipt1 = await approval(first);
  assert.equal((await get()).head, 0, "preview never saves");
  await assert.rejects(customerIntake(db, a, { ...receipt1, approve: false }, day), { status: 400 });
  await assert.rejects(customerIntake(db, a, { ...receipt1, files: [firstSale] }, day), { status: 409 });
  const committed1 = await customerIntake(db, a, receipt1, day);
  assert.equal(committed1.action, "commit"); assert.equal(committed1.saved.version, 1); assert.equal(committed1.saved.receipt?.count, 6);
  const pinned = await readCustomerCommand(db, a, handoff, day);
  assert.ok("review" in pinned && pinned.review);
  assert.deepEqual([pinned.review.item.platformDelta, pinned.review.item.bankDelta], [-846, -214]);
  await assert.rejects(readCustomerCommand(db, b, handoff, day), { status: 404 });
  const duplicate = await customerIntake(db, a, create(first), day);
  assert.equal(duplicate.action, "preview"); assert.equal(duplicate.preview.payout, null);
  const v1 = await get();
  assert.deepEqual(v1.totals, { net: 34050, result: 18475, units: 2, orders: 1, costed: 1, missing: 0, bank: 32990 });
  assert.deepEqual(v1.batches.map((x) => [x.status, x.platformDelta, x.bankDelta]), [["platform_gap", -846, -214]]);
  assert.equal(v1.chart.reduce((total, r) => total + r.result, 0), v1.totals.result);
  assert.match(customerCsv(v1, "private"), /34050,18475,2,0,,,32990/);
  const replay = await customerIntake(db, a, receipt1, day);
  assert.equal(replay.action, "commit"); assert.equal(replay.saved.receipt, null); assert.equal(replay.saved.duplicates, 6);
  await assert.rejects(customerIntake(db, a, create([{ ...firstSale, csv: firstSale.csv.replace("345.56", "345.55") }]), day), { code: "conflict" });

  const extra1 = await approval([file("refund", "RF1,2026-11-13,Trendyol,X-01,1,43.80,")]);
  const extra2 = await approval([file("sale", "X-02,2026-11-12,Hepsiburada,A-02,1,SKU-B,Test beta,1,558.90,0")]);
  await customerIntake(db, a, extra1, day);
  await assert.rejects(customerIntake(db, a, extra2, day), { status: 409 });
  assert.deepEqual(await readCustomerCommand(db, a, handoff, day), pinned);
  assert.deepEqual((await get("version=1")).totals, v1.totals);
  assert.equal((await get()).totals.result, 14095);
  assert.equal((await get("channel=Hepsiburada")).totals.net, null);
  const other = await readCustomerLedger(db, b, pick(), day);
  assert.equal(other.head, 0); assert.deepEqual(other.history, []); assert.equal(other.totals.result, null);
  await assert.rejects(readCustomerLedger(db, b, pick("version=1"), day), { status: 404 });
  await revokeSession(db, session.token);
  assert.equal(await readSession(db, session.token), null);
  const back = await loginAccount(db, { email, password });
  assert.equal(back.identity.workspace.id, a.workspace.id);
  assert.equal((await readCustomerLedger(db, back.identity, pick("version=1"), day)).totals.net, 34050);
}

test("invite, blank ledger, validated CSV, fixed report, isolation and re-login (embedded PostgreSQL)", { timeout: 30000 }, async () => {
  const db = await embeddedDatabase(); try { await exercise(db, false); } finally { await db.close(); }
});
const native = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL serializes invitation redemption and preserves versioned customer reports", { skip: !native, timeout: 30000 }, async () => {
  const db = await postgresTestDatabase(native!); try { await exercise(db, true); } finally { await db.close(); }
});
