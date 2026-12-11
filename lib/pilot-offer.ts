const lira = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const kuruş = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const pilotOffer = {
  title: "Üç Hakediş Kapanış Pilotu",
  priceCents: 1_000_000,
  stores: 1,
  payouts: 3,
  recordedPayouts: 2,
  waitingPayouts: 1,
  deliveryDays: 14,
  meetingMinutes: 20,
} as const;

export const pilotPrice = `₺${lira.format(pilotOffer.priceCents / 100)}`;
export const pilotPriceWithTax = `${pilotPrice} + KDV`;

export function pilotAmount(cents: number | null, signed = false) {
  if (cents === null) return "—";
  return `${cents < 0 ? "−" : signed && cents > 0 ? "+" : ""}₺${kuruş.format(Math.abs(cents) / 100)}`;
}

export const pilotDraftFields = {
  volume: { label: "Aylık sipariş bandı", options: [
    ["under-500", "500’den az"], ["500-1500", "500–1.500"], ["1501-3000", "1.501–3.000"], ["over-3000", "3.000’den fazla"],
  ] },
  focus: { label: "Öncelikli konu", options: [
    ["bank", "Ekstre ile banka arasındaki fark"], ["fees", "İade ve kesinti incelemesi"], ["time", "Kapanış süresini kısaltma"],
  ] },
  time: { label: "Görüşme tercihi (TSİ)", options: [
    ["morning", "Hafta içi 09.00–12.00"], ["afternoon", "Hafta içi 13.00–17.00"],
  ] },
} as const;

export type PilotDraftField = keyof typeof pilotDraftFields;
export type PilotDraftInput = Partial<Record<PilotDraftField, string>>;
export const pilotSubject = "MERIDIAN ücretli pilot görüşmesi";

export function pilotDraft(input: PilotDraftInput = {}) {
  function describe(field: PilotDraftField) {
    const { label, options } = pilotDraftFields[field];
    return `${label}: ${options.find(([key]) => key === input[field])?.[1] ?? "Belirtilmedi"}`;
  }
  return [
    "Merhaba,", "",
    `Trendyol mağazam için ${pilotOffer.meetingMinutes} dakikalık MERIDIAN pilot görüşmesi istiyorum.`,
    describe("volume"), describe("focus"), describe("time"), "",
    "Bu e-postaya müşteri, banka veya erişim bilgisi eklemeyin.",
  ].join("\r\n");
}

// A configured, publishable business inbox. No network request, storage or delivery is performed here.
export function pilotContact(raw: string | undefined | null, input?: PilotDraftInput) {
  const email = raw?.trim();
  if (!email || email.length > 160) return null;
  const label = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
  const domain = new RegExp(`^(?:${label}\\.)+[A-Za-z]{2,24}$`);
  const [local, host, ...rest] = email.split("@");
  if (rest.length || !host || local.length > 64 || local.includes("..") || !/^[A-Za-z0-9](?:[A-Za-z0-9._+-]*[A-Za-z0-9])?$/.test(local) || !domain.test(host)) return null;
  const subject = encodeURIComponent(pilotSubject);
  const body = encodeURIComponent(pilotDraft(input));
  return { email, href: `mailto:${encodeURIComponent(local)}@${host}?subject=${subject}&body=${body}` };
}
