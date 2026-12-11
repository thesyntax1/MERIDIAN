import type { DecisionBoundary } from "../decision/location";
import { packetParams, packetProofHref, type PacketCut } from "../reviews/packet-location";
import { reviewHref } from "../reviews/location";
import { badReview, reviewId } from "../reviews/model";
import { readPacketCandidate } from "../reviews/workbench-location";
import { meetingInt, meetingLimits, type AgendaBase, type MeetingBase } from "./model";

export const meetingPath = "/inceleme-oturumu";
export const meetingApi = "review-meetings";
export const meetingExampleId = "fd220001-0000-4000-8000-000000000001";
export const meetingArchiveExampleId = "fd220002-0000-4000-8000-000000000002";
export const meetingStates = ["all", "active", "archived"] as const;
export const meetingAttention = ["all", "overdue", "today", "soon"] as const;
export const meetingFormats = ["json", "csv", "txt", "ics"] as const;
export type MeetingStateFilter = typeof meetingStates[number];
export type MeetingAttention = typeof meetingAttention[number];
export type MeetingFormat = typeof meetingFormats[number];
export type MeetingFilters = { state: MeetingStateFilter; attention: MeetingAttention; q: string; page: number };
export type MeetingLink = Partial<MeetingFilters> | { id: string; revision?: number; format?: MeetingFormat };

function choice<T extends string>(raw: string | null, allowed: readonly T[], fallback: T) {
  if (raw === null) return fallback;
  if (!allowed.includes(raw as T)) return badReview("Geçersiz oturum filtresi veya biçimi.");
  return raw as T;
}
function digits(value: string | null, max: number, label: string) {
  return meetingInt(value && /^[1-9]\d{0,2}$/.test(value) ? Number(value) : 0, max, label);
}
export function meetingOptions(q: URLSearchParams) {
  const detail = q.has("id"), allowed = detail ? ["id", "revision", "format"] : ["state", "attention", "q", "page"];
  for (const key of q.keys()) if (!allowed.includes(key) || q.getAll(key).length !== 1) return badReview("Geçersiz veya tekrarlı oturum alanı.");
  if (detail) {
    const id = reviewId(q.get("id")), revision = q.has("revision") ? digits(q.get("revision"), meetingLimits.revisions, "Oturum revizyonu") : undefined;
    const format = choice(q.get("format"), meetingFormats, "json");
    if (format !== "json" && revision === undefined) return badReview("İndirmek için bir oturum revizyonu sabitleyin.");
    return { kind: "detail" as const, id, revision, format };
  }
  const text = (q.get("q") ?? "").trim().normalize("NFC");
  if ([...text].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) return badReview("Oturum araması en çok 80 geçerli karakter olabilir.");
  const state = choice(q.get("state"), meetingStates, "all"), attention = choice(q.get("attention"), meetingAttention, "all");
  return { kind: "list" as const, filters: { state, attention, q: text, page: digits(q.get("page") ?? "1", Math.ceil(meetingLimits.meetings / meetingLimits.page), "Sayfa") } satisfies MeetingFilters };
}
export function meetingParams(link?: MeetingLink) {
  const q = new URLSearchParams();
  if (link && "id" in link) {
    q.set("id", link.id);
    if (link.revision !== undefined) q.set("revision", String(link.revision));
    if (link.format && link.format !== "json") q.set("format", link.format);
  } else if (link) {
    if (link.state && link.state !== "all") q.set("state", link.state);
    if (link.attention && link.attention !== "all") q.set("attention", link.attention);
    if (link.q) q.set("q", link.q);
    if ((link.page ?? 1) > 1) q.set("page", String(link.page));
  }
  return q;
}
function bounded(q: URLSearchParams, boundary?: DecisionBoundary) {
  if (boundary?.workspace) q.set("workspace", boundary.workspace);
  else if (boundary?.demo) q.set("demo", "1");
  return `${meetingPath}${q.size ? `?${q}` : ""}`;
}
export const meetingHref = (boundary?: DecisionBoundary, link?: MeetingLink) => bounded(meetingParams(link), boundary);
export function meetingDraftHref(boundary: DecisionBoundary, cut: PacketCut) {
  const q = packetParams(cut); q.delete("packet"); q.set("draft", "1");
  return bounded(q, boundary);
}
export function meetingDraft(p: URLSearchParams) {
  if (p.getAll("draft").length !== 1 || p.get("draft") !== "1") return badReview("Gündem için sabit bir inceleme paketi seçin.");
  const q = new URLSearchParams(p); q.delete("draft");
  const candidate = readPacketCandidate(q);
  if (!candidate) return badReview("Gündem için sabit bir inceleme paketi seçin.");
  return candidate;
}
export const agendaAnchor = (no: number) => `oturum-gundem-${no}`;
export const agendaHref = (boundary: DecisionBoundary, base: Pick<MeetingBase, "cut">, a: AgendaBase) => a.proof
  ? packetProofHref(boundary, a.pin, base.cut.version, { record: a.proof, change: a.proof.change, page: a.proof.page })
  : reviewHref(boundary, a.pin);
