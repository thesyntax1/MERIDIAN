import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { calculateGuard, type GuardInput } from "./command/guard";
import { commandGuardExample } from "./command/sample";
import { blankHurdle, calculateVolumeHurdle, exampleHurdle, readHurdleDraft, volumeHurdleCsv } from "./command/volume-hurdle";
import { priceLimits } from "./decision/price";

const volumeExample = readHurdleDraft(exampleHurdle);
const improved = { ...commandGuardExample, proposed: 90000 };
const noCosts: GuardInput = { current: 2, proposed: 1, units: 2, cost: 0, shipping: 0, advertising: 0, other: 0, commission: 0, returns: 0, target: 0 };

test("campaign volume preserves the current total after setup and distinguishes a feasible base from stress above the cap", () => {
  const guard = calculateGuard(improved);
  const r = calculateVolumeHurdle(guard, volumeExample);
  assert.equal(r.guard, guard);
  assert.deepEqual([r.currentTotal, r.goal, r.planOverLimit], [652000, 652000, false]);
  assert.deepEqual(r.base, { unit: 8100, required: 84, status: "within_capacity", atPlan: 299000, atCapacity: 704000, deltaAtCap: 52000, meetsMargin: false });
  assert.deepEqual(r.stress, { unit: 7100, required: 96, status: "over_capacity", atPlan: 259000, atCapacity: 614000, deltaAtCap: -38000, meetsMargin: false });
  assert.equal(guard.gap, "below_target", "reaching the total cannot change the unit margin");
});

test("negative units cannot be rescued with volume including when the no-campaign total is negative", () => {
  const original = calculateVolumeHurdle(calculateGuard(commandGuardExample), volumeExample);
  assert.deepEqual([original.base.required, original.base.status, original.base.atPlan, original.stress.atPlan], [null, "negative_unit", -193000, -233000]);
  const bothNegative = calculateGuard({ ...noCosts, cost: 3 });
  const r = calculateVolumeHurdle(bothNegative, { baseline: 4, capacity: 100, setup: 0, stressCost: 0 });
  assert.deepEqual([r.currentTotal, r.goal, r.base.required, r.stress.required], [-4, 0, null, null]);
});

test("zero contribution can meet only the zero requirement at a positive quantity, with a zero cap never treated as a launch", () => {
  const flat = calculateGuard({ ...noCosts, current: 1, cost: 1 });
  const v = { baseline: 0, capacity: 1, setup: 0, stressCost: 1 };
  const r = calculateVolumeHurdle(flat, v);
  assert.deepEqual([r.base.required, r.base.status, r.base.atCapacity, r.stress.required, r.planOverLimit], [1, "within_capacity", 0, null, true]);
  assert.equal(calculateVolumeHurdle(flat, { ...v, setup: 1 }).base.status, "flat_unit");
  const empty = calculateVolumeHurdle(flat, { ...v, capacity: 0 });
  assert.deepEqual([empty.base.required, empty.base.status, empty.base.atCapacity, empty.base.deltaAtCap], [1, "over_capacity", null, null]);
  const plus = calculateVolumeHurdle(calculateGuard(noCosts), { ...v, baseline: 4, capacity: 9, setup: 1, stressCost: 0 });
  assert.deepEqual([plus.base.required, plus.base.deltaAtCap], [9, 0], "exact equality with goal at the cap qualifies");
});

test("volume hurdle matches whole-unit exhaustive checks across fee rounding, per-unit costs and setup cost", () => {
  for (const proposed of [1, 23, 39, 61, 99, 120]) for (const commission of [0, 1299, 6000]) for (const setup of [0, 1, 23]) {
    const campaign = { ...noCosts, current: 98, proposed, commission, returns: 201, cost: 9, shipping: 2, advertising: 4, other: 5, units: 8, target: 1000 };
    const input = { baseline: 7, capacity: 21, setup, stressCost: 5 };
    const check = calculateVolumeHurdle(calculateGuard(campaign), input);
    const retained = (price: number) => price - Math.ceil(price * (commission + 201) / 10_000) - 20;
    const goal = Math.max(0, retained(campaign.current) * input.baseline);
    assert.equal(check.goal, goal);
    for (const [track, extra] of [[check.base, 0], [check.stress, input.stressCost]] as const) {
      const unit = retained(proposed) - extra;
      let first: number | null = null;
      // Under these independently chosen bounds, any reachable minimum is <= 800.
      for (let q = 1; q <= 800; q++) if (q * unit - setup >= goal) { first = q; break; }
      assert.equal(track.required, first);
      assert.equal(track.status === "within_capacity", first !== null && first <= input.capacity);
      assert.equal(track.meetsMargin, unit * 10_000 >= proposed * 1000);
    }
  }
});

test("volume beyond the model limit is flagged without capping the exact hurdle", () => {
  const guard = calculateGuard({ ...noCosts, current: priceLimits.unitCents, units: priceLimits.units });
  const r = calculateVolumeHurdle(guard, { baseline: priceLimits.units, capacity: priceLimits.units, setup: priceLimits.periodCents, stressCost: 0 });
  assert.equal(r.base.required, 10_010_000_000_000);
  assert.equal(r.base.status, "outside_model");
  assert.ok(Number.isSafeInteger(r.base.required));
});

test("volume inputs reject missing, rounded, negative and out-of-bounds values", () => {
  assert.throws(() => readHurdleDraft(blankHurdle), /Units without campaign is missing/);
  assert.throws(() => readHurdleDraft({ ...exampleHurdle, setup: "0.001" }), /two decimal places/);
  assert.throws(() => readHurdleDraft({ ...exampleHurdle, stressCost: "-5" }), /nonnegative/);
  assert.throws(() => readHurdleDraft({ ...exampleHurdle, capacity: "1e3" }), /whole number/);
  assert.throws(() => readHurdleDraft({ ...exampleHurdle, capacity: "100001" }), /model limit/);
  assert.throws(() => readHurdleDraft({ ...exampleHurdle, setup: "100000000.01" }), /model limit/);
  assert.throws(() => calculateVolumeHurdle(calculateGuard(improved), { ...volumeExample, setup: 0.1 }), /model limit/);
  assert.deepEqual(readHurdleDraft({ baseline: "0", capacity: "0", setup: "0,05", stressCost: "0" }), { baseline: 0, capacity: 0, setup: 5, stressCost: 0 });
});

test("explicit CSV records the original guard, volume assumptions, source basis and both outcomes", () => {
  const result = calculateVolumeHurdle(calculateGuard(improved), volumeExample);
  const [header, ...rows] = readCsv(volumeHurdleCsv(result, { source: "private", sku: "SKU-1", channel: "Trendyol", cost: "ledger", ledgerVersion: 2, from: "2026-11-01", to: "2026-11-18" }));
  assert.equal(header.length, 13);
  assert.ok(rows.every((r) => r.length === header.length && r[0] === "private" && r[3] === "2" && r[6] === "ledger" && r[8] === "2026-11-18"));
  const metric = (section: string, name: string) => rows.find((r) => r[9] === section && r[10] === name)?.[12];
  assert.equal(metric("guard_input", "commission"), "14.00");
  assert.equal(metric("volume_input", "stressCost"), "10.00");
  assert.equal(metric("base", "minimum_campaign_units"), "84");
  assert.equal(metric("stress", "contribution_at_limit_minus_goal"), "-380.00");
  assert.ok(readCsv(volumeHurdleCsv(result, { source: "synthetic", ledgerVersion: 0, sku: "=formula", cost: "manual" }))[1][4].startsWith("'="));
});
