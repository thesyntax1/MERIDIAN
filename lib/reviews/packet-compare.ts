import { eventName } from "../analysis/source";
import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { PacketRecord } from "./packet";
import { packetLimits } from "./packet-location";
import { archivedKey, archivedRecordOrder, type ArchivedFile, type VerifiedPacket } from "./packet-verify";

export const comparisonRules = "PAKET-KIYAS-TRY-1";
export const comparisonFilters = ["all", "only-b", "only-a", "relations"] as const;
export type ComparisonFilter = typeof comparisonFilters[number];
export type RecordChange = Exclude<ComparisonFilter, "all">;
type FilePair = { a: ArchivedFile; b: ArchivedFile; advanced: boolean; revised: boolean; targetsDiffer: boolean; checksChanged: number };
export type ChangedRecord = { key: string; kind: RecordChange; a: PacketRecord | null; b: PacketRecord | null; row: PacketRecord };
export type PacketComparison = ReturnType<typeof comparePackets>;
export class PacketCompareError extends Error { constructor(message: string) { super(message); this.name = "PacketCompareError"; } }
const conflict = (message: string): never => { throw new PacketCompareError(message); };
const sameBasis = (a: ArchivedFile["before"], b: ArchivedFile["before"]) => a.digest === b.digest && a.result === b.result && a.bank === b.bank && a.costsMissing === b.costsMissing;
const sameControl = (a: ArchivedFile["checks"][number]["after"], b: typeof a) => a.key === b.key && a.state === b.state && a.count === b.count && a.amount === b.amount;
const sameOrigin = (a: PacketRecord, b: PacketRecord) => a.date === b.date && a.version === b.version && a.origin.file === b.origin.file && a.origin.row === b.origin.row;
const sameEdges = (a: PacketRecord, b: PacketRecord) => a.uses.length === b.uses.length && a.uses.every((u, i) => {
  const v = b.uses[i]; return u.file === v.file && u.change === v.change && u.reason === v.reason;
});
const order = { "only-b": 0, "only-a": 1, relations: 2 };

/** Compare equal dossier scopes, not whole-ledger additions or finance totals. */
export function comparePackets(a: VerifiedPacket, b: VerifiedPacket) {
  if (a.manifest.boundary.workspace !== b.manifest.boundary.workspace) conflict("Paketler aynı çalışma alanına ait olmalı. Örnek ve özel paket birbirine karıştırılmaz.");
  const vA = a.manifest.cut.version, vB = b.manifest.cut.version;
  if (a.files.length !== b.files.length || a.files.some((f, i) => f.id !== b.files[i].id)) conflict("Aynı dosya seçimi gerekli. İki paketteki sabit dosya kimlikleri eşleşmiyor.");
  if (vA > vB || a.files.some((f, i) => f.revision > b.files[i].revision)) conflict("B, A’dan daha eski bir defter sürümü veya dosya revizyonu içeriyor. Gerekirse A ve B’yi yer değiştirin.");
  const files: FilePair[] = a.files.map((f, i) => {
    const g = b.files[i];
    if (f.title !== g.title || f.period.from !== g.period.from || f.period.to !== g.period.to || f.period.channel !== g.period.channel || f.baseVersion > g.baseVersion)
      conflict("Bir dosyanın sabit dönemi, kanalı veya başlangıç dayanağı iki pakette uyuşmuyor.");
    const revised = f.revision !== g.revision, advanced = f.baseVersion < g.baseVersion, targetsDiffer = f.after.digest !== g.after.digest;
    const checksChanged = f.checks.filter((c, j) => !sameControl(c.after, g.checks[j].after)).length;
    if ((!revised && (advanced || f.state !== g.state || f.due !== g.due)) || (!advanced && (!sameBasis(f.before, g.before) || f.checks.some((c, j) => !sameControl(c.before, g.checks[j].before)))) ||
      (vA === vB && targetsDiffer) || (!targetsDiffer && (!sameBasis(f.after, g.after) || checksChanged > 0)))
      conflict("Aynı dosya kesiminin değerleri iki pakette farklı. Kaynak eşleştirmesini kontrol edin.");
    return { a: f, b: g, revised, advanced, targetsDiffer, checksChanged };
  });
  const newByKey = new Map(b.records.map((row) => [archivedKey(row), row])), changes: ChangedRecord[] = [];
  const counts = { all: 0, "only-b": 0, "only-a": 0, relations: 0, unchanged: 0, advanced: files.filter((p) => p.advanced).length, revised: files.filter((p) => p.revised).length };
  for (const old of a.records) {
    const key = archivedKey(old), next = newByKey.get(key) ?? null;
    if (next && !sameOrigin(old, next)) conflict("Aynı olay kimliği iki ayrı kaynak satırına işaret ediyor. Kaynak eşleştirmesini kontrol edin.");
    if (old.uses.some((u) => !files[u.file - 1].advanced && !next?.uses.some((n) => n.file === u.file)))
      conflict("Başlangıcı değişmeyen bir dosyanın fark kaydı yeni pakette bulunamadı. Paketleri kaynakla eşleştirin.");
    newByKey.delete(key);
    const kind = !next ? "only-a" : sameEdges(old, next) ? null : "relations";
    if (!kind) { counts.unchanged++; continue; }
    counts[kind]++; changes.push({ key, kind, a: old, b: next, row: next ?? old });
  }
  for (const [key, row] of newByKey) { counts["only-b"]++; changes.push({ key, kind: "only-b", a: null, b: row, row }); }
  changes.sort((x, y) => order[x.kind] - order[y.kind] || archivedRecordOrder(x.row, y.row) || compareText(x.key, y.key));
  counts.all = changes.length;
  return { rules: comparisonRules, a, b, files, changes, counts };
}

export function comparePage(comparison: PacketComparison, filter: ComparisonFilter, q: string, page: number) {
  const key = searchKey(q);
  return paginate(comparison.changes.filter(({ row: r, kind }) => (filter === "all" || filter === kind) &&
    (!key || searchKey(`${r.id} ${r.date} ${r.channel} ${r.origin.file} ${eventName[r.kind]}`).includes(key))), page, packetLimits.page);
}
