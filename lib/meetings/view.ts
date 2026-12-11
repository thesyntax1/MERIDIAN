import { addDays } from "../commerce";
import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { meetingLimits, meetingRules, type ItemOutcome, type MeetingState } from "./model";
import type { MeetingAttention, MeetingFilters } from "./location";

export type ItemTiming = Exclude<MeetingAttention, "all"> | "later" | "settled";
export function itemTiming(due: string | null, today: string): ItemTiming {
  if (!due) return "settled";
  if (due < today) return "overdue";
  if (due === today) return "today";
  return due <= addDays(today, 7) ? "soon" : "later";
}
export const timingLabel = { overdue: "Gecikmiş", today: "Bugün", soon: "7 gün içinde", later: "İleri tarih", settled: "Takip yok" } as const;
export type MeetingSummaryInput = { id: string; title: string; version: number; revision: number; state: MeetingState; at: string; items: ItemOutcome[] };
export type MeetingSummary = Omit<MeetingSummaryInput, "items"> & { total: number; resolved: number; waiting: number; next: string | null; overdue: number; today: number; soon: number };
export function meetingList(rows: MeetingSummaryInput[], today: string, filters: MeetingFilters) {
  const entries = rows.map(({ items, ...base }): MeetingSummary => {
    let resolved = 0, waiting = 0, next: string | null = null;
    const by = { overdue: 0, today: 0, soon: 0, later: 0, settled: 0 };
    for (const item of items) {
      if (item.state === "resolved") resolved++;
      if (item.state === "waiting") waiting++;
      if (item.due && (next === null || item.due < next)) next = item.due;
      by[itemTiming(item.due, today)]++;
    }
    return { ...base, total: items.length, resolved, waiting, next, overdue: by.overdue, today: by.today, soon: by.soon };
  });
  const counts = entries.reduce((n, e) => { n[e.state]++; n.openItems += e.total - e.resolved; n.overdue += e.overdue; n.today += e.today; n.soon += e.soon; return n; },
    { active: 0, archived: 0, openItems: 0, overdue: 0, today: 0, soon: 0 });
  const q = searchKey(filters.q);
  const filtered = entries.filter((r) => (filters.state === "all" || r.state === filters.state) && (filters.attention === "all" || r[filters.attention] > 0) && (!q || searchKey(r.title).includes(q)));
  filtered.sort((a, b) => compareText(a.next ?? "~", b.next ?? "~") || Number(a.state === "archived") - Number(b.state === "archived") || compareText(b.at, a.at) || compareText(a.id, b.id));
  return { kind: "meetings" as const, rules: meetingRules, today, filters, counts, items: paginate(filtered, filters.page, meetingLimits.page) };
}
export type MeetingList = ReturnType<typeof meetingList>;
