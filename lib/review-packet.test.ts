import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { readCsv } from "./csv";
import { openBook, type LedgerBook } from "./ledger/book";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import type { LedgerKind, StoredRow } from "./ledger/model";
import { reviewBasis } from "./reviews/basis";
import { reviewDifference } from "./reviews/difference";
import { differenceSourceAnchor, exampleBankReviewId, exampleReviewId, reviewOptions, reviewParams } from "./reviews/location";
import type { ReviewPeriod } from "./reviews/model";
import { buildReviewPacket, viewReviewPacket, type PacketInput } from "./reviews/packet";
import { packetResponse } from "./reviews/packet-export";
import { packetHome, packetOptions, packetParams, packetProofHref, type PacketCut } from "./reviews/packet-location";
import { readReviewPacketSample } from "./reviews/packet-sample";
import { readReviewSample } from "./reviews/sample";

const hash = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const demo = { demo: true } as const, privateArea = { workspace: "packet-area" }, today = "2026-11-18";
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const exampleParams = () => { const p = new URL(packetHome(demo), "https://local.test").searchParams; p.delete("demo"); return p; };
const zipper = (q: URLSearchParams) => { const result = new URLSearchParams(q); result.set("format", "zip"); return result; };
function parse(text: Uint8Array) {
  const [h, ...records] = readCsv(Buffer.from(text).toString("utf8"));
  assert.ok(records.every((row) => row.length === h.length));
  return records.map((row) => Object.fromEntries(h.map((key, i) => [key, row[i]])));
}
function rows(kind: LedgerKind, version: number, lines: string[], name = `${kind}-v${version}.csv`): StoredRow[] {
  return readLedgerPackage([{ kind, name, csv: [ledgerHeaders[kind].join(","), ...lines, ""].join("\n") }]).rows.map((row) => ({ ...row, version }));
}
function dossier(book: LedgerBook<StoredRow>, period: ReviewPeriod, version: number, n: number, title = `İnceleme ${n}`): PacketInput {
  const at = `${today}T06:00:00.000Z`, r = reviewBasis(book, { ...period, version });
  return { entry: { id: uuid(n), revision: 1, title, period, version, state: "open", due: today, at, createdAt: at }, basis: { ...r.summary, digest: hash(r.material) } };
}
const pinsFor = (files: PacketInput[]) => files.map(({ entry: { id, revision } }) => ({ id, revision }));

test("packet location requires explicit version and one to eight distinct file revisions; only pins may repeat as a parameter", () => {
  const cut = { version: 2, pins: [{ id: exampleReviewId, revision: 2 }, { id: uuid(1), revision: 1 }] };
  const q = packetParams({ ...cut, index: "mixed", q: "  Ekstre  ", page: 2 });
  const parsed = packetOptions(q);
  assert.deepEqual(parsed, { cut: { ...cut, pins: [...cut.pins].reverse() }, index: "mixed", q: "Ekstre", page: 2, format: "json" });
  assert.equal(packetParams({ ...cut, pins: [...cut.pins].reverse() }).toString(), packetParams(cut).toString());
  const p = `packet=1&version=2&pin=${exampleReviewId}:2`;
  const extra = [`pin=${exampleReviewId.toUpperCase()}:3`, "pin=bad:1", `pin=${uuid(1)}:0`, `pin=${uuid(1)}:61`, `pin=${uuid(1)}:2:3`, "page=0", "page=2501", "version=2", "scope=all", "index=raw", "q=%00", `q=${"a".repeat(81)}`, "format=csv", "workspace=forged", "demo=1", "format=zip&format=json"];
  for (const bad of ["packet=1", `packet=0&version=1&pin=${uuid(1)}:2`, `version=0&pin=${uuid(1)}:1`, `version=30001&pin=${uuid(1)}:1`, `pin=${uuid(1)}:1`, "version=2&" + Array.from({ length: 9 }, (_, i) => `pin=${uuid(i)}:1`).join("&"), ...extra.map((suffix) => `${p}&${suffix}`)])
    assert.throws(() => packetOptions(new URLSearchParams(bad)), { status: 400 }, bad);
});

test("fixed example contains five dossier cuts, shared roots, unrelated imports and bank null versus booked zero", async () => {
  const view = await readReviewPacketSample(exampleParams()); assert.ok(view.kind === "packet");
  assert.deepEqual(view.counts, { files: 5, changed: 3, all: 7, shared: 2, mixed: 0, links: 9 });
  const bank = view.files.find((f) => f.entry.id === exampleBankReviewId)!;
  assert.deepEqual([bank.entry.revision, bank.base.bank, bank.compared.bank, bank.imported, bank.context], [1, null, 0, 1, 2]);
  assert.equal(view.files.filter((f) => f.state === "unrelated").length, 1);
  const shared = view.items.items.filter((r) => r.uses.length > 1);
  assert.deepEqual(shared.map((r) => r.id), ["BK-W15-ZERO", "COGS-T-C-13"]);
  const proof = new URL(packetProofHref(demo, view.cut.pins[3], 2, { record: shared[0], change: "imported", page: 1 }), "https://local.test");
  assert.ok(proof.hash.endsWith(`-${shared[0].id}`)); proof.searchParams.delete("demo");
  const detail = await readReviewSample(proof.searchParams);
  assert.ok(detail.kind === "difference"); assert.equal(detail.items.items[0].row.event.id, shared[0].id);
  for (const file of view.files) {
    const diff = await readReviewSample(reviewParams({ id: file.entry.id, revision: file.entry.revision, target: { version: view.cut.version } }));
    assert.ok(diff.kind === "difference"); assert.equal(file.base.digest, diff.basis.digest); assert.equal(file.compared.digest, diff.compared.digest);
    assert.deepEqual([file.imported, file.context, file.controls], [diff.counts.imported, diff.counts.context, diff.controls]);
  }
  const wrong = exampleParams(); wrong.set("version", "3"); await assert.rejects(() => readReviewPacketSample(wrong), { status: 404 });
  wrong.set("version", "1"); await assert.rejects(() => readReviewPacketSample(wrong), { status: 400 });
});

test("cross-file graph deduplicates by kind/channel/id; a v2 source can be context in one file and imported in another", async () => {
  const v1 = openBook(rows("sale", 1, ["SALE,2026-11-18,Trendyol,O-1,L1,SKU-X,Ürün,1,100,0"]));
  const v2 = openBook([...v1.rows, ...rows("statement", 2, ["MIX,2026-11-17,Trendyol,K-1,sale,SALE,0", "MIX,2026-11-17,Hepsiburada,K-1,,,0"], "=Ekstre.csv")]);
  const v3 = openBook([...v2.rows, ...rows("transfer", 3, ["NEW,2026-11-18,Trendyol,K-1,0"])]);
  const files = [dossier(v2, { from: today, to: today, channel: "Trendyol" }, 2, 1, '=İnceleme <img src=x>'),
    dossier(v1, { from: "2026-11-16", to: today, channel: "all" }, 1, 2), dossier(v1, { from: "2026-11-17", to: today, channel: "Hepsiburada" }, 1, 3)];
  const cut = { version: 3, pins: pinsFor(files) }, model = await buildReviewPacket(v3, cut, files, privateArea, hash);
  const linked = model.records.filter((r) => r.id === "MIX"); assert.equal(linked.length, 2);
  const trend = linked.find((r) => r.channel === "Trendyol")!;
  assert.deepEqual(trend.uses, [{ file: 1, change: "context", reason: "batch_line", page: 1 }, { file: 2, change: "imported", reason: "period", page: 1 }]);
  assert.equal(model.counts.mixed, 1); assert.equal(model.counts.links, model.records.reduce((n, r) => n + r.uses.length, 0));
  const mix = viewReviewPacket(model, packetOptions(packetParams({ ...cut, index: "mixed", q: "EKSTRE" })));
  assert.deepEqual(mix.items.items, [trend]);
  const out = await packetResponse(model, packetOptions(zipper(packetParams(cut))), privateArea, hash); assert.ok(out.kind === "packet-zip");
  const contents = unzipSync(out.bytes), csv = parse(contents["dosyalar.csv"]), graph = parse(contents["iliskiler.csv"]);
  assert.equal(csv[0].title, "'=İnceleme <img src=x>");
  assert.equal(parse(contents["dayanak-indeksi.csv"]).find((r) => r.event_id === "MIX")?.source_file, "'=Ekstre.csv");
  assert.match(Buffer.from(contents["OKU.md"]).toString("utf8"), /&lt;img src=x&gt;/);
  assert.equal(graph.length, model.counts.links);
  assert.ok(graph.some((r) => r.record_no === String(trend.number) && r.change === "context"));
  await assert.rejects(() => buildReviewPacket(v3, cut, [{ ...files[0], basis: { ...files[0].basis!, digest: "f".repeat(64) } }, ...files.slice(1)], privateArea, hash), { status: 409 });
  await assert.rejects(() => buildReviewPacket(v3, cut, [{ ...files[0], basis: null }, ...files.slice(1)], privateArea, hash), { status: 409 });
  await assert.rejects(() => buildReviewPacket(v3, cut, files.slice(1), privateArea, hash), { status: 404 });
  assert.notEqual((await buildReviewPacket(v3, cut, files, { workspace: "different-area" }, hash)).seal, model.seal);
});

test("ZIP holds the complete bounded graph past the first page and verifies every delivered entry by SHA-256", async () => {
  const period = { from: today, to: today, channel: "all" } as const;
  const v1 = openBook(rows("sale", 1, ["SALE,2026-11-18,Trendyol,O-1,L1,X,Özel ürün gövdesi,1,100,0"]));
  const v2 = openBook([...v1.rows, ...rows("charge", 2, Array.from({ length: 29 }, (_, i) => `N-${i},${today},Trendyol,SALE,advertising,${i % 2 ? "-1" : "1"},external`))]);
  const files = [dossier(v1, period, 1, 1), dossier(v1, { ...period, from: "2026-11-17", channel: "Trendyol" }, 1, 2)];
  const cut: PacketCut = { version: 2, pins: pinsFor(files) }, model = await buildReviewPacket(v2, cut, files, demo, hash);
  const first = viewReviewPacket(model, packetOptions(packetParams(cut)));
  const lastQuery = packetParams({ ...cut, page: 3, index: "shared" }), last = viewReviewPacket(model, packetOptions(lastQuery));
  assert.deepEqual([first.items.items.length, last.items.items.length, first.counts.shared, last.seal], [12, 5, 29, first.seal]);
  for (const record of last.items.items) for (const use of record.uses) {
    const f = files[use.file - 1], pin = { id: f.entry.id, revision: 1 };
    const proof = new URL(packetProofHref(demo, pin, cut.version, { record, change: use.change, page: use.page }), "https://local.test");
    proof.searchParams.delete("demo");
    const options = reviewOptions(proof.searchParams); assert.ok(options.kind === "difference");
    const { view } = await reviewDifference(v2, { file: f.entry, basis: f.basis! }, cut.version, options, hash);
    assert.ok(view.items.items.some((r) => `#${differenceSourceAnchor(r.row.event)}` === proof.hash && r.change === use.change));
  }
  const a = await packetResponse(model, packetOptions(zipper(packetParams(cut))), demo, hash); assert.ok(a.kind === "packet-zip");
  const b = await packetResponse(model, packetOptions(zipper(lastQuery)), demo, hash); assert.deepEqual(b, a);
  const contents = unzipSync(a.bytes), manifest = JSON.parse(Buffer.from(contents["manifest.json"]).toString("utf8"));
  assert.deepEqual(Object.keys(contents).sort(), ["OKU.md", "dayanak-indeksi.csv", "dosyalar.csv", "iliskiler.csv", "manifest.json", "yedi-kontrol.csv"]);
  assert.deepEqual([manifest.seal, manifest.mode, manifest.counts.links, manifest.files.length], [first.seal, "synthetic", 58, 5]);
  for (const item of manifest.files) assert.deepEqual([hash(contents[item.name]), contents[item.name].byteLength], [item.sha256, item.bytes]);
  assert.equal(parse(contents["yedi-kontrol.csv"]).length, 14);
  assert.equal(parse(contents["dayanak-indeksi.csv"]).length, 29);
  assert.equal(parse(contents["iliskiler.csv"]).length, 58);
  for (const bytes of Object.values(contents)) assert.doesNotMatch(Buffer.from(bytes).toString("utf8"), /Özel ürün gövdesi|cash_source|seller_discount/);
});

test("sample ZIP is independent of pin order, index filter and page", async () => {
  const q = exampleParams(), selection = packetOptions(q), a = await readReviewPacketSample(zipper(q)); assert.ok(a.kind === "packet-zip");
  const other = packetParams({ ...selection.cut, index: "mixed", q: "not in packet", page: 2 });
  other.delete("pin"); for (const p of [...selection.cut.pins].reverse()) other.append("pin", `${p.id}:${p.revision}`);
  assert.deepEqual(await readReviewPacketSample(zipper(other)), a);
  const rows = parse(unzipSync(a.bytes)["dosyalar.csv"]), bank = rows.find((r) => r.file_id === exampleBankReviewId)!;
  assert.deepEqual([bank.bank_before_try, bank.bank_after_try], ["", "0.00"]);
});
