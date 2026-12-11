"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, LockKeyhole } from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { meetingDraft, meetingExampleId, meetingHref, meetingOptions, type MeetingFilters } from "@/lib/meetings/location";
import type { MeetingDetail } from "@/lib/meetings/model";
import type { MeetingList } from "@/lib/meetings/view";
import { packetParams } from "@/lib/reviews/packet-location";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { meetingErrorText, useMeetingRead, type Receipt } from "./client";
import { MeetingDetailView } from "./detail";
import { MeetingDraftView } from "./draft";
import { meetingListAnchor, MeetingListView } from "./list";

function MeetingReader({ query, boundary, receipt, saved }: { query: string; boundary: DecisionBoundary; receipt: Receipt | null; saved: (r: Receipt) => void }) {
  const router = useRouter(), { view, pending, error, reload } = useMeetingRead<MeetingList | MeetingDetail>("meeting", query, boundary.workspace);
  useEffect(() => {
    if (!view) return;
    const hash = location.hash.slice(1);
    if (view.kind === "meeting" ? /^oturum-gundem-(?:[1-9]|1[0-2])$/.test(hash) : hash === meetingListAnchor) {
      const row = document.getElementById(hash); row?.focus({ preventScroll: true }); row?.scrollIntoView({ block: "start" });
    }
  }, [view]);
  function move(filters: MeetingFilters) {
    const href = `${meetingHref(boundary, filters)}#${meetingListAnchor}`;
    if (`${location.pathname}${location.search}${location.hash}` !== href) router.push(href, { scroll: false }); else reload();
  }
  function after(r: Receipt) { saved(r); reload(); }
  if (pending) return <div className="panel ledger-loading" role="status">İnceleme oturumu okunuyor…</div>;
  if (error) return <section className="panel meeting-error"><LedgerErrorNote>{error}</LedgerErrorNote><div className="meeting-actions"><button type="button" className="button button-neutral" onClick={reload}>Tekrar dene</button><TextLink href={meetingHref(boundary)}>Oturum listesine dön</TextLink></div></section>;
  if (!view) return null;
  return view.kind === "meetings" ? <MeetingListView key={view.filters.q} view={view} boundary={boundary} move={move} /> : <>
    {receipt?.id === view.id && view.revision >= receipt.revision && !view.pinned && <p className="meeting-notification" role="status"><ClipboardCheck size={18} aria-hidden="true" /> Oturuma r{receipt.revision} kaydedildi.</p>}
    <MeetingDetailView key={`${view.id}:${view.revision}:${view.pinned}`} d={view} boundary={boundary} saved={after} reload={reload} />
  </>;
}
export function MeetingDesk() {
  const search = useSearchParams(), raw = search.toString(), router = useRouter(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const [receipt, setReceipt] = useState<Receipt | null>(null), mode = analysisMode(search, workspace, signupAllowed !== null || !!snapshot);
  const boundary: DecisionBoundary = mode === "private" && workspace ? { workspace } : { demo: true };
  const route = useMemo(() => {
    const q = new URLSearchParams(raw);
    try {
      if (q.has("draft")) return { draft: meetingDraft(q), error: null, query: "" };
      q.delete("demo"); q.delete("workspace"); meetingOptions(q);
      return { draft: null, error: null, query: q.toString() };
    } catch (e) { return { draft: null, query: "", error: meetingErrorText(e) }; }
  }, [raw]);
  function saved(r: Receipt) {
    setReceipt(r);
    if (route.draft) router.replace(meetingHref(boundary, { id: r.id }));
  }
  const unreadable = mode === "invalid" || mode === "mismatch" || !!route.error;
  return <div className="page-flow analysis-page meeting-page">
    <PageHeading eyebrow={mode === "private" ? "KONTROL / ÖZEL İNCELEME TAKİBİ" : "KONTROL / GÜNDEM VE TUTANAK"} title="İnceleme oturumu" subtitle="Sabit paketten gündem çıkarın, takip günlerini yönetin ve kararları revizyonlu tutanağa bağlayın.">
      {mode === "private" && <TextLink href={meetingHref({ demo: true }, { id: meetingExampleId })}>Örnek oturumu aç</TextLink>}
      {mode === "demo" && <TextLink href={workspace ? meetingHref({ workspace }) : "/calisma-alani"}>{workspace ? "Özel oturumlara dön" : "Özel çalışma alanını aç"}</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : unreadable ? <section className="panel">
      <EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Oturum bağlantısı bu çalışma alanına ait değil" : "Geçerli bir inceleme oturumu bağlantısı gerekli"}
        text={mode === "mismatch" ? "Bu bağlantı için eşleşen çalışma alanı oturumu gerekir. Özel gündem ya da örnek veriler gösterilmedi." : route.error ?? "Oturum listesinden bir kayıt veya sabit paketten bir gündem açın."}
        link={{ href: mode === "mismatch" ? "/calisma-alani" : meetingHref(), label: mode === "mismatch" ? "Hesap ve oturum" : "Oturum listesine dön" }} />
    </section> : <>
      <nav className="meeting-nav" aria-label="İnceleme oturumu yolları"><TextLink href={meetingHref(boundary)}>Oturum listesi</TextLink><span>Takip ve tutanak · finans defteri salt okunur</span></nav>
      {route.draft ? <MeetingDraftView key={`${mode}:${workspace ?? ""}:${packetParams(route.draft.cut)}`} cut={route.draft.cut} boundary={boundary} saved={saved} /> :
        <MeetingReader key={`${mode}:${workspace ?? ""}`} query={route.query} boundary={boundary} receipt={receipt} saved={saved} />}
    </>}
  </div>;
}
