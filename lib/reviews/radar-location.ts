import { channels, type ChannelFilter } from "../commerce";
import type { DecisionBoundary } from "../decision/location";
import { reviewHref, reviewPath } from "./location";
import { badReview, reviewLimits, reviewStates, type ReviewState } from "./model";
import type { RadarRow } from "./radar";

export const radarApi = "close-review-radar";
export const radarResultsAnchor = "takip-radari-listesi";
export const radarFilters = ["all", "changed", "overdue", "today", "soon", "unverified", "unrelated", "quiet"] as const;
export type RadarFilter = typeof radarFilters[number];
export type RadarState = "all" | ReviewState;
export type RadarChannel = "any" | ChannelFilter;
export type RadarFormat = "csv" | "ics";
export type RadarLocation = { attention?: RadarFilter; state?: RadarState; channel?: RadarChannel; q?: string; page?: number };
export type RadarSelection = Required<RadarLocation>;
export const radarStates = ["all", ...reviewStates] as const;
export const radarChannels = ["any", "all", ...channels] as const;
export function radarParams(p: RadarLocation = {}) {
  return new URLSearchParams({ radar: "1", ...(p.attention && p.attention !== "all" ? { attention: p.attention } : {}),
    ...(p.state && p.state !== "all" ? { state: p.state } : {}), ...(p.channel && p.channel !== "any" ? { channel: p.channel } : {}),
    ...(p.q ? { q: p.q } : {}), ...((p.page ?? 1) > 1 ? { page: String(p.page) } : {}) });
}
export function radarHref(boundary: DecisionBoundary, p?: RadarLocation) {
  const q = radarParams(p);
  if (boundary.workspace) q.set("workspace", boundary.workspace);
  else if (boundary.demo) q.set("demo", "1");
  return `${reviewPath}?${q}`;
}
export function radarPaths(boundary: DecisionBoundary, row: RadarRow, head: number) {
  const saved = { id: row.id, revision: row.revision };
  return { detail: reviewHref(boundary, { id: row.id }), pinned: reviewHref(boundary, saved),
    proof: row.evidence === "changed" ? reviewHref(boundary, { ...saved, target: { version: head } }) : null };
}
export function radarOptions(params: URLSearchParams) {
  for (const k of params.keys()) if (!["radar", "attention", "state", "channel", "q", "page", "format", "stamp"].includes(k) || params.getAll(k).length !== 1) badReview("Geçersiz veya tekrarlı radar filtresi.");
  if (params.has("radar") && params.get("radar") !== "1") badReview("Geçerli bir radar bağlantısı seçin.");
  const attention = (params.get("attention") ?? "all") as RadarFilter, state = (params.get("state") ?? "all") as RadarState;
  const channel = (params.get("channel") ?? "any") as RadarChannel, text = (params.get("q") ?? "").trim().normalize("NFC"), rawPage = params.get("page") ?? "1";
  if (!radarFilters.includes(attention) || !radarStates.includes(state) || !radarChannels.includes(channel)) badReview("Geçerli bir radar türü, dosya durumu ve kanal seçin.");
  if ([...text].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) badReview("Arama en çok 80 karakter olmalı.");
  if (!/^[1-9]\d{0,2}$/.test(rawPage) || Number(rawPage) > reviewLimits.records) badReview("Geçerli bir radar sayfası seçin.");
  const format = params.get("format") ?? "json", stamp = params.get("stamp");
  if (format !== "json" && format !== "csv" && format !== "ics") return badReview("CSV veya takvim biçimi seçin.");
  if (format === "json" ? stamp !== null : stamp === null || !/^[a-f0-9]{64}$/.test(stamp)) badReview("Önce güncel radarı açın; dışa aktarım için görünüm kimliği gerekir.");
  return { selection: { attention, state, channel, q: text, page: Number(rawPage) } satisfies RadarSelection, format, stamp } as const;
}
export type RadarOptions = ReturnType<typeof radarOptions>;
export function radarFilename(today: string, head: number, format: RadarFormat, boundary: DecisionBoundary) {
  return `meridian-takip-radari-${boundary.demo ? "ornek-" : ""}${today}-v${head}.${format}`;
}
