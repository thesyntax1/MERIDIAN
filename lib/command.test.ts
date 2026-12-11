import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { priority } from "./command/daily";
import { calculateGuard, guardDraft, guardInput, readGuardDraft, type GuardInput } from "./command/guard";
import { readDeskQuery, readReviewLocation } from "./command/input";
import { initialDesk } from "./command/model";
import { commandDay, commandGuardExample, demoChange, demoCommand, demoReview } from "./command/sample";

const locate = (id: string) => ({ key: `recovery:ty:${id}`, to: commandDay, version: 1, linePage: 1, proofPage: 1 });
test("recovery measures different payout stages, not money recovered", () => {
  const d = demoCommand(initialDesk);
  assert.deepEqual(d.recoveryTotals, { cases: 4, comparablePlatform: 4, comparableBank: 3, platformBelow: 1690, bankBelow: 400, missing: 2, rowReview: 2 });
  const a = demoReview(locate("TY-1114-A")).review;
  assert.deepEqual([a.item.expected, a.item.posted, a.item.bank, a.item.platformDelta, a.item.bankDelta, a.item.impact], [81325, 79635, 79235, -1690, -400, 1690]);
  assert.ok(a.orders.includes("TY-61001"));
  assert.equal(a.reasons.reduce((total, group) => total + group.delta, 0), a.item.platformDelta);
  const groups = Object.fromEntries(a.reasons.map(({ label, delta }) => [label, delta]));
  assert.deepEqual(groups, { Refunds: -1200, "Unmatched or incomplete lines": -489, Commission: -1, "Sales after seller discounts": 0, Shipping: 0 });
  assert.ok(a.lines.items.some((line) => line.reference.includes("commission") && line.order === "TY-61001" && line.delta === -1));
  assert.ok(a.lines.items.some((line) => line.reference.includes("Refund") && line.delta === -1200));
  const brief = demoReview(locate("TY-1114-A"), true).brief;
  assert.match(brief, /SYNTHETIC EXAMPLE/); assert.match(brief, /commission.*TY-61001/); assert.match(brief, /statement\.csv record/); assert.match(brief, /No dispute was sent/);
  const equal = demoReview(locate("TY-1116-B")).review;
  assert.equal(equal.item.platformDelta, 0); assert.equal(equal.item.bankDelta, 0); assert.equal(equal.item.unresolvedLines, 2); assert.equal(equal.item.impact, null);
  assert.equal(equal.reasons.reduce((total, row) => total + row.delta, 0), 0);
  assert.deepEqual(demoReview(locate("TY-1118-D")).review.reasons, []);
  const missing = demoReview(locate("TY-1117-C")).review;
  assert.equal(missing.item.bank, null); assert.equal(missing.item.bankDelta, null); assert.match(missing.checks[0], /bank record/);
  assert.throws(() => demoReview(locate("TY-1118-Z")), { status: 404 });
  assert.equal(demoCommand({ ...initialDesk, recoveryFilter: "shortfall" }).recovery.items.length, 1);
});

test("guard computes the campaign example, rounds to integer kuruş and blocks missing or impossible assumptions", () => {
  const r = calculateGuard(commandGuardExample);
  assert.deepEqual([r.gap, r.current, r.campaign, r.period, r.breakEven, r.targetPrice], ["loss", 16300, -4200, -168000, 80122, 91250]);
  assert.equal(calculateGuard({ ...r.input, proposed: 91250 }).gap, "meets_target");
  assert.equal(calculateGuard({ ...r.input, proposed: 91249 }).gap, "below_target");
  assert.equal(calculateGuard({ ...r.input, commission: 10000, returns: 0 }).breakEven, null);
  assert.equal(calculateGuard({ ...r.input, target: 9500 }).targetPrice, null);
  assert.deepEqual(readGuardDraft(guardDraft(commandGuardExample)), commandGuardExample);
  assert.throws(() => readGuardDraft({ ...guardDraft(r.input), cost: "" }), /value missing/);
  assert.throws(() => readGuardDraft({ ...guardDraft(r.input), cost: "2.001" }), /precision/);
  assert.throws(() => guardInput({ ...r.input, commission: 9999, returns: 2 }), /cannot exceed/);
  const base = demoCommand(initialDesk).bases;
  assert.equal(base.find((b) => b.sku === "SKU-T01")?.unitCost, 8125);
  assert.equal(base.find((b) => b.sku === "SKU-T04")?.unitCost, null);
  assert.deepEqual(demoCommand({ ...initialDesk, product: "kanvas canta" }).bases.map((b) => b.sku), ["SKU-T04"]);
});

test("target-price threshold agrees with independent brute force at integer rounding boundaries", () => {
  const scenarios: GuardInput[] = [];
  for (const commission of [0, 41, 1999, 6875, 9777]) for (const cost of [0, 1, 3, 7]) for (const target of [5, 498, 808, 8000]) scenarios.push({
    ...commandGuardExample, current: 201, proposed: 113, cost, commission, target, returns: 0, shipping: 0, other: 0, advertising: 0,
  });
  for (const input of scenarios) {
    const out = calculateGuard(input);
    let exact = null;
    for (let candidate = 1; candidate <= 80_000; candidate++) {
      const ret = (BigInt(candidate) * BigInt(10_000 - input.commission)) / 10_000n;
      if ((ret - BigInt(input.cost)) * 10_000n >= BigInt(candidate * input.target)) { exact = candidate; break; }
    }
    assert.equal(out.targetPrice, exact);
  }
});

test("command tasks score actual dates and user focus, with linked snooze, close and reopen operations", () => {
  const d = demoCommand(initialDesk);
  const row = d.tasks.items.find((t) => t.task.source.type === "recovery")!;
  assert.ok(row);
  assert.equal(priority(row.task, "cash", commandDay).score, row.priority.score + 16);
  assert.ok(priority({ ...row.task, due: "2026-11-20" }, "balanced", commandDay).score > priority({ ...row.task, due: "2026-12-18" }, "balanced", commandDay).score);
  const base = { action: "task", key: row.task.key, fingerprint: row.fingerprint, revision: 0, requestId: randomUUID(), note: "Compare the next statement" } as const;
  const snooze = demoChange({ ...base, until: "2026-11-20", status: "snoozed" }, []).saved;
  assert.equal(demoCommand({ ...initialDesk, taskFilter: "snoozed" }, [snooze]).tasks.items[0].until, "2026-11-20");
  assert.throws(() => demoChange({ ...base, until: commandDay, status: "snoozed" }, []), /snooze date/);
  assert.throws(() => demoChange({ ...base, until: null, status: "done" }, [snooze]), { status: 409 });
  const pin = demoChange({ action: "guard", position: { sku: "SKU-T03", channel: "Trendyol", version: 1, input: commandGuardExample, costSource: "manual" }, revision: 0, requestId: randomUUID() }, []).saved;
  assert.equal(demoCommand(initialDesk, [pin]).tasks.items.find((t) => t.task.key === pin.task.key)?.task.impact, 168000);
});

test("desk filters do not permit duplicate, foreign, or future scope selectors", () => {
  assert.deepEqual(readDeskQuery(new URLSearchParams()), initialDesk);
  for (const query of ["workspace=a", "focus=stock", "product=ab%00cd", "taskPage=1e0", "taskPage=1&taskPage=2"]) assert.throws(() => readDeskQuery(new URLSearchParams(query)), { status: 400 });
  for (const query of ["review=recovery:ty:TY-1114-A&version=1&to=2026-11-19", "review=recovery:ty:wrong%20name&version=1&to=2026-11-18"]) assert.throws(() => readReviewLocation(new URLSearchParams(query), commandDay), { status: 400 });
});
