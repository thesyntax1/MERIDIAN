import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { controlSampleBook } from "./control/sample";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import type { LedgerKind, StoredRow } from "./ledger/model";
import { reviewBasis, reviewComparison } from "./reviews/basis";
import { exampleReviewId, reviewHref, reviewList, reviewOptions, reviewParams } from "./reviews/location";
import { readReviewCommand, readReviewSeed, reviewScope, validateReviewDue, type ReviewEntry } from "./reviews/model";
import { readReviewSample } from "./reviews/sample";

const today = "2026-11-18", scope: LedgerScope = { version: 1, channel: "all", from: "2026-11-12", to: today };
const store = (kind: LedgerKind, ...lines: string[]): StoredRow[] => readLedgerPackage([{ kind, name: "review-check.csv", csv: [ledgerHeaders[kind].join(","), ...lines, ""].join("\n") }]).rows.map((x) => ({ ...x, version: 2 }));
const sample = controlSampleBook(1);
function inspect(rows: StoredRow[], s = scope) {
  const book = openBook(rows), r = reviewBasis(book, s);
  return { ...r, book, basis: { ...r.summary, digest: createHash("sha256").update(r.material).digest("hex") } };
}
test("dossier basis is deterministic, including channel-qualified full rows and source provenance", () => {
  const base = inspect(sample.rows), canonicalized = inspect([...sample.rows].reverse().map((r) => ({ ...r, event: Object.fromEntries(Object.entries(r.event).reverse()) as typeof r.event })));
  assert.equal(base.basis.digest, canonicalized.basis.digest);
  assert.equal(base.basis.evidenceCount, base.evidence.length);
  assert.equal(base.basis.batches, 4);
  assert.equal(base.basis.checks.length, 7);
  for (const id of ["A-T09", "ST-T09", "T-C-09", "R-OLD", "T-C-05", "COGS-T-C-05", "A-T12", "A-H14"]) assert.ok(base.evidence.some(({ event }) => event.id === id), id);
  assert.equal(base.evidence.some(({ event }) => event.id === "H-C-07"), false);
  const copy = sample.rows.map((r) => r.event.id === "A-T09" ? { ...r, origin: { ...r.origin, row: r.origin.row + 1 } } : r);
  assert.notEqual(inspect(copy).basis.digest, base.basis.digest, "a row's file/record reference is part of the evidence");
});

test("cutoff and selected channel exclude later, unrelated older, and homonymous batch rows", () => {
  const selected = { ...scope, channel: "Trendyol" } as const, base = inspect(sample.rows, selected).basis;
  const rows = [...sample.rows, ...store("statement", "H-EXTRA,2026-11-16,Hepsiburada,K-1113,sale,H-C-14,0.00", "T-HIST,2026-11-08,Trendyol,UNRELATED,,,0.00"),
    ...store("transfer", "T-AFTER,2026-11-19,Trendyol,K-1113,1.00")];
  const current = inspect(rows, { ...selected, version: 2 });
  assert.equal(current.basis.digest, base.digest);
  assert.deepEqual(reviewComparison(current.book, base, current.basis, current.evidence, "fresh").state, "unrelated");
  assert.equal(current.evidence.some((r) => r.event.channel === "Hepsiburada"), false);
  assert.equal(reviewComparison(current.book, base, base, current.evidence, "same").state, "same");
  const prior = inspect([...rows, ...store("statement", "T-RELATED,2026-11-09,Trendyol,K-1109,sale,T-C-09,0.00")], { ...selected, version: 2 });
  assert.notEqual(prior.basis.digest, base.digest, "a touching batch carries relevant older evidence");
  assert.equal(reviewComparison(prior.book, base, prior.basis, prior.evidence, "fresh").sources[0].row.event.id, "T-RELATED");
});

test("offsetting rows with identical totals and check states still change full evidence beyond the preview", () => {
  const base = inspect(sample.rows).basis;
  const offsetting = Array.from({ length: 20 }, (_, n) => `OFFSET-${n},2026-11-16,Hepsiburada,K-1113,sale,H-C-14,${n % 2 ? "-1.00" : "1.00"}`);
  const current = inspect([...sample.rows, ...store("statement", ...offsetting)], { ...scope, version: 2 });
  assert.deepEqual([current.basis.result, current.basis.bank, current.basis.checks, current.basis.allocation], [base.result, base.bank, base.checks, base.allocation]);
  const cmp = reviewComparison(current.book, base, current.basis, current.evidence, "fresh");
  assert.deepEqual([cmp.state, cmp.added, cmp.sources.length], ["changed", 20, 8]);
  // Two rows outside the proof preview still affect the fingerprint.
  offsetting[8] = offsetting[8].replace("1.00", "2.00");
  offsetting[9] = offsetting[9].replace("-1.00", "-2.00");
  const edited = inspect([...sample.rows, ...store("statement", ...offsetting)], { ...scope, version: 2 });
  assert.notEqual(edited.basis.digest, current.basis.digest);
  assert.deepEqual(reviewComparison(edited.book, base, edited.basis, edited.evidence, "fresh").sources, cmp.sources);
});

test("known zero bank, old-sale COGS, and as-of statement anchors retain distinct semantics", () => {
  const w = { ...scope, channel: "Web mağazası" } as const;
  const emptyBank = inspect(sample.rows, w), zero = inspect([...sample.rows, ...store("transfer", "W-0,2026-11-18,Web mağazası,K-1116,0.00")], { ...w, version: 2 });
  assert.deepEqual([emptyBank.basis.bank, zero.basis.bank], [null, 0]);
  assert.notEqual(emptyBank.basis.digest, zero.basis.digest);
  const less = sample.rows.filter(({ event: e }) => e.id !== "COGS-T-C-05");
  const noPriorCost = inspect(less), priorCost = inspect([...less, ...store("charge", "BACKFILL-COST,2026-11-06,Trendyol,T-C-05,cogs,0.00,external")], { ...scope, version: 2 });
  assert.equal(priorCost.basis.result, noPriorCost.basis.result);
  assert.equal(priorCost.basis.costsMissing + 1, noPriorCost.basis.costsMissing, "a refund pulls its original sale's cost coverage");
  assert.notEqual(priorCost.basis.digest, noPriorCost.basis.digest);

  const ref = [...sample.rows, ...store("statement", "NEW-REF,2026-11-09,Trendyol,K-1109,sale,NEW-SALE,0.00")];
  const refBasis = inspect(ref, { ...scope, version: 2 });
  const inScope = inspect([...ref, ...store("sale", "NEW-SALE,2026-11-08,Trendyol,NEW-ORD,L1,NEW,Kaynak Ürün,1,55.00,0.00")], { ...scope, version: 2 });
  const future = inspect([...ref, ...store("sale", "NEW-SALE,2026-11-19,Trendyol,NEW-ORD,L1,NEW,Kaynak Ürün,1,55.00,0.00")], { ...scope, version: 2 });
  assert.ok(inScope.evidence.some((r) => r.event.id === "NEW-SALE"));
  assert.notEqual(inScope.basis.digest, refBasis.basis.digest);
  assert.equal(future.basis.digest, refBasis.basis.digest);
});

test("dossier query, dates and append commands reject missing, repeated, future or ambiguous fields", () => {
  const valid = { ...scope, version: 2 }, requestId = "e3a6b095-f16b-4b52-aee5-ffac020f103a", fingerprint = "a".repeat(64);
  assert.deepEqual(reviewOptions(reviewParams({ scope: valid }), today), { kind: "proposal", scope: valid });
  for (const q of ["version=2", "revision=2", "format=csv", "page=0", "q=x&q=y", "state=approve", "q=%00", `id=${exampleReviewId}&format=csv`, `id=${exampleReviewId}&revision=61`, `id=${exampleReviewId}&revision=1&version=2`]) {
    assert.throws(() => reviewOptions(new URLSearchParams(q), today), { status: 400 }, q);
  }
  assert.throws(() => reviewScope({ ...scope, from: "2026-08-20" }, today), { status: 400 });
  assert.throws(() => reviewScope({ ...scope, to: "2026-11-19" }, today), { status: 400 });
  assert.throws(() => reviewScope({ ...scope, to: "2026-11-31" }), { status: 400 });
  assert.doesNotThrow(() => reviewScope({ ...scope, from: "2026-08-21" }, today));
  assert.doesNotThrow(() => validateReviewDue("2027-02-16", today));
  for (const date of ["2026-11-17", "2027-02-17"]) assert.throws(() => validateReviewDue(date, today), { status: 400 });
  const create = { action: "create", requestId, scope, fingerprint, title: "  İkinci hafta  ", note: "  Banka ve ekstre\r\n ayrı.  ", due: today, confirm: true };
  assert.equal(readReviewSeed(create).note, "Banka ve ekstre\n ayrı.");
  assert.equal(readReviewSeed(create).title, "İkinci hafta");
  for (const bad of [{ confirm: false }, { title: "S\u202eaklı" }, { note: "Önemli\u0000 kayıt" }, { requestId: "not-a-uuid" }, { scope: { ...scope, digest: fingerprint } }, { basis: {} }, { due: "2026-02-29" }]) assert.throws(() => readReviewSeed({ ...create, ...bad }), { status: 400 });
  const action = { action: "finish", requestId, id: exampleReviewId, revision: 1, note: "İnceleme notu tamamlandı.", expectedVersion: 1, fingerprint, confirm: true };
  assert.equal(readReviewCommand(action).action, "finish");
  for (const bad of [{ action: "approve" }, { expectedVersion: "1" }, { confirm: false }, { revision: 61 }, { fingerprint: "0" }, { due: today }]) assert.throws(() => readReviewCommand({ ...action, ...bad }), { status: 400 });
});

test("overview counts overdue plus today separately from upcoming, with stable search and pagination", () => {
  const entry: ReviewEntry = { id: exampleReviewId, title: "Işık · Banka", period: scope, createdAt: `${today}T00:00:00.000Z`, state: "open", version: 1, revision: 1, at: `${today}T00:00:00.000Z`, due: today };
  const entries: ReviewEntry[] = [entry, { ...entry, id: "past", state: "waiting", due: "2026-11-17" }, { ...entry, id: "next", due: "2026-11-25" },
    { ...entry, id: "later", due: "2026-11-26" }, { ...entry, id: "read", state: "reviewed", due: null }, ...Array.from({ length: 11 }, (_, n) => ({ ...entry, id: `next-${n}`, title: "Banka terimi", due: "2026-12-01" }))];
  const q = (state: string, q = "", page = "1") => ({ kind: "list" as const, state: state as "all" | "due" | "soon", q, page: Number(page) });
  const due = reviewList(entries, today, q("due", "isik"));
  assert.deepEqual(due.items.items.map((e) => e.id), ["past", exampleReviewId]);
  assert.deepEqual(due.counts, { due: 2, soon: 1, open: 14, waiting: 1, reviewed: 1 });
  assert.equal(reviewList(entries, today, q("soon")).items.items[0].id, "next");
  assert.equal(reviewList(entries, today, q("all", "banka", "2")).items.items.length, 4);
});

test("public sample uses the two control cuts, immutable per-revision CSVs, and no private consent", async () => {
  const detail = await readReviewSample(reviewParams({ id: exampleReviewId }));
  assert.ok(detail.kind === "detail" && !detail.pinned);
  assert.deepEqual([detail.entry.revision, detail.entry.state, detail.basis.scope.version, detail.comparison.state, detail.comparison.current.scope.version, detail.comparison.added], [2, "waiting", 1, "changed", 2, 5]);
  assert.equal(detail.comparison.current.result, 296100);
  assert.equal(detail.comparison.fingerprint, "");
  const path = reviewParams({ id: exampleReviewId, revision: 1 }), pinned = await readReviewSample(path);
  assert.ok(pinned.kind === "detail" && pinned.pinned && pinned.events.length === 1 && pinned.comparison === null);
  path.set("format", "csv");
  const result = await readReviewSample(path);
  assert.ok(result.kind === "csv");
  const [header, ...rows] = readCsv(result.csv);
  assert.ok(rows.every((r) => r.length === header.length));
  assert.ok(rows.every((r) => r[1] === "synthetic" && r[8] === reviewHref({ demo: true }, { id: exampleReviewId, revision: 1 })));
  assert.ok(rows.some((r) => r[9] === "basis" && r.includes("KONTROL-TRY-1")));
  assert.doesNotMatch(result.csv, /Web banka kaydını/);
  assert.equal(result.csv, (await readReviewSample(path) as typeof result).csv);
  const proposal = await readReviewSample(reviewParams({ scope: { ...scope, version: 2 } }));
  assert.ok(proposal.kind === "proposal" && proposal.fingerprint === null && proposal.existing === exampleReviewId);
  await assert.rejects(() => readReviewSample(reviewParams({ id: exampleReviewId, revision: 3 })), { status: 404 });
  await assert.rejects(() => readReviewSample(reviewParams({ scope: { ...scope, version: 3 } })), { status: 404 });
});
