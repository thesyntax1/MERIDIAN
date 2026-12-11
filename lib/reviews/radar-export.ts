import { calendarDate, calendarLine, calendarText, calendarTime } from "../calendar";
import { addDays } from "../commerce";
import { spreadsheetText } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import { ReviewError } from "./model";
import { radarHasDay, type RadarRow, type RadarView } from "./radar";
import { radarFilename, radarHref, radarPaths, type RadarFormat, type RadarOptions } from "./radar-location";

export type RadarExport = { kind: "radar-export"; format: RadarFormat; filename: string; text: string };
function radarCsv(view: RadarView, rows: RadarRow[], boundary: DecisionBoundary) {
  const { today, head, filters, counts } = view;
  const queue = "rule,source_mode,checked_on,head_version,attention,state_filter,scope_filter,search,matched,calendar_count,total,changed,overdue,today_count,soon,unverified,unrelated,quiet,radar_path,section";
  const columns = ["rank", "file_id", "title", "channel", "from", "to", "state", "followup_on", "timing", "basis_state", "basis_version", "revision", "last_event_utc", "current_path", "pinned_path", "difference_path"];
  const cell = (s?: string | number | null) => typeof s === "string" ? spreadsheetText(s) : s ?? "";
  const prefix = [view.rules, boundary.demo ? "synthetic" : "private", today, head, filters.attention, filters.state, filters.channel, filters.q, rows.length, view.calendarCount,
    counts.all, counts.changed, counts.overdue, counts.today, counts.soon, counts.unverified, counts.unrelated, counts.quiet, radarHref(boundary, filters)].map(cell).join(",");
  const data = rows.map((r, rank) => {
    const path = radarPaths(boundary, r, head);
    return `${prefix},${["file", rank + 1, r.id, r.title, r.period.channel, r.period.from, r.period.to, r.state, r.due, r.timing, r.evidence, r.version, r.revision, r.at, path.detail, path.pinned, path.proof].map(cell).join(",")}`;
  });
  return `\uFEFF${[`${queue},${columns.join(",")}`, `${prefix},"queue"${",".repeat(columns.length)}`, ...data].join("\r\n")}\r\n`;
}
function radarIcs(view: RadarView, rows: RadarRow[], boundary: DecisionBoundary) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MERIDIAN//Takip Radari//TR", "CALSCALE:GREGORIAN"];
  for (const row of rows) {
    if (!radarHasDay(row)) continue;
    const path = radarPaths(boundary, row, view.head);
    const channel = row.period.channel === "all" ? "Tüm kanallar" : row.period.channel;
    lines.push("BEGIN:VEVENT", `UID:close-review-${row.id}@meridian.local`, `DTSTAMP:${calendarTime(row.at)}`, `SEQUENCE:${row.revision}`,
      `DTSTART;VALUE=DATE:${calendarDate(row.due)}`, `DTEND;VALUE=DATE:${calendarDate(addDays(row.due, 1))}`, "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
      `SUMMARY:${calendarText(`${boundary.demo ? "Örnek · " : ""}Kontrol dosyası: ${row.title}`)}`,
      `DESCRIPTION:${calendarText(`${channel} · ${row.period.from} / ${row.period.to} · r${row.revision}\n${path.pinned}\nTakip günü. Dosya otomatik güncellenmez; muhasebe kapanışı değildir.`)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(calendarLine).join("\r\n")}\r\n`;
}

type Model = { view: Omit<RadarView, "stamp">; material: string; filtered: RadarRow[] };
export async function radarResponse(result: Model, options: RadarOptions, boundary: DecisionBoundary, digest: (text: string) => string | Promise<string>): Promise<RadarView | RadarExport> {
  const stamp = await digest(JSON.stringify([boundary.workspace ?? "synthetic", result.material]));
  const view = { ...result.view, stamp };
  if (options.format === "json") return view;
  if (options.stamp !== stamp) throw new ReviewError(409, "Radar değişti. Dışa aktarmadan önce radarı yenileyin.");
  if (options.format === "ics" && !view.calendarCount) throw new ReviewError(400, "Bu filtrede takvime eklenecek açık takip günü yok.");
  const format = options.format;
  return { kind: "radar-export", format, filename: radarFilename(view.today, view.head, format, boundary),
    text: format === "csv" ? radarCsv(view, result.filtered, boundary) : radarIcs(view, result.filtered, boundary) };
}
