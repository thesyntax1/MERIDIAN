export const priceRules = "SKU-PRICE-TRY-1";
export const priceChoices = ["low", "base", "high"] as const;
const basis = 10_000;
export const priceLimits = { unitCents: 100_000_000, periodCents: 10_000_000_000, units: 100_000 } as const;
export const priceFields = {
  list: { label: "Birim liste fiyatı", kind: "money", max: priceLimits.unitCents },
  discount: { label: "Birim satıcı indirimi", kind: "money", max: priceLimits.unitCents },
  cost: { label: "Birim ürün maliyeti", kind: "money", max: priceLimits.unitCents },
  shipping: { label: "Birim kargo ve paket", kind: "money", max: priceLimits.unitCents },
  other: { label: "Birim diğer gider", kind: "money", max: priceLimits.unitCents },
  commission: { label: "Komisyon oranı", kind: "rate", max: basis },
  refundReserve: { label: "İade karşılığı oranı", kind: "rate", max: basis },
  fixed: { label: "Dönem sabit gideri", kind: "money", max: priceLimits.periodCents },
} as const;
export const volumeFields = {
  low: { label: "Düşük satış adedi", kind: "units", max: priceLimits.units },
  base: { label: "Baz satış adedi", kind: "units", max: priceLimits.units },
  high: { label: "Yüksek satış adedi", kind: "units", max: priceLimits.units },
  goal: { label: "Hedef dönem kârı", kind: "money", max: priceLimits.periodCents },
} as const;
export type PricePlan = Record<keyof typeof priceFields, number>;
export type Volumes = Record<keyof typeof volumeFields, number>;
export type PriceInput = { volumes: Volumes; a: PricePlan; b: PricePlan | null };
export type PriceDraft = { [K in keyof PricePlan]: string };
export type VolumeDraft = { [K in keyof Volumes]: string };
type Field = { label: string; kind: "money" | "rate" | "units"; max: number };

function object(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(message);
  return value as Record<string, unknown>;
}
function exactFields<T extends Record<string, Field>>(raw: unknown, schema: T) {
  const data = object(raw, "Geçerli bir senaryo girişi gerekli.");
  const keys = Object.keys(schema) as (keyof T & string)[];
  if (Object.keys(data).length !== keys.length) throw new Error("Senaryo alanları eksik veya fazladan.");
  return Object.fromEntries(keys.map((key) => {
    const v = data[key], { label, max } = schema[key];
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || v > max) throw new Error(`${label}: geçerli, sınır içinde bir değer girin.`);
    return [key, v || 0];
  })) as { [K in keyof T]: number };
}
function validPlan(raw: unknown, name: string): PricePlan {
  const plan = exactFields(raw, priceFields);
  if (plan.discount >= plan.list) throw new Error(`${name}: liste fiyatı satıcı indiriminden büyük olmalı.`);
  if (plan.commission + plan.refundReserve > basis) throw new Error(`${name}: komisyon ve iade karşılığı toplamı %100’ü aşamaz.`);
  return plan;
}
export function validatePriceInput(raw: unknown): PriceInput {
  const value = object(raw, "Senaryo girişi okunamadı.");
  if (Object.keys(value).length !== 3) throw new Error("Senaryo alanları eksik veya fazladan.");
  const volumes = exactFields(value.volumes, volumeFields);
  if (!volumes.base || volumes.low > volumes.base || volumes.high < volumes.base) throw new Error("Adetler düşük ≤ baz ≤ yüksek sırasıyla olmalı. Baz adet en az 1.");
  return { volumes, a: validPlan(value.a, "Plan A"), b: value.b === null ? null : validPlan(value.b, "Plan B") };
}

function parseTextFields<T extends Record<string, Field>>(draft: { [K in keyof T]: string }, schema: T, title: string) {
  return Object.fromEntries(Object.entries(schema).map(([rawKey, field]) => {
    const v = String(draft[rawKey as keyof T] ?? "").trim();
    const message = `${title} · ${field.label}: ${field.kind === "units" ? "tam sayı" : "en fazla 2 ondalık"} girin; yoksa 0 yazın.`;
    if (!(field.kind === "units" ? /^\d{1,6}$/ : /^\d{1,9}(?:[.,]\d{1,2})?$/).test(v)) throw new Error(message);
    const [part, rest = ""] = v.split(/[.,]/);
    return [rawKey, field.kind === "units" ? Number(part) : Number(part) * 100 + Number(rest.padEnd(2, "0"))];
  }));
}
export function parsePriceInput(volumes: VolumeDraft, a: PriceDraft, b: PriceDraft | null) {
  return validatePriceInput({ volumes: parseTextFields(volumes, volumeFields, "Hacim ve hedef"), a: parseTextFields(a, priceFields, "Plan A"), b: b && parseTextFields(b, priceFields, "Plan B") });
}
const centsText = (v: number) => `${Math.floor(v / 100)},${String(v % 100).padStart(2, "0")}`;
export const planDraft = (plan?: PricePlan) => Object.fromEntries(Object.keys(priceFields).map((key) => [key, plan ? centsText(plan[key as keyof PricePlan]) : ""])) as PriceDraft;
export const volumeDraft = (volumes?: Volumes) => Object.fromEntries(Object.keys(volumeFields).map((key) => [key, volumes ? (key === "goal" ? centsText(volumes.goal) : String(volumes[key as keyof Volumes])) : ""])) as VolumeDraft;

// All operands are nonnegative safe integers after validation. The largest numerator is < 2.1e14.
const ceilDiv = (n: number, d: number) => Math.floor(n / d) + (n % d > 0 ? 1 : 0);
/** Minimum units for a nonnegative requirement, with all amounts in integer kuruş. */
export function unitsForContribution(unit: number, requirement: number) {
  return !requirement && unit >= 0 ? 0 : unit > 0 ? ceilDiv(requirement, unit) : null;
}

type Threshold = { value: number | null; outside: boolean };
function threshold(value: number | null, max: number): Threshold { return { value, outside: value !== null && value > max }; }

function project(plan: PricePlan, volumes: Volumes) {
  const evaluatedUnitPrice = plan.list - plan.discount;
  const variable = plan.cost + plan.shipping + plan.other;
  const deductionUnit = ceilDiv(evaluatedUnitPrice * (plan.commission + plan.refundReserve), basis);
  const retained = basis - plan.commission - plan.refundReserve;
  const contribution = evaluatedUnitPrice - deductionUnit - variable;
  const minPrice = (goal: number) => {
    // n * (floor(p * retention) - unit costs) - fixed >= goal. Solve in integer kuruş, inclusive.
    const need = variable + ceilDiv(plan.fixed + goal, volumes.base);
    const p = need === 0 ? 1 : retained ? ceilDiv(need * basis, retained) : null;
    return threshold(p === null ? null : plan.discount + p, priceLimits.unitCents);
  };
  const minUnits = (goal: number) => threshold(unitsForContribution(contribution, plan.fixed + goal), priceLimits.units);
  const quantities = Object.fromEntries(priceChoices.map((kind) => {
    const units = volumes[kind], turnover = evaluatedUnitPrice * units, earnings = contribution * units - plan.fixed || 0;
    return [kind, { units, turnover, deductions: deductionUnit * units, variableCosts: variable * units, earnings,
      margin: turnover > 0 ? (earnings / turnover) * 100 : null }];
  })) as Record<typeof priceChoices[number], { units: number; turnover: number; deductions: number; variableCosts: number; earnings: number; margin: number | null }>;
  return { evaluatedUnitPrice, deductionUnit, variable, contribution, breakEvenPrice: minPrice(0), targetPrice: minPrice(volumes.goal),
    breakEvenUnits: minUnits(0), targetUnits: minUnits(volumes.goal), quantities };
}
export type PriceProjection = ReturnType<typeof project>;
export function comparePrices(raw: PriceInput) {
  const data = validatePriceInput(raw);
  const a = project(data.a, data.volumes), b = data.b ? project(data.b, data.volumes) : null;
  return { data, a, b, delta: b ? b.quantities.base.earnings - a.quantities.base.earnings : null };
}
export type PriceComparison = ReturnType<typeof comparePrices>;
export const samplePriceInput: PriceInput = {
  volumes: { low: 20, base: 50, high: 80, goal: 30_000 },
  a: { list: 3_990, discount: 500, cost: 1_000, shipping: 1_600, other: 200, commission: 1_500, refundReserve: 400, fixed: 25_000 },
  b: { list: 4_990, discount: 500, cost: 1_000, shipping: 1_600, other: 200, commission: 1_500, refundReserve: 400, fixed: 25_000 },
};
