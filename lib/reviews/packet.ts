import { eventName } from "../analysis/source";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { compareText, keyOf, type LedgerEvent, type Origin, type StoredRow } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { EvidenceRole } from "./basis";
import { differencePageSize } from "./location";
import { compareReviewCuts, differenceRules, type CheckDifference, type EvidenceChange, type ReviewDifference } from "./difference";
import { ReviewError, reviewRules, type ReviewBasis, type ReviewEntry } from "./model";
import { packetLimits, type PacketCut, type PacketOptions } from "./packet-location";

import { packetRules } from "./packet-contract";
export { packetRules } from "./packet-contract";
export type PacketDigest = (text: string) => string | Promise<string>;
export type PacketInput = { entry: ReviewEntry; basis: ReviewBasis | null };
type Side = Pick<ReviewBasis, "digest" | "evidenceCount" | "result" | "bank" | "costsMissing"> & { version: number };
export type PacketFile = { number: number; entry: ReviewEntry; base: Side; compared: Side; state: ReviewDifference["state"];
  imported: number; context: number; shared: number; controls: CheckDifference[] };
export type PacketMembership = { file: number; change: EvidenceChange; reason: EvidenceRole; page: number };
type EventIndex = Pick<LedgerEvent, "id" | "date" | "kind" | "channel">;
export type PacketRecord = EventIndex & { number: number; origin: Origin; version: number; uses: PacketMembership[]; mixed: boolean };
export type ReviewPacket = Awaited<ReturnType<typeof buildReviewPacket>>;
export type PacketView = ReturnType<typeof viewReviewPacket>;
const side = ({ scope, digest, evidenceCount, result, bank, costsMissing }: ReviewBasis): Side => ({ version: scope.version, digest, evidenceCount, result, bank, costsMissing });
const noPin = () => new ReviewError(404, "Paketin bir dosyası veya revizyonu bulunamadı. Kısmi paket açılmadı.");

/** Build the graph from the same verified differences, not from list-page badges or ledger-wide additions. */
export async function buildReviewPacket(book: LedgerBook<StoredRow>, cut: PacketCut, input: PacketInput[], boundary: DecisionBoundary, digest: PacketDigest) {
  const byId = new Map(input.map((i) => [i.entry.id, i]));
  if (byId.size !== cut.pins.length || input.length !== byId.size) throw noPin();
  const pins = [...cut.pins].sort((a, b) => compareText(a.id, b.id));
  const files: PacketFile[] = [], index = new Map<string, Omit<PacketRecord, "number" | "mixed">>();
  for (const pin of pins) {
    const item = byId.get(pin.id);
    if (!item || item.entry.revision !== pin.revision) throw noPin();
    const { entry, basis } = item, scope = basis?.scope;
    if (!basis || !scope || scope.version !== entry.version || scope.from !== entry.period.from || scope.to !== entry.period.to || scope.channel !== entry.period.channel) {
      throw new ReviewError(409, "Paketin bir sabit dayanağı doğrulanamadı. Kısmi paket açılmadı.");
    }
    const { compared, state, controls, additions } = await compareReviewCuts(book, basis, cut.version, digest);
    const file: PacketFile = { number: files.length + 1, entry, base: side(basis), compared: side(compared), state, imported: 0, context: 0, shared: 0, controls };
    files.push(file);
    for (const { row, role, change } of additions) {
      file[change]++;
      const key = keyOf(row.event);
      let record = index.get(key);
      if (!record) {
        const { id, date, kind, channel } = row.event;
        record = { id, date, kind, channel, origin: row.origin, version: row.version, uses: [] };
        index.set(key, record);
      }
      // The difference uses this same sort before the change filter. Pin that page and the exact event anchor, not a fuzzy ID search.
      record.uses.push({ file: file.number, change, reason: role, page: Math.ceil(file[change] / differencePageSize) });
    }
  }
  const records = [...index.entries()].sort(([ak, a], [bk, b]) => Number(b.uses.length > 1) - Number(a.uses.length > 1)
    || compareText(b.date, a.date) || compareText(ak, bk)).map(([, row], index): PacketRecord => ({ ...row, number: index + 1, mixed: row.uses.some((u) => u.change !== row.uses[0].change) }));
  const counts = { files: files.length, changed: files.filter((f) => f.state === "changed").length, all: records.length, shared: 0, mixed: 0, links: 0 };
  for (const record of records) {
    counts.links += record.uses.length;
    if (record.mixed) counts.mixed++;
    if (record.uses.length <= 1) continue;
    counts.shared++;
    for (const use of record.uses) files[use.file - 1].shared++;
  }
  // Basis digests cover full ledger evidence. Journal metadata and graph roles are deliberately part of the packet seal, but notes and actors are not read.
  const material = JSON.stringify([packetRules, reviewRules, differenceRules, boundary.workspace ?? "synthetic", cut.version,
    files.map(({ entry: e, base, compared, controls, state }) => [e.id, e.revision, e.title, e.period.from, e.period.to, e.period.channel, e.state, e.due, e.createdAt, e.at, base, compared, state,
      controls.map(({ before, after }) => [before.key, before.state, before.count, before.amount, after.state, after.count, after.amount])]),
    records.map((r) => [r.kind, r.channel, r.id, r.date, r.version, r.origin.file, r.origin.row, r.uses.map((u) => [u.file, u.change, u.reason, u.page])])]);
  return { rules: packetRules, cut: { version: cut.version, pins }, seal: await digest(material), files, counts, records };
}

export function viewReviewPacket(packet: ReviewPacket, options: PacketOptions) {
  const { records, ...summary } = packet, { q, index, page } = options, query = searchKey(q);
  const found = records.filter((r) => (index === "all" || (index === "shared" ? r.uses.length > 1 : r.mixed)) &&
    (!query || searchKey(`${r.id} ${r.date} ${r.channel} ${r.origin.file} ${r.kind} ${eventName[r.kind]}`).includes(query)));
  return { kind: "packet" as const, ...summary, q, index, items: paginate(found, page, packetLimits.page) };
}
