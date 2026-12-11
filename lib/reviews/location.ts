import { addDays, channels } from "../commerce";
import { controlHref, type BatchAnchor } from "../control/query";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerScope } from "../ledger/contracts";
import { maxLedgerEvents, type LedgerEvent } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { badReview, reviewFilters, reviewId, reviewLimits, reviewScope, type ReviewEntry, type ReviewFilter } from "./model";

export const exampleReviewId = "fd170001-0000-4000-8000-000000000001";
export const exampleBankReviewId = "fd180004-0000-4000-8000-000000000004";
export const exampleWebReviewId = "fd170002-0000-4000-8000-000000000002";
export const exampleEarlyReviewId = "fd170003-0000-4000-8000-000000000003";
export const exampleLateReviewId = "fd190005-0000-4000-8000-000000000005";
export const reviewPath = "/kontrol-dosyasi";
export const reviewApi = "close-reviews";
export const changeFilters = ["all", "imported", "context"] as const;
export const differencePageSize = 10;
export const differenceSourcePrefix = "dayanak-kaydi-";
export const differenceSourceAnchor = (e: Pick<LedgerEvent, "kind" | "channel" | "id">) =>
  `${differenceSourcePrefix}${e.kind}-${channels.indexOf(e.channel)}-${e.id}`;
export type ChangeFilter = typeof changeFilters[number];
export type ReviewTarget = { version: number } | { revision: number };
export type DifferencePins = { id: string; revision: number; target: ReviewTarget };
export type DifferenceOptions = DifferencePins & { change: ChangeFilter; q: string; page: number };
export type DifferenceLocation = DifferencePins & { change?: ChangeFilter; q?: string; page?: number };
export type ReviewLocation = { scope?: LedgerScope; id?: string; revision?: number; q?: string; state?: ReviewFilter; page?: number } | DifferenceLocation;
export function reviewParams(p: ReviewLocation = {}) {
  if ("target" in p) return new URLSearchParams({ id: p.id, revision: String(p.revision),
    ...("version" in p.target ? { compareVersion: String(p.target.version) } : { compareRevision: String(p.target.revision) }),
    ...(p.change && p.change !== "all" ? { change: p.change } : {}), ...(p.q ? { q: p.q } : {}), ...((p.page ?? 1) > 1 ? { page: String(p.page) } : {}) });
  if (p.scope) return new URLSearchParams({ ...p.scope, version: String(p.scope.version) });
  if (p.id) return new URLSearchParams({ id: p.id, ...(p.revision ? { revision: String(p.revision) } : {}) });
  return new URLSearchParams({ ...(p.state && p.state !== "all" ? { state: p.state } : {}), ...(p.q ? { q: p.q } : {}), ...((p.page ?? 1) > 1 ? { page: String(p.page) } : {}) });
}
export function reviewHref(boundary?: DecisionBoundary, p?: ReviewLocation) {
  const q = reviewParams(p);
  if (boundary?.workspace) q.set("workspace", boundary.workspace);
  else if (boundary?.demo) q.set("demo", "1");
  return `${reviewPath}${q.size ? `?${q}` : ""}`;
}
const pins = ["from", "to", "channel", "version"];
function digits(raw: string | null, max: number) {
  if (!raw || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > max) return badReview("Sürüm, revizyon veya sayfa numarası geçersiz.");
  return Number(raw);
}
function searchTerm(q: URLSearchParams) {
  const term = (q.get("q") ?? "").trim().normalize("NFC");
  if ([...term].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(term)) return badReview("En çok 80 karakterlik geçerli bir arama seçin.");
  return term;
}
export function reviewOptions(q: URLSearchParams, today?: string) {
  const check = (keys: readonly string[]) => { for (const key of q.keys()) if (!keys.includes(key) || q.getAll(key).length !== 1) badReview("Geçersiz veya tekrarlı kontrol dosyası filtresi."); };
  if (q.has("compareVersion") || q.has("compareRevision")) {
    check(["id", "revision", "compareVersion", "compareRevision", "change", "q", "page", "format"]);
    if (q.has("compareVersion") && q.has("compareRevision")) return badReview("Bir defter sürümü veya bir dosya revizyonu seçin, ikisini birden değil.");
    const id = reviewId(q.get("id")), revision = digits(q.get("revision"), reviewLimits.revisions);
    const target: ReviewTarget = q.has("compareVersion") ? { version: digits(q.get("compareVersion"), maxLedgerEvents) } : { revision: digits(q.get("compareRevision"), reviewLimits.revisions) };
    if ("revision" in target && target.revision <= revision) return badReview("Karşılaştırılan revizyon sabit revizyondan sonra gelmeli.");
    const change = (q.get("change") ?? "all") as ChangeFilter, format = q.get("format") ?? "json";
    if (!changeFilters.includes(change) || (format !== "json" && format !== "csv")) return badReview("Geçerli bir fark filtresi ve rapor biçimi seçin.");
    const page = digits(q.get("page") ?? "1", Math.ceil(maxLedgerEvents / differencePageSize));
    return { kind: "difference" as const, id, revision, target, page, change, format, q: searchTerm(q) };
  }
  if (q.has("id")) {
    check(["id", "revision", "format"]);
    const id = reviewId(q.get("id")), revision = q.has("revision") ? digits(q.get("revision"), reviewLimits.revisions) : undefined, format = q.get("format") ?? "json";
    if (format !== "json" && (format !== "csv" || !revision)) return badReview("CSV için dosya revizyonunu sabitleyin.");
    return { kind: "detail" as const, id, revision, format };
  }
  if (pins.some((key) => q.has(key))) {
    check(pins);
    return { kind: "proposal" as const, scope: reviewScope({ version: digits(q.get("version"), maxLedgerEvents), from: q.get("from"), to: q.get("to"), channel: q.get("channel") }, today) };
  }
  check(["q", "state", "page"]);
  const state = (q.get("state") ?? "all") as ReviewFilter, page = digits(q.get("page") ?? "1", reviewLimits.records);
  if (!reviewFilters.includes(state)) return badReview("Geçerli bir dosya durumu seçin.");
  return { kind: "list" as const, state, q: searchTerm(q), page };
}
export function reviewList(entries: ReviewEntry[], today: string, options: Extract<ReturnType<typeof reviewOptions>, { kind: "list" }>) {
  const { state, q, page } = options, soon = addDays(today, 7), needle = searchKey(q);
  const counts = { due: 0, soon: 0, open: 0, waiting: 0, reviewed: 0 };
  function dueFilter(e: ReviewEntry) { return !e.due ? null : e.due <= today ? "due" : e.due <= soon ? "soon" : null; }
  for (const e of entries) { counts[e.state]++; const f = dueFilter(e); if (f) counts[f]++; }
  const all = entries.slice().sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const filtered = all.filter((e) => (state === "all" || state === e.state || state === dueFilter(e)) && (!needle || searchKey(`${e.title} ${e.period.channel} ${e.period.from} ${e.period.to}`).includes(needle)));
  return { kind: "list" as const, today, total: entries.length, counts, state, q, items: paginate(filtered, page, reviewLimits.page) };
}
export type ReviewList = ReturnType<typeof reviewList>;

export function reviewEvidenceHref(boundary: DecisionBoundary, scope: LedgerScope, batch?: BatchAnchor | null) {
  const path = controlHref("close", boundary, { scope, batch });
  return batch ? `${path}#kontrol-dayanak` : path;
}
export function differenceFilename(pins: DifferencePins, boundary: DecisionBoundary) {
  const target = "version" in pins.target ? `v${pins.target.version}` : `r${pins.target.revision}`;
  return `meridian-dayanak-farki-${boundary.demo ? "ornek-" : ""}${pins.id.slice(0, 8)}-r${pins.revision}-${target}.csv`;
}
