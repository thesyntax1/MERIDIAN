import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { controlSampleBook } from "./control/sample";
import { readCsv } from "./csv";
import { openBook, type LedgerBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import type { LedgerKind, StoredRow } from "./ledger/model";
import { reviewBasis } from "./reviews/basis";
import { reviewDifference } from "./reviews/difference";
import { differenceCsv } from "./reviews/difference-export";
import { exampleBankReviewId, exampleReviewId, reviewHref, reviewOptions, reviewParams, type DifferenceOptions } from "./reviews/location";
import type { ReviewBasis, ReviewFile } from "./reviews/model";
import { readReviewSample } from "./reviews/sample";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const today = "2026-11-18", scope: LedgerScope = { version: 1, channel: "all", from: "2026-11-12", to: today };
const options: DifferenceOptions = { id: exampleReviewId, revision: 1, target: { version: 2 }, page: 1, change: "all", q: "" };
const file: ReviewFile = { id: exampleReviewId, title: '=Dosya "inceleme"', createdAt: `${today}T08:00:00Z`, period: { from: scope.from, to: scope.to, channel: scope.channel } };
function store(kind: LedgerKind, version: number, name: string, ...lines: string[]): StoredRow[] {
  return readLedgerPackage([{ kind, name, csv: [ledgerHeaders[kind].join(","), ...lines, ""].join("\n") }]).rows.map((row) => ({ ...row, version }));
}
function freeze(book: LedgerBook<StoredRow>, s = scope): ReviewBasis { const r = reviewBasis(book, s); return { ...r.summary, digest: hash(r.material) }; }
function table(csv: string) {
  const [columns, ...data] = readCsv(csv);
  assert.ok(data.every((r) => r.length === columns.length));
  return data.map((r) => Object.fromEntries(r.map((value, n) => [columns[n], value])));
}

test("difference location requires one pinned target, a saved base revision, and separate proof filters", () => {
  for (const target of [{ version: 2 }, { revision: 4 }]) {
    const op = { ...options, target, change: "context" as const, q: "Masa Üstü", page: 2 };
    assert.deepEqual(reviewOptions(reviewParams(op)), { kind: "difference", ...op, format: "json" });
    assert.match(reviewHref({ demo: true }, op), /(?:compareVersion=2|compareRevision=4).*demo=1/);
  }
  const prefix = `id=${exampleReviewId}&revision=1`;
  for (const q of ["compareVersion=2", `id=${exampleReviewId}&compareVersion=2`, `${prefix}&compareVersion=2&compareRevision=2`, `${prefix}&compareRevision=1`,
    `${prefix}&compareVersion=0`, `${prefix}&compareVersion=30001`, `${prefix}&compareRevision=61`, `${prefix}&compareVersion=2&page=3001`, `${prefix}&change=context`,
    ...["compareVersion=3", "change=removed", "state=waiting", "q=%00", "from=2026-11-12", "format=pdf"].map((e) => `${prefix}&compareVersion=2&${e}`)]) {
    assert.throws(() => reviewOptions(new URLSearchParams(q)), { status: 400 }, q);
  }
});

test("archived bank comparison keeps an unobserved amount distinct from a known zero and classifies older batch context", async () => {
  const op = { id: exampleBankReviewId, revision: 1, target: { revision: 2 } };
  const result = await readReviewSample(reviewParams(op)); assert.ok(result.kind === "difference");
  assert.deepEqual(result.counts, { all: 3, imported: 1, context: 2 });
  assert.deepEqual(result.items.items.map((r) => [r.row.event.id, r.row.version, r.change, r.reason, r.batch?.id]), [
    ["BK-W15-ZERO", 2, "imported", "period", "K-1116"], ["ST-W15", 1, "context", "batch_line", "K-1116"], ["A-W15", 1, "context", "batch_line", "K-1116"],
  ]);
  assert.deepEqual(result.measures.find((x) => x.key === "bank"), { key: "bank", unit: "try", before: null, after: 0, delta: null });
  assert.deepEqual(result.measures.find((x) => x.key === "result"), { key: "result", unit: "try", before: 8000, after: 8000, delta: 0 });
  assert.deepEqual(result.controls.filter((r) => r.changed).map((r) => r.before.key), ["platform", "lines", "bank"]);
  const r3 = await readReviewSample(reviewParams({ ...op, target: { revision: 3 } })); assert.ok(r3.kind === "difference" && r3.compared.digest === result.compared.digest);
  const noChange = await readReviewSample(reviewParams({ ...op, revision: 2, target: { revision: 3 } })); assert.ok(noChange.kind === "difference" && noChange.state === "same" && noChange.counts.all === 0);
  for (const q of [reviewParams({ ...op, revision: 3, target: { version: 1 } }), reviewParams({ ...op, target: { version: 3 } }), reviewParams({ ...op, target: { revision: 4 } })]) {
    await assert.rejects(() => readReviewSample(q), { status: q.get("compareVersion") === "1" ? 400 : 404 });
  }
  const csvQ = reviewParams({ ...op, change: "context" }); csvQ.set("format", "csv");
  const csv = await readReviewSample(csvQ); assert.ok(csv.kind === "csv");
  const rows = table(csv.csv), known = rows.find((r) => r.section === "measure" && r.key === "bank")!;
  assert.deepEqual([known.before_try, known.after_try, known.delta_try], ["", "0.00", ""]);
  const added = rows.filter((r) => r.section === "record"); assert.equal(added.length, 2);
  assert.ok(added.every((r) => r.change_kind === "context" && r.period_result_impact_try === "" && r.source_path.includes("batch=K-1116") && r.source_path.includes("version=2") && r.source_path.endsWith("#kontrol-dayanak")));
  assert.ok(rows.every((r) => r.compared_path.endsWith(`id=${exampleBankReviewId}&revision=2&demo=1`) && r.filter === "context"));
});

test("role and amount distinguish newly attached prior sale and cost from a new period movement", async () => {
  const base = openBook([
    ...store("sale", 1, "sales.csv", "OLD,2026-11-09,Trendyol,O-OLD,L1,SKU-REF,Eski Ürün,1,100.00,0.00", "CUR,2026-11-12,Trendyol,O-CUR,L1,SKU-CUR,Ürün,1,80.00,0.00"),
    ...store("charge", 1, "cost.csv", "OLD-COST,2026-11-09,Trendyol,OLD,cogs,45.00,external"),
  ]);
  const into = openBook([...base.rows, ...store("refund", 2, "refund.csv", "BACK,2026-11-18,Trendyol,OLD,1,100.00,")]);
  const r = await reviewDifference(into, { file, basis: freeze(base) }, 2, options, hash);
  assert.deepEqual(r.view.counts, { all: 3, imported: 1, context: 2 });
  assert.deepEqual(r.view.items.items.map((e) => [e.row.event.id, e.change, e.reason, e.impact]), [
    ["BACK", "imported", "period", -10000], ["OLD-COST", "context", "cost_coverage", null], ["OLD", "context", "sale_anchor", null],
  ]);
  assert.equal(r.view.compared.result, -2000, "older cost and sale don't enter this posting period's result");
  assert.equal(r.view.basis.costsMissing, r.view.compared.costsMissing, "older recorded cost covers the now-relevant original sale");
});

test("zero-net line additions are discoverable beyond 10 rows and exports honor filters, not UI pagination", async () => {
  const initial = controlSampleBook(1), basis = freeze(initial);
  const records = Array.from({ length: 22 }, (_, n) => `OFF-${String(n).padStart(2, "0")},2026-11-16,Hepsiburada,K-1113,sale,H-C-14,${n % 2 ? "-1.00" : "1.00"}`);
  const current = openBook([...initial.rows, ...store("statement", 2, "=Ücret.csv", ...records),
    ...store("transfer", 2, "future.csv", "NOT-IN-CUT,2026-11-19,Hepsiburada,K-1113,1.00")]);
  const a = { file, basis }, q = { ...options, q: "UCRET" }, first = await reviewDifference(current, a, 2, q, hash);
  assert.deepEqual(first.view.counts, { all: 22, imported: 22, context: 0 }); assert.ok(first.view.controls.every((r) => !r.changed));
  assert.equal(first.view.state, "changed"); assert.equal(first.view.items.items.length, 10);
  assert.equal(first.view.measures.find((r) => r.key === "result")?.delta, 0);
  const last = await reviewDifference(current, a, 2, { ...q, page: 3 }, hash);
  assert.equal(last.view.items.items.length, 2);
  assert.deepEqual(last.view.items.items.map((r) => r.row.event.id), ["OFF-20", "OFF-21"]);
  const boundary = { workspace: "ws" }, out = differenceCsv(first.view, first.filtered, boundary);
  assert.deepEqual(differenceCsv(last.view, last.filtered, boundary), out);
  const rows = table(out.csv), events = rows.filter((r) => r.section === "record"); assert.equal(events.length, 22);
  assert.ok(events.every((r) => r.title === "'=Dosya \"inceleme\"" && r.source_file === "'=Ücret.csv" && r.period_result_impact_try === ""));
  assert.equal(events[1].amount_try, "-1.00");
  assert.ok(rows.every((r) => !r.comparison_path.includes("page=") && r.comparison_path.includes("workspace=ws")));
});

test("the prior prefix has no access to later backfilled source anchors; failed historical proof is not silently served", async () => {
  const initial = openBook([...controlSampleBook(1).rows, ...store("statement", 1, "unlinked.csv", "ST-X,2026-11-12,Trendyol,K-1113,sale,LATE-X,0.00")]), basis = freeze(initial);
  const book = openBook([...initial.rows, ...store("sale", 2, "late-source.csv", "LATE-X,2026-11-11,Trendyol,OID-X,L1,SKU-X,Ürün X,1,10.00,0.00")]);
  const a = { file, basis }, r = await reviewDifference(book, a, 2, options, hash);
  assert.deepEqual(r.view.items.items.map((s) => [s.row.event.id, s.reason, s.batch?.id]), [["LATE-X", "batch_source", "K-1113"]]);
  await assert.rejects(() => reviewDifference(book, { file, basis: { ...basis, digest: "0".repeat(64) } }, 2, options, hash), { status: 409 });
  await assert.rejects(() => reviewDifference(book, { file, basis: { ...basis, result: 42 } }, 2, options, hash), { status: 409 });
  await assert.rejects(() => reviewDifference(book, a, 2, options, hash, { ...r.view.compared, bank: 42 }), { status: 409 });
  const elsewhere = openBook([...initial.rows, ...store("transfer", 2, "other.csv", "AFTER,2026-11-19,Trendyol,K-1113,1.00")]);
  const clean = await reviewDifference(elsewhere, a, 2, options, hash);
  assert.equal(clean.view.state, "unrelated"); assert.equal(clean.view.compared.digest, basis.digest); assert.equal(clean.view.items.count, 0);
});

test("existing example dossier archives export exactly the bytes shipped by v0.17", async () => {
  for (const [id, revision, digest] of [
    [exampleReviewId, 1, "df55685c1761ad5c1bcdbce9c6435dd1c4607f897dee895cef40f6e7ccde7ca0"],
    [exampleReviewId, 2, "b7d5b746e3e6fd655c20c5fc59d869cf52d1b2b9876dc4e02a2000a96662d4f1"],
    ["fd170002-0000-4000-8000-000000000002", 1, "0f9bb4a9e0faa09d49f624aeb38be6e5cb9ffdd6d11edc4b0ac111959d4bcc6f"],
    ["fd170003-0000-4000-8000-000000000003", 2, "a1b2e9c04bb74582c68fcde43f29a3c95ac906ee5f254f780745584f88b0af79"],
  ] as const) {
    const q = reviewParams({ id, revision }); q.set("format", "csv");
    const r = await readReviewSample(q); assert.ok(r.kind === "csv"); assert.equal(hash(r.csv), digest);
  }
});
