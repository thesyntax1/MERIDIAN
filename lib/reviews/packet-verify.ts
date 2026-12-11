import { channels, type Channel, type ChannelFilter } from "../commerce";
import { checkKeys, checkLabels, type CheckKey, type CheckState } from "../control/close";
import { periodDays, type DecisionBoundary } from "../decision/location";
import { compareText, eventKey, identifierPattern, isLedgerDate, ledgerKinds, maxLedgerEvents, type LedgerKind } from "../ledger/model";
import type { EvidenceRole } from "./basis";
import { differenceRules, type CheckDifference, type ReviewDifference } from "./difference";
import { differencePageSize, reviewHref } from "./location";
import { reviewId, reviewLimits, reviewRules, reviewStates, type ReviewPeriod, type ReviewState } from "./model";
import { archiveSha, openPacketArchive, PacketArchiveError } from "./packet-archive";
import { packetMembers, packetRules, packetTables, type PacketMember, type PacketTable } from "./packet-contract";
import { packetHref, packetLimits, packetOptions, packetProofHref, type PacketCut } from "./packet-location";
import type { PacketRecord } from "./packet";

const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const hashPattern = /^[a-f0-9]{64}$/;
const roles: readonly EvidenceRole[] = ["period", "sale_anchor", "reversal_anchor", "batch_line", "batch_source", "cost_coverage"];
const basisStates = ["same", "unrelated", "changed"] as const;
const checkStates = ["reading", "review", "unknown"] as const;
const maxLinks = maxLedgerEvents * packetLimits.files;
const archiveOrigin = "https://packet.invalid";
const countsKeys = ["files", "changed", "all", "shared", "mixed", "links"] as const;
export type ArchiveCounts = Record<typeof countsKeys[number], number>;
type MemberDigest = { name: PacketMember; bytes: number; sha256: string };
export type PacketManifest = { cut: PacketCut; boundary: DecisionBoundary; path: string; seal: string; counts: ArchiveCounts; members: MemberDigest[] };
type ArchivedBasis = { digest: string; result: number | null; bank: number | null; costsMissing: number };
export type ArchivedFile = { number: number; id: string; title: string; period: ReviewPeriod; revision: number; baseVersion: number; state: ReviewState; due: string | null;
  basisState: ReviewDifference["state"]; imported: number; context: number; shared: number; before: ArchivedBasis; after: ArchivedBasis; checks: CheckDifference[] };
export type VerifiedPacket = { manifest: PacketManifest; zipSha: string; bytes: number; files: ArchivedFile[]; records: PacketRecord[] };
function schema(message: string): never { throw new PacketArchiveError("schema", message); }
function graph(message: string): never { throw new PacketArchiveError("graph", message); }
const manifestError = () => schema("Manifest, MERIDIAN inceleme paketi sözleşmesiyle eşleşmiyor.");
function exact(raw: unknown, fields: readonly string[]) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== fields.length || fields.some((k) => !Object.hasOwn(raw, k))) return manifestError();
  return raw as Record<string, unknown>;
}
function natural(n: unknown, min: number, max: number) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max) return manifestError();
  return n;
}
function manifest(bytes: Uint8Array, archive: ReturnType<typeof openPacketArchive>): PacketManifest {
  let obj: unknown;
  try { obj = JSON.parse(decode.decode(bytes)); }
  catch { return manifestError(); }
  const m = exact(obj, ["rules", "dossierRules", "differenceRules", "mode", "version", "pins", "seal", "path", "counts", "files"]);
  if (m.rules !== packetRules || m.dossierRules !== reviewRules || m.differenceRules !== differenceRules || (m.mode !== "synthetic" && m.mode !== "private") ||
    typeof m.path !== "string" || m.path.length > 640 || !m.path.startsWith("/kontrol-dosyasi?") || typeof m.seal !== "string" || !hashPattern.test(m.seal) ||
    !Array.isArray(m.pins) || m.pins.length < 1 || m.pins.length > packetLimits.files || !Array.isArray(m.files) || m.files.length !== packetMembers.length) return manifestError();
  let cut: PacketCut, boundary: DecisionBoundary;
  try {
    const url = new URL(m.path, archiveOrigin), q = url.searchParams;
    if (url.origin !== archiveOrigin || url.hash) return manifestError();
    boundary = m.mode === "synthetic" && q.getAll("demo").length === 1 && q.get("demo") === "1" && !q.has("workspace") ? { demo: true }
      : m.mode === "private" && !q.has("demo") && q.getAll("workspace").length === 1 ? { workspace: reviewId(q.get("workspace")) } : manifestError();
    q.delete("workspace"); q.delete("demo"); cut = packetOptions(q).cut;
  } catch { return manifestError(); }
  if (m.version !== cut.version || m.path !== packetHref(boundary, cut) || m.pins.length !== cut.pins.length) return manifestError();
  m.pins.forEach((pin, i) => { const p = exact(pin, ["id", "revision"]); if (p.id !== cut.pins[i].id || p.revision !== cut.pins[i].revision) manifestError(); });
  const c = exact(m.counts, countsKeys), counts: ArchiveCounts = { files: natural(c.files, 1, packetLimits.files), changed: natural(c.changed, 0, cut.pins.length),
    all: natural(c.all, 0, maxLedgerEvents), shared: natural(c.shared, 0, maxLedgerEvents), mixed: natural(c.mixed, 0, maxLedgerEvents), links: natural(c.links, 0, maxLinks) };
  if (counts.files !== cut.pins.length || counts.mixed > counts.shared || counts.shared > counts.all || counts.links < counts.all || counts.links > counts.all * counts.files) return manifestError();
  const members = m.files.map((raw, i) => {
    const f = exact(raw, ["name", "bytes", "sha256"]), name = packetMembers[i];
    if (f.name !== name || f.bytes !== archive.size(name) || typeof f.sha256 !== "string" || !hashPattern.test(f.sha256)) return manifestError();
    return { name, bytes: f.bytes, sha256: f.sha256 } as MemberDigest;
  });
  return { cut, boundary, path: m.path, seal: m.seal, counts, members };
}

function csvError(file: PacketTable, line: number): never { return schema(`${file} · kayıt ${line}: geçersiz sütun veya değer.`); }
// Packet exports never contain multiline cells. Parse bounded records without retaining a second table of strings.
function* rows(bytes: Uint8Array, file: PacketTable, max: number) {
  let text: string;
  try { text = decode.decode(bytes); } catch { return csvError(file, 1); }
  const cols = packetTables[file], header = `\uFEFF${cols.join(",")}\r\n`;
  if (!text.startsWith(header)) return csvError(file, 1);
  let at = header.length, line = 1;
  while (at < text.length) {
    const end = text.indexOf("\r\n", at), bad = () => csvError(file, line);
    if (++line > max + 1 || end < 0 || end - at > 2048 || end === at) return bad();
    const item: string[] = [];
    for (let col = 0; col < cols.length; col++) {
      let value = "";
      if (text[at] === '"') {
        let start = ++at;
        for (;;) {
          const quote = text.indexOf('"', start);
          if (quote === -1 || quote >= end) return bad();
          value += text.slice(start, quote); at = quote + 1;
          if (text[at] !== '"') break;
          value += '"'; start = ++at;
        }
        if (/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) return bad();
      } else {
        const comma = text.indexOf(",", at), stop = comma >= 0 && comma < end ? comma : end;
        value = text.slice(at, stop); at = stop;
        if (value && !/^-?(?:0|[1-9]\d{0,13})(?:\.\d{2})?$/.test(value)) return bad();
      }
      if (col === cols.length - 1 ? at !== end : text[at++] !== ",") return bad();
      item.push(value);
    }
    yield { item, bad }; at = end + 2;
  }
}
type Invalid = () => never;
function int(raw: string, min: number, max: number, bad: Invalid) {
  return /^(0|[1-9]\d{0,5})$/.test(raw) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : bad();
}
const money = (raw: string, bad: Invalid) => {
  if (raw === "") return null;
  if (!/^-?(?:0|[1-9]\d{0,13})\.\d{2}$/.test(raw)) return bad();
  const cents = Number(raw.replace(".", ""));
  return Number.isSafeInteger(cents) && !Object.is(cents, -0) ? cents : bad();
};
const oneOf = <T extends string>(value: string, allowed: readonly T[], bad: Invalid): T => allowed.includes(value as T) ? value as T : bad();

function readFiles(bytes: Uint8Array, m: PacketManifest) {
  const files: ArchivedFile[] = [];
  for (const { item: [no, id, title, channel, from, to, rev, bv, tv, state, bs, due, added, old, shared, rb, ra, bb, ba, cb, ca, digest, target, href, proof], bad } of rows(bytes, "dosyalar.csv", m.counts.files)) {
    const pin = m.cut.pins[files.length], baseVersion = int(bv, 1, m.cut.version, bad), revision = int(rev, 1, reviewLimits.revisions, bad);
    const basisState = oneOf(bs, basisStates, bad), reviewState = oneOf(state, reviewStates, bad);
    if (Number(no) !== files.length + 1 || no !== String(files.length + 1) || id !== pin.id || revision !== pin.revision || tv !== String(m.cut.version) ||
      !isLedgerDate(from) || !isLedgerDate(to) || to < from || periodDays({ from, to }) > 90 || (reviewState === "reviewed" ? due !== "" : !isLedgerDate(due)) ||
      [...title].length < 4 || [...title].length > 85 || /^[\s]*[=+\-@]/.test(title) || !hashPattern.test(digest) || !hashPattern.test(target) ||
      href !== reviewHref(m.boundary, pin) || proof !== packetProofHref(m.boundary, pin, m.cut.version)) return bad();
    const before = { digest, result: money(rb, bad), bank: money(bb, bad), costsMissing: int(cb, 0, maxLedgerEvents, bad) };
    const after = { digest: target, result: money(ra, bad), bank: money(ba, bad), costsMissing: int(ca, 0, maxLedgerEvents, bad) };
    const imported = int(added, 0, maxLedgerEvents, bad), context = int(old, 0, maxLedgerEvents, bad), sharedCount = int(shared, 0, imported + context, bad);
    if (basisState !== (baseVersion === m.cut.version ? "same" : imported + context ? "changed" : "unrelated") || Boolean(imported + context) !== (digest !== target) ||
      (basisState !== "changed" && (imported + context !== 0 || before.result !== after.result || before.bank !== after.bank || before.costsMissing !== after.costsMissing))) return bad();
    files.push({ number: files.length + 1, id, title, period: { from, to, channel: oneOf<ChannelFilter>(channel, [...channels, "all"], bad) }, revision, baseVersion, state: reviewState,
      due: due || null, basisState, imported, context, shared: sharedCount, before, after, checks: [] });
  }
  if (files.length !== m.counts.files || files.filter((f) => f.basisState === "changed").length !== m.counts.changed) graph("Dosya sayıları manifest ile eşleşmiyor.");
  return files;
}
function readChecks(bytes: Uint8Array, files: ArchivedFile[]) {
  for (const { item: [file, k, label, changed, bs, as, bc, ac, bm, am], bad } of rows(bytes, "yedi-kontrol.csv", files.length * checkKeys.length)) {
    const f = files[int(file, 1, files.length, bad) - 1], key = oneOf<CheckKey>(k, checkKeys, bad);
    if (label !== checkLabels[key] || key !== checkKeys[f.checks.length]) return bad();
    const count = (c: string) => c === "" ? null : int(c, 0, maxLedgerEvents * 4, bad);
    const before = { key, state: oneOf<CheckState>(bs, checkStates, bad), count: count(bc), amount: money(bm, bad) };
    const after = { key, state: oneOf<CheckState>(as, checkStates, bad), count: count(ac), amount: money(am, bad) };
    const differs = before.state !== after.state || before.count !== after.count || before.amount !== after.amount;
    if (changed !== (differs ? "1" : "0") || (differs && f.basisState !== "changed")) return bad();
    f.checks.push({ before, after, changed: differs });
  }
  if (files.some((f) => f.checks.length !== checkKeys.length)) graph("Bir veya daha fazla dosyada yedi kontrol tamamlanmamış.");
}
export const archivedKey = (r: Pick<PacketRecord, "kind" | "channel" | "id">) => eventKey(r.kind, r.channel, r.id);
export const archivedRecordOrder = (a: PacketRecord, b: PacketRecord) => compareText(b.date, a.date) || compareText(archivedKey(a), archivedKey(b));
function readRecords(bytes: Uint8Array, m: PacketManifest) {
  const records: PacketRecord[] = [], sizes: number[] = [], seen = new Set<string>();
  let last: PacketRecord | undefined;
  for (const { item: [no, kind, id, channel, date, version, file, line, uses, flag], bad } of rows(bytes, "dayanak-indeksi.csv", m.counts.all)) {
    const size = int(uses, 1, m.counts.files, bad);
    if (no !== String(records.length + 1) || !identifierPattern.test(id) || !isLedgerDate(date) || !/^[^/\\]{1,480}\.csv$/iu.test(file) || /^[\s]*[=+\-@]/.test(file) || (flag !== "0" && flag !== "1") || (flag === "1" && size < 2)) return bad();
    const r: PacketRecord = { number: records.length + 1, kind: oneOf<LedgerKind>(kind, ledgerKinds, bad), id, channel: oneOf<Channel>(channel, channels, bad), date,
      version: int(version, 1, m.cut.version, bad), origin: { file, row: int(line, 2, maxLedgerEvents + 1, bad) }, uses: [], mixed: flag === "1" };
    const key = archivedKey(r);
    if (seen.has(key) || (last && (Number(size > 1) > Number(sizes.at(-1)! > 1) || (Boolean(size > 1) === Boolean(sizes.at(-1)! > 1) && archivedRecordOrder(last, r) >= 0)))) return bad();
    seen.add(key); records.push(r); sizes.push(size); last = r;
  }
  if (records.length !== m.counts.all) graph("Dayanak kaydı sayısı manifest ile eşleşmiyor.");
  return { records, sizes };
}
function readRelations(bytes: Uint8Array, m: PacketManifest, files: ArchivedFile[], records: PacketRecord[], sizes: number[]) {
  let edges = 0, last = 0;
  for (const { item: [rno, fno, change, reason, page], bad } of rows(bytes, "iliskiler.csv", m.counts.links)) {
    const r = records[int(rno, 1, records.length, bad) - 1], file = int(fno, 1, files.length, bad), f = files[file - 1];
    if (r.number < last || (r.uses.at(-1)?.file ?? 0) >= file || r.uses.length >= sizes[r.number - 1] || change !== (r.version > f.baseVersion ? "imported" : "context") ||
      r.date > f.period.to || (f.period.channel !== "all" && f.period.channel !== r.channel)) graph("Dayanak ile dosya bağı tutarsız ya da tekrarlı.");
    const role = oneOf<EvidenceRole>(reason, roles, bad);
    if (role === "period" && r.date < f.period.from) graph("Dönem içi dayanak dosyanın döneminin dışında.");
    r.uses.push({ file, reason: role, change, page: int(page, 1, Math.ceil(maxLedgerEvents / differencePageSize), bad) });
    edges++; last = r.number;
  }
  const perFile = files.map(() => ({ imported: 0, context: 0, shared: 0 }));
  let shared = 0, mixed = 0;
  for (const r of [...records].sort(archivedRecordOrder)) {
    const common = r.uses.length > 1, multiple = r.uses.some((u) => u.change !== r.uses[0].change);
    if (r.uses.length !== sizes[r.number - 1] || r.mixed !== multiple) graph("Dayanak bağı sayısı veya karma rol bilgisi uyuşmuyor.");
    if (common) shared++;
    if (multiple) mixed++;
    for (const u of r.uses) {
      const stat = perFile[u.file - 1];
      if (Math.ceil(++stat[u.change] / differencePageSize) !== u.page) graph("Dayanak bağının sabit fark sayfası uyuşmuyor.");
      if (common) stat.shared++;
    }
  }
  if (edges !== m.counts.links || shared !== m.counts.shared || mixed !== m.counts.mixed || files.some((f, i) => {
    const a = perFile[i]; return f.imported !== a.imported || f.context !== a.context || f.shared !== a.shared;
  })) graph("Paket ile dosya sayaçları dayanak ilişkilerine uymuyor.");
}

/** Checks internal consistency, not issuer identity. A source match is a separate, explicit operation. */
export async function verifyPacketZip(zip: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<VerifiedPacket> {
  const archive = openPacketArchive(zip, signal), m = manifest(await archive.read("manifest.json"), archive);
  async function checked(name: PacketMember) {
    const expected = m.members.find((f) => f.name === name)!, bytes = await archive.read(name);
    if (await archiveSha(bytes) !== expected.sha256) throw new PacketArchiveError("checksum", `${name}: SHA-256 manifest ile eşleşmedi.`);
    signal?.throwIfAborted();
    return bytes;
  }
  await checked("OKU.md"); // Never interpret Markdown or HTML from the archive.
  const files = readFiles(await checked("dosyalar.csv"), m);
  readChecks(await checked("yedi-kontrol.csv"), files);
  const { records, sizes } = readRecords(await checked("dayanak-indeksi.csv"), m);
  readRelations(await checked("iliskiler.csv"), m, files, records, sizes);
  return { manifest: m, zipSha: await archiveSha(zip), bytes: zip.byteLength, files, records };
}

export type SourceMatch = "exact" | "content" | "different";
export async function matchSourcePacket(local: VerifiedPacket, canonical: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<SourceMatch> {
  signal?.throwIfAborted();
  if (canonical.length === local.bytes && await archiveSha(canonical) === local.zipSha) return "exact";
  const source = await verifyPacketZip(canonical, signal), a = local.manifest, b = source.manifest;
  return a.path === b.path && a.seal === b.seal && a.members.every((f, i) => f.name === b.members[i].name && f.bytes === b.members[i].bytes && f.sha256 === b.members[i].sha256) ? "content" : "different";
}
