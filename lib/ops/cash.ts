import type { SavedCalendar } from "../cash/model";
import type { Signal } from "./model";

export function cashSignals({ report, receipt }: SavedCalendar): Signal[] {
  const { settings, tracks } = report;
  const base = tracks.base.gap > 0;
  const stressed = tracks.stress.gap > 0;
  const selected = base ? tracks.base : tracks.stress;
  const result: Signal[] = [];
  if (base || stressed) result.push({
    finding: {
      key: base ? "cash_floor:cash:BASE" : "cash_stress:cash:STRESS", domain: "cash", subject: `Nakit takvimi · ${settings.asOf}`,
      title: base ? "Normal planda kasa tamponu açığı" : "Gecikme senaryosunda kasa tamponu açığı",
      severity: base ? selected.minimum < 0 ? "critical" : "high" : "review",
      detail: base ? "Takibe alınan varsayımlarla gün sonu bakiye hedefin altına iniyor. Bu, banka hareketi değildir." : "Normal plan tamponu koruyor; beklenen tahsilatların gecikmesi veya azalması halinde gün sonu hedefi karşılanmıyor.",
      action: "İlk tampon altı günü açın. Vadesi girilen borçları, banka dayanaklarını ve varsa alımın ödeme tarihini kontrol edin.",
      metric: { unit: "money", value: selected.gap }, source: { type: "cashCalendar", id: receipt.id, date: selected.firstBelow ?? settings.asOf, asOf: settings.asOf },
    },
    material: [report.rules, settings.asOf, settings.opening, settings.floor, ...(base ? [] : [settings.delay, settings.rate]),
      report.calendar.map((day) => [day.date, day.committed, day.out, base ? day.baseExpected : day.stressExpected]),
      report.rows.filter((row) => (base ? row.base : row.stress)?.inHorizon).map(({ line, evidence }) => [line.id, line.kind, evidence?.batch, evidence?.bank, evidence?.posted])],
  });
  const blockedPayouts = report.rows.filter(({ line, state }) => line.kind === "payout" && state !== "included" && state !== "outside");
  if (blockedPayouts.length > 0) result.push({
    finding: { key: "cash_basis:cash:RECEIPTS", domain: "cash", subject: `Nakit takvimi · ${settings.asOf}`, title: "Takvimde kullanılmayan hakediş girişleri", severity: "review",
      detail: "Süresi geçmiş, kanıtı yetersiz veya kalan ekstreden fazla planlanmış tahsilatlar her iki bakiyeden çıkarıldı.",
      action: "Satır dayanaklarını açın; ekstre, banka ve ileri tarihli açık tutarları karşılaştırın.",
      metric: { unit: "rows", value: blockedPayouts.length }, source: { type: "cashCalendar", id: receipt.id, date: null, asOf: settings.asOf },
    },
    material: [report.rules, settings.asOf, blockedPayouts.map(({ line, evidence, state }) => [line.id, line.due, line.amount, ...(line.kind === "payout" ? [line.channel, line.batch] : []), state, evidence?.posted, evidence?.bank])],
  });
  return result;
}
