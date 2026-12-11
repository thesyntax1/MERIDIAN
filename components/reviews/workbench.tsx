"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowDownToLine, ArrowLeftRight, FlaskConical, FolderInput, GitCompareArrows, LockKeyhole, NotebookText, ShieldCheck, X } from "lucide-react";
import { comparePackets, PacketCompareError } from "@/lib/reviews/packet-compare";
import { archiveLimits, PacketArchiveError } from "@/lib/reviews/packet-archive";
import { packetApi, packetHome, packetParams } from "@/lib/reviews/packet-location";
import { matchSourcePacket, verifyPacketZip } from "@/lib/reviews/packet-verify";
import { readPacketCandidate, workshopSamples, type PacketCandidate } from "@/lib/reviews/workbench-location";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient, WorkspaceRequestError } from "../workspace-client";
import { ArchiveSlot, slotVerification, type ArchiveSlotState, type WorkshopSide } from "./archive-slot";
import { WorkshopComparison } from "./workbench-compare";

const sides = ["A", "B"] as const;
type Slots = Record<WorkshopSide, ArchiveSlotState | null>;
type Job = { task: AbortController; owner?: string };
type Jobs = Record<WorkshopSide, Job | null>;
const blank: Slots = { A: null, B: null };
const readable = (value: unknown) => value instanceof PacketArchiveError || value instanceof WorkspaceRequestError ? value.message : "ZIP şu anda okunamadı. Dosyayı kontrol edip yeniden deneyin.";
const shownName = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, "�").slice(0, 140);

async function readCanonical(candidate: PacketCandidate, workspace: string | undefined, invalidate: (id: string) => void, signal: AbortSignal) {
  if (candidate.boundary.demo) {
    const { workshopDemoZip } = await import("@/lib/reviews/workbench-sample");
    signal.throwIfAborted();
    return (await workshopDemoZip(candidate.cut)).bytes;
  }
  if (!workspace || candidate.boundary.workspace !== workspace) throw new WorkspaceRequestError(401, "Bu özel paketin çalışma alanında oturum açın.");
  const q = packetParams(candidate.cut); q.set("format", "zip");
  const response = await scopedClient(workspace, invalidate)(`${packetApi}?${q}`, { signal });
  if (response.headers.get("content-type")?.split(";")[0] !== "application/zip") throw new PacketArchiveError("zip", "Sabit kaynak ZIP biçiminde okunamadı.");
  const blob = await response.blob();
  if (blob.size > archiveLimits.zip) throw new PacketArchiveError("size", "Sabit kaynak 16 MiB ZIP sınırını aşıyor.");
  signal.throwIfAborted();
  return new Uint8Array(await blob.arrayBuffer());
}

function useArchives(workspace: string | undefined, invalidate: (id: string) => void) {
  const [slots, setSlots] = useState<Slots>(blank), jobs = useRef<Jobs>({ A: null, B: null });
  useEffect(() => () => { for (const side of sides) jobs.current[side]?.task.abort(); }, []);
  useEffect(() => {
    for (const side of sides) {
      const j = jobs.current[side];
      if (j?.owner && j.owner !== workspace) { j.task.abort(); jobs.current[side] = null; }
    }
    setSlots((prev) => {
      const scoped = (slot: ArchiveSlotState | null) => slot?.owner && slot.owner !== workspace ? null
        : slot?.kind === "ready" && slot.source && slot.packet.manifest.boundary.workspace && slot.packet.manifest.boundary.workspace !== workspace ? { ...slot, source: undefined } : slot;
      const A = scoped(prev.A), B = scoped(prev.B);
      return A === prev.A && B === prev.B ? prev : { A, B };
    });
  }, [workspace]);
  const visible = (state: ArchiveSlotState | null) => state?.owner && state.owner !== workspace ? null : state;
  const current = { A: visible(slots.A), B: visible(slots.B) };
  const set = (side: WorkshopSide, state: ArchiveSlotState | null) => setSlots((prev) => ({ ...prev, [side]: state }));
  function abort(side: WorkshopSide) { jobs.current[side]?.task.abort(); jobs.current[side] = null; }
  function finish(side: WorkshopSide, task: AbortController) { if (jobs.current[side]?.task === task) jobs.current[side] = null; }
  function begin(side: WorkshopSide, owner?: string) {
    abort(side);
    const task = new AbortController(); jobs.current[side] = { task, owner }; return task;
  }
  async function replace(side: WorkshopSide, name: string, load: (signal: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>, owner?: string, canonical = false) {
    const task = begin(side, owner), { signal } = task; set(side, { kind: "loading", name, owner });
    try {
      const bytes = await load(signal), packet = await verifyPacketZip(bytes, signal);
      if (!signal.aborted) set(side, { kind: "ready", name, owner, packet, source: canonical ? { kind: "done", match: "exact" } : undefined });
    } catch (e) { if (!signal.aborted) set(side, { kind: "error", message: readable(e), owner }); }
    finally { finish(side, task); }
  }
  function fail(side: WorkshopSide, message: string) { abort(side); set(side, { kind: "error", message }); }
  function select(side: WorkshopSide, files: FileList | null) {
    if (!files?.length) return;
    if (files.length !== 1) { fail(side, "Her bölüm için bir ZIP seçin."); return; }
    const file = files[0];
    if (!/\.zip$/i.test(file.name)) { fail(side, "MERIDIAN inceleme paketi .zip uzantılı olmalı."); return; }
    if (file.size > archiveLimits.zip) { fail(side, "ZIP dosyası 16 MiB sınırını aşıyor."); return; }
    void replace(side, shownName(file.name), async () => new Uint8Array(await file.arrayBuffer()));
  }
  function sample(kind: keyof typeof workshopSamples) {
    sides.forEach((side, i) => {
      const cut = workshopSamples[kind][i];
      void replace(side, `Örnek ${side} · defter v${cut.version}.zip`, (signal) => readCanonical({ boundary: { demo: true }, cut }, workspace, invalidate, signal));
    });
  }
  const canAccess = (candidate: Pick<PacketCandidate, "boundary">) => candidate.boundary.demo === true || (!!workspace && candidate.boundary.workspace === workspace);
  function take(side: WorkshopSide, candidate: PacketCandidate) {
    if (!canAccess(candidate)) return;
    void replace(side, `Sabit paket · defter v${candidate.cut.version}.zip`, (signal) => readCanonical(candidate, workspace, invalidate, signal), candidate.boundary.workspace, true);
  }
  async function recheck(side: WorkshopSide) {
    const slot = current[side];
    if (slot?.kind !== "ready" || !canAccess(slot.packet.manifest) || jobs.current[side]) return;
    const m = slot.packet.manifest, task = begin(side, m.boundary.workspace), { signal } = task;
    set(side, { ...slot, source: { kind: "checking" } });
    try {
      const match = await matchSourcePacket(slot.packet, await readCanonical(m, workspace, invalidate, signal), signal);
      if (!signal.aborted) set(side, { ...slot, source: { kind: "done", match } });
    } catch (e) { if (!signal.aborted) set(side, { ...slot, source: { kind: "error", message: readable(e) } }); }
    finally { finish(side, task); }
  }
  const busy = sides.some((s) => current[s]?.kind === "loading" || (current[s]?.kind === "ready" && current[s].source?.kind === "checking"));
  return { slots: current, select, sample, take, recheck, canAccess, busy, remove: (side: WorkshopSide) => { abort(side); set(side, null); },
    clear: () => { sides.forEach(abort); setSlots(blank); }, swap: () => { if (!busy) setSlots({ A: current.B, B: current.A }); } };
}

export function PacketWorkbench() {
  const location = useSearchParams().toString(), { snapshot, invalidateWorkspace } = useWorkspace(), workspace = snapshot?.workspace.id;
  const d = useArchives(workspace, invalidateWorkspace), { A, B } = d.slots;
  const a = A?.kind === "ready" ? A.packet : null, b = B?.kind === "ready" ? B.packet : null;
  const candidate = useMemo(() => {
    try { return { link: readPacketCandidate(new URLSearchParams(location)), error: null }; }
    catch { return { link: null, error: "Geçerli bir sabit paket bağlantısı gerekli. Yerel ZIP doğrulaması kullanılabilir." }; }
  }, [location]);
  const compare = useMemo(() => {
    if (!a || !b) return null;
    try { return { data: comparePackets(a, b), error: null }; }
    catch (e) { return { data: null, error: e instanceof PacketCompareError ? e.message : "Paketler kıyaslanamadı." }; }
  }, [a, b]);
  return <div className="page-flow analysis-page workshop-page">
    <PageHeading eyebrow="KONTROL / YEREL DOĞRULAMA" title="Paket atölyesi" subtitle="İnceleme ZIP’ini denetleyin, iki sabit kesimi kıyaslayın ve toplantı çıktısı alın.">
      <TextLink href={packetHome(workspace ? { workspace } : { demo: true })}>İnceleme paketleri</TextLink>
    </PageHeading>
    <section className="analysis-hero workshop-hero" aria-label="Paket atölyesi çalışma biçimi"><div><span className="analysis-hero-kicker"><LockKeyhole size={17} aria-hidden="true" /> ZIP CİHAZINIZDA KALIR</span>
      <h2>Arşive bakın. Değişeni ayırın.</h2><p>Önce arşivin kendi SHA-256 değerlerini ve kayıt bağlarını doğrulayın. Ardından aynı dosyaların iki kesimini, tutarları birbirine eklemeden karşılaştırın.</p>
      <a className="workshop-jump" href="#arsiv-okuma">Arşivleri seç <ArrowDown size={15} aria-hidden="true" /></a></div>
      <ol className="workshop-hero-steps">
        <li><ShieldCheck size={20} aria-hidden="true" /><div><strong>01 · Doğrula</strong><small>Yerel ZIP, manifest ve kayıt bağları</small></div></li>
        <li><GitCompareArrows size={20} aria-hidden="true" /><div><strong>02 · Kıyasla</strong><small>İki sabit paket, dosya dosya</small></div></li>
        <li><NotebookText size={20} aria-hidden="true" /><div><strong>03 · Çıktı al</strong><small>Toplantı fişi ve tam fark CSV’si</small></div></li>
      </ol></section>
    <section className="panel workshop-panel" id="arsiv-okuma" aria-label="Yerel arşiv seçimi"><SectionTitle title="İki arşiv, tek çalışma yüzeyi" caption="A tek başına yeterli; kıyas için B’yi ekleyin. Seçimler depolanmaz ve sayfa yenilenince temizlenir."><FolderInput size={19} aria-hidden="true" /></SectionTitle>
      <div className="workshop-pad workshop-setup"><p><strong>Yerel bütünlük bir imza değildir.</strong> Kaynak eşleştirmesi ayrı çalışır; özel kesim yalnız eşleşen oturumla ve düğmeye bastığınızda okunur.</p>
        <div className="workshop-buttons"><button className="button button-neutral button-compact" type="button" disabled={d.busy} onClick={() => d.sample("progress")}><FlaskConical size={15} aria-hidden="true" /> Sürüm ilerlemesi örneği</button>
          <button className="button button-neutral button-compact" type="button" disabled={d.busy} onClick={() => d.sample("adoption")}><FlaskConical size={15} aria-hidden="true" /> Dayanak alma örneği</button>
          {(A || B) && <button className="button button-neutral button-compact" type="button" onClick={d.clear}><X size={15} aria-hidden="true" /> İki bölümü temizle</button>}</div>
        <small>Örnek düğmeleri A ve B’nin yerini sentetik ZIP’lerle değiştirir; özel deftere başvurmaz.</small>
        {candidate.error && <LedgerErrorNote>{candidate.error}</LedgerErrorNote>}
        {candidate.link && <div className="workshop-handoff"><span className="section-icon"><ArrowDownToLine size={17} aria-hidden="true" /></span><div><strong>Bağlantıdan sabit paket · Defter v{candidate.link.cut.version}</strong>
          <p>{d.canAccess(candidate.link) ? "İsterseniz bu kesimi ZIP seçmeden bir bölüme getirin." : "Bu bağlantı için çalışma alanıyla eşleşen oturum gerekir."}</p></div>
          {d.canAccess(candidate.link) ? <div className="workshop-buttons">{sides.map((s) => <button key={s} type="button" className="button button-neutral button-compact" onClick={() => d.take(s, candidate.link!)} disabled={d.busy}>Paketi {s === "A" ? "A’ya" : "B’ye"} getir</button>)}</div>
            : <TextLink href="/calisma-alani">Hesap ve oturum</TextLink>}</div>}
      </div>
    </section>
    <div className="workshop-slots">{sides.map((s) => { const slot = d.slots[s]; return <ArchiveSlot side={s} key={s} slot={slot}
      select={(files) => d.select(s, files)} clear={() => d.remove(s)} access={slot?.kind === "ready" && d.canAccess(slot.packet.manifest)} recheck={() => void d.recheck(s)} />; })}</div>
    {a && b && <div className="workshop-pair-actions"><span>Okuma yönü <b>A → B</b></span><button type="button" className="button button-neutral button-compact" disabled={d.busy} onClick={d.swap}><ArrowLeftRight size={15} aria-hidden="true" /> A ve B’yi değiştir</button>
      {compare?.data && <a href="#paket-kiyasi" className="text-link">Kıyas özetine geç <ArrowDown size={14} aria-hidden="true" /></a>}</div>}
    {compare?.error && <section className="panel workshop-panel" aria-label="Kıyas engeli"><SectionTitle title="Bu iki paket kıyaslanmadı" caption="Yerel doğrulama fişleri kullanılabilir." /><div className="workshop-pad"><LedgerErrorNote>{compare.error}</LedgerErrorNote></div></section>}
    {compare?.data && A?.kind === "ready" && B?.kind === "ready" && <WorkshopComparison key={`${a?.zipSha}:${b?.zipSha}`} data={compare.data} verificationA={slotVerification(A)} verificationB={slotVerification(B)} access={d.canAccess(compare.data.a.manifest)} />}
    {a && !b && <section className="panel"><EmptyState icon={GitCompareArrows} title="A hazır. Kıyas için B’yi ekleyin." text="Aynı dosya kimliklerini taşıyan ve daha eski olmayan bir ZIP seçin. Tek paket için doğrulama fişini şimdi alabilirsiniz." /></section>}
    {!a && b && <section className="panel"><EmptyState icon={GitCompareArrows} title="B hazır. Kıyas için A’yı ekleyin." text="Aynı dosyaların önceki veya aynı kesimi A’ya gelir. B’nin doğrulama fişi tek başına da alınabilir." /></section>}
    <div className="workshop-footer"><Link prefetch={false} className="text-link" href={packetHome(workspace ? { workspace } : { demo: true })}>İnceleme paketlerine dön</Link><span>Bu masa defteri, dosya günlüğünü veya banka kaydını değiştirmez.</span></div>
  </div>;
}
