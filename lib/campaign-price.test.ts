import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateCampaignPrice, campaignPriceCsv, readPriceTrialDraft } from "./command/campaign-price";
import { calculateGuard, firstGuardMarginPrice, type GuardInput } from "./command/guard";
import { commandGuardExample } from "./command/sample";
import { calculateVolumeHurdle, exampleHurdle, readHurdleDraft } from "./command/volume-hurdle";
import { readCsv } from "./csv";
import { priceLimits } from "./decision/price";

const sample = () => calculateVolumeHurdle(calculateGuard({ ...commandGuardExample, proposed: 90000 }), readHurdleDraft(exampleHurdle));
const clean: GuardInput = { current: 6, proposed: 6, units: 1, cost: 0, shipping: 0, advertising: 0, other: 0, commission: 0, returns: 0, target: 0 };
const volumeAt = (guard: Partial<GuardInput> = {}, terms = { baseline: 1, capacity: 10, setup: 0, stressCost: 0 }) => calculateVolumeHurdle(calculateGuard({ ...clean, ...guard }), terms);
const none = { baseline: 0, capacity: 10, setup: 0, stressCost: 0 };

test("the checked volume can be inverted without changing either the Guard check or the no-campaign benchmark", () => {
  const volume = sample(), frozen = structuredClone(volume);
  const result = calculateCampaignPrice(volume, { units: 90, ceiling: 92000 });
  assert.equal(result.volume, volume);
  assert.equal(result.requiredUnit, 7523);
  assert.deepEqual([result.base.contribution, result.base.joint], [{ price: 89297, status: "within_ceiling" }, { price: 91250, status: "within_ceiling" }]);
  assert.deepEqual([result.stress.contribution, result.stress.joint], [{ price: 90516, status: "within_ceiling" }, { price: 92640, status: "above_ceiling" }]);
  assert.deepEqual(result.stress.atChecked, { unit: 7100, total: 614000, delta: -38000, meetsMargin: false });
  assert.deepEqual(result.stress.atCeiling, { unit: 8740, total: 761600, delta: 109600, meetsMargin: false });
  const atLimit = calculateCampaignPrice(volume, { units: 90, ceiling: 92640 });
  assert.equal(atLimit.stress.joint.status, "within_ceiling");
  assert.equal(atLimit.stress.atCeiling.meetsMargin, true);
  const oneLess = calculateCampaignPrice(volume, { units: 90, ceiling: 92639 });
  assert.equal(oneLess.stress.atCeiling.meetsMargin, false);
  assert.equal(oneLess.stress.joint.status, "above_ceiling");
  assert.equal(calculateCampaignPrice(volume, { units: 90, ceiling: 90516 }).stress.atCeiling.delta, 70);
  assert.equal(calculateCampaignPrice(volume, { units: 90, ceiling: 90515 }).stress.atCeiling.delta, -20);
  assert.ok(calculateCampaignPrice(volume, { units: 40, ceiling: 100000 }).stress.contribution.price! > result.stress.contribution.price!);
  assert.deepEqual(volume, frozen);
});

test("a higher price can fail the exact unit margin; taking the max of independent minimums is not sufficient", () => {
  const volume = volumeAt({ commission: 2500, target: 7500 });
  assert.equal(volume.goal, 4);
  assert.equal(volume.guard.targetPrice, 4);
  const result = calculateCampaignPrice(volume, { units: 1, ceiling: 7 });
  assert.equal(result.base.contribution.price, 6);
  assert.deepEqual(result.base.joint, { price: 8, status: "above_ceiling" });
  const stillFits = calculateCampaignPrice(volume, { units: 1, ceiling: 9 });
  assert.deepEqual(stillFits.stress.joint, { price: 8, status: "within_ceiling" });
  assert.equal(stillFits.stress.atCeiling.meetsMargin, false);
  assert.equal(calculateCampaignPrice(volume, { units: 1, ceiling: 8 }).stress.atCeiling.meetsMargin, true);
  // Zero room and no costs may require testing almost a whole rounding cycle at a large lower bound.
  assert.equal(firstGuardMarginPrice(0, 9999, 9999, 99_990_001), 100_000_000);
});

test("zero goals, 100% deductions and impossible margin are distinct from a price above the ceiling", () => {
  const empty = calculateCampaignPrice(volumeAt({ commission: 6500, returns: 3500 }, { ...none, stressCost: 1 }), { units: 1, ceiling: 1 });
  assert.deepEqual(empty.base.contribution, { price: 1, status: "within_ceiling" });
  assert.deepEqual(empty.base.joint, empty.base.contribution);
  assert.equal(empty.base.atCeiling.total, 0);
  assert.deepEqual(empty.stress.contribution, { price: null, status: "no_retention" });
  const highTarget = calculateCampaignPrice(volumeAt({ commission: 5000, target: 5001 }, none), { units: 2, ceiling: 100 });
  assert.equal(highTarget.stress.contribution.price, 1);
  assert.deepEqual(highTarget.stress.joint, { price: null, status: "margin_unreachable" });
  const fixed = calculateCampaignPrice(volumeAt({ commission: 5000, target: 5000, cost: 9 }, none), { units: 2, ceiling: 100 });
  assert.equal(fixed.volume.goal, 0);
  assert.equal(fixed.base.contribution.price, 18);
  assert.equal(fixed.base.joint.status, "margin_unreachable");
  const loss = calculateCampaignPrice(volumeAt({ cost: 9 }, { ...none, baseline: 3, setup: 5 }), { units: 2, ceiling: 13 });
  assert.deepEqual([loss.volume.currentTotal, loss.volume.goal, loss.requiredUnit, loss.stress.contribution.price], [-9, 0, 3, 12]);
});

test("unattainable contribution and margin at the model boundary never overflow or return a fabricated price", () => {
  const maximum = priceLimits.unitCents, units = priceLimits.units;
  const huge = volumeAt({ current: maximum, units }, { capacity: units, baseline: units, setup: priceLimits.periodCents, stressCost: maximum });
  const t = calculateCampaignPrice(huge, { units: 1, ceiling: maximum });
  assert.equal(t.requiredUnit, 10_010_000_000_000);
  assert.deepEqual(t.base.contribution, { price: null, status: "outside_model" });
  assert.equal(t.stress.atCeiling.total, -priceLimits.periodCents);
  const marginOnly = calculateCampaignPrice(volumeAt({ cost: maximum, target: 1 }, none), { units: 1, ceiling: maximum });
  assert.deepEqual(marginOnly.base.contribution, { price: maximum, status: "within_ceiling" });
  assert.deepEqual(marginOnly.base.joint, { price: null, status: "outside_model" });
});

test("price thresholds agree with an independent enumeration on a small integer price grid", () => {
  const ceiling = 331;
  for (const commission of [0, 99, 1501, 2500, 3301, 9899, 9900]) for (const target of [0, 1, 100, 2045, 5000, 7500, 9900]) for (const cost of [0, 1, 9, 70]) for (const units of [1, 3, 11]) {
    const guard = { ...clean, current: 91, proposed: 85, commission, returns: 100, cost, target };
    const setup = units === 3 ? 0 : 11, baseline = units === 1 ? 0 : 8, stressCost = cost === 1 ? 1 : 4;
    const volume = volumeAt(guard, { baseline, capacity: 11, setup, stressCost });
    const result = calculateCampaignPrice(volume, { units, ceiling });
    const unit = (p: number, extra: number) => p - Math.ceil(p * (commission + 100) / 10_000) - cost - extra;
    const goal = Math.max(0, baseline * unit(guard.current, 0));
    assert.equal(result.volume.goal, goal);
    for (const name of ["base", "stress"] as const) {
      const extra = name === "stress" ? stressCost : 0, t = result[name];
      let first: number | null = null, joint: number | null = null;
      for (let p = 1; p <= ceiling; p++) {
        const u = unit(p, extra);
        if (u * units - setup < goal) continue;
        first ??= p;
        if (u * 10_000 >= p * target) { joint = p; break; }
      }
      assert.equal(t.contribution.status === "within_ceiling" ? t.contribution.price : null, first);
      assert.equal(t.joint.status === "within_ceiling" ? t.joint.price : null, joint);
      assert.equal(t.atCeiling.unit, unit(ceiling, extra));
      assert.equal(t.atCeiling.delta, unit(ceiling, extra) * units - setup - goal);
      if (t.joint.price !== null) {
        const p = t.joint.price, u = unit(p, extra);
        assert.ok(u * units - setup >= goal && u * 10_000 >= p * target);
        if (name === "stress") assert.ok(unit(p, 0) * units - setup >= goal && unit(p, 0) * 10_000 >= p * target);
      }
    }
  }
});

test("fixed quantities and price ceilings must be intentional and inside the checked bounds", () => {
  const valid = { units: "90", ceiling: "920,01" };
  assert.deepEqual(readPriceTrialDraft(valid), { units: 90, ceiling: 92001 });
  for (const units of ["", "0", "-1", "1.1", "1e2", "100001"]) assert.throws(() => readPriceTrialDraft({ ...valid, units }));
  for (const ceiling of ["", "0.00", "-12", "12.001", "1e5", "1000000.01"]) assert.throws(() => readPriceTrialDraft({ ...valid, ceiling }));
  assert.throws(() => calculateCampaignPrice(sample(), { units: 91, ceiling: 92000 }), /exceeds the checked volume limit/);
  const zero = volumeAt({}, { ...none, capacity: 0 });
  assert.throws(() => calculateCampaignPrice(zero, { units: 1, ceiling: 1 }), /positive volume limit/);
  assert.throws(() => calculateCampaignPrice(sample(), { units: 90, ceiling: 92000.1 }), /positive price within/);
});

test("price CSV binds the new inputs and both constraints to the original Guard, volume and cost basis", () => {
  const basis = { source: "private", ledgerVersion: 4, sku: '=VALUE("123")', channel: "Trendyol", cost: "ledger", from: "2026-11-01", to: "2026-11-18" } as const;
  const trial = calculateCampaignPrice(sample(), { units: 90, ceiling: 92000 });
  const csv = campaignPriceCsv(trial, basis);
  assert.ok(csv.startsWith("\uFEFF"));
  const [head, ...rows] = readCsv(csv);
  assert.ok(rows.every((r) => r.length === head.length && r[0] === "private" && r[4] === "4" && r[5] === "'" + basis.sku && r[7] === "ledger" && r[9] === basis.to));
  const get = (section: string, metric: string) => rows.find((r) => r[10] === section && r[11] === metric)?.[13];
  assert.equal(get("guard_input", "proposed"), "900.00");
  assert.equal(get("guard_input", "target"), "10.00");
  assert.equal(get("volume_input", "setup"), "250.00");
  assert.equal(get("price_input", "fixed_campaign_units"), "90");
  assert.equal(get("price_input", "ceiling_after_discounts"), "920.00");
  assert.equal(get("stress", "first_price_for_contribution"), "905.16");
  assert.equal(get("stress", "first_price_for_contribution_and_margin"), "926.40");
  assert.equal(get("stress", "joint_price_status"), "above_ceiling");
  assert.equal(get("stress", "ceiling_total_after_setup"), "7616.00");
  const impossible = calculateCampaignPrice(volumeAt({ commission: 5000, target: 6000 }, none), { units: 1, ceiling: 1 });
  assert.match(campaignPriceCsv(impossible, { source: "synthetic", cost: "manual", ledgerVersion: 1 }), /stress,first_price_for_contribution_and_margin,TRY,\r\n/);
});
