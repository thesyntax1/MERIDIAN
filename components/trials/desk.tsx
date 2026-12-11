"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookMarked, CalendarClock, LockKeyhole } from "lucide-react";
import { trialBoundary, trialHref, trialMode } from "@/lib/trials/location";
import type { TrialBoard } from "@/lib/trials/list";
import type { TrialDetail } from "@/lib/trials/model";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { Board, pricingHref } from "./board";
import { RecordView } from "./detail";

type View = TrialBoard | TrialDetail;
function TrialReader({ workspace, search }: { workspace?: string; search: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [state, setState] = useState<{ view?: View; error?: string }>({});
  const [reload, setReload] = useState(0);
  const refresh = () => { setState({}); setReload((num) => num + 1); };
  useEffect(() => {
    const controller = new AbortController(), params = new URLSearchParams(search);
    params.delete("workspace"); params.delete("demo");
    const result: Promise<View> = workspace ? scopedClient(workspace, invalidateWorkspace)(`decision-trials?${params}`, { signal: controller.signal }).then((r) => r.json())
      : import("@/lib/trials/sample").then(({ readTrialExample }) => readTrialExample(params));
    result.then((view) => { if (!controller.signal.aborted) setState({ view }); }).catch((e: unknown) => {
      if (!controller.signal.aborted) setState({ error: e instanceof Error ? e.message : "Karar defteri okunamadı." });
    });
    return () => controller.abort();
  }, [workspace, invalidateWorkspace, search, reload]);
  const boundary = trialBoundary(workspace);
  if (state.error) return <div className="panel trial-error"><LedgerErrorNote>{state.error}</LedgerErrorNote><div className="trial-actions">
    <TextLink href={trialHref(boundary)}>Karar defterine dön</TextLink><button type="button" className="button button-neutral" onClick={refresh}>Tekrar dene</button></div></div>;
  if (!state.view) return <div className="panel ledger-loading" role="status">Karar kayıtları okunuyor…</div>;
  return "record" in state.view ? <RecordView boundary={boundary} detail={state.view} onRefresh={refresh} /> : <Board boundary={boundary} data={state.view} />;
}

export function TrialDesk() {
  const { snapshot, signupAllowed } = useWorkspace();
  const params = useSearchParams(), workspace = snapshot?.workspace.id;
  const mode = trialMode(params, workspace, !!snapshot || signupAllowed !== null);
  return <div className="page-flow trial-page">
    <PageHeading eyebrow="ÜRÜN KARARI / TAKİP" title="Karar defteri" subtitle="Fiyat senaryosunu sabitleyin, inceleme gününü izleyin ve defterde ne gerçekleştiğini ayrı kaydedin.">
      {mode === "private" && <><TextLink href={pricingHref(trialBoundary(workspace))}>Fiyat Stüdyosu</TextLink><TextLink href={trialHref({ demo: true })}>Örneği aç</TextLink></>}
      {mode === "demo" && workspace && <TextLink href={trialHref({ workspace })}>Özel karar defterine dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ?
      <section className="panel"><EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu karar bağlantısı başka bir çalışma alanına bağlı" : "Geçerli bir karar bağlantısı gerekli"}
        text="Bu bağlantıda başka bir alanın kararı ya da örnek kayıt gösterilmedi."
        link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: trialHref(), label: "Karar defterini aç" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" icon={CalendarClock} label="SENTETİK KARARLAR" title="Salt okunur karar defteri" showLink={!workspace}
        text="Takvim, taslaklar ve sonuçlar sentetiktir. İnceleyin veya dosya indirin; burada takip başlatılmaz, not ya da ölçüm yazılmaz." />}
      {mode === "private" && !params.has("trial") && <div className="trial-private-tag"><BookMarked size={15} /><span>Özel çalışma alanı · Kararlar yalnız bu hesaba bağlı alanda görünür.</span></div>}
      <TrialReader key={`${mode}:${workspace ?? ""}:${params}`} search={params.toString()} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
