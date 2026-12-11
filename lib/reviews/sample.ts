import { controlSampleBook } from "../control/sample";
import type { LedgerScope } from "../ledger/contracts";
import { reviewBasis, reviewComparison, reviewEntry } from "./basis";
import { differenceVersion, reviewDifference } from "./difference";
import { differenceCsv } from "./difference-export";
import { reviewEvidenceProbe } from "./evidence";
import { reviewCsv } from "./export";
import { makeRadar } from "./radar";
import { radarResponse } from "./radar-export";
import { radarOptions } from "./radar-location";
import { exampleBankReviewId, exampleEarlyReviewId, exampleLateReviewId, exampleReviewId, exampleWebReviewId, reviewList, reviewOptions } from "./location";
import type { PacketPin } from "./packet-location";
import { ReviewError, type ReviewBasis, type ReviewDetail, type ReviewEvent, type ReviewFile, type ReviewProposal } from "./model";

export const reviewSampleHead = 2;
const actor = "fd170000-0000-4000-8000-000000000001", today = "2026-11-18", head = reviewSampleHead;
const defaultScope = { version: 1, from: "2026-11-12", to: today, channel: "all" } satisfies LedgerScope;
export async function digest(material: string) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return Array.from(new Uint8Array(data), (x) => x.toString(16).padStart(2, "0")).join("");
}
const inspect = async (scope: LedgerScope) => {
  const book = controlSampleBook(scope.version), r = reviewBasis(book, scope);
  return { book, evidence: r.evidence, basis: { ...r.summary, digest: await digest(r.material) } satisfies ReviewBasis };
};
function example(id: string, title: string, time: string, basis: ReviewBasis, note: string, due: string, extra?: Pick<ReviewEvent,"action" | "state" | "note" | "due" | "checkedVersion" | "at">) {
  const { from, to, channel } = basis.scope;
  const file: ReviewFile = { id, title, period: { from, to, channel }, createdAt: time };
  const first: ReviewEvent = { revision: 1, action: "create", state: "open", note, due, at: time, version: basis.scope.version, actor, basis, checkedVersion: null };
  return { file, events: extra ? [{ ...first, ...extra, basis: null, revision: 2 }, first] : [first] };
}
async function examples() {
  const bankScope = { version: 1, from: today, to: today, channel: "Web mağazası" } satisfies LedgerScope;
  const [first, second, third, bankBefore, bankAfter, late, later] = await Promise.all([inspect(defaultScope), inspect({ ...defaultScope, version: 2, from: "2026-11-16", channel: "Web mağazası" }),
    inspect({ version: 1, from: "2026-11-05", to: "2026-11-11", channel: "Trendyol" }), inspect(bankScope), inspect({ ...bankScope, version: 2 }),
    inspect({ version: 1, from: "2026-11-12", to: "2026-11-15", channel: "Trendyol" }),
    inspect({ version: 1, from: "2026-11-12", to: "2026-11-15", channel: "Hepsiburada" })]);
  const bank = example(exampleBankReviewId, "Web · Belgeli sıfır incelemesi", "2026-11-18T05:30:00.000Z", bankBefore.basis,
    "Banka kaydı gözlenmeyen kesime sonradan hangi dayanaklar girdi?", today);
  const adopted: ReviewEvent = { ...bank.events[0], revision: 2, action: "rebase", basis: bankAfter.basis, version: 2, at: "2026-11-18T08:00:00.000Z",
    note: "Yeni banka satırını ve önceki tarihli dağıtım ile ekstreyi dosyaya aldık. Belgeli sıfır, ödeme teyidi değildir." };
  const finished: ReviewEvent = { ...adopted, revision: 3, action: "finish", basis: null, state: "reviewed", due: null, checkedVersion: 2,
    at: "2026-11-18T08:10:00.000Z", note: "İnceleme notu kaydedildi; bu işlem banka ve ekstre arasındaki farkı kapatmaz." };
  return [
    example(exampleReviewId, "Kasım II · Hakediş incelemesi", "2026-11-18T05:00:00.000Z", first.basis, "Ekstre satırları ve banka hareketi aynı kesimde incelenecek.", today,
      { action: "wait", state: "waiting", due: today, checkedVersion: null, at: "2026-11-18T07:30:00.000Z", note: "Web banka kaydını ve eksik maliyet dayanağını bekliyoruz." }),
    example(exampleWebReviewId, "Web · Banka satırını kontrol et", "2026-11-18T10:00:00.000Z", second.basis, "Sıfır kayıtlı banka satırı ve ekstre farkı tekrar kontrol edilecek.", "2026-11-22"),
    example(exampleEarlyReviewId, "Trendyol · İlk dönem notu", "2026-11-12T08:00:00.000Z", third.basis, "İlk dönemde görülen satış ve dağıtım satırları okundu.", "2026-11-13",
      { action: "finish", state: "reviewed", due: null, checkedVersion: 1, at: "2026-11-13T08:15:00.000Z", note: "Okuma tamamlandı. Kaynakların tamlığı veya ödeme teyidi değildir." }),
    { file: bank.file, events: [finished, adopted, ...bank.events] },
    example(exampleLateReviewId, "Trendyol · Maliyet dayanağı bekleniyor", "2026-11-16T06:20:00.000Z", late.basis,
      "Önceki döneme ait maliyet satırları incelenecek.", "2026-11-17", { action: "wait", state: "waiting", due: "2026-11-17", checkedVersion: null,
        at: "2026-11-16T10:00:00.000Z", note: "Kanvas organizer için kayıtlı maliyet dayanağını bekliyoruz." }),
    example("fd190006-0000-4000-8000-000000000006", "Hepsiburada · Sonraki dönem takibi", "2026-11-16T06:45:00.000Z", later.basis,
      "İlk kesimi saklayıp bir sonraki kontrolde aynı dönemi açın.", "2026-11-29"),
  ];
}
let catalogue: ReturnType<typeof examples> | undefined;
function exampleCut(file: Awaited<ReturnType<typeof examples>>[number], revision = file.events[0].revision) {
  const events = file.events.filter((e) => e.revision <= revision);
  if (events[0]?.revision !== revision) throw new ReviewError(404, "Bu örnek revizyon bulunamadı.");
  const basis = events.find((e) => e.basis)?.basis;
  if (!basis) throw new Error("Invalid example basis");
  return { entry: reviewEntry(file.file, events[0]), basis, events };
}
export async function readSamplePins(pins: readonly PacketPin[]) {
  const files = await (catalogue ??= examples());
  return pins.map((pin) => {
    const file = files.find((f) => f.file.id === pin.id);
    if (!file) throw new ReviewError(404, "Örnek paketin bir dosyası bulunamadı. Kısmi paket açılmadı.");
    const { entry, basis } = exampleCut(file, pin.revision);
    return { entry, basis };
  });
}
export async function readRadarSample(q: URLSearchParams) {
  const opts = radarOptions(q), files = await (catalogue ??= examples());
  const input = files.map((f) => ({ entry: reviewEntry(f.file, f.events[0]), basis: f.events.find((e) => e.basis)?.basis ?? null }));
  const model = makeRadar(input, head, today, opts.selection, reviewEvidenceProbe(controlSampleBook(head)));
  return radarResponse(model, opts, { demo: true }, digest);
}
export async function readReviewSample(q: URLSearchParams) {
  const opts = reviewOptions(q, today), files = await (catalogue ??= examples());
  if (opts.kind === "list") return reviewList(files.map((f) => reviewEntry(f.file, f.events[0])), today, opts);
  if (opts.kind === "proposal") {
    if (opts.scope.version > head) throw new ReviewError(404, "Bu örnek defter sürümü bulunamadı.");
    const { basis } = await inspect(opts.scope);
    const existing = files.find((f) => f.file.period.from === opts.scope.from && f.file.period.to === opts.scope.to && f.file.period.channel === opts.scope.channel);
    return { kind: "proposal", today, head, basis, existing: existing?.file.id ?? null, fingerprint: null } satisfies ReviewProposal;
  }
  const file = files.find((f) => f.file.id === opts.id);
  if (!file) throw new ReviewError(404, "Bu örnek kontrol dosyası bulunamadı.");
  const saved = { kind: "detail" as const, ...exampleCut(file, opts.revision) };
  if (opts.kind === "difference") {
    const selected = opts.target;
    let fixed: ReviewBasis | undefined, requested: number;
    if ("version" in selected) requested = selected.version;
    else { fixed = exampleCut(file, selected.revision).basis; requested = fixed.scope.version; }
    const target = differenceVersion(saved.basis, requested);
    if (target > head) throw new ReviewError(404, "Bu örnek defter sürümü bulunamadı.");
    const { view, filtered } = await reviewDifference(controlSampleBook(target), { file: file.file, basis: saved.basis }, target, opts, digest, fixed);
    return opts.format === "csv" ? differenceCsv(view, filtered, { demo: true }) : view;
  }
  if (opts.revision !== undefined) {
    const detail = { ...saved, pinned: true, comparison: null } as const satisfies ReviewDetail;
    return opts.format === "csv" ? { kind: "csv" as const, ...reviewCsv(detail, { demo: true }) } : detail;
  }
  const current = await inspect({ ...saved.basis.scope, version: head });
  return { ...saved, comparison: reviewComparison(current.book, saved.basis, current.basis, current.evidence, ""), pinned: false, today } satisfies ReviewDetail;
}
