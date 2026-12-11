import { zipSync } from "fflate";
import { checkLabels } from "../control/close";
import { spreadsheetText } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import { tryText } from "../ledger/export";
import { differenceRules } from "./difference";
import { reviewHref } from "./location";
import { reviewRules } from "./model";
import { viewReviewPacket, type PacketDigest, type ReviewPacket } from "./packet";
import { packetTables } from "./packet-contract";
import { packetFilename, packetHref, packetProofHref, type PacketOptions } from "./packet-location";

const encoder = new TextEncoder();
type Cell = string | number | null;
function table(columns: readonly string[], rows: Iterable<Cell[]>) {
  const lines = [columns.join(",")];
  for (const row of rows) lines.push(row.map((value, i) => value === null ? "" : typeof value === "string" ? spreadsheetText(value) : columns[i].endsWith("_try") ? tryText(value) : value).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
const md = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/[\\`*_\[\]#|!~]/g, "\\$&");

export async function packetResponse(packet: ReviewPacket, options: PacketOptions, boundary: DecisionBoundary, digest: PacketDigest) {
  if (options.format === "json") return viewReviewPacket(packet, options);
  const { cut, seal, counts, files, records, rules } = packet;
  const path = packetHref(boundary, cut), synthetic = boundary.demo === true;
  function* fileRows() {
    for (const f of files) {
      const e = f.entry, pin = { id: e.id, revision: e.revision };
      yield [f.number, e.id, e.title, e.period.channel, e.period.from, e.period.to, e.revision, f.base.version, cut.version, e.state, f.state, e.due,
        f.imported, f.context, f.shared, f.base.result, f.compared.result, f.base.bank, f.compared.bank, f.base.costsMissing, f.compared.costsMissing,
        f.base.digest, f.compared.digest, reviewHref(boundary, pin), packetProofHref(boundary, pin, cut.version)];
    }
  }
  function* checkRows() {
    for (const f of files) for (const { before: a, after: b, changed } of f.controls) {
      yield [f.number, a.key, checkLabels[a.key], changed ? 1 : 0, a.state, b.state, a.count, b.count, a.amount, b.amount];
    }
  }
  function* evidenceRows() {
    for (const r of records) yield [r.number, r.kind, r.id, r.channel, r.date, r.version, r.origin.file, r.origin.row, r.uses.length, r.mixed ? 1 : 0];
  }
  function* relations() {
    for (const r of records) for (const u of r.uses) yield [r.number, u.file, u.change, u.reason, u.page];
  }
  const notes = ["# MERIDIAN · Sabit inceleme paketi", "", `${synthetic ? "Sentetik örnek" : "Özel çalışma alanı"} · Defter v${cut.version} · ${rules}`, "",
    `Paket kimliği: \`${seal}\``, `Sabit bağlantı: \`${path}\``, "",
    `${counts.files} dosya / ${counts.changed} değişen dayanak. ${counts.all} tekil fark kaydı / ${counts.shared} ortak kayıt / ${counts.links} dosya-kayıt bağı.`, "", "## Dosyalar", "",
    ...files.map((f) => `${f.number}. ${md(f.entry.title)} · r${f.entry.revision} / v${f.base.version} → v${cut.version} · ${f.imported} yeni aktarım, ${f.context} eski bağlam`), "",
    "## Okuma sınırı", "", "Tutarlar dosya başına verilir; çakışan dönem ve kanalları toplamayın. Boş hücre gözlenmemiştir, 0.00 belgeli sıfırdır.",
    "Dayanak indeksi yalnız karşılaştırmalara yeni giren kayıtları alır; ortak, en az iki dosyanın farkında yer alır. İlişkiler CSV’si her dosyadaki rolü ayrı gösterir.",
    "Dışa aktarım tüm paketi kapsar; ekran filtresi veya sayfası dosyaları değiştirmez. Notlar, aktörler ve ham hareket gövdeleri pakette yoktur.",
    "Göreli bağlantıları aynı MERIDIAN adresinde açın. Özel dosyaları ve paketleri yalnız yetkili kişilerle paylaşın. Sağlama toplamları imza değildir.",
    "Bu paket ödeme teyidi, onay veya muhasebe kapanışı değildir.", ""].join("\n");
  const text = {
    "OKU.md": notes,
    "dosyalar.csv": table(packetTables["dosyalar.csv"], fileRows()),
    "yedi-kontrol.csv": table(packetTables["yedi-kontrol.csv"], checkRows()),
    "dayanak-indeksi.csv": table(packetTables["dayanak-indeksi.csv"], evidenceRows()),
    "iliskiler.csv": table(packetTables["iliskiler.csv"], relations()),
  };
  const entries: Record<string, Uint8Array> = {};
  const checksums = [];
  for (const [name, value] of Object.entries(text)) {
    const bytes = encoder.encode(value); entries[name] = bytes;
    checksums.push({ name, bytes: bytes.length, sha256: await digest(value) });
  }
  entries["manifest.json"] = encoder.encode(JSON.stringify({ rules, dossierRules: reviewRules, differenceRules, mode: synthetic ? "synthetic" : "private",
    version: cut.version, pins: cut.pins, seal, path, counts, files: checksums }, null, 2) + "\n");
  // ZIP uses DOS wall-clock fields. Use the same local date components in every runtime, never the download time.
  const bytes = new Uint8Array(zipSync(entries, { level: 3, mtime: new Date(2000, 0, 1, 12) }));
  return { kind: "packet-zip" as const, bytes, filename: packetFilename(cut, seal, boundary) };
}
