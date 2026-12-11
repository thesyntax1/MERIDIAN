import acceptance from "../fixtures/finance/seller-acceptance/acceptance.json";
import controls from "../fixtures/finance/seller-acceptance/controls.json";

export const pilotSampleRange = { from: controls.from, to: controls.to, channel: controls.channel } as const;
export const pilotSampleRules = acceptance.rules;

const exampleText = {
  "TY-1114-A": {
    title: "İki ayrı fark", status: "Fark inceleniyor", tone: "warn",
    next: "Finans sorumlusu, kaynakla ilişkilendirilemeyen ekstre satırını açıklığa kavuşturur. Bankadaki 4 TL fark için banka kaydını ayrıca kontrol eder; bu tutar otomatik masraf sayılmaz.",
  },
  "TY-1116-B": {
    title: "Eşit toplam", status: "Satır incelemesi", tone: "info",
    next: "Eksi ve artı 2 TL’nin dayanakları ayrı işaretlenir. Toplamda sıfır, iki satırın doğrulandığı anlamına gelmez.",
  },
  "TY-1117-C": {
    title: "Banka bekleniyor", status: "Banka kaydı yok", tone: "pending",
    next: "Yetkili satıcı sonraki kesimde bağımsız banka kaydını arar. Platformda PAID görünmesi bu vakayı kapatmaz.",
  },
} as const;

type Batch = keyof typeof exampleText;
export type PilotSampleCase = (typeof exampleText)[Batch] & {
  id: Batch;
  expected: number;
  posted: number;
  bank: number | null;
  platformDelta: number;
  bankDelta: number | null;
  findings: { ref: string; note: string; open: boolean }[];
};

// Only public synthetic fixture values are projected; no workspace reads or payment credentials.
export const pilotSampleCases: PilotSampleCase[] = (Object.keys(exampleText) as Batch[]).map((id) => {
  const { expected, posted, bank, platformDelta, bankDelta } = controls.batches[id];
  return {
    id, ...exampleText[id], expected, posted, bank, platformDelta, bankDelta,
    findings: acceptance.reviews.filter(({ key }) => key.startsWith(`${id}/`)).map(({ state, ref, note }) => ({ ref, note, open: state === "data_gap" })),
  };
});

export const pilotSampleFilename = "meridian-ornek-kapanis.csv";

export function pilotSampleCsv() {
  const header = ["veri_turu", "kural", "baslangic", "bitis", "kanal", "hakediş", "para_birimi", "beklenen_kurus", "ekstre_kurus", "banka_kurus", "ekstre_farki_kurus", "banka_farki_kurus", "durum", "ornek_dayanaklar"];
  const rows = pilotSampleCases.map(({ id, expected, posted, bank, platformDelta, bankDelta, status, findings }) => [
    "SENTETIK", pilotSampleRules, pilotSampleRange.from, pilotSampleRange.to, pilotSampleRange.channel, id, "TRY",
    expected, posted, bank, platformDelta, bankDelta, status, [...new Set(findings.map(({ ref }) => ref))].join(" / "),
  ]);
  const cell = (value: string | number | null) => typeof value === "string" ? `"${value.replaceAll('"', '""')}"` : (value ?? "");
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
