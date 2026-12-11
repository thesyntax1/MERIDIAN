import type { Channel } from "../commerce";
import { channels } from "../commerce";
import { eventKey, compareText, identifierPattern, isLedgerDate, ledgerKinds, maxLedgerEvents, type LedgerKind, type Origin } from "../ledger/model";
import { badReview, reviewId, ReviewError, validateReviewDue, type ReviewPeriod } from "../reviews/model";
import { packetLimits, packetOptions, type PacketCut, type PacketPin } from "../reviews/packet-location";
import type { ReviewPacket } from "../reviews/packet";
import type { EvidenceRole } from "../reviews/basis";

export const meetingRules = "INCELEME-OTURUMU-TRY-1";
export const meetingLimits = { meetings: 80, items: 12, revisions: 120, page: 10, title: 72, note: 500 } as const;
export const itemStates = ["open", "waiting", "resolved"] as const;
export type ItemState = typeof itemStates[number];
export type MeetingState = "active" | "archived";
export const itemActions = ["note", "reschedule", "wait", "resume", "resolve", "reopen"] as const;
export type ItemAction = typeof itemActions[number];
export type MeetingAction = "create" | "archive" | ItemAction;
export const itemLabels: Record<ItemState, string> = { open: "Açık", waiting: "Kaynak bekliyor", resolved: "Karar kaydedildi" };
export const meetingLabels: Record<MeetingState, string> = { active: "Takipte", archived: "Arşivde" };
export const actionLabels: Record<MeetingAction, string> = { create: "Gündem oluşturuldu", note: "Not ekle", reschedule: "Tarihi değiştir", wait: "Kaynak bekle", resume: "Takibe dön", resolve: "Kararı kaydet", reopen: "Yeniden aç", archive: "Oturumu arşivle" };
export const allowedActions: Record<ItemState, readonly ItemAction[]> = {
  open: ["note", "wait", "reschedule", "resolve"], waiting: ["note", "resume", "reschedule", "resolve"], resolved: ["note", "reopen"],
};
export const actionHasDue = (action: MeetingAction) => action === "reschedule" || action === "wait" || action === "resume" || action === "reopen";
export type EventRef = { kind: LedgerKind; channel: Channel; id: string };
export type AgendaRef = { file: string; event?: EventRef };
export type AgendaProof = EventRef & { on: string; version: number; origin: Origin; reason: EvidenceRole; change: "imported" | "context"; page: number };
export type AgendaBase = { no: number; pin: PacketPin; title: string; period: ReviewPeriod; initialDue: string; proof: AgendaProof | null };
export type ItemOutcome = { state: ItemState; due: string | null };
export type AgendaItem = AgendaBase & ItemOutcome;
export type MeetingSource = { cut: PacketCut; seal: string };
export type MeetingBase = MeetingSource & { id: string; title: string; createdAt: string };
export type MeetingEvent = { revision: number; action: MeetingAction; item: number | null; note: string; at: string; outcome: ItemOutcome | null };
export type MeetingDetail = MeetingBase & { kind: "meeting"; rules: typeof meetingRules; state: MeetingState; revision: number; at: string; items: AgendaItem[]; events: MeetingEvent[]; pinned: boolean; today: string | null };
const conflict = (message: string): never => { throw new ReviewError(409, message); };

export function meetingFields(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some((k) => !Object.hasOwn(value, k)))
    return badReview("Oturum alanları eksik veya fazladan.");
  return value as Record<string, unknown>;
}
export function meetingInt(raw: unknown, max: number, caption: string) {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 1 || raw > max) return badReview(`${caption} geçersiz.`);
  return raw;
}
function meetingText(raw: unknown, max: number, min: number, caption: string, multiline = false) {
  const value = typeof raw === "string" ? raw.trim().replaceAll("\r\n", "\n").normalize("NFC") : "";
  const len = [...value].length;
  if (len < min || len > max || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(multiline ? value.replaceAll("\n", "") : value)) return badReview(`${caption} ${min}–${max} geçerli karakter olmalı.`);
  return value;
}
function dueValue(raw: unknown) {
  if (typeof raw !== "string" || !isLedgerDate(raw)) return badReview("Geçerli bir takip günü seçin.");
  return raw;
}
function readPacketSource(raw: unknown) {
  const { version, pins, seal } = meetingFields(raw, ["version", "pins", "seal"]);
  if (!Array.isArray(pins) || pins.length < 1 || pins.length > packetLimits.files || typeof seal !== "string" || !/^[a-f0-9]{64}$/.test(seal))
    return badReview("Sabit paket seçimi veya paket kimliği eksik.");
  const q = new URLSearchParams({ version: String(meetingInt(version, maxLedgerEvents, "Defter sürümü")) });
  for (const pin of pins) {
    const { id, revision } = meetingFields(pin, ["id", "revision"]);
    if (typeof revision !== "number" || !Number.isSafeInteger(revision)) return badReview("Geçerli bir dosya revizyonu seçin.");
    q.append("pin", `${reviewId(id)}:${revision}`);
  }
  return { cut: packetOptions(q).cut, seal };
}
function readAgendaRef(raw: unknown): AgendaRef {
  const hasEvent = !!raw && typeof raw === "object" && Object.hasOwn(raw, "event");
  const { file, event } = meetingFields(raw, hasEvent ? ["file", "event"] : ["file"]);
  if (!hasEvent) return { file: reviewId(file) };
  const e = meetingFields(event, ["kind", "channel", "id"]), { kind, channel, id } = e;
  if (!ledgerKinds.includes(kind as LedgerKind) || !channels.includes(channel as Channel) || typeof id !== "string" || !identifierPattern.test(id))
    return badReview("Geçerli bir dayanak kaydı seçin.");
  return { file: reviewId(file), event: { kind: kind as LedgerKind, channel: channel as Channel, id } };
}
export const agendaKey = (ref: AgendaRef) => `${ref.file}/${ref.event ? eventKey(ref.event.kind, ref.event.channel, ref.event.id) : ""}`;
export function readMeetingCommand(raw: Record<string, unknown>) {
  const note = () => meetingText(raw.note, meetingLimits.note, 8, "Hareket notu", true);
  if (raw.action === "create") {
    const r = meetingFields(raw, ["action", "requestId", "source", "refs", "title", "note", "due", "confirm"]);
    if (r.confirm !== true) return badReview("Sabit paketi ve oturum sınırını onaylayın.");
    if (!Array.isArray(r.refs) || r.refs.length < 1 || r.refs.length > meetingLimits.items) return badReview(`Gündeme 1–${meetingLimits.items} madde seçin.`);
    const refs = r.refs.map(readAgendaRef).sort((a, b) => compareText(agendaKey(a), agendaKey(b)));
    if (new Set(refs.map(agendaKey)).size !== refs.length) return badReview("Aynı gündem maddesi iki kez seçilemez.");
    return { action: "create" as const, requestId: reviewId(r.requestId), source: readPacketSource(r.source), refs,
      title: meetingText(r.title, meetingLimits.title, 4, "Oturum adı"), note: note(), due: dueValue(r.due) };
  }
  if (raw.action === "archive") {
    const r = meetingFields(raw, ["action", "requestId", "id", "revision", "note", "confirm"]);
    if (r.confirm !== true) return badReview("Oturumu arşivlemeyi açıkça onaylayın.");
    return { action: "archive" as const, id: reviewId(r.id), revision: meetingInt(r.revision, meetingLimits.revisions, "Oturum revizyonu"), requestId: reviewId(r.requestId), note: note(), due: null };
  }
  const action = raw.action as ItemAction;
  if (!itemActions.includes(action)) return badReview("Geçerli bir oturum hareketi seçin.");
  const dated = actionHasDue(action), r = meetingFields(raw, ["action", "requestId", "id", "revision", "item", "note", ...(dated ? ["due"] : [])]);
  return { action, id: reviewId(r.id), requestId: reviewId(r.requestId), revision: meetingInt(r.revision, meetingLimits.revisions, "Oturum revizyonu"),
    item: meetingInt(r.item, meetingLimits.items, "Gündem numarası"), note: note(), due: dated ? dueValue(r.due) : null };
}
export type MeetingCommand = ReturnType<typeof readMeetingCommand>;
export type MeetingSeed = Extract<MeetingCommand, { action: "create" }>;
export type MeetingUpdate = Exclude<MeetingCommand, MeetingSeed>;

/** A submitted reference never supplies title, source row, role or page. Resolve each against the server's verified packet. */
export function resolveAgenda(packet: ReviewPacket, refs: AgendaRef[], due: string): AgendaBase[] {
  const wanted = new Set(refs.flatMap((r) => r.event ? [eventKey(r.event.kind, r.event.channel, r.event.id)] : []));
  const records = new Map(packet.records.flatMap((r) => {
    const key = eventKey(r.kind, r.channel, r.id);
    return wanted.has(key) ? [[key, r] as const] : [];
  }));
  return refs.map((ref, i) => {
    const f = packet.files.find((x) => x.entry.id === ref.file);
    if (!f) throw new ReviewError(404, "Gündem dosyası sabit paketin parçası değil.");
    const { entry: { id, revision, title, period }, number } = f;
    let proof: AgendaProof | null = null;
    if (ref.event) {
      const r = records.get(eventKey(ref.event.kind, ref.event.channel, ref.event.id)), u = r?.uses.find((x) => x.file === number);
      if (!r || !u) throw new ReviewError(404, "Dayanak bu dosyanın sabit paket farkında yok. Gündemi yeniden seçin.");
      proof = { id: r.id, kind: r.kind, channel: r.channel, on: r.date, version: r.version, origin: r.origin, reason: u.reason, change: u.change, page: u.page };
    }
    return { no: i + 1, pin: { id, revision }, title, period, initialDue: due, proof };
  });
}
export function assembleMeeting(base: MeetingBase, agenda: AgendaBase[], events: MeetingEvent[], today: string | null): MeetingDetail {
  const first = events[0], head = events.at(-1);
  if (!agenda.length || !head || first.action !== "create" || head.revision !== events.length || events.some((e, i) => e.revision !== i + 1)) throw new Error("Incomplete meeting history");
  const items: AgendaItem[] = agenda.map((a) => ({ ...a, state: "open", due: a.initialDue }));
  for (const e of events) {
    if (e.item === null) continue;
    const item = items[e.item - 1];
    if (!item || !e.outcome) throw new Error("Incomplete meeting agenda outcome");
    Object.assign(item, e.outcome);
  }
  return { ...base, kind: "meeting", rules: meetingRules, state: head.action === "archive" ? "archived" : "active", revision: head.revision, at: head.at,
    pinned: today === null, today, items, events: [...events].reverse() };
}
export function nextMeetingEvent(current: MeetingDetail, input: MeetingUpdate, today: string): Omit<MeetingEvent, "at"> {
  if (current.revision !== input.revision) return conflict("Oturum revizyonu değişti. Güncel oturumu okuyup hareketi yeniden onaylayın.");
  if (current.state !== "active") return conflict("Arşivlenen oturuma hareket eklenemez.");
  const revision = current.revision + 1, outstanding = current.items.filter((r) => r.state !== "resolved").length;
  const base = { revision, action: input.action, note: input.note };
  if (input.action === "archive") {
    if (outstanding) return conflict("Oturumu arşivlemeden önce açık gündem maddelerine karar kaydedin.");
    if (revision > meetingLimits.revisions) return conflict("Oturum revizyon sınırına ulaşıldı.");
    return { ...base, item: null, outcome: null };
  }
  const item = current.items[input.item - 1], a = input.action;
  if (!item) throw new ReviewError(404, "Gündem maddesi bulunamadı.");
  if (!allowedActions[item.state].includes(a)) return conflict("Bu gündem durumunda seçilen hareket uygulanamaz.");
  if (input.due) validateReviewDue(input.due, today);
  const state = a === "resolve" ? "resolved" : a === "wait" ? "waiting" : a === "resume" || a === "reopen" ? "open" : item.state;
  const due = state === "resolved" ? null : input.due ?? item.due;
  // Always leave one revision for each remaining decision and one to archive, even at the pilot cap.
  const remaining = outstanding + (a === "reopen" ? 1 : a === "resolve" ? -1 : 0);
  if (revision + remaining + 1 > meetingLimits.revisions) return conflict("Revizyon sınırında kalan yer açık kararlar ve arşivleme için ayrıldı.");
  return { ...base, item: input.item, outcome: { state, due } };
}
