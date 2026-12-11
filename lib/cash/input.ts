import { addDays, channels, type Channel } from "../commerce";
import { parseCents, readCsv } from "../csv";
import { compareText, isLedgerDate, identifierPattern, maxAmountCents } from "../ledger/model";
import { CashInputError, cashDelays, cashHorizons, cashRates, maxCashDate, maxScheduleBytes, maxScheduleRows, type CashReport, type CashSettings, type ScheduleFile, type ScheduleLine } from "./model";

export const scheduleHeader = ["id", "due_date", "kind", "amount", "confidence", "channel", "batch_id", "label"] as const;
export const scheduleName = "odeme-takvimi.csv";
const fail = (message: string): never => { throw new CashInputError(message); };

export function readCashDate(value: unknown) {
  if (typeof value !== "string" || !isLedgerDate(value)) return fail("Geçerli bir tarih girin (YYYY-AA-GG, 2000–2099).");
  return value;
}
export function readCashSettings(raw: unknown): CashSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Nakit planı ayarları gerekli.");
  const { asOf: date, opening, floor, horizon, delay, rate } = raw as CashSettings;
  const asOf = readCashDate(date);
  if (!Number.isSafeInteger(opening) || Math.abs(opening) > maxAmountCents) return fail("Banka kapanış bakiyesi geçersiz.");
  if (!Number.isSafeInteger(floor) || floor < 0 || floor > maxAmountCents) return fail("Kasa tamponu sıfır veya pozitif olmalı.");
  if (!cashHorizons.includes(horizon) || !cashDelays.includes(delay) || !cashRates.includes(rate)) return fail("Geçerli bir plan ufku ve stres varsayımı seçin.");
  if (addDays(asOf, horizon) > maxCashDate) return fail("Projeksiyon 2099 sonunu aşamaz.");
  return { asOf, opening: opening || 0, floor: floor || 0, horizon, delay, rate };
}

export function readSchedule(raw: unknown): { file: ScheduleFile | null; lines: ScheduleLine[] } {
  if (raw === null || raw === undefined) return { file: null, lines: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) return fail("Geçerli bir takvim CSV’si seçin.");
  const { name, csv } = raw as ScheduleFile;
  if (typeof name !== "string" || !/^[^\p{Cc}\p{Cf}\p{Cs}/\\]{1,156}\.csv$/iu.test(name) || typeof csv !== "string") return fail("Geçerli bir takvim CSV’si seçin.");
  let data: string[][];
  try { data = readCsv(csv, { maxBytes: maxScheduleBytes, maxRecords: maxScheduleRows }); }
  catch (error) { return fail(`${name}: ${(error as Error).message}`); }
  const [head, ...records] = data;
  if (head?.length !== scheduleHeader.length || scheduleHeader.some((column, i) => head[i] !== column)) return fail(`${name}: Sütunlar ${scheduleName} şablonuyla aynı sırada olmalı.`);
  const ids = new Set<string>();
  const lines = records.map((fields, i): ScheduleLine => {
    const record = i + 2;
    try {
      if (fields.length !== scheduleHeader.length) return fail(`${scheduleHeader.length} sütun gerekli.`);
      const [id, date, kind, value, confidence, channel, batch, label] = fields;
      const due = readCashDate(date);
      if (!identifierPattern.test(id) || ids.has(id)) return fail("Takvim kimliği geçerli ve tekil olmalı.");
      ids.add(id);
      if (!label || [...label].length > 120 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(label)) return fail("1–120 karakterlik tek satır açıklama gerekli.");
      const amount = parseCents(value);
      if (!amount) return fail("Açık hareket tutarı pozitif olmalı; çıkış yönünü kind alanı belirler.");
      const common = { id, due, amount, label: label.normalize("NFC"), record };
      if (kind === "payout") {
        if (confidence !== "expected" || !channels.includes(channel as Channel) || !identifierPattern.test(batch)) return fail("Hakediş için expected, kanal ve hakediş kimliği gerekli.");
        return { ...common, kind, confidence, channel: channel as Channel, batch };
      }
      if (channel || batch) return fail("Pazaryeri dışı hareketlerde kanal ve hakediş boş olmalı.");
      if (kind === "receipt" && (confidence === "committed" || confidence === "expected")) return { ...common, kind, confidence };
      if (kind === "payment" && confidence === "committed") return { ...common, kind, confidence };
      return fail("Tür payout, receipt veya payment; ödeme confidence değeri committed olmalı.");
    } catch (error) { return fail(`${name} · kayıt ${record}: ${(error as Error).message}`); }
  });
  lines.sort((a, b) => compareText(a.due, b.due) || compareText(a.id, b.id));
  return { file: { name, csv }, lines };
}

export function scheduleFileFromLines(lines: readonly ScheduleLine[]): ScheduleFile {
  const quote = (value: string) => /[",]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const asTry = (cents: number) => {
    const fraction = cents % 100;
    return `${Math.floor(cents / 100)}${fraction ? `.${String(fraction).padStart(2, "0")}` : ""}`;
  };
  const records = lines.map((line) => [line.id, line.due, line.kind,
    asTry(line.amount), line.confidence,
    line.kind === "payout" ? line.channel : "", line.kind === "payout" ? line.batch : "", quote(line.label),
  ].join(","));
  return { name: scheduleName, csv: [scheduleHeader.join(","), ...records].join("\n") + "\n" };
}

/** Rebuild editable input from a saved report; the derived basket is not part of the schedule file. */
export function forkSchedule(report: CashReport): ScheduleFile | null {
  const lines = report.rows.flatMap(({ line }) => line.kind === "purchase" ? [] : [line]);
  return lines.length || report.file ? scheduleFileFromLines(lines) : null;
}
