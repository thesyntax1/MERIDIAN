import { addDays } from "../commerce";
import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import { trialFilters, trialInputError, trialLimits, type TrialEntry, type TrialFilter } from "./model";

export function trialListOptions(search: URLSearchParams) {
  for (const key of search.keys()) if ((key !== "filter" && key !== "page") || search.getAll(key).length !== 1) trialInputError("Geçersiz veya tekrarlı karar filtresi.");
  const filter = (search.get("filter") ?? "all") as TrialFilter, page = search.get("page") ?? "1";
  if (!trialFilters.includes(filter) || !/^[1-9]\d{0,3}$/.test(page)) trialInputError("Geçerli bir karar filtresi ve sayfa gerekli.");
  return { filter, page: Number(page) };
}
export function trialList(entries: TrialEntry[], asOf: string, { filter, page }: ReturnType<typeof trialListOptions>) {
  const next = addDays(asOf, 7);
  const tracked = entries.filter((e) => e.status === "tracking").sort((a, b) => compareText(a.window.review, b.window.review) || compareText(a.id, b.id));
  const due = (e: TrialEntry) => e.status === "tracking" && e.window.review <= asOf;
  const soon = (e: TrialEntry) => e.status === "tracking" && e.window.review > asOf && e.window.review <= next;
  const counts = { all: entries.length, due: entries.filter(due).length, soon: entries.filter(soon).length,
    tracking: tracked.length, draft: entries.filter((e) => e.status === "draft").length, measured: entries.filter((e) => e.status === "measured").length, cancelled: entries.filter((e) => e.status === "cancelled").length };
  const rest = entries.filter((e) => e.status !== "tracking").sort((a, b) => compareText(b.createdAt, a.createdAt) || compareText(a.id, b.id));
  const visible = [...tracked, ...rest].filter(filter === "all" ? () => true : filter === "due" ? due : filter === "soon" ? soon : (e) => e.status === filter);
  return { asOf, filter, counts, entries: paginate(visible, page, trialLimits.page), calendar: tracked.slice(0, 8) };
}
export type TrialBoard = ReturnType<typeof trialList>;
