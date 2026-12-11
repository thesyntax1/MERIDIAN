"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpenCheck, CalendarRange, ChevronDown, Download, Fingerprint, LockKeyhole, RefreshCw } from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import { channels, dateLabel, type ChannelFilter } from "@/lib/commerce";
import { firstLedgerDay, lastLedgerDay, periodDays, type DecisionBoundary } from "@/lib/decision/location";
import { scopeKey } from "@/lib/growth/query";
import { planFilename } from "@/lib/planning/export";
import { checkPlan, planHref, planParams, planningDays, type PlanPath, type PlanTool } from "@/lib/planning/query";
import { boardPath, type PlanBoard } from "@/lib/planning/report";
import { rangeLabel } from "../analysis/common";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { BundleView } from "./bundle";
import { jumpPlan, planMeta, PlanTabs, type PlanBoundary } from "./common";
import { GoalsView } from "./goals";
import { RhythmView } from "./rhythm";

const anchors = ["ritim-takvim", "paket-dayanak", "paket-kaynak", "hedef-gunler", "plan-gun"];
const contextKey = (b: PlanBoard) => `${scopeKey(b.scope)}:${b.cut}`;
function SourceExport({ board, boundary }: PlanBoundary & { board: PlanBoard }) {
  const { invalidateWorkspace } = useWorkspace();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function download() {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    setBusy(true); setError("");
    const params = planParams(board.kind, { ...boardPath(board), proofPage: 1 }); params.set("format", "csv");
    try {
      let blob: Blob;
      if (boundary.workspace) {
        params.set("view", board.kind);
        blob = await (await scopedClient(boundary.workspace, invalidateWorkspace)(`ledger/planning?${params}`, { signal: controller.signal })).blob();
      } else {
        const r = (await import("@/lib/planning/sample")).readPlanningSample(board.kind, params);
        if (r.format !== "csv") throw new Error("Rapor hazırlanamadı.");
        blob = new Blob([r.csv], { type: "text/csv;charset=utf-8" });
      }
      if (!controller.signal.aborted) downloadBlob(planFilename(board.kind, board.scope, boundary), blob);
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Rapor hazırlanamadı."); }
    finally { if (!controller.signal.aborted) { pending.current = null; setBusy(false); } }
  }
  return <div className="analysis-export"><button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => void download()}><Download size={16} /> {busy ? "Hazırlanıyor…" : "Dayanak CSV"}</button>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}
function Scope({ board, boundary, move, refresh, exportKey }: PlanBoundary & { board: PlanBoard; move: (path: PlanPath) => void; refresh: () => void; exportKey: string }) {
  const { scope } = board;
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [cut, setCut] = useState(board.cut), [channel, setChannel] = useState(scope.channel), [version, setVersion] = useState(String(scope.version)), [error, setError] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    const next = { scope: { from, to, channel, version: Number(version) }, cut: board.kind === "goals" ? cut : undefined };
    try { checkPlan(board.kind, next); if (next.cut && next.cut > board.today) throw new Error("Kesim bugünden ileri olamaz."); move(next); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : "Kapsam geçersiz."); }
  }
  return <section className="panel analysis-scope plan-scope" aria-label="Planlama kapsamı">
    <div className="analysis-scope-head"><span className="analysis-tab-icon"><Fingerprint size={19} /></span><div><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong>
      <small>{rangeLabel(scope)} · {periodDays(scope)} gün{board.kind === "goals" ? ` · ${dateLabel(board.cut)} kesimi` : ""} · {board.rules}</small></div>
      <div className="analysis-links">{board.pinned ? <span className="badge badge-neutral">Sabit kesim</span> : <TextLink href={planHref(board.kind, boundary, boardPath(board))}>Kapsamı sabitle</TextLink>}
        {scope.version < board.head && <button className="text-link" type="button" onClick={refresh}><RefreshCw size={14} /> Günceli aç (v{board.head})</button>}</div>
      <SourceExport key={exportKey} board={board} boundary={boundary} />
    </div>
    <details className="analysis-disclosure"><summary><CalendarRange size={16} /> Tarih, kanal ve sürüm <ChevronDown size={16} /></summary>
      <form className="analysis-scope-form" aria-label="Planlama tarih ve kanal filtresi" onSubmit={submit}>
        <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" required min={firstLedgerDay} max={to || lastLedgerDay} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field-label"><span>Dönem sonu</span><input className="ledger-select" type="date" required min={from || firstLedgerDay} max={lastLedgerDay} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {board.kind === "goals" && <label className="field-label"><span>Gerçekleşen kesimi</span><input className="ledger-select" type="date" required min={from || firstLedgerDay} max={to && to < board.today ? to : board.today} value={cut} onChange={(e) => setCut(e.target.value)} /></label>}
        <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Planlama kanalı" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        <label className="field-label"><span>Defter sürümü</span><input className="ledger-select" type="number" min={1} max={board.head} step={1} required value={version} onChange={(e) => setVersion(e.target.value)} /></label>
        <button type="submit" className="button button-neutral">Kapsamı uygula</button>
      </form>
      <small className="plan-source-note">En çok {planningDays} gün · Seçili kanal ve sürümün son {board.kind === "goals" ? "sonuç hareketi" : "satış kaydı"}: {board.lastSource ? dateLabel(board.lastSource, true) : "yok"}. Kaynak tamlığını göstermez.</small>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    </details>
  </section>;
}
function PlanReader({ tool, search, workspace }: { tool: PlanTool; search: string; workspace?: string }) {
  const router = useRouter(), { invalidateWorkspace } = useWorkspace();
  const boundary: DecisionBoundary = workspace ? { workspace } : { demo: true };
  const [retry, setRetry] = useState(0), [result, setResult] = useState<{ key: string; board?: PlanBoard; error?: string }>({ key: "" });
  const key = `${retry}:${search}`, pending = key !== result.key;
  useEffect(() => {
    const controller = new AbortController(), q = new URLSearchParams(search); q.delete("workspace"); q.delete("demo");
    const request: Promise<PlanBoard> = workspace ? (() => { q.set("view", tool); return scopedClient(workspace, invalidateWorkspace)(`ledger/planning?${q}`, { signal: controller.signal }).then((r) => r.json()); })()
      : import("@/lib/planning/sample").then(({ readPlanningSample }) => { const r = readPlanningSample(tool, q); if (r.format !== "json") throw new Error("Masa okunamadı."); return r.view; });
    request.then((board) => { if (!controller.signal.aborted) setResult({ key, board }); }).catch((err) => { if (!controller.signal.aborted) setResult({ key, error: err instanceof Error ? err.message : "Masa okunamadı." }); });
    return () => controller.abort();
  }, [tool, search, workspace, key, invalidateWorkspace]);
  useEffect(() => { if (!pending && result.board) { const anchor = location.hash.slice(1); if (anchors.includes(anchor)) jumpPlan(anchor); } }, [pending, result.board]);
  const board = result.board;
  function move(path?: PlanPath, anchor?: string) {
    const href = planHref(tool, boundary, path);
    if (href === `${location.pathname}${location.search}`) { if (anchor) jumpPlan(anchor); else setRetry((r) => r + 1); }
    else router.push(href + (anchor ? `#${anchor}` : ""), { scroll: !anchor });
  }
  const apply = (patch: PlanPath, anchor?: string) => { if (board) move({ ...boardPath(board), ...patch }, anchor); };
  return <>
    <PlanTabs tool={tool} boundary={boundary} board={pending ? undefined : board} />
    {pending && <div className="panel ledger-loading plan-loading" role="status">{board ? "Yeni seçim okunuyor…" : "Planlama kesimi okunuyor…"}</div>}
    {!pending && result.error && <section className="panel analysis-error"><LedgerErrorNote>{result.error}</LedgerErrorNote><div className="analysis-links"><TextLink href={planHref(tool, boundary)}>Masaya dön</TextLink><button className="button button-neutral button-compact" type="button" onClick={() => setRetry((r) => r + 1)}>Tekrar dene</button></div></section>}
    {board && (board.scope.version === 0 ? !pending && <section className="panel"><EmptyState title="Özel finans defterinde henüz kayıt yok" icon={BookOpenCheck} text="Planlama masası özel alana örnek rakam yerleştirmez. Finans defterine kayıt ekleyin ya da ayrı örnek masayı açın." link={{ href: "/finans-defteri", label: "Finans defterini aç" }} /></section>
      : <div className="plan-content" inert={pending} aria-busy={pending}>
        <Scope key={contextKey(board)} board={board} boundary={boundary} move={move} refresh={() => move()} exportKey={key} />
        {board.kind === "rhythm" ? <RhythmView key={contextKey(board)} board={board} boundary={boundary} apply={apply} /> : board.kind === "bundle" ? <BundleView key={`${contextKey(board)}:${board.pair?.a}:${board.pair?.b}`} board={board} boundary={boundary} apply={apply} />
          : <GoalsView key={contextKey(board)} board={board} boundary={boundary} apply={apply} />}
      </div>)}
  </>;
}
export function PlanningDesk({ tool }: { tool: PlanTool }) {
  const query = useSearchParams(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const mode = analysisMode(query, workspace, !!snapshot || signupAllowed !== null), { title, caption, Icon } = planMeta[tool];
  return <div className="page-flow analysis-page planning-page" data-plan={tool}>
    <PageHeading eyebrow="PLANLAMA MASALARI / FİNANS DEFTERİ" title={title} subtitle={caption}>
      {mode === "private" && <TextLink href={planHref(tool, { demo: true })}>Örnek masayı aç</TextLink>}
      {mode === "demo" && workspace && <TextLink href={planHref(tool, { workspace })}>Özel masaya dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ? <section className="panel">
      <EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu plan bağlantısı başka bir çalışma alanına bağlı" : "Geçerli bir planlama bağlantısı gerekli"}
        text="Bağlantının ait olmadığı veri veya örnek bu ekranda gösterilmez." link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: planHref(tool), label: "Yeni masa aç" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" label="İKİ SÜRÜMLÜ ÖRNEK" title="Sentetik ürün ve sepet defteri" icon={Icon} showLink={!workspace}
        text="Büyüme masalarıyla aynı sentetik satışlar. Hedef ve paket varsayımları özel alana, mağazaya veya deftere yazılmaz." />}
      <PlanReader key={`${tool}:${mode}:${workspace ?? ""}`} tool={tool} search={query.toString()} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
