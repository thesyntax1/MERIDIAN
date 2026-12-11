import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { addDays, channels } from "./commerce";
import { controlSampleBook } from "./control/sample";
import { readCsv } from "./csv";
import { openBook, type LedgerBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import { keyOf, type LedgerKind, type StoredRow } from "./ledger/model";
import { istanbulDay } from "./purchases/model";
import { reviewBasis } from "./reviews/basis";
import { reviewEvidenceProbe } from "./reviews/evidence";
import { exampleReviewId, reviewParams } from "./reviews/location";
import type { ReviewEntry, ReviewPeriod } from "./reviews/model";
import { makeRadar, needsRadarBook, type RadarInput } from "./reviews/radar";
import { radarResponse } from "./reviews/radar-export";
import { radarHref, radarOptions, radarParams, radarPaths, type RadarFormat, type RadarLocation } from "./reviews/radar-location";
import { readRadarSample, readReviewSample } from "./reviews/sample";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const today = "2026-11-18", at = `${today}T07:00:00.000Z`, boundary = { workspace: "private-one" };
const period: ReviewPeriod = { from: "2026-11-12", to: today, channel: "all" };
const basis = reviewBasis(controlSampleBook(1), { ...period, version: 1 });
const source = (id: number, rest: Partial<ReviewEntry> = {}): RadarInput => {
  const entry = { id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, title: "Çözüm ve İnceleme", period, createdAt: at, state: "open", version: 1, revision: 1, due: today, at, ...rest } satisfies ReviewEntry;
  return { entry, basis: { ...basis.summary, scope: { ...entry.period, version: entry.version }, digest: hash(basis.material) } };
};
const select = (p?: RadarLocation) => radarOptions(radarParams(p));
const exportParams = (format: RadarFormat, stamp: string, p?: RadarLocation) => {
  const q = radarParams(p); q.set("format", format); q.set("stamp", stamp); return q;
};
function stored(kind: LedgerKind, version: number, ...lines: string[]): StoredRow[] {
  return readLedgerPackage([{ kind, name: `${kind}-v${version}.csv`, csv: [ledgerHeaders[kind].join(","), ...lines, ""].join("\n") }]).rows.map((row) => ({ ...row, version }));
}
function compareProbe(before: LedgerBook<StoredRow>, current: LedgerBook<StoredRow>, fixed: number, version: number, ranges: readonly ReviewPeriod[]) {
  const hasChange = reviewEvidenceProbe(current);
  for (const scope of ranges) {
    const old = reviewBasis(before, { ...scope, version: fixed }), next = reviewBasis(current, { ...scope, version });
    const observed = hasChange(scope, fixed);
    assert.equal(observed, old.material !== next.material, JSON.stringify({ scope, fixed, version }));
    assert.equal(observed, next.evidence.some((r) => r.version > fixed));
  }
}

test("indexed radar classifies evidence exactly like the full pinned basis across dates and channels", () => {
  const checks: ReviewPeriod[] = [];
  for (const channel of ["all", ...channels] as const) for (let i = 0; i < 18; i++) for (const span of [0, 1, 4, 10]) {
    const from = addDays("2026-11-04", i), to = addDays(from, span);
    checks.push({ from, to, channel });
  }
  const before = controlSampleBook(1), v2 = controlSampleBook(2);
  compareProbe(before, v2, 1, 2, checks);
  const v3 = openBook([...v2.rows,
    ...stored("statement", 3, "OFF-A,2026-11-15,Trendyol,K-1113,sale,T-C-12,1.00", "OFF-B,2026-11-15,Trendyol,K-1113,sale,T-C-12,-1.00"),
    ...stored("transfer", 3, "AFTER,2026-11-28,Web mağazası,K-1116,1.00")]);
  compareProbe(v2, v3, 2, 3, checks);
  assert.equal(reviewEvidenceProbe(v3)({ from: "2026-11-14", to: "2026-11-14", channel: "Trendyol" }, 2), false, "same batch does not leak a post-cutoff row");
  assert.equal(reviewEvidenceProbe(v3)({ from: "2026-11-15", to: "2026-11-15", channel: "Trendyol" }, 2), true, "zero-net additions still change evidence");
  assert.equal(reviewEvidenceProbe(v3)({ from: "2026-11-15", to: "2026-11-15", channel: "Hepsiburada" }, 2), false, "a shared batch id is not a shared channel");
});

test("lead indicators include late old sources, cost coverage and batch lines outside the period, but not unrelated backfills", () => {
  const scope: ReviewPeriod = { ...period, channel: "Trendyol" };
  const v1 = openBook([
    ...stored("sale", 1, "OLD,2026-11-05,Trendyol,O1,L1,SKU-A,Eski ürün,1,100.00,0.00"),
    ...stored("refund", 1, "REF,2026-11-12,Trendyol,OLD,1,100.00,"),
    ...stored("statement", 1, "ST-X,2026-11-12,Trendyol,K-1,sale,LATE-X,0.00"),
  ]);
  const backfills = [
    stored("sale", 2, "LATE-X,2026-11-11,Trendyol,O2,L1,SKU-B,Ürün,1,10.00,0.00"),
    stored("charge", 2, "COST,2026-11-08,Trendyol,OLD,cogs,21.00,external"),
    stored("transfer", 2, "BANK-X,2026-11-05,Trendyol,K-1,0.00"),
    stored("charge", 2, "UNRELATED,2026-11-05,Trendyol,,advertising,2.00,external"),
  ];
  for (const [n, lines] of backfills.entries()) {
    const v2 = openBook([...v1.rows, ...lines]);
    compareProbe(v1, v2, 1, 2, [scope, { ...scope, channel: "Web mağazası" }]);
    assert.equal(reviewEvidenceProbe(v2)(scope, 1), n !== 3);
  }
});

test("full basis material, summaries and tagged paths stay identical to the released Dayanak Farkı", () => {
  const outcomes = [];
  for (const version of [1, 2]) for (const channel of ["all", ...channels] as const) for (const [from, to] of [["2026-11-05", "2026-11-11"], ["2026-11-12", today], [today, today]]) {
    const r = reviewBasis(controlSampleBook(version), { version, channel, from, to } satisfies LedgerScope);
    outcomes.push([r.summary, r.material, r.tagged.map(({ row, role, batch }) => [keyOf(row.event), role, batch])]);
  }
  assert.equal(hash(JSON.stringify(outcomes)), "a8d85f7f7b0c76697ff22b4cb69eec00abaac6dd6b8938f5882be58dbe63c516");
});

test("query parameters round-trip with independent status/channel filters and reject mixed cuts or export tricks", () => {
  const options = { attention: "unrelated", state: "waiting", channel: "all", q: "  ÇaĞrı  ", page: 2 } as const;
  assert.deepEqual(select(options).selection, { ...options, q: "ÇaĞrı" });
  assert.match(radarHref(boundary, options), /radar=1.*attention=unrelated.*channel=all.*workspace=private-one$/);
  assert.equal(select().selection.channel, "any");
  for (const q of ["radar=0", "radar=1&radar=1", "state=due", "attention=same", "channel=guest", "page=0001", "page=201", "q=%00", `q=${"a".repeat(81)}`,
    "format=csv", "format=ics&stamp=bad", "format=pdf", `stamp=${"2".repeat(64)}`, `id=${exampleReviewId}`, "compareVersion=2", "demo=1", "workspace=private-one", "today=2026-11-18"]) {
    assert.throws(() => radarOptions(new URLSearchParams(q)), { status: 400 }, q);
  }
});

test("Istanbul midnight and day seven split timing separately from evidence, including reviewed files", () => {
  const midnight = istanbulDay(new Date("2026-11-17T21:00:00.000Z"));
  assert.equal(midnight, today); assert.equal(istanbulDay(new Date("2026-11-17T20:59:59.999Z")), "2026-11-17");
  const files = [source(1, { due: "2026-11-17", state: "waiting", version: 2 }), source(2, { due: today, state: "waiting" }),
    source(3, { due: "2026-11-19", period: { ...period, channel: "Hepsiburada" } }), source(4, { due: "2026-11-25", version: 2 }),
    source(5, { due: "2026-11-26", version: 2 }), source(6, { due: today, state: "reviewed" }), { ...source(7, { due: null }), basis: null }];
  const probe = (p: ReviewPeriod) => p.channel === "all";
  const { view, filtered } = makeRadar(files, 2, midnight, select().selection, probe);
  const outcome = filtered.map((r) => [Number(r.id.slice(-3)), r.evidence, r.timing, r.due]);
  assert.deepEqual(outcome, [[2, "changed", "today", today], [6, "changed", "none", null], [7, "unverified", "none", null],
    [1, "same", "overdue", "2026-11-17"], [3, "unrelated", "soon", "2026-11-19"], [4, "same", "soon", "2026-11-25"], [5, "same", "later", "2026-11-26"]]);
  assert.deepEqual(view.counts, { all: 7, changed: 2, overdue: 1, today: 1, soon: 2, unverified: 1, unrelated: 1, quiet: 1 });
  assert.equal(view.calendarCount, 5);
  const filteredToday = makeRadar(files, 2, midnight, select({ attention: "today", state: "waiting", channel: "all", q: "cozum ve inceleme" }).selection, probe).view;
  assert.equal(filteredToday.items.count, 1);
  assert.deepEqual(filteredToday.counts, view.counts);
  assert.equal(makeRadar(files, 2, "2026-11-19", select({ attention: "today" }).selection, probe).view.items.items[0].id, files[2].entry.id);
  assert.equal(needsRadarBook(files, 2), true); assert.equal(needsRadarBook([files[0], files[6]], 2), false);
  const wrongScope = { ...files[0], basis: files[2].basis };
  assert.equal(makeRadar([wrongScope], 2, today, select().selection, probe).filtered[0].evidence, "unverified");
  assert.equal(radarPaths(boundary, filtered[2], 2).proof, null);
});

test("complete safe CSV and all-day calendar are page invariant, filter and view bound", async () => {
  const title = '=Şubat; takip, "kalem" \\ ' + "ğ".repeat(40);
  const files = Array.from({ length: 26 }, (_, i) => source(i, { title, due: "2026-12-31", state: i === 25 ? "reviewed" : "open" }));
  const model = (p?: RadarLocation, day = today) => makeRadar(files, 2, day, select(p).selection, () => true);
  const view = await radarResponse(model(), select(), boundary, hash); assert.ok(view.kind === "radar");
  const page3 = await radarResponse(model({ page: 3 }), select({ page: 3 }), boundary, hash); assert.ok(page3.kind === "radar");
  assert.equal(view.items.items.length, 12); assert.equal(page3.items.items.length, 2); assert.equal(page3.stamp, view.stamp);
  assert.equal(view.calendarCount, 25);
  for (const format of ["csv", "ics"] as const) {
    const out = await radarResponse(model(), radarOptions(exportParams(format, view.stamp)), boundary, hash); assert.ok(out.kind === "radar-export");
    const p3 = radarOptions(exportParams(format, view.stamp, { page: 3 }));
    assert.deepEqual(await radarResponse(model({ page: 3 }), p3, boundary, hash), out);
    await assert.rejects(() => radarResponse(model(), p3, { workspace: "different" }, hash), { status: 409 });
    await assert.rejects(() => radarResponse(model({}, "2026-11-19"), p3, boundary, hash), { status: 409 });
    await assert.rejects(() => radarResponse(model({ state: "waiting" }), radarOptions(exportParams(format, view.stamp, { state: "waiting" })), boundary, hash), { status: 409 });
    if (format === "csv") {
      const [headers, meta, ...rows] = readCsv(out.text);
      assert.ok([meta, ...rows].every((row) => row.length === headers.length));
      assert.equal(rows.length, 26); assert.equal(meta[headers.indexOf("section")], "queue");
      for (const row of rows) {
        const value = (k: string) => row[headers.indexOf(k)];
        assert.equal(value("title"), `'${title}`);
        assert.match(value("difference_path"), /revision=1&compareVersion=2&workspace=private-one$/);
        assert.match(value("radar_path"), /radar=1&workspace=private-one$/);
        if (value("state") === "reviewed") assert.equal(value("followup_on"), "");
      }
    } else {
      assert.ok(out.text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
      const unfolded = out.text.replace(/\r\n /g, ""), events = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? [];
      assert.equal(events.length, 25);
      assert.equal(new Set(events.map((s) => s.match(/^UID:.+/m)?.[0])).size, 25);
      assert.ok(events.every((s) => /^DTSTART;VALUE=DATE:20261231\r?$/m.test(s) && /^DTEND;VALUE=DATE:20270101\r?$/m.test(s) && /\r\nCLASS:PRIVATE\r\n/.test(s)));
      assert.ok(events.every((s) => s.includes('=Şubat\\; takip\\, "kalem" \\\\ ') && s.includes("revision=1&workspace=private-one")));
      assert.doesNotMatch(unfolded, /VALARM|ATTENDEE|ORGANIZER|METHOD:REQUEST|\nNOTE:|000000000025/);
    }
  }
  const empty = select({ q: "yok" }), emptyModel = model({ q: "yok" });
  const none = await radarResponse(emptyModel, empty, boundary, hash); assert.ok(none.kind === "radar" && none.calendarCount === 0);
  await assert.rejects(() => radarResponse(emptyModel, radarOptions(exportParams("ics", none.stamp, { q: "yok" })), boundary, hash), { status: 400 });
});

test("fixed sample offers every active date bucket and resolves an exact changed-proof link", async () => {
  const view = await readRadarSample(radarParams()); assert.ok(view.kind === "radar");
  assert.equal(view.head, 2); assert.equal(view.today, today); assert.equal(view.counts.all, 6);
  assert.deepEqual([view.counts.overdue, view.counts.today, view.counts.soon, view.counts.changed, view.counts.unrelated], [1, 1, 1, 2, 2]);
  for (const row of view.items.items) {
    const r = await readReviewSample(reviewParams({ id: row.id }));
    assert.ok(r.kind === "detail" && !r.pinned); assert.equal(row.evidence, r.comparison.state);
  }
  const row = view.items.items.find((r) => r.id === exampleReviewId)!;
  const path = new URL(radarPaths({ demo: true }, row, view.head).proof!, "https://local.test");
  assert.equal(path.searchParams.get("demo"), "1"); path.searchParams.delete("demo");
  const r = await readReviewSample(path.searchParams);
  assert.ok(r.kind === "difference" && r.state === "changed" && r.items.count === 5 && r.pins.revision === row.revision);
});
