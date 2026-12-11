import { addDays, channels, type Channel } from "../commerce";
import { comparePrices, priceLimits, type PricePlan } from "../decision/price";
import type { LedgerBook } from "../ledger/book";
import { compareText, identifierPattern, keyOf, type StoredRow } from "../ledger/model";
import { saleCostRecords } from "../ledger/sale-cost";
import { CommandError, laneCodes, type Signal } from "./model";

const bps = 10_000;
export const guardRules = "CAMPAIGN-GUARD-TRY-1";
export const guardFields = {
  current: { label: "Current price / unit", unit: "TRY", max: priceLimits.unitCents },
  proposed: { label: "Campaign price / unit", unit: "TRY", max: priceLimits.unitCents },
  cost: { label: "Product cost / unit", unit: "TRY", max: priceLimits.unitCents },
  shipping: { label: "Shipping & packaging / unit", unit: "TRY", max: priceLimits.unitCents },
  advertising: { label: "Advertising / unit", unit: "TRY", max: priceLimits.unitCents },
  other: { label: "Other variable costs / unit", unit: "TRY", max: priceLimits.unitCents },
  commission: { label: "Commission rate", unit: "%", max: bps },
  returns: { label: "Return cost reserve", unit: "%", max: bps },
  target: { label: "Minimum contribution margin", unit: "%", max: bps },
  units: { label: "Planned units", unit: "units", max: priceLimits.units },
} as const;
export type GuardInput = Record<keyof typeof guardFields, number>;
export type GuardDraft = Record<keyof GuardInput, string>;
export type GuardBasis = { key: string; sku: string; channel: Channel; product: string; from: string; to: string; version: number; lines: number; covered: number; units: number; unitCost: number | null; observedPrice: number };
export type GuardPosition = { sku: string; channel: Channel; version: number; costSource: "ledger" | "manual"; input: GuardInput };
export const guardKey = (channel: Channel, sku: string) => `guard:${laneCodes[channel]}:${sku}`;
export const guardKeys = Object.keys(guardFields) as (keyof GuardInput)[];
const roundUp = (n: number, d: number) => Math.floor(n / d) + Number(n % d > 0);
export function guardBasis(book: LedgerBook<StoredRow>, version: number, today: string) {
  const to = book.rows.findLast(({ event }) => event.date <= today)?.event.date ?? today;
  const from = [addDays(to, -89), "2000-01-01"].sort()[1];
  const cohort = book.rows.flatMap((row) => row.event.kind === "sale" && row.event.date >= from && row.event.date <= to ? [{ row, sale: row.event }] : []);
  const { costsBySale } = saleCostRecords(book, new Set(cohort.map(({ sale }) => keyOf(sale))), to);
  type Group = Omit<GuardBasis, "unitCost" | "observedPrice"> & { cost: number; net: number; last: string };
  const map = new Map<string, Group>();
  for (const { sale } of cohort) {
    const { sku, channel, product } = sale, key = guardKey(channel, sku);
    let entry = map.get(key);
    if (!entry) { entry = { key, sku, channel, product, from, to, version, lines: 0, covered: 0, units: 0, cost: 0, net: 0, last: "" }; map.set(key, entry); }
    const cost = costsBySale.get(keyOf(sale));
    entry.lines++; entry.units += sale.units; entry.net += sale.gross - sale.discount;
    if (cost !== undefined && cost >= 0) { entry.covered++; entry.cost += cost; }
    entry.product = product; entry.last = sale.date;
  }
  return [...map.values()].sort((a, b) => compareText(b.last, a.last) || compareText(a.key, b.key)).map(({ cost, net, last: _last, ...basis }): GuardBasis => ({
    ...basis, unitCost: basis.covered === basis.lines ? roundUp(cost, basis.units) : null, observedPrice: roundUp(net, basis.units),
  }));
}
export function guardInput(raw: unknown): GuardInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== guardKeys.length) throw new CommandError("Complete every campaign field. Enter 0 only for known non-applicable costs.");
  const values = raw as GuardInput;
  const input = Object.fromEntries(guardKeys.map((k) => {
    const v = values[k], f = guardFields[k];
    if (!Number.isSafeInteger(v) || v < 0 || v > f.max) throw new CommandError(`${f.label}: enter a value in range.`);
    return [k, v || 0];
  })) as GuardInput;
  if (!input.current || !input.proposed || !input.units) throw new CommandError("Both prices and the planned quantity must be greater than zero.");
  if (input.commission + input.returns > bps) throw new CommandError("Commission and the return reserve cannot exceed 100% together.");
  if (input.advertising + input.other > priceLimits.unitCents) throw new CommandError("Combined advertising and other unit costs exceed the scenario limit.");
  return input;
}
export function guardPosition(raw: unknown): GuardPosition {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== 5) throw new CommandError("Choose an existing product and ledger version for the follow-up.");
  const { sku, channel, version, costSource, input } = raw as GuardPosition;
  if (typeof sku !== "string" || !identifierPattern.test(sku) || !channels.includes(channel) || !Number.isInteger(version) || version < 1 || version > 30_000 || (costSource !== "ledger" && costSource !== "manual")) throw new CommandError("Choose an existing product and ledger version for the follow-up.");
  return { sku, channel, version, costSource, input: guardInput(input) };
}
export function guardDraft(input?: GuardInput) {
  return Object.fromEntries(guardKeys.map((key) => [key, input ? guardFields[key].unit === "units" ? String(input[key]) : (input[key] / 100).toFixed(2) : ""])) as GuardDraft;
}
export function readGuardDraft(draft: GuardDraft) {
  return guardInput(Object.fromEntries(guardKeys.map((key) => {
    const raw = draft[key].trim(), field = guardFields[key];
    const valid = field.unit === "units" ? /^\d{1,6}$/.test(raw) : /^\d{1,8}(?:[.,]\d{1,2})?$/.test(raw);
    if (!valid) throw new CommandError(`${field.label}: ${raw ? "enter a valid number with the shown precision" : "value missing; enter 0 only if it is known to be zero"}.`);
    const [whole, fraction = ""] = raw.split(/[.,]/);
    return [key, field.unit === "units" ? Number(whole) : Number(whole) * 100 + Number(fraction.padEnd(2, "0"))];
  })));
}
/** First exact price meeting the unit margin, at or above a positive price already required by another constraint. */
export function firstGuardMarginPrice(variable: number, retained: number, target: number, minimum = 1) {
  const room = retained - target;
  if (room < 0 || room === 0 && variable > 0) return null;
  const start = room ? Math.max(minimum, roundUp(variable * bps, room)) : minimum;
  // With positive room, another (bps - 1) / room kuruş covers any rounding loss. With zero room
  // and zero costs, a multiple of bps always qualifies. Check at most 10,000 exact prices.
  const end = Math.min(priceLimits.unitCents, start + (room ? roundUp(bps - 1, room) : bps - 1));
  for (let p = start; p <= end; p++) if ((Math.floor(p * retained / bps) - variable) * bps >= p * target) return p;
  return null;
}
export function calculateGuard(raw: GuardInput) {
  const input = guardInput(raw);
  const { units, cost, shipping, advertising, other, commission, returns, current, proposed, target } = input;
  const plan = (list: number): PricePlan => ({ list, discount: 0, cost, shipping, other: advertising + other, commission, refundReserve: returns, fixed: 0 });
  const { a, b } = comparePrices({ a: plan(current), b: plan(proposed), volumes: { low: units, base: units, high: units, goal: 0 } });
  const campaign = b!;
  const gap: "loss" | "below_target" | "meets_target" = campaign.contribution < 0 ? "loss" : campaign.contribution * bps < proposed * target ? "below_target" : "meets_target";
  const breakEven = campaign.breakEvenPrice.outside ? null : campaign.breakEvenPrice.value;
  return { rules: guardRules, input, gap, current: a.contribution, campaign: campaign.contribution, deduction: campaign.deductionUnit,
    cost: campaign.variable, margin: campaign.contribution / proposed * 100, baselineMargin: a.contribution / current * 100,
    period: campaign.quantities.base.earnings, change: campaign.quantities.base.earnings - a.quantities.base.earnings,
    breakEven, targetPrice: target === 0 ? breakEven : firstGuardMarginPrice(campaign.variable, bps - commission - returns, target),
  };
}
export function guardSignal(position: GuardPosition, basis: GuardBasis): Signal {
  const result = calculateGuard(position.input);
  if (result.gap === "meets_target") throw new CommandError("Only a campaign below target or at a loss needs a guard follow-up.");
  if (position.costSource === "ledger" && (basis.unitCost === null || basis.unitCost !== position.input.cost || basis.unitCost > priceLimits.unitCents)) throw new CommandError("Recorded cost evidence no longer matches. Reload the basis or confirm a manual assumption.", 409);
  return { task: {
    key: basis.key, source: { type: "guard", position }, title: result.gap === "loss" ? "Review a loss-making campaign" : "Review campaign margin below target",
    subject: `${basis.product} · ${basis.sku}`, why: "Modeled contribution using the pinned price, fees, costs and quantity. Not a recorded loss.",
    next: "Compare the proposed price with the break-even and margin thresholds before approving the campaign.",
    confidence: "model", impact: result.gap === "loss" ? -result.period : null, due: null, urgency: result.gap === "loss" ? 23 : 15,
  }, material: [guardRules, position.channel, position.sku, position.version, position.costSource, ...guardKeys.map((key) => position.input[key])] };
}
