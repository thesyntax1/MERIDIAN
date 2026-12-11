import { calendarDate, calendarLine, calendarText, calendarTime } from "../calendar";
import { addDays } from "../commerce";
import { spreadsheetText } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import { ReviewError } from "../reviews/model";
import { packetHref } from "../reviews/packet-location";
import { agendaAnchor, agendaHref, meetingHref, type MeetingFormat } from "./location";
import { actionLabels, itemLabels, meetingLabels, type MeetingDetail } from "./model";

export const exportMime = { csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8", ics: "text/calendar; charset=utf-8" } as const;
export type MeetingExport = { kind: "meeting-export"; format: Exclude<MeetingFormat, "json">; filename: string; text: string };
const cell = (x: string | number | null | undefined) => typeof x === "string" ? spreadsheetText(x) : x ?? "";
function csv(d: MeetingDetail, boundary: DecisionBoundary) {
  const lines = ["rules,source_mode,meeting_id,meeting_revision,meeting_title,meeting_state,target_version,packet_seal,item_no,item_state,followup_on,file_id,file_revision,file_title,from,to,channel,event_kind,event_channel,event_id,event_on,source_version,source_file,source_record,relation,reason,proof_path"];
  for (const a of d.items) {
    const p = a.proof;
    lines.push([d.rules, boundary.demo ? "synthetic" : "private", d.id, d.revision, d.title, d.state, d.cut.version, d.seal, a.no, a.state, a.due,
      a.pin.id, a.pin.revision, a.title, a.period.from, a.period.to, a.period.channel, p?.kind, p?.channel, p?.id, p?.on, p?.version, p?.origin.file, p?.origin.row,
      p?.change, p?.reason, agendaHref(boundary, d, a)].map(cell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
function minutes(d: MeetingDetail, boundary: DecisionBoundary) {
  const lines = ["MERIDIAN · İnceleme tutanağı", `${boundary.demo ? "Sentetik örnek" : "Özel çalışma alanı"} · ${d.rules}`, "", d.title,
    `${meetingLabels[d.state]} · Oturum r${d.revision} · Defter v${d.cut.version}`, `Son hareket (UTC): ${d.at}`, `Paket kimliği: ${d.seal}`,
    `Sabit paket: ${packetHref(boundary, d.cut)}`, `Sabit tutanak: ${meetingHref(boundary, { id: d.id, revision: d.revision })}`, "", "GÜNDEM"];
  for (const a of d.items) {
    lines.push(`${a.no}. ${a.title} · dosya r${a.pin.revision} · ${a.period.from} – ${a.period.to} · ${a.period.channel === "all" ? "Tüm kanallar" : a.period.channel}`,
      `   ${itemLabels[a.state]} · takip ${a.due ?? "—"}`);
    if (a.proof) {
      const p = a.proof;
      lines.push(`   ${p.kind} · ${p.channel} · ${p.id} · ${p.on} · v${p.version} · ${p.origin.file} / kayıt ${p.origin.row}`, `   ${p.change === "imported" ? "Yeni aktarım" : "Eski bağlam"} · ${p.reason}`);
    }
    lines.push(`   ${agendaHref(boundary, d, a)}`);
  }
  lines.push("", "HAREKET GEÇMİŞİ (UTC)");
  for (const e of [...d.events].reverse()) {
    lines.push(`r${e.revision} · ${e.at} · ${actionLabels[e.action]}${e.item !== null ? ` · Gündem ${e.item}` : ""}`);
    if (e.outcome) lines.push(`  ${itemLabels[e.outcome.state]} · takip ${e.outcome.due ?? "—"}`);
    lines.push(...e.note.split("\n").map((n) => `  ${n}`));
  }
  lines.push("", "Bu tutanak bir inceleme günlüğüdür; muhasebe kapanışı, ödeme teyidi, elektronik imza veya defter değişikliği değildir.",
    "Tutanak notları içerir. Özel çıktıları yalnız yetkili kişilerle paylaşın.", "");
  return lines.join("\n");
}
function ics(d: MeetingDetail, boundary: DecisionBoundary) {
  const open = d.items.filter((a) => a.due !== null);
  if (!open.length) throw new ReviewError(400, "Takvime alınacak açık takip günü yok.");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MERIDIAN//Inceleme Oturumu//TR", "CALSCALE:GREGORIAN"];
  const path = meetingHref(boundary, { id: d.id, revision: d.revision });
  for (const a of open) {
    const today = a.due!;
    lines.push("BEGIN:VEVENT", `UID:review-meeting-${d.id}-${a.no}@meridian.local`, `DTSTAMP:${calendarTime(d.at)}`, `SEQUENCE:${d.revision}`,
      `DTSTART;VALUE=DATE:${calendarDate(today)}`, `DTEND;VALUE=DATE:${calendarDate(addDays(today, 1))}`, "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
      `SUMMARY:${calendarText(`${boundary.demo ? "Örnek · " : ""}İnceleme takibi: ${d.title} / ${a.no}`)}`,
      `DESCRIPTION:${calendarText(`${path}#${agendaAnchor(a.no)}\nSabit r${d.revision} takibi. Takvim kopyası otomatik güncellenmez.`)}`, "END:VEVENT");
  }
  return `${[...lines, "END:VCALENDAR"].map(calendarLine).join("\r\n")}\r\n`;
}
export function meetingExport(detail: MeetingDetail, boundary: DecisionBoundary, format: Exclude<MeetingFormat, "json">): MeetingExport {
  if (!detail.pinned) throw new ReviewError(400, "İndirmek için bir oturum revizyonu sabitleyin.");
  return { kind: "meeting-export", format, filename: `meridian-inceleme-oturumu-${boundary.demo ? "ornek-" : ""}${detail.id.slice(0, 8)}-r${detail.revision}.${format}`,
    text: format === "txt" ? minutes(detail, boundary) : format === "csv" ? csv(detail, boundary) : ics(detail, boundary) };
}
