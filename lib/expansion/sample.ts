import { emptyProofs, expansionRules, readPlan, type ExpansionPlan, type Market } from "./model";

function scenario(input: Omit<Market, "proofs"> & { proofs?: Market["proofs"] }): Market {
  return { ...input, proofs: input.proofs ?? emptyProofs() };
}

export function sampleExpansion(): ExpansionPlan {
  return readPlan({ rules: expansionRules, source: "sample", title: "Atlas · Termos açılımı", sku: "AT-250", on: "2026-11-18", base: "TRY",
    cost: 28_500, budget: 10_000_000, capacity: 155, rateShockBps: 1_000, returnShockBps: 500, selected: ["de-web", "us-market"],
    markets: [
      scenario({ id: "de-web", name: "Almanya · Doğrudan satış", region: "DE", route: "store", currency: "EUR", rate: { micros: 48_200_000, on: "2026-11-17", ref: "Sentetik kur · FX-DE-01" },
        units: 80, price: 3_690, taxBps: 1_900, feeBps: 620, returnBps: 850, ship: 415, duty: 110, acquisition: 290, returnCost: 470, launch: 675_000,
        proofs: { logistics: { ref: "Örnek taşıma teklifi · DE-01", on: "2026-11-18" }, fees: { ref: "Örnek ücret çizelgesi · DE-02", on: "2026-11-17" }, returns: null, import: null } }),
      scenario({ id: "us-market", name: "ABD · Pazaryeri", region: "US", route: "marketplace", currency: "USD", rate: { micros: 41_900_000, on: "2026-11-18", ref: "Sentetik kur · FX-US-01" },
        units: 90, price: 4_390, taxBps: 750, feeBps: 1_550, returnBps: 1_250, ship: 515, duty: 160, acquisition: 310, returnCost: 490, launch: 1_050_000,
        proofs: { ...emptyProofs(), fees: { ref: "Örnek ücret çizelgesi · US-01", on: "2026-11-18" } } }),
      scenario({ id: "gb-direct", name: "Birleşik Krallık · Doğrudan", region: "GB", route: "store", currency: "GBP", rate: { micros: 55_100_000, on: "2026-11-15", ref: "Sentetik kur · FX-GB-01" },
        units: 65, price: 3_290, taxBps: 2_000, feeBps: 1_200, returnBps: 1_900, ship: 580, duty: 130, acquisition: 390, returnCost: 620, launch: 1_400_000 }),
      scenario({ id: "tr-web", name: "Türkiye · Mevcut pazar", region: "TR", route: "store", currency: "TRY", rate: null,
        units: 50, price: 82_500, taxBps: 2_000, feeBps: 1_200, returnBps: 800, ship: 6_600, duty: 0, acquisition: 2_900, returnCost: 3_250, launch: 275_000 }),
      scenario({ id: "jp-partner", name: "Japonya · Satış ortağı", region: "JP", route: "partner", currency: "JPY", rate: { micros: 274_000, on: "2026-11-06", ref: "Sentetik eski teklif · FX-JP-01" },
        units: 60, price: 6_180, taxBps: 1_000, feeBps: 1_150, returnBps: 680, ship: 680, duty: 230, acquisition: 210, returnCost: 590, launch: 775_000 }),
    ] });
}
