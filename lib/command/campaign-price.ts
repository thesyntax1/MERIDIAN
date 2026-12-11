import { spreadsheetText as cell } from "../csv";
import { priceLimits } from "../decision/price";
import { tryText } from "../ledger/export";
import { firstGuardMarginPrice, guardFields, guardKeys } from "./guard";
import { CommandError } from "./model";
import { hurdleFields, hurdleKeys, type HurdleExportBasis, type VolumeHurdle } from "./volume-hurdle";

export const campaignPriceRules = "CAMPAIGN-PRICE-AT-VOLUME-TRY-1";
const bps = 10_000;
const ceilDiv = (n: number, d: number) => Math.floor(n / d) + Number(n % d > 0);

export type PriceTrialInput = { units: number; ceiling: number };
export type PriceTrialDraft = Record<keyof PriceTrialInput, string>;
export type PriceThreshold =
  | { price: number; status: "within_ceiling" | "above_ceiling" }
  | { price: null; status: "no_retention" | "outside_model" | "margin_unreachable" };

function validated(input: PriceTrialInput): PriceTrialInput {
  const { units, ceiling } = input;
  if (!Number.isSafeInteger(units) || units < 1 || units > priceLimits.units) throw new CommandError("Enter a positive whole trial quantity within the model limit.");
  if (!Number.isSafeInteger(ceiling) || ceiling < 1 || ceiling > priceLimits.unitCents) throw new CommandError("Price ceiling: enter a positive price within the model limit.");
  return { units, ceiling };
}
export function readPriceTrialDraft(draft: PriceTrialDraft): PriceTrialInput {
  const quantity = draft.units.trim(), limit = draft.ceiling.trim();
  if (!quantity || !limit) throw new CommandError("Enter both the trial quantity and price ceiling.");
  if (!/^\d{1,6}$/.test(quantity)) throw new CommandError("Trial quantity: use a positive whole number.");
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(limit)) throw new CommandError("Price ceiling: use a price with up to two decimal places.");
  const [whole, fraction = ""] = limit.split(/[.,]/);
  return validated({ units: Number(quantity), ceiling: Number(whole) * 100 + Number(fraction.padEnd(2, "0")) });
}

/** The same checked no-campaign benchmark and costs, at an explicit, fixed campaign quantity. */
export function calculateCampaignPrice(volume: VolumeHurdle, raw: PriceTrialInput) {
  const input = validated(raw), { units, ceiling } = input;
  if (!volume.input.capacity) throw new CommandError("A positive volume limit is needed to model a campaign price.");
  if (units > volume.input.capacity) throw new CommandError("Trial quantity exceeds the checked volume limit. Enter fewer units or recheck the limit.");
  const { guard, goal, input: { setup, stressCost } } = volume;
  const { commission, returns, proposed: checkedPrice, target } = guard.input;
  const retained = bps - commission - returns;
  const requiredUnit = ceilDiv(goal + setup, units);
  const count = (price: number) => Math.floor(price * retained / bps);
  const threshold = (price: number): PriceThreshold => ({ price, status: price <= ceiling ? "within_ceiling" : "above_ceiling" });
  function track(extra: number) {
    const variable = guard.cost + extra;
    const needed = variable + requiredUnit;
    // First solve the monotone total constraint. Check the model limit BEFORE multiplying a potentially large total by bps.
    const contribution: PriceThreshold = needed === 0 ? threshold(1) : !retained ? { price: null, status: "no_retention" }
      : needed > count(priceLimits.unitCents) ? { price: null, status: "outside_model" } : threshold(ceilDiv(needed * bps, retained));
    let joint = contribution;
    if (contribution.price !== null && target) {
      // Fee rounding makes unit margin nonmonotone on the kuruş grid. Start at the total threshold, then test exact prices.
      const price = firstGuardMarginPrice(variable, retained, target, contribution.price);
      joint = price !== null ? threshold(price) : { price: null, status: retained < target || retained === target && variable > 0 ? "margin_unreachable" : "outside_model" };
    }
    const at = (price: number) => {
      const unit = count(price) - variable, total = unit * units - setup;
      return { unit, total, delta: total - goal, meetsMargin: unit * bps >= target * price };
    };
    return { contribution, joint, atChecked: at(checkedPrice), atCeiling: at(ceiling) };
  }
  return { rules: campaignPriceRules, volume, input, requiredUnit, base: track(0), stress: track(stressCost) };
}
export type CampaignPriceTrial = ReturnType<typeof calculateCampaignPrice>;

export function campaignPriceCsv(report: CampaignPriceTrial, basis: HurdleExportBasis) {
  const { volume, input, requiredUnit } = report, { guard } = volume;
  const text = (s?: string) => s ? cell(s) : "";
  const header = ["source_mode", "price_trial_rules", "volume_rules", "guard_rules", "ledger_version_at_check", "sku", "channel", "cost_basis", "cost_from", "cost_to", "section", "metric", "unit", "value"];
  const meta = [basis.source, report.rules, volume.rules, guard.rules, basis.ledgerVersion, text(basis.sku), text(basis.channel), basis.cost, text(basis.from), text(basis.to)];
  const value = (section: string, metric: string, unit: string, val: string | number) => [...meta, section, metric, unit, val];
  const money = (section: string, metric: string, cents: number | null) => value(section, metric, "TRY", tryText(cents));
  const rows = [
    ...guardKeys.map((k) => value("guard_input", k, guardFields[k].unit, k === "units" ? guard.input[k] : tryText(guard.input[k]))),
    ...hurdleKeys.map((k) => value("volume_input", k, hurdleFields[k].unit, hurdleFields[k].unit === "units" ? volume.input[k] : tryText(volume.input[k]))),
    value("price_input", "fixed_campaign_units", "units", input.units), money("price_input", "ceiling_after_discounts", input.ceiling), money("price_input", "model_maximum", priceLimits.unitCents),
    money("benchmark", "without_campaign_contribution", volume.currentTotal), money("benchmark", "nonnegative_contribution_goal", volume.goal), money("benchmark", "minimum_contribution_per_unit_before_setup", requiredUnit),
    ...(["base", "stress"] as const).flatMap((name) => {
      const t = report[name];
      return [money(name, "first_price_for_contribution", t.contribution.price), value(name, "contribution_price_status", "status", t.contribution.status),
        money(name, "first_price_for_contribution_and_margin", t.joint.price), value(name, "joint_price_status", "status", t.joint.status),
        ...([["checked", t.atChecked], ["ceiling", t.atCeiling]] as const).flatMap(([p, at]) => [
          money(name, `${p}_unit_contribution`, at.unit), money(name, `${p}_total_after_setup`, at.total), money(name, `${p}_minus_goal`, at.delta),
          value(name, `${p}_meets_unit_margin`, "flag", at.meetsMargin ? 1 : 0),
        ])];
    }),
  ];
  return `\uFEFF${[header, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
