import { exampleBankReviewId, exampleLateReviewId, exampleReviewId } from "../reviews/location";
import { ReviewError } from "../reviews/model";
import { loadReviewPacketSample } from "../reviews/packet-sample";
import { workshopSamples } from "../reviews/workbench-location";
import { meetingExport } from "./export";
import { meetingArchiveExampleId, meetingExampleId, meetingOptions } from "./location";
import { assembleMeeting, resolveAgenda, type MeetingBase, type MeetingEvent } from "./model";
import { meetingList } from "./view";

export const meetingSampleDay = "2026-11-18";
const demo = { demo: true } as const, yesterday = "2026-11-17", createdAt = `${yesterday}T11:00:00.000Z`;
let sample: ReturnType<typeof seed> | undefined;
async function seed() {
  const p = await loadReviewPacketSample(workshopSamples.progress[1]);
  const base: MeetingBase = { id: meetingExampleId, title: "Kasım · Banka ve gider incelemesi", cut: p.cut, seal: p.seal, createdAt };
  const agenda = resolveAgenda(p, [
    { file: exampleBankReviewId, event: { kind: "transfer", channel: "Web mağazası", id: "BK-W15-ZERO" } },
    { file: exampleReviewId }, { file: exampleLateReviewId }, { file: exampleBankReviewId },
  ], yesterday);
  const events: MeetingEvent[] = [
    { revision: 1, action: "create", item: null, note: "Banka gözlemini ve Kasım gider dayanaklarını ayrı gündem maddelerinde okuyalım.", at: createdAt, outcome: null },
    { revision: 2, action: "wait", item: 2, note: "Hakediş satırları için ekstre ekini bekliyoruz.", at: `${yesterday}T13:15:00.000Z`, outcome: { state: "waiting", due: meetingSampleDay } },
    { revision: 3, action: "reschedule", item: 3, note: "Geç maliyet kaydını ayrı kesimde tekrar okuyacağız.", at: `${yesterday}T15:30:00.000Z`, outcome: { state: "open", due: "2026-11-21" } },
    { revision: 4, action: "resolve", item: 4, note: "Belgesiz tutar ve belgeli sıfırı ayrı ifadelerle kaydettik; ödeme teyidi verilmedi.", at: `${meetingSampleDay}T08:20:00.000Z`, outcome: { state: "resolved", due: null } },
  ];
  const old = { ...base, id: meetingArchiveExampleId, title: "Kasım · İlk okuma tutanağı" };
  const oldAgenda = resolveAgenda(p, [{ file: exampleReviewId }], yesterday);
  const oldEvents: MeetingEvent[] = [
    { revision: 1, action: "create", item: null, note: "İlk okumanın sınırını belgeledik.", at: createdAt, outcome: null },
    { revision: 2, action: "resolve", item: 1, note: "İlk okuma tamamlandı; dönemin yeni hareketleri ayrı tutulacak.", at: `${yesterday}T11:15:00.000Z`, outcome: { state: "resolved", due: null } },
    { revision: 3, action: "archive", item: null, note: "Bu kesimin inceleme günlüğünü arşive aldık.", at: `${yesterday}T11:20:00.000Z`, outcome: null },
  ];
  return [{ base, agenda, events }, { base: old, agenda: oldAgenda, events: oldEvents }];
}
export async function readMeetingSample(q: URLSearchParams) {
  const opts = meetingOptions(q), data = await (sample ??= seed().catch((e) => { sample = undefined; throw e; }));
  if (opts.kind === "list") {
    const list = data.map(({ base, agenda, events }) => {
      const d = assembleMeeting(base, agenda, events, meetingSampleDay);
      return { id: d.id, title: d.title, version: d.cut.version, revision: d.revision, state: d.state, at: d.at, items: d.items };
    });
    return meetingList(list, meetingSampleDay, opts.filters);
  }
  const m = data.find((x) => x.base.id === opts.id);
  if (!m || (opts.revision ?? 1) > m.events.length) throw new ReviewError(404, "Bu örnek oturum veya revizyon bulunamadı.");
  const d = assembleMeeting(m.base, m.agenda, opts.revision === undefined ? m.events : m.events.slice(0, opts.revision), opts.revision === undefined ? meetingSampleDay : null);
  return opts.format === "json" ? d : meetingExport(d, demo, opts.format);
}
