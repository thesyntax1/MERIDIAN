import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { controlSampleBook } from "./control/sample";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import { reviewBasis } from "./reviews/basis";
import { exampleBankReviewId, exampleReviewId } from "./reviews/location";
import { archiveLimits, archiveSha, openPacketArchive } from "./reviews/packet-archive";
import { comparePage, comparePackets } from "./reviews/packet-compare";
import { packetResponse } from "./reviews/packet-export";
import { packetHome, packetOptions, packetParams, type PacketCut } from "./reviews/packet-location";
import { readReviewPacketSample } from "./reviews/packet-sample";
import { matchSourcePacket, verifyPacketZip, type VerifiedPacket } from "./reviews/packet-verify";
import { buildReviewPacket, type PacketInput } from "./reviews/packet";
import { readSamplePins } from "./reviews/sample";
import { comparisonCsv, comparisonReceipt, verificationReceipt } from "./reviews/workbench-export";
import { readPacketCandidate, workbenchHref, workshopSamples } from "./reviews/workbench-location";
import { workshopDemoZip } from "./reviews/workbench-sample";

const demo = { demo: true } as const, date = "2026-11-18", encoder = new TextEncoder();
const oldExampleZip = "aaa5501e27dfc17860667fdf11d99c47b8bbba564cd945c759780ca1e2ee724e";
const digest = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pack = (files: Record<string, Uint8Array>, level: 0 | 3 = 3) => new Uint8Array(zipSync(files, { level, mtime: new Date(2000, 0, 1, 12) }));
const asZip = (p: URLSearchParams) => { p.set("format", "zip"); return p; };
const fileText = (bytes: Uint8Array) => Buffer.from(bytes).toString("utf8");
const readExample = async (cut: PacketCut) => verifyPacketZip((await workshopDemoZip(cut)).bytes);
const twoExamples = (name: keyof typeof workshopSamples) => Promise.all(workshopSamples[name].map(readExample));
function alter(bytes: Uint8Array, member: string, edit: (text: string) => string, rehash = true) {
  const files = unzipSync(bytes);
  const before = fileText(files[member]);
  const after = edit(before); assert.notEqual(after, before);
  files[member] = encoder.encode(after);
  if (rehash && member !== "manifest.json") {
    const m = JSON.parse(fileText(files["manifest.json"]));
    const d = m.files.find((f: { name: string }) => f.name === member);
    d.bytes = files[member].length; d.sha256 = digest(files[member]);
    files["manifest.json"] = encoder.encode(JSON.stringify(m, null, 2) + "\n");
  }
  return pack(files);
}

test("v0.20 ZIP stays byte-identical, and the local reader matches its byte and member checksums", async () => {
  const q = new URL(packetHome(demo), "https://local.test").searchParams; q.delete("demo");
  const zip = await readReviewPacketSample(asZip(q)); assert.ok(zip.kind === "packet-zip");
  const p = await verifyPacketZip(zip.bytes);
  assert.equal(p.zipSha, oldExampleZip); assert.equal(p.zipSha, digest(zip.bytes));
  assert.deepEqual(p.manifest.counts, { files: 5, changed: 3, all: 7, shared: 2, mixed: 0, links: 9 });
  assert.equal(p.manifest.path, packetHome(demo));
  assert.deepEqual(p.files.map((f) => f.checks.length), [7, 7, 7, 7, 7]);
  const bank = p.files.find((f) => f.id === exampleBankReviewId)!;
  assert.deepEqual([bank.before.bank, bank.after.bank, bank.imported, bank.context], [null, 0, 1, 2]);
  const all = unzipSync(zip.bytes);
  for (const f of p.manifest.members) assert.deepEqual([all[f.name].length, digest(all[f.name])], [f.bytes, f.sha256]);
});

test("structure rejects unsupported, extra, duplicate-span, unbounded and truncated archives before parsing data", async () => {
  const { bytes } = await workshopDemoZip(workshopSamples.progress[1]), files = unzipSync(bytes);
  for (const bad of [new Uint8Array(0), bytes.slice(0, -1), pack({ ...files, "unknown.csv": encoder.encode("X") }),
    pack({ "other/OKU.md": files["OKU.md"], ...Object.fromEntries(Object.entries(files).filter(([k]) => k !== "OKU.md")) })])
    await assert.rejects(() => verifyPacketZip(bad), { code: "zip" });
  const extra = bytes.slice();
  const view = new DataView(extra.buffer);
  const central = view.getUint32(extra.length - 6, true);
  const next = central + 46 + view.getUint16(central + 28, true);
  view.setUint32(next + 42, view.getUint32(central + 42, true), true);
  await assert.rejects(() => verifyPacketZip(extra), { code: "zip" });
  await assert.rejects(() => verifyPacketZip(new Uint8Array(archiveLimits.zip + 1)), { code: "size" });
  await assert.rejects(() => verifyPacketZip(pack({ ...files, "OKU.md": encoder.encode("x".repeat(16_385)) })), { code: "size" });
  const stored = pack(files, 0), at = Buffer.from(stored).indexOf("# MERIDIAN"); assert.ok(at > 0);
  stored[at] ^= 1;
  await assert.rejects(() => verifyPacketZip(stored), { code: "checksum" });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => openPacketArchive(bytes, controller.signal).read("OKU.md"), { name: "AbortError" });
});

test("even rehashed archives must reference a safe original path, exact CSV schemas, and a coherent evidence graph", async () => {
  const { bytes } = await workshopDemoZip(workshopSamples.adoption[0]);
  await assert.rejects(() => verifyPacketZip(alter(bytes, "OKU.md", (s) => s.replace("MERIDIAN", "MFRIDIAN"), false)), { code: "checksum" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "manifest.json", (s) => s.replace('/kontrol-dosyasi?', 'https://outside.test/closings?'))), { code: "schema" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "dosyalar.csv", (s) => s.replace("file_no,file_id,", "fake,id,"))), { code: "schema" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "dosyalar.csv", (s) => s.replace("Kasım II · Hakediş incelemesi", "=1+1"))), { code: "schema" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "iliskiler.csv", (s) => { const e = s.split("\r\n"); e[2] = e[1]; return e.join("\r\n"); })), { code: "graph" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "iliskiler.csv", (s) => s.replace('"imported"', '"context"'))), { code: "graph" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "iliskiler.csv", (s) => s.replace(",1\r\n", ",2\r\n"))), { code: "graph" });
  await assert.rejects(() => verifyPacketZip(alter(bytes, "dayanak-indeksi.csv", (s) => s.replace(/,2,0\r\n/, ",2,1\r\n"))), { code: "graph" });
});

test("local consistency is distinct from exact archive bytes and matching source contents", async () => {
  const { bytes } = await workshopDemoZip(workshopSamples.progress[1]), original = await verifyPacketZip(bytes);
  assert.equal(await matchSourcePacket(original, bytes), "exact");
  const repacked = pack(unzipSync(bytes), 0), sameContents = await verifyPacketZip(repacked);
  assert.notEqual(sameContents.zipSha, original.zipSha);
  assert.equal(await matchSourcePacket(sameContents, bytes), "content");
  const altered = await verifyPacketZip(alter(bytes, "OKU.md", (s) => s + "Yerel olarak değiştirilmiş açıklama.\n"));
  assert.equal(altered.manifest.seal, original.manifest.seal);
  assert.equal(await matchSourcePacket(altered, bytes), "different");
  assert.equal(await archiveSha(bytes), original.zipSha);
  const { filename, text } = verificationReceipt(altered, "different");
  assert.match(filename, /^meridian-paket-dogrulama-[a-f0-9]{12}\.txt$/);
  assert.match(text, /Sabit kaynak ile eşleşmedi/);
  assert.match(text, /gönderenin kimliği/);
  assert.match(text, new RegExp(altered.zipSha));
});

test("forward-version and adoption examples distinguish new evidence, previous context and disappearing difference rows", async () => {
  const [a, b] = await twoExamples("progress"), d = comparePackets(a, b);
  assert.deepEqual(d.counts, { all: 7, "only-a": 0, "only-b": 7, relations: 0, unchanged: 0, revised: 0, advanced: 0 });
  const bank = d.files.find((f) => f.a.id === exampleBankReviewId)!;
  assert.deepEqual([bank.a.after.bank, bank.b.after.bank], [null, 0]);
  const context = d.changes.find((x) => x.row.id === "ST-W15")!;
  assert.equal(context.kind, "only-b"); assert.equal(context.b?.version, 1); assert.equal(context.b?.uses[0].change, "context");
  const [c, e] = await twoExamples("adoption"), rebase = comparePackets(c, e);
  assert.deepEqual(rebase.counts, { all: 3, "only-a": 2, "only-b": 0, relations: 1, unchanged: 4, advanced: 1, revised: 1 });
  assert.deepEqual(rebase.changes.filter((x) => x.kind === "only-a").map((r) => r.row.id), ["ST-W15", "A-W15"]);
  const joined = rebase.changes.find((x) => x.kind === "relations")!;
  assert.deepEqual([joined.row.id, joined.a?.uses.length, joined.b?.uses.length], ["BK-W15-ZERO", 2, 1]);
  const file = rebase.files.find((f) => f.advanced)!; assert.equal(file.a.after.bank, file.b.after.bank);
  assert.equal(comparePackets(e, e).counts.all, 0);
  assert.throws(() => comparePackets(b, a), /daha eski/);
  assert.throws(() => comparePackets(e, c), /daha eski/);
  assert.match(comparisonReceipt(d, "local", "exact").text, /Banka: Kayıt yok → 0.00 TRY/);
  assert.doesNotMatch(comparisonReceipt(rebase, "exact", "exact").text, /Banka: Kayıt yok → 0.00 TRY/);
  assert.equal(readCsv(comparisonCsv(rebase).text).length, 4);
  const k = comparePage(rebase, "relations", "bk-w15-zero", 1); assert.deepEqual(k.items, [joined]);
  assert.equal(comparePage(rebase, "only-a", "İLİŞKİSİZ-TERİM", 1).count, 0);
});

test("workshop source URLs and comparisons enforce exact file identity, chronological order and aisle isolation", async () => {
  const cut = workshopSamples.adoption[0], noSecond = { ...cut, pins: cut.pins.slice(0, 1) };
  const [a, subset] = await Promise.all([readExample(cut), readExample(noSecond)]);
  const boundary = { workspace: uuid(10) }, other = { workspace: uuid(11) };
  async function privateArchive(area: typeof boundary) {
    const p = await buildReviewPacket(controlSampleBook(cut.version), cut, await readSamplePins(cut.pins), area, digest);
    const r = await packetResponse(p, packetOptions(asZip(packetParams(cut))), area, digest); assert.ok(r.kind === "packet-zip");
    return verifyPacketZip(r.bytes);
  }
  const [x, y] = await Promise.all([privateArchive(boundary), privateArchive(other)]);
  assert.throws(() => comparePackets(a, subset), /Aynı dosya seçimi/);
  assert.throws(() => comparePackets(a, x), /aynı çalışma alanı/);
  assert.throws(() => comparePackets(x, y), /aynı çalışma alanı/);
  const q = new URL(workbenchHref({ cut, boundary }), "https://local.test").searchParams;
  assert.deepEqual(readPacketCandidate(q), { cut: x.manifest.cut, boundary });
  for (const bad of ["demo=1", "example=1", `${q}&demo=1`, `${q}&format=zip`, `${q}&page=2`, `${q}&workspace=${uuid(12)}`])
    assert.throws(() => readPacketCandidate(new URLSearchParams(bad)));
});

test("comparison/export handles more than a page and preserves CSV-safe origin names", async () => {
  const aBook = controlSampleBook(1), added = Array.from({ length: 27 }, (_, i) => `W-${i},${date},Trendyol,T-C-12,advertising,0.42,external`);
  const rows = readLedgerPackage([{ kind: "charge", name: "=Örnek, kaynak.csv", csv: [ledgerHeaders.charge.join(","), ...added].join("\n") }]).rows.map((r) => ({ ...r, version: 2 }));
  const bBook = openBook([...aBook.rows, ...rows]);
  const files: PacketInput[] = await readSamplePins([{ id: exampleReviewId, revision: 2 }]);
  // Same valid scope and start in both packages; crafted just for page and export coverage.
  const f = files[0], r = reviewBasis(aBook, f.basis!.scope); f.basis = { ...r.summary, digest: digest(r.material) };
  async function read(book: typeof aBook, version: number): Promise<VerifiedPacket> {
    const cut = { version, pins: [{ id: f.entry.id, revision: f.entry.revision }] };
    const p = await buildReviewPacket(book, cut, files, demo, digest), z = await packetResponse(p, packetOptions(asZip(packetParams(cut))), demo, digest);
    assert.ok(z.kind === "packet-zip"); return verifyPacketZip(z.bytes);
  }
  const d = comparePackets(await read(aBook, 1), await read(bBook, 2));
  const v = comparePage(d, "only-b", "ÖRNEK, KAYNAK", 3);
  assert.deepEqual([v.count, v.items.length, v.page], [27, 3, 3]);
  const [head, ...all] = readCsv(comparisonCsv(d).text), column = head.indexOf("source_file");
  assert.equal(all.length, 27); assert.ok(all.every((x) => x[column] === "'=Örnek, kaynak.csv"));
});
