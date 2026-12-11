import { addDays } from "../commerce";
import { controlRules } from "../control/query";
import { compareText, ledgerRules } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { reviewLimits, reviewRules, type ReviewBasis, type ReviewEntry, type ReviewPeriod } from "./model";
import type { RadarFilter, RadarSelection } from "./radar-location";

export const radarRules = "TAKIP-RADARI-TRY-1";
export type RadarEvidence = "same" | "unrelated" | "changed" | "unverified";
export type RadarTiming = "overdue" | "today" | "soon" | "later" | "none";
type StoredBasis = Pick<ReviewBasis, "rules" | "control" | "ledger" | "scope" | "digest">;
export type RadarInput = { entry: ReviewEntry; basis: StoredBasis | null };
export type RadarRow = ReviewEntry & { evidence: RadarEvidence; timing: RadarTiming };
type Probe = (scope: ReviewPeriod, version: number) => boolean;
export type RadarView = ReturnType<typeof makeRadar>["view"] & { stamp: string };

function comparable({ entry, basis }: RadarInput, head: number) {
  if (!basis || basis.rules !== reviewRules || basis.control !== controlRules || basis.ledger !== ledgerRules || typeof basis.digest !== "string" || !/^[a-f0-9]{64}$/.test(basis.digest)) return false;
  const s = basis.scope;
  return s?.version === entry.version && entry.version > 0 && entry.version <= head && s.from === entry.period.from && s.to === entry.period.to && s.channel === entry.period.channel;
}
export const needsRadarBook = (files: RadarInput[], head: number) => files.some((f) => comparable(f, head) && f.entry.version < head);
function evidenceOf(f: RadarInput, head: number, probe: Probe | null): RadarEvidence {
  if (!comparable(f, head)) return "unverified";
  if (f.entry.version === head) return "same";
  if (!probe) return "unverified";
  // Under the same rules and fixed period/channel, an append-only evidence set changes iff some newly imported row joins it.
  return probe(f.entry.period, f.entry.version) ? "changed" : "unrelated";
}
function timingOf({ due, state }: ReviewEntry, today: string, limit: string): RadarTiming {
  if (!due || state === "reviewed") return "none";
  return due < today ? "overdue" : due === today ? "today" : due <= limit ? "soon" : "later";
}
const quiet = (r: RadarRow) => r.evidence !== "changed" && r.evidence !== "unverified" && (r.timing === "later" || r.timing === "none");
const priority = (r: RadarRow) => r.evidence === "changed" ? 0 : r.evidence === "unverified" ? 1 : r.timing === "overdue" ? 2 : r.timing === "today" ? 3 : r.timing === "soon" ? 4 : 5;
export const radarHasDay = (r: RadarRow): r is RadarRow & { due: string } => r.timing !== "none" && r.due !== null;
function attentionMatches(r: RadarRow, filter: RadarFilter) {
  return filter === "all" || r.evidence === filter || r.timing === filter || (filter === "quiet" && quiet(r));
}

export function makeRadar(files: RadarInput[], head: number, today: string, selection: RadarSelection, probe: Probe | null) {
  const nextWeek = addDays(today, 7), q = searchKey(selection.q);
  const rows: RadarRow[] = files.map((f) => ({ ...f.entry, due: f.entry.state === "reviewed" ? null : f.entry.due,
    evidence: evidenceOf(f, head, probe), timing: timingOf(f.entry, today, nextWeek) }));
  const counts: Record<RadarFilter, number> = { all: rows.length, changed: 0, overdue: 0, today: 0, soon: 0, unverified: 0, unrelated: 0, quiet: 0 };
  for (const r of rows) {
    if (r.evidence !== "same") counts[r.evidence]++;
    if (r.timing === "overdue" || r.timing === "today" || r.timing === "soon") counts[r.timing]++;
    if (quiet(r)) counts.quiet++;
  }
  rows.sort((a, b) => priority(a) - priority(b) || compareText(a.due ?? "9999", b.due ?? "9999") || compareText(b.at, a.at) || compareText(a.id, b.id));
  const filtered = rows.filter((r) => attentionMatches(r, selection.attention) && (selection.state === "all" || r.state === selection.state) &&
    (selection.channel === "any" || selection.channel === r.period.channel) && (!q || searchKey(`${r.title} ${r.period.channel === "all" ? "Tüm kanallar" : r.period.channel} ${r.period.from} ${r.period.to}`).includes(q)));
  const { page, ...filters } = selection;
  const view = { kind: "radar" as const, rules: radarRules, head, today, counts, filters, calendarCount: filtered.filter(radarHasDay).length, items: paginate(filtered, page, reviewLimits.page) };
  const material = JSON.stringify([radarRules, head, today, filters, rows.map((r) => [r.id, r.title, r.period.from, r.period.to, r.period.channel, r.state, r.version, r.revision, r.due, r.at, r.evidence, r.timing])]);
  return { view, material, filtered };
}
