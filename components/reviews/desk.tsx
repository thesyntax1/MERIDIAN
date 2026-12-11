"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FileCheck2, FileStack, LockKeyhole, PackageOpen, Radar, RefreshCw } from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import type { ReviewDifference } from "@/lib/reviews/difference";
import { differenceSourcePrefix, reviewApi, reviewHref, type ReviewList, type ReviewLocation } from "@/lib/reviews/location";
import type { ReviewDetail, ReviewProposal } from "@/lib/reviews/model";
import type { PacketView } from "@/lib/reviews/packet";
import { packetApi, packetHome, packetHref, packetIndexAnchor, type PacketLocation } from "@/lib/reviews/packet-location";
import type { RadarView } from "@/lib/reviews/radar";
import { radarApi, radarHref, radarResultsAnchor, type RadarLocation } from "@/lib/reviews/radar-location";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { BasisCard, DetailView } from "./detail";
import { ReviewDifferenceView } from "./difference";
import { ReviewCreate } from "./forms";
import { ReviewListView } from "./list";
import { PacketGuide, ReviewPacketView } from "./packet";
import { ReviewRadarView } from "./radar";

type Tool = "review" | "radar" | "packet";
type View = ReviewList | ReviewDetail | ReviewProposal | ReviewDifference | RadarView | PacketView | { kind: "packet-guide" };
const endpoint: Record<Tool, string> = { review: reviewApi, radar: radarApi, packet: packetApi };
const tools = {
  review: { title: "Kontrol dosyası", caption: "Dönemin dayanağını sabitleyin, takip gününü ve inceleme notlarını aynı dosyada tutun.", demo: "Örnek dosyaları aç", own: "Özel dosyalara dön", href: reviewHref },
  radar: { title: "Takip radarı", caption: "Kontrol dosyalarındaki yeni dayanakları ve açık takipleri tek yerden inceleyin.", demo: "Örnek radarı aç", own: "Özel radara dön", href: radarHref },
  packet: { title: "İnceleme paketi", caption: "Seçili dosyaları karşılaştırın, ortak dayanakları tekilleştirin ve aynı kanıt paketini tekrar açın.", demo: "Örnek paketi aç", own: "Özel paket seçimine dön", href: packetHome },
} as const;
async function readSample(tool: Tool, q: URLSearchParams): Promise<View> {
  if (tool === "packet") {
    const { readReviewPacketSample } = await import("@/lib/reviews/packet-sample"), result = await readReviewPacketSample(q);
    if (result.kind === "packet") return result;
  } else {
    const { readReviewSample, readRadarSample } = await import("@/lib/reviews/sample"), result = tool === "radar" ? await readRadarSample(q) : await readReviewSample(q);
    if (result.kind !== "csv" && result.kind !== "radar-export") return result;
  }
  throw new Error("Görünüm okunamadı.");
}
function Reader({ search, workspace, tool }: { search: string; workspace?: string; tool: Tool }) {
  const router = useRouter(), { invalidateWorkspace } = useWorkspace();
  const boundary: DecisionBoundary = workspace ? { workspace } : { demo: true };
  const [retry, setRetry] = useState(0), [status, setStatus] = useState<{ key: string; view?: View; error?: string }>({ key: "" }), [receipt, setReceipt] = useState<{ id: string; revision: number } | null>(null);
  const key = `${retry}:${search}`, pending = key !== status.key, view = status.view;
  useEffect(() => {
    const task = new AbortController(), q = new URLSearchParams(search); q.delete("workspace"); q.delete("demo");
    const guide = tool === "packet" && q.size === 1 && q.get("packet") === "1";
    const request: Promise<View> = guide ? Promise.resolve({ kind: "packet-guide" }) : workspace
      ? scopedClient(workspace, invalidateWorkspace)(`${endpoint[tool]}?${q}`, { signal: task.signal }).then((r) => r.json()) : readSample(tool, q);
    request.then((next) => { if (!task.signal.aborted) setStatus({ key, view: next }); }).catch((e) => { if (!task.signal.aborted) setStatus({ key, error: e instanceof Error ? e.message : "Görünüm okunamadı." }); });
    return () => task.abort();
  }, [search, workspace, tool, key, invalidateWorkspace]);
  useEffect(() => {
    if (pending || !view) return;
    const anchor = view.kind === "list" ? "inceleme-listesi" : view.kind === "difference" ? "dayanak-fark-satirlari" : view.kind === "radar" ? radarResultsAnchor : view.kind === "packet" ? packetIndexAnchor : null;
    const hash = location.hash.slice(1);
    if (view.kind === "difference" && hash.startsWith(differenceSourcePrefix)) {
      const row = document.getElementById(hash), details = row?.querySelector("details");
      if (details) { details.open = true; details.querySelector("summary")?.focus({ preventScroll: true }); row?.scrollIntoView({ block: "start" }); return; }
    }
    if (anchor && (hash === anchor || (view.kind === "difference" && hash.startsWith(differenceSourcePrefix)))) {
      const target = document.getElementById(anchor); target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: "start" });
    }
  }, [pending, view]);
  const showReceipt = view?.kind === "detail" && !view.pinned && view.entry.id === receipt?.id && view.entry.revision >= receipt.revision && !pending;
  const reload = () => setRetry((n) => n + 1);
  function navigate(href: string, anchor: string) {
    setReceipt(null);
    const next = `${href}#${anchor}`;
    if (`${location.pathname}${location.search}${location.hash}` === next) reload(); else router.push(next, { scroll: false });
  }
  function move(p: ReviewLocation) { navigate(reviewHref(boundary, p), "target" in p ? "dayanak-fark-satirlari" : "inceleme-listesi"); }
  function moveRadar(p: RadarLocation) { navigate(radarHref(boundary, p), radarResultsAnchor); }
  function movePacket(p: PacketLocation) { navigate(packetHref(boundary, p), packetIndexAnchor); }
  function saved(id: string, revision: number) {
    setReceipt({ id, revision });
    const href = reviewHref(boundary, { id });
    if (`${location.pathname}${location.search}` === href) reload(); else router.replace(href);
  }
  return <>
    <nav className="review-nav" aria-label="Kontrol dosyası görünümleri">
      <div className="review-switch">
        <Link href={reviewHref(boundary)} prefetch={false} aria-current={tool === "review" && view?.kind === "list" ? "page" : undefined}><FileStack size={16} aria-hidden="true" /> Tüm kontrol dosyaları</Link>
        <Link href={radarHref(boundary)} prefetch={false} aria-current={tool === "radar" ? "page" : undefined}><Radar size={16} aria-hidden="true" /> Takip radarı</Link>
        <Link href={view?.kind === "packet" ? packetHref(boundary, view.cut) : packetHome(boundary)} prefetch={false} aria-current={tool === "packet" ? "page" : undefined}><PackageOpen size={16} aria-hidden="true" /> İnceleme paketi</Link>
      </div>
      <TextLink href={controlHref("close", boundary, view && "basis" in view ? { scope: view.basis.scope } : undefined)}>Kapanış Kontrolü</TextLink>
    </nav>
    {showReceipt && <div className="review-notification" role="status"><FileCheck2 size={17} /> Kontrol dosyasına r{receipt.revision} eklendi.</div>}
    {pending && <div className="panel ledger-loading control-loading" role="status">{tools[tool].title} okunuyor…</div>}
    {!pending && status.error && <section className="panel analysis-error"><LedgerErrorNote>{status.error}</LedgerErrorNote><div className="review-tools"><TextLink href={tool === "review" ? reviewHref(boundary) : radarHref(boundary)}>{tool === "review" ? "Dosya listesine dön" : "Takip radarına dön"}</TextLink><button type="button" className="button button-neutral" onClick={reload}><RefreshCw size={15} /> Tekrar dene</button></div></section>}
    {view && <div className="control-content" inert={pending || undefined} aria-busy={pending}>
      {view.kind === "packet" ? <ReviewPacketView view={view} boundary={boundary} move={movePacket} /> : view.kind === "packet-guide" ? <PacketGuide boundary={boundary} /> :
        view.kind === "radar" ? <ReviewRadarView view={view} boundary={boundary} move={moveRadar} reload={reload} /> :
        view.kind === "list" ? <ReviewListView view={view} boundary={boundary} move={move} /> : view.kind === "detail" ? <DetailView detail={view} boundary={boundary} saved={saved} reload={reload} /> :
        view.kind === "difference" ? <ReviewDifferenceView view={view} boundary={boundary} move={move} /> :
        <div className="review-split"><BasisCard basis={view.basis} boundary={boundary} title="Sabitlenecek dönem dayanağı" /><ReviewCreate data={view} boundary={boundary} saved={saved} reload={reload} /></div>}
    </div>}
  </>;
}
export function ReviewDesk() {
  const q = useSearchParams(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const tool: Tool = q.has("packet") ? "packet" : q.has("radar") ? "radar" : "review";
  const mode = analysisMode(q, workspace, !!snapshot || signupAllowed !== null), item = tools[tool];
  const eyebrow = mode === "private" ? "ÖZEL ALAN / İNCELEME TAKİBİ" : tool !== "review" && mode === "demo" ? "SALT OKUNUR ÖRNEK / İNCELEME TAKİBİ" : "İNCELEME TAKİBİ / FİNANS DEFTERİ";
  return <div className={`page-flow analysis-page control-page review-page${tool === "review" ? "" : ` ${tool}-page`}`}>
    <PageHeading eyebrow={eyebrow} title={item.title} subtitle={item.caption}>
      {mode === "private" && <TextLink href={item.href({ demo: true })}>{item.demo}</TextLink>}
      {mode === "demo" && workspace && <TextLink href={item.href({ workspace })}>{item.own}</TextLink>}
      {mode === "demo" && tool !== "review" && !workspace && <TextLink href="/calisma-alani">Özel alanı aç</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ? <section className="panel">
      <EmptyState icon={LockKeyhole} title={mode === "mismatch" ? `Bu ${tool === "packet" ? "inceleme paketi" : "kontrol dosyası"} başka bir çalışma alanına bağlı` : `Geçerli bir ${tool === "packet" ? "inceleme paketi" : "kontrol dosyası"} bağlantısı gerekli`}
        text="Bağlantının izin vermediği içerik veya örnek burada gösterilmez." link={{ href: mode === "mismatch" ? "/calisma-alani" : reviewHref(), label: mode === "mismatch" ? "Hesap ve oturum" : "Dosya listesini aç" }} />
    </section> : <>
      {mode === "demo" && tool === "review" && <DeskBanner tone="finance" label="SABİT ÖRNEK DOSYALAR" title="Sentetik inceleme geçmişi" icon={FileCheck2} showLink={!workspace}
        text="Kapanış Kontrolü’yle aynı iki sürümü kullanır. İnceleyebilir ve indirebilirsiniz; örnekten hareket kaydedilmez." />}
      <Reader key={`${mode}:${workspace ?? ""}:${tool}`} search={q.toString()} tool={tool} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
