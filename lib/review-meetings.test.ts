import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { meetingExport } from "./meetings/export";
import { agendaHref, meetingDraft, meetingDraftHref, meetingExampleId, meetingOptions } from "./meetings/location";
import { assembleMeeting, meetingLimits, nextMeetingEvent, readMeetingCommand, resolveAgenda, type AgendaRef, type MeetingDetail, type MeetingUpdate } from "./meetings/model";
import { meetingSampleDay as day, readMeetingSample } from "./meetings/sample";
import { itemTiming, meetingList } from "./meetings/view";
import { exampleBankReviewId, exampleReviewId } from "./reviews/location";
import { loadReviewPacketSample } from "./reviews/packet-sample";
import { workshopSamples } from "./reviews/workbench-location";

const demo = { demo: true } as const, workspace = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000099", date = "2026-11-18";
const cut = workshopSamples.progress[1], seal = "0".repeat(64);
const event = { kind: "transfer", channel: "Web mağazası", id: "BK-W15-ZERO" } as const;
const refs: AgendaRef[] = [{ file: exampleBankReviewId, event }, { file: exampleReviewId }];
const seed = { action: "create", requestId, source: { ...cut, seal }, refs, title: "Kasım teyit masası", note: "Ayrı tarihli takip oluştur.\r\nSabit kesim.", due: date, confirm: true };
const link = (s: string) => new URL(s, "https://sample.test");
const read = async (n?: number) => { const q = new URLSearchParams({ id: meetingExampleId }); if (n) q.set("revision", String(n)); const d = await readMeetingSample(q); assert.equal(d.kind, "meeting"); return d; };

test("meeting commands accept canonical refs, reject ambiguous or oversized money/source data, and scope draft URLs", () => {
  const c = readMeetingCommand(seed);
  assert.ok(c.action === "create");
  assert.ok(c.note.includes("\n") && !c.note.includes("\r"));
  assert.deepEqual(readMeetingCommand({ ...seed, source: { ...seed.source, pins: [...cut.pins].reverse() }, refs: [...refs].reverse() }), c);
  assert.deepEqual(meetingDraft(link(meetingDraftHref({ workspace }, cut)).searchParams), { boundary: { workspace }, cut: c.source.cut });
  for (const value of [
    { ...seed, confirm: false }, { ...seed, refs: [] }, { ...seed, refs: Array.from({ length: 13 }, () => refs[0]) }, { ...seed, refs: [refs[0], refs[0]] },
    { ...seed, title: "Geçersiz\u202e yön" }, { ...seed, note: "   kısa  " }, { ...seed, source: { ...seed.source, uri: "https://outside.test" } }, { ...seed, source: { ...seed.source, version: "2" } },
    { ...seed, refs: [{ ...refs[0], page: 9 }] }, { ...seed, refs: [{ file: exampleBankReviewId, event: { ...event, channel: "all" } }] },
    { ...seed, due: "2026-02-30" }, { action: "resolve", requestId, id: meetingExampleId, revision: 4, item: 13, note: "Bu madde mevcut değil." },
  ]) assert.throws(() => readMeetingCommand(value), { status: 400 });
  for (const q of ["draft=2", "draft=1&demo=1", "draft=1&workspace=bad", `${link(meetingDraftHref(demo, cut)).searchParams}&q=x`, `${link(meetingDraftHref(demo, cut)).searchParams}&workspace=${workspace}`]) assert.throws(() => meetingDraft(new URLSearchParams(q)));
  for (const q of ["page=0", "page=9", "demo=1", `id=${meetingExampleId}&format=txt`, `id=${meetingExampleId}&state=active`, `id=${meetingExampleId}&revision=1&revision=2`])
    assert.throws(() => meetingOptions(new URLSearchParams(q)), { status: 400 });
});

test("agenda is resolved from the exact packet edge; same event can be tracked under two different files", async () => {
  const p = await loadReviewPacketSample(cut), row = p.records.find((r) => r.id === event.id)!;
  assert.equal(row.uses.length, 2);
  const chosen = row.uses.map((r) => ({ file: p.files[r.file - 1].entry.id, event }));
  const resolved = resolveAgenda(p, [...chosen, { file: exampleBankReviewId }], date);
  assert.equal(new Set(resolved.slice(0, 2).map((a) => a.pin.id)).size, 2);
  assert.deepEqual(resolved.slice(0, 2).map((a) => a.proof?.origin), [row.origin, row.origin]);
  assert.equal(resolved[2].proof, null);
  assert.match(agendaHref(demo, p, resolved[0]), /compareVersion=2.*#dayanak-kaydi-transfer-2-BK-W15-ZERO$/);
  const unbound = p.files.find((f) => !row.uses.some((u) => u.file === f.number))!;
  assert.throws(() => resolveAgenda(p, [{ file: unbound.entry.id, event }], date), { status: 404 });
  assert.throws(() => resolveAgenda(p, [{ file: workspace }], date), { status: 404 });
  assert.throws(() => resolveAgenda(p, [{ ...chosen[0], event: { ...event, channel: "Trendyol" } }], date), { status: 404 });
});

test("state transitions reserve enough revisions to resolve remaining items and archive", async () => {
  const d = await read(), base = { id: d.id, requestId, revision: d.revision, note: "Dayanak belgesi incelendi." };
  function outcome(action: string, item: number, date?: string, current = d) {
    const payload = { action, item, ...base, revision: current.revision, ...(date ? { due: date } : {}) };
    return nextMeetingEvent(current, readMeetingCommand(payload) as MeetingUpdate, day).outcome;
  }
  assert.deepEqual(outcome("wait", 1, "2026-11-19"), { state: "waiting", due: "2026-11-19" });
  assert.deepEqual(outcome("resolve", 2), { state: "resolved", due: null });
  assert.deepEqual(outcome("note", 4), { state: "resolved", due: null });
  assert.deepEqual(outcome("reopen", 4, "2026-11-19"), { state: "open", due: "2026-11-19" });
  assert.throws(() => outcome("resolve", 4), { status: 409 });
  assert.throws(() => outcome("wait", 1, "2026-11-17"), { status: 400 });
  assert.throws(() => outcome("wait", 1, "2027-02-17"), { status: 400 });
  const archive = readMeetingCommand({ action: "archive", ...base, confirm: true }) as MeetingUpdate;
  assert.throws(() => nextMeetingEvent(d, archive, day), /açık gündem/);
  assert.throws(() => nextMeetingEvent(d, { ...archive, revision: 1 }, day), /revizyonu değişti/);
  const limited = { ...d, revision: meetingLimits.revisions - 4 };
  assert.throws(() => outcome("note", 1, undefined, limited), /yer açık kararlar/);
  assert.equal(outcome("resolve", 1, undefined, limited)?.state, "resolved");
  const closed: MeetingDetail = { ...d, state: "archived" };
  assert.throws(() => outcome("note", 1, undefined, closed), { status: 409 });
  assert.throws(() => assembleMeeting(d, d.items, [d.events[0]], "2026-12-01"), /Incomplete meeting history/);
});

test("sample list counts deadlines per agenda item including overlaps, and stable agenda exports keep notes out of CSV/ICS", async () => {
  const d = await read(), r1 = await read(1), r4 = await read(4);
  assert.deepEqual([r1.items.map((a) => a.due), r1.events.length, r4.today], [Array(4).fill("2026-11-17"), 1, null]);
  const list = await readMeetingSample(new URLSearchParams()); assert.ok(list.kind === "meetings");
  assert.deepEqual(list.counts, { active: 1, archived: 1, openItems: 3, overdue: 1, today: 1, soon: 1 });
  for (const attention of ["overdue", "today", "soon"]) {
    const rows = await readMeetingSample(new URLSearchParams({ attention, q: "KASIM" })); assert.ok(rows.kind === "meetings");
    assert.deepEqual(rows.items.items.map((x) => x.id), [d.id]);
  }
  const rows = Array.from({ length: 22 }, (_, i) => ({ id: `id-${i}`, title: `Örnek ${i}`, version: 2, revision: 1, state: "active" as const, at: d.at, items: d.items }));
  const page = meetingList(rows, day, { q: "ornek", page: 3, state: "all", attention: "today" });
  assert.deepEqual([page.items.count, page.items.items.length], [22, 2]);
  assert.equal(itemTiming("2026-11-25", day), "soon"); assert.equal(itemTiming("2026-11-26", day), "later");
  assert.throws(() => meetingExport(d, demo, "txt"), { status: 400 });
  const txt = meetingExport(r4, demo, "txt"), csv = meetingExport(r4, demo, "csv"), ics = meetingExport(r4, demo, "ics");
  assert.match(txt.text, /ekstre ekini bekliyoruz/);
  assert.match(txt.text, /muhasebe kapanışı/);
  assert.match(txt.text, /compareVersion=2.*#dayanak-kaydi-transfer/);
  assert.equal(readCsv(csv.text).length, 5); assert.doesNotMatch(csv.text, /ekstre ekini/);
  assert.doesNotMatch(ics.text, /ekstre ekini/);
  assert.equal(ics.text.match(/BEGIN:VEVENT/g)?.length, 3);
  assert.match(ics.text, /DTSTART;VALUE=DATE:20261117\r\nDTEND;VALUE=DATE:20261118/);
  assert.match(ics.text, /UID:review-meeting-.*-1@meridian\.local/);
  assert.ok(ics.text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
});
