import { addDays, channels, settlementBasis, type Dataset, type Entry, type Product, type Settlement } from "./commerce";

export const demoDate = "2026-11-18";
export const demoProducts = [
  { sku: "CLD-101", name: "Cloudstep Sneaker", style: "shoe", price: 109900, unitCost: 44500, onHand: 126, lead: 14, dailyBase: 7.6 },
  { sku: "STU-202", name: "Studio ANC Kulaklık", style: "sound", price: 169900, unitCost: 69800, onHand: 114, lead: 16, dailyBase: 4.7 },
  { sku: "EVD-103", name: "Everyday Tote Çanta", style: "tote", price: 64900, unitCost: 23800, onHand: 175, lead: 12, dailyBase: 6.3 },
  { sku: "FRM-304", name: "Forma Termos", style: "bottle", price: 54900, unitCost: 21900, onHand: 29, lead: 12, dailyBase: 5.8 },
  { sku: "AUR-405", name: "Aura Masa Lambası", style: "lamp", price: 84900, unitCost: 39000, onHand: 305, lead: 18, dailyBase: 2.9 },
  { sku: "PLS-206", name: "Pulse Akıllı Saat", style: "watch", price: 144900, unitCost: 93300, onHand: 72, lead: 9, dailyBase: 2.5 },
  { sku: "NMD-107", name: "Nomad Sırt Çantası", style: "bag", price: 77900, unitCost: 34800, onHand: 67, lead: 13, dailyBase: 2.0 },
] satisfies Required<Product>[];

function noise(key: number) {
  let x = Math.imul(key + 1677, 2654435761);
  x ^= x >>> 16;
  x = Math.imul(x, 0x45d9f3b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function buildDemo(): Dataset {
  const entries: Entry[] = [];
  for (let ago = 179; ago >= 0; ago--) {
    const date = addDays(demoDate, -ago);
    const i = 179 - ago;
    const wave = Math.sin(i * 1.54) * .095 + Math.cos(i * .83) * .115 + Math.sin(i * .31) * .12;
    const bursts = ago === 8 || ago === 7 ? .44 : ago === 19 ? .27 : ago === 3 ? .29 : 0;
    const demand = .71 + i * .00127 + (ago < 30 ? .064 : 0) + wave + bursts + (noise(i) - .52) * .18;
    demoProducts.forEach((p, pi) => {
      channels.forEach((channel, ci) => {
        const salt = i * 64 + pi * 9 + ci + 1000;
        const share = [.49, .30, .21][ci];
        const units = Math.max(0, Math.floor(p.dailyBase * demand * share * (.71 + .59 * noise(salt)) + noise(salt + 1295)));
        if (!units) return;
        const gross = units * (p.price - (noise(salt + 1992) < .22 ? Math.round(p.price * .05) : 0));
        const refunds = Math.round(gross * ([.053, .045, .04, .073, .055, .085, .06][pi] + noise(salt + 568) * .028));
        const cogs = units * p.unitCost;
        const fees = Math.round(gross * ([.146, .125, .039][ci] + (pi === 5 ? .018 : 0)));
        const higherShipping = pi === 0 && ago < 30 ? 8450 : 0;
        const shipping = units * ([7600, 8200, 5800, 3150, 7600, 6900, 6200][pi] + higherShipping + ci * 260 + Math.round(noise(salt + 2418) * 740));
        const advertising = Math.round(gross * ([.066, .061, .069, .055, .06, .09, .061][pi] + noise(salt + 611) * .016));
        const taxes = Math.round((gross - refunds) * .049);
        const other = Math.round(gross * (.012 + noise(salt + 767) * .014));
        const orders = units - (units >= 3 && noise(salt + 539) > .64 ? 1 : 0);
        entries.push({ date, sku: p.sku, channel, gross, refunds, cogs, fees, shipping, advertising, taxes, other, orders, units });
      });
    });
  }

  // Offsets describe disjoint sales batches per channel and the later payout date.
  const batches: [string, Settlement["channel"], number, number, number, number | null][] = [
    ["TY-261117-04", "Trendyol", 1, 7, 4, -474800],
    ["HB-261116-07", "Hepsiburada", 2, 9, 5, 0],
    ["WEB-261115-01", "Web mağazası", 3, 12, 7, null],
    ["TY-261112-02", "Trendyol", 6, 16, 8, 0],
    ["HB-261110-01", "Hepsiburada", 8, 19, 10, 0],
    ["WEB-261107-08", "Web mağazası", 11, 19, 13, 0],
    ["TY-261101-04", "Trendyol", 17, 25, 20, 0],
    ["HB-261028-05", "Hepsiburada", 21, 29, 24, 0],
  ];
  const settlements: Settlement[] = batches.map(([id, channel, payout, oldest, newest, adjustment]) => {
    const reference = { id, channel, date: addDays(demoDate, -payout), salesStart: addDays(demoDate, -oldest), salesEnd: addDays(demoDate, -newest) };
    const { expected } = settlementBasis(entries, { ...reference, received: null, reason: "" });
    const reason = adjustment === null ? "Örnek veri kesiminde ödeme henüz kaydedilmemiş." : adjustment === 0
      ? "Ödeme ve beklenen sipariş toplamı eşleşiyor."
      : "Ek hizmet kesintisi örnek ödeme kaydında bulunuyor; satış kayıtlarında eşdeğer bir kesinti yok.";
    return { ...reference, received: adjustment === null ? null : expected + adjustment, reason };
  });
  return { entries, products: demoProducts, settlements, endDate: demoDate };
}

export const demo = buildDemo();
