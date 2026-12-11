import type { Channel } from "../commerce";
import { spreadsheetText as cell } from "../csv";
import { priceLimits, unitsForContribution } from "../decision/price";
import { tryText } from "../ledger/export";
import { guardFields, guardKeys, type calculateGuard } from "./guard";
import { CommandError } from "./model";

export const volumeHurdleRules = "CAMPAIGN-VOLUME-TRY-1";
export const hurdleFields = {
  baseline: { label: "Units without campaign", unit: "units", max: priceLimits.units },
  capacity: { label: "Campaign volume limit", unit: "units", max: priceLimits.units },
  setup: { label: "One-off campaign cost", unit: "TRY", max: priceLimits.periodCents },
  stressCost: { label: "Extra stress cost / unit", unit: "TRY", max: priceLimits.unitCents },
} as const;
type HurdleKey = keyof typeof hurdleFields;
export type HurdleInput = Record<HurdleKey, number>;
export type HurdleDraft = Record<HurdleKey, string>;
export type GuardCheck = ReturnType<typeof calculateGuard>;
export const hurdleKeys = Object.keys(hurdleFields) as HurdleKey[];
export const blankHurdle: HurdleDraft = { baseline: "", capacity: "", setup: "", stressCost: "" };
export const exampleHurdle: HurdleDraft = { baseline: "40", capacity: "90", setup: "250.00", stressCost: "10.00" };

function checkInput(input: HurdleInput) {
  return Object.fromEntries(hurdleKeys.map((key) => {
    const n = input[key], field = hurdleFields[key];
    if (!Number.isSafeInteger(n) || n < 0 || n > field.max) throw new CommandError(`${field.label}: enter a value within the model limit.`);
    return [key, n || 0];
  })) as HurdleInput;
}
export function readHurdleDraft(draft: HurdleDraft): HurdleInput {
  const input = Object.fromEntries(hurdleKeys.map((key) => {
    const text = typeof draft[key] === "string" ? draft[key].trim() : "", field = hurdleFields[key];
    if (!text) throw new CommandError(`${field.label} is missing. Enter 0 only if it is known to be zero.`);
    const units = field.unit === "units";
    if (!(units ? /^\d{1,6}$/ : /^\d{1,9}(?:[.,]\d{1,2})?$/).test(text)) throw new CommandError(`${field.label}: use ${units ? "a whole number" : "a nonnegative amount with up to two decimal places"}.`);
    const [whole, fraction = ""] = text.split(/[.,]/);
    return [key, units ? Number(whole) : Number(whole) * 100 + Number(fraction.padEnd(2, "0"))];
  })) as HurdleInput;
  return checkInput(input);
}

/** A contribution hurdle, not a volume prediction. Run against one reviewed Guard result. */
export function calculateVolumeHurdle(guard: GuardCheck, raw: HurdleInput) {
  const input = checkInput(raw), { baseline, capacity, setup, stressCost } = input;
  const currentTotal = guard.current * baseline || 0;
  const goal = Math.max(0, currentTotal);
  const track = (unit: number) => {
    const threshold = unitsForContribution(unit, goal + setup);
    // A zero-unit, unlaunched campaign is not a qualifying campaign even if the goal is zero.
    const required = threshold === null ? null : Math.max(1, threshold);
    const status = required === null ? unit < 0 ? "negative_unit" : "flat_unit"
      : required > priceLimits.units ? "outside_model" : required > capacity ? "over_capacity" : "within_capacity";
    const atPlan = unit * guard.input.units - setup || 0;
    const atCapacity = capacity > 0 ? unit * capacity - setup || 0 : null;
    return { unit, required, status, atPlan, atCapacity, deltaAtCap: atCapacity === null ? null : atCapacity - goal,
      meetsMargin: unit * 10_000 >= guard.input.proposed * guard.input.target } as const;
  };
  return { rules: volumeHurdleRules, input, guard, currentTotal, goal, planOverLimit: guard.input.units > capacity,
    base: track(guard.campaign), stress: track(guard.campaign - stressCost) };
}

export type VolumeHurdle = ReturnType<typeof calculateVolumeHurdle>;
export type HurdleExportBasis = { source: "synthetic" | "private"; ledgerVersion: number; sku?: string; channel?: Channel; cost: "ledger" | "manual"; from?: string; to?: string };
export function volumeHurdleCsv(report: VolumeHurdle, basis: HurdleExportBasis) {
  const { guard, input } = report;
  const text = (value?: string) => value ? cell(value) : "";
  const prefix = [basis.source, report.rules, guard.rules, basis.ledgerVersion || "", text(basis.sku), text(basis.channel), basis.cost, text(basis.from), text(basis.to)];
  const head = ["source_mode", "volume_rules", "guard_rules", "ledger_version_at_check", "sku", "channel", "cost_basis", "cost_from", "cost_to", "section", "metric", "unit", "value"];
  const row = (section: string, metric: string, unit: string, value: string | number) => [...prefix, section, metric, unit, value];
  const money = (section: string, metric: string, cents: number | null) => row(section, metric, "TRY", tryText(cents));
  const rows = [
    ...guardKeys.map((key) => row("guard_input", key, guardFields[key].unit, guardFields[key].unit === "units" ? guard.input[key] : tryText(guard.input[key]))),
    ...hurdleKeys.map((key) => row("volume_input", key, hurdleFields[key].unit, hurdleFields[key].unit === "units" ? input[key] : tryText(input[key]))),
    money("benchmark", "current_unit_contribution", guard.current), money("benchmark", "current_contribution", report.currentTotal), money("benchmark", "nonnegative_goal", report.goal),
    row("benchmark", "plan_over_volume_limit", "flag", report.planOverLimit ? 1 : 0),
    ...(["base", "stress"] as const).flatMap((name) => {
      const r = report[name];
      return [money(name, "campaign_unit_contribution", r.unit), row(name, "minimum_campaign_units", "units", r.required ?? ""), row(name, "volume_condition", "status", r.status),
        money(name, "contribution_at_planned_units", r.atPlan), money(name, "contribution_at_limit", r.atCapacity), money(name, "contribution_at_limit_minus_goal", r.deltaAtCap), row(name, "unit_margin_meets_guard_target", "flag", r.meetsMargin ? 1 : 0)];
    }),
  ];
  return `\uFEFF${[head, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
