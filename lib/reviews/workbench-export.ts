import { checkLabels, checkStates } from "../control/close";
import { spreadsheetText as quoted } from "../csv";
import { tryText } from "../ledger/export";
import { reviewStateLabel } from "./presentation";
import type { PacketRecord } from "./packet";
import { packetRules } from "./packet-contract";
import type { PacketComparison } from "./packet-compare";
import type { SourceMatch, VerifiedPacket } from "./packet-verify";

export const verificationLabels = { local: "Yerel SHA-256 ve ilişki denetimi", exact: "Sabit kaynakla ZIP baytları birebir eşleşti", content: "Sabit kaynakla üye içerikleri eşleşti", different: "Sabit kaynak ile eşleşmedi" } as const;
export type Verification = SourceMatch | "local";
export const archiveMode = (p: VerifiedPacket) => p.manifest.boundary.demo ? "Sentetik örnek" : "Özel çalışma alanı";
const short = (id: string) => id.slice(0, 12);
const cash = (cents: number | null) => cents === null ? "Kayıt yok" : `${tryText(cents)} TRY`;

export function verificationReceipt(p: VerifiedPacket, result: Verification) {
  const { manifest: m } = p;
  const lines = ["MERIDIAN · Paket doğrulama fişi", "", `${archiveMode(p)} · ${packetRules} · Defter v${m.cut.version}`,
    verificationLabels[result], "", `ZIP SHA-256: ${p.zipSha} · ${p.bytes} bayt`, `Paket kimliği (manifest): ${m.seal}`, `Sabit bağlantı: ${m.path}`, "",
    `${m.counts.files} dosya · ${m.counts.all} tekil fark kaydı · ${m.counts.shared} ortak · ${m.counts.links} bağ.`, "", "Dosya kontrol toplamları:",
    ...m.members.map((f) => `${f.sha256}  ${f.name} (${f.bytes} bayt)`), "", "Yerel denetim arşivin kendi manifestini ve tablolarını kontrol eder; imza, gönderenin kimliği veya ödeme teyidi değildir.",
    "Sabit bağlantıyı aynı MERIDIAN adresinde açın. Özel fişi yalnız yetkili kişilerle paylaşın.", ""];
  return { filename: `meridian-paket-dogrulama-${short(p.zipSha)}.txt`, text: lines.join("\n") };
}

export function comparisonReceipt(c: PacketComparison, resultA: Verification, resultB: Verification) {
  const { a, b, counts } = c;
  const lines = ["MERIDIAN · Paket toplantı fişi", "", `${archiveMode(a)} · ${c.rules}`, "",
    `A · defter v${a.manifest.cut.version} · ${a.manifest.seal}`, `    ZIP SHA-256: ${a.zipSha}`, `    ${verificationLabels[resultA]} · ${a.manifest.path}`,
    `B · defter v${b.manifest.cut.version} · ${b.manifest.seal}`, `    ZIP SHA-256: ${b.zipSha}`, `    ${verificationLabels[resultB]} · ${b.manifest.path}`, "",
    `${counts["only-b"]} yalnız B’nin farkında · ${counts["only-a"]} yalnız A’nın farkında · ${counts.relations} değişen dosya bağı · ${counts.unchanged} aynı`,
    `${counts.revised} dosyada revizyon, ${counts.advanced} dosyada başlangıç sürümü ilerledi.`, "", "Dosya bazında hedef kesimler:"];
  for (const { a: f, b: g } of c.files) {
    lines.push("", `${f.number}. ${f.title} · ${f.period.from} – ${f.period.to} · ${f.period.channel === "all" ? "Tüm kanallar" : f.period.channel}`,
      `   Revizyon r${f.revision} → r${g.revision} · Başlangıç v${f.baseVersion} → v${g.baseVersion}`,
      `   Durum: ${reviewStateLabel[f.state]} → ${reviewStateLabel[g.state]} · Takip: ${f.due ?? "—"} → ${g.due ?? "—"}`,
      `   Kayıtlı sonuç: ${cash(f.after.result)} → ${cash(g.after.result)} · Banka: ${cash(f.after.bank)} → ${cash(g.after.bank)}`);
    const changes = f.checks.flatMap(({ after: before }, i) => {
      const after = g.checks[i].after;
      return before.state !== after.state || before.count !== after.count || before.amount !== after.amount
        ? [`   ${checkLabels[before.key]}: ${checkStates[before.state]} (${before.count ?? "—"} · ${cash(before.amount)}) → ${checkStates[after.state]} (${after.count ?? "—"} · ${cash(after.amount)})`] : [];
    });
    lines.push(...changes.length ? changes : ["   Hedefte yedi kontrol aynı."]);
  }
  lines.push("", "Yalnız A’nın farkındaki kayıtlar defterden silinmiş sayılmaz; yeni revizyonun başlangıç dayanağında olabilir.",
    "Tutarlar hedef kesimlere ve dosyalara aittir; çakışan dönem ya da kanalları toplamayın. Belgesiz tutar sıfır değildir.",
    "Paketler imza, ödeme teyidi veya muhasebe kapanışı değildir. Özel fişi yalnız yetkili kişilerle paylaşın.", "");
  return { filename: `meridian-paket-toplanti-${short(a.manifest.seal)}-${short(b.manifest.seal)}.txt`, text: lines.join("\n") };
}

/** One line per changed record, with dossier numbers (the same pinned selection in both cuts). */
export function comparisonCsv(c: PacketComparison) {
  const before = c.a.manifest, after = c.b.manifest;
  const lines = ["rules,version_a,version_b,seal_a,seal_b,change,kind,event_id,channel,event_on,source_version,source_file,source_record,file_count_a,file_count_b,relations_a,relations_b"];
  const membership = (r: PacketRecord | null) => r ? quoted(r.uses.map((u) => `${u.file}:${u.change}:${u.reason}`).join("|")) : "";
  const fixed = [quoted(c.rules), before.cut.version, after.cut.version, quoted(before.seal), quoted(after.seal)];
  for (const { row: r, kind, a, b } of c.changes) lines.push([...fixed, quoted(kind), quoted(r.kind), quoted(r.id), quoted(r.channel), quoted(r.date), r.version, quoted(r.origin.file), r.origin.row,
    a?.uses.length ?? 0, b?.uses.length ?? 0, membership(a), membership(b)].join(","));
  return { filename: `meridian-paket-kiyas-${short(before.seal)}-${short(after.seal)}.csv`, text: lines.join("\r\n") + "\r\n" };
}
