import assert from "node:assert/strict";
import { test } from "node:test";
import { briefingFromQueue, briefingLimit, type BriefingDecision } from "./ops/briefing";
import { opsHref, queueLocation, queueMode } from "./ops/location";
import { briefingSampleDay, exampleCase, exampleQueue } from "./ops/sample";

const key = "early_stock:stock:SKU-101";
const workspace = "a9761bb9-24ab-482c-92c5-70227a6be90c";
const fromHref = (href: string) => queueLocation(new URL(href, "https://meridian.example").searchParams);

test("sample briefing retains queue priority and exact signed metrics, not journals or case fingerprints", () => {
  const queue = exampleQueue();
  const view = briefingFromQueue(queue, briefingSampleDay, null, []);
  assert.equal(view.counts.active, 15);
  assert.equal(view.counts.critical, 1);
  assert.deepEqual(view.activeByDomain, { finance: 6, stock: 9, cash: 0, purchase: 0 });
  assert.equal(view.sources.ledgerVersion, 1);
  assert.equal(view.sources.stock?.date, briefingSampleDay);
  assert.equal(view.sources.cash, undefined);
  assert.equal(view.observedAt, null);
  assert.deepEqual(view.priorities.map((item) => item.key), queue.items.items.slice(0, briefingLimit).map((item) => item.finding.key));
  for (const priority of view.priorities) {
    assert.deepEqual(priority.metric, exampleCase(priority.key)?.finding.metric);
    assert.equal("fingerprint" in priority, false);
    assert.equal("action" in priority, false);
  }
  assert.deepEqual(view.decisions, []);
  assert.equal(exampleQueue("resolved", "finance", 7).items.count, 0);
  assert.equal(exampleCase(key)?.finding.key, key, "the sample deep link is independent of the current list");
  assert.equal(exampleCase("early_stock:stock:NOT-THERE"), null);
});

test("decision projection is bounded and drops notes, actors and saved evidence payloads", () => {
  const queue = exampleQueue();
  const rows = Array.from({ length: 9 }, (_, i) => ({ ...queue.items.items[i].finding, revision: 9 - i,
    status: "waiting" as const, createdAt: new Date(Date.UTC(2026, 10, 18, 8, 9 - i)).toISOString(), note: "test-only private note", actor: "owner@example.test" }));
  const view = briefingFromQueue(queue, "2026-11-18", "2026-11-17T22:00:00.000Z", rows);
  const [first] = view.decisions;
  const { key, domain, title, subject, revision, status, createdAt } = rows[0];
  assert.deepEqual(first, { key, domain, title, subject, revision, status, createdAt } satisfies BriefingDecision);
  assert.deepEqual(view.decisions.map((item) => item.revision), [9, 8, 7, 6, 5]);
  assert.doesNotMatch(JSON.stringify(view), /private note|owner@example\.test/);
});

test("case links round-trip, keep list filters separate and never substitute another workspace or demo", () => {
  const demo = fromHref(`${opsHref({ demo: true, caseKey: key, domain: "finance" })}&filter=retired&page=91`);
  assert.deepEqual(demo, { demo: true, caseKey: key, domain: "finance", filter: "retired", page: 91, workspace: null, invalid: false });
  assert.equal(queueMode(demo, workspace, true), "demo");
  const own = fromHref(opsHref({ workspace, caseKey: key }));
  assert.deepEqual(own, { demo: false, workspace, caseKey: key, domain: "all", filter: "active", page: 1, invalid: false });
  assert.equal(queueMode(own, undefined, false), "loading");
  assert.equal(queueMode(own, workspace, true), "private");
  assert.equal(queueMode(own, "other-workspace", true), "mismatch");
  assert.equal(queueMode(own, undefined, true), "mismatch");
  assert.equal(queueMode(fromHref(opsHref()), workspace, true), "private");
  assert.equal(queueMode(fromHref(opsHref()), undefined, true), "demo");
});

test("malformed scopes fail closed while invalid list options restore safe defaults", () => {
  const href = opsHref({ workspace, caseKey: key });
  for (const url of [opsHref({ caseKey: key }), `${href}&demo=1`, `${href}&case=${key}`, `${href}&workspace=${workspace}`, "/operasyon-merkezi?demo=0", "/operasyon-merkezi?workspace=", "/operasyon-merkezi?demo=1&case=%2F..%2F"])
    assert.equal(queueMode(fromHref(url), workspace, true), "invalid", url);
  assert.deepEqual(fromHref("/operasyon-merkezi?domain=unknown&filter=done&page=100000"), fromHref(opsHref()));
});
