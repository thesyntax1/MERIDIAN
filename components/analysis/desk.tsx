"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpenCheck, CalendarRange, ChevronDown, Download, Fingerprint, LockKeyhole, Printer } from "lucide-react";
import { analysisDays, analysisHref, analysisMode, analysisOptions, analysisParams, type AnalysisTool } from "@/lib/analysis/query";
import { analysisFilename, type AnalysisBoard } from "@/lib/analysis/report";
import { addDays, channels, dateLabel, type ChannelFilter } from "@/lib/commerce";
import { firstLedgerDay, lastLedgerDay, periodDays, type DecisionBoundary } from "@/lib/decision/location";
import type { LedgerScope } from "@/lib/ledger/contracts";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { ChannelsView } from "./channels";
import { AnalysisTabs, analysisMeta, rangeLabel } from "./common";
import { ReturnsView } from "./returns";
import { VersionsView } from "./versions";

type Options = NonNullable<Parameters<typeof analysisParams>[1]>;
const anchors = ["analiz-dayanak", "satis-satirlari", "donem-iade-dayanak", "eklenen-kayitlar"];
const boundaryFor = (workspace?: string): DecisionBoundary => workspace ? { workspace } : { demo: true };
const paramsOf = (data: AnalysisBoard): Options => data.kind === "channels" ? { scope: data.scope, day: data.day, page: data.records.page } : data.kind === "returns" ? {
  scope: data.scope, through: data.through, q: data.q, state: data.state, sale: data.selected ? { id: data.selected.sale.event.id, channel: data.selected.sale.event.channel } : null,
  page: data.sales.page, proofPage: data.records.page, postings: data.postings, postingPage: data.postedRecords.page,
} : { scope: data.scope, base: data.base, stage: data.stage, event: data.event, q: data.q, page: data.records.page };

function ExportReport({ board, boundary }: { board: AnalysisBoard; boundary: DecisionBoundary }) {
  const { invalidateWorkspace } = useWorkspace();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function exportCsv() {
    if (task.current) return;
    const controller = new AbortController(); task.current = controller;
    setBusy(true); setError("");
    const q = analysisParams(board.kind, { ...paramsOf(board), page: 1, proofPage: 1, postingPage: 1 }); q.set("format", "csv");
    const name = analysisFilename(board.kind, board, boundary);
    try {
      let file: Blob;
      if (!boundary.workspace) {
        const result = (await import("@/lib/analysis/sample")).readAnalysisSample(board.kind, q);
        if (result.format !== "csv") throw new Error("Rapor hazırlanamadı.");
        file = new Blob([result.csv], { type: "text/csv;charset=utf-8" });
      } else {
        q.set("view", board.kind);
        file = await (await scopedClient(boundary.workspace, invalidateWorkspace)(`ledger/analysis?${q}`, { signal: controller.signal })).blob();
      }
      if (!controller.signal.aborted) downloadBlob(name, file);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Rapor hazırlanamadı."); }
    finally { task.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="analysis-export"><div className="analysis-links"><button className="button button-neutral button-compact" type="button" disabled={busy} onClick={exportCsv}><Download size={15} /> {busy ? "Hazırlanıyor…" : "Analiz CSV"}</button>
    <button className="button button-neutral button-compact" type="button" title="Görünen sayfa ve açık dayanaklar" onClick={() => window.print()}><Printer size={15} /> Bu görünümü yazdır</button></div>{error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}

function ScopeEditor({ board, boundary, move }: { board: AnalysisBoard; boundary: DecisionBoundary; move: (params: Options, anchor?: string) => void }) {
  const { scope } = board;
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [version, setVersion] = useState(String(scope.version)), [channel, setChannel] = useState(scope.channel);
  const [base, setBase] = useState(String(board.base)), [through, setThrough] = useState(board.through), [formError, setFormError] = useState("");
  function checked(next: LedgerScope, extra: Options) {
    setFormError("");
    try {
      if (!Number.isInteger(next.version) || next.version < 1 || next.version > board.head) throw new Error("Geçerli bir defter sürümü seçin.");
      const params = { scope: next, ...extra };
      analysisOptions(board.kind, analysisParams(board.kind, params));
      move(params);
    } catch (e) { setFormError(e instanceof Error ? e.message : "Kapsam geçersiz."); }
  }
  function apply(e: FormEvent) {
    e.preventDefault();
    checked({ from, to, version: Number(version), channel }, { base: Number(base), through });
  }
  function preset(days: number) {
    const date = addDays(scope.to, 1 - days);
    checked({ ...scope, from: date > firstLedgerDay ? date : firstLedgerDay }, { base: board.base, through: board.through });
  }
  const pinned = { ...paramsOf(board), page: 1, proofPage: 1, postingPage: 1 };
  return <section className="panel analysis-scope" aria-label="Analiz kapsamı">
    <div className="analysis-scope-head"><span className="analysis-tab-icon"><Fingerprint size={19} /></span><div><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong>
      <small>{rangeLabel(scope)} · {periodDays(scope)} gün · {board.rules}</small></div>
      <div className="analysis-links">{!board.pinned && <TextLink href={analysisHref(board.kind, boundary, pinned)}>Kapsamı sabitle</TextLink>}
        {scope.version < board.head && <TextLink href={analysisHref(board.kind, boundary)}>Günceli aç (v{board.head})</TextLink>}</div>
      <ExportReport board={board} boundary={boundary} />
    </div>
    <details className="analysis-disclosure"><summary><CalendarRange size={17} /> Kapsamı ve kesimi düzenle <ChevronDown size={16} /></summary>
      <form className="analysis-scope-form" aria-label="Analiz tarih ve kanal filtresi" onSubmit={apply}>
        <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" value={from} required min={firstLedgerDay} max={to || lastLedgerDay} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field-label"><span>Son işlem günü</span><input className="ledger-select" type="date" value={to} required min={from || firstLedgerDay} max={lastLedgerDay} onChange={(e) => { setTo(e.target.value); if (e.target.value > through) setThrough(e.target.value); }} /></label>
        <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Analiz kanalı" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field-label"><span>{board.kind === "versions" ? "Son sürüm" : "Defter sürümü"}</span><input className="ledger-select" type="number" min={1} max={board.head} step={1} required value={version}
          onChange={(e) => { const v = e.target.value; setVersion(v); if (Number(base) >= Number(v)) setBase(String(Math.max(0, Number(v) - 1))); }} /></label>
        {board.kind === "versions" && <label className="field-label"><span>İlk sürüm</span><input className="ledger-select" type="number" min={0} max={Math.max(0, Number(version) - 1)} step={1} required value={base} onChange={(e) => setBase(e.target.value)} /></label>}
        {board.kind === "returns" && <label className="field-label"><span>İade gözlem kesimi</span><input className="ledger-select" type="date" value={through} min={to || firstLedgerDay} max={lastLedgerDay} required onChange={(e) => setThrough(e.target.value)} /></label>}
        <button className="button button-neutral" type="submit">Kapsamı uygula</button>
      </form>
      <div className="analysis-shortcuts"><span>Seçili kesimle bitir:</span>{[7, 14, 30].map((days) => <button key={days} type="button" className="button button-neutral button-compact" onClick={() => preset(days)}>{days} gün</button>)}
        <small>{analysisDays} güne kadar · v{scope.version} kaynak günleri {dateLabel(board.earliest)} – {dateLabel(board.latest, true)}</small></div>
      {formError && <LedgerErrorNote>{formError}</LedgerErrorNote>}
    </details>
  </section>;
}

function Reader({ tool, search, workspace }: { tool: AnalysisTool; search: string; workspace?: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const router = useRouter(), boundary = boundaryFor(workspace);
  const [state, setState] = useState<{ board?: AnalysisBoard; error?: string }>({}), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(), q = new URLSearchParams(search);
    q.delete("demo"); q.delete("workspace");
    let result: Promise<AnalysisBoard>;
    if (workspace) {
      q.set("view", tool);
      result = scopedClient(workspace, invalidateWorkspace)(`ledger/analysis?${q}`, { signal: controller.signal }).then((r) => r.json());
    } else {
      result = import("@/lib/analysis/sample").then(({ readAnalysisSample }) => {
        const data = readAnalysisSample(tool, q);
        if (data.format !== "json") throw new Error("Analiz görünümü okunamadı.");
        return data.view;
      });
    }
    result.then((board) => { if (!controller.signal.aborted) setState({ board }); }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ error: error instanceof Error ? error.message : "Analiz hazırlanamadı." });
    });
    return () => controller.abort();
  }, [tool, search, workspace, retry, invalidateWorkspace]);
  useEffect(() => {
    if (!state.board) return;
    const anchor = window.location.hash.slice(1);
    if (anchors.includes(anchor)) {
      const target = document.getElementById(anchor);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    }
  }, [state.board]);
  const board = state.board;
  const move = (params: Options, anchor?: string) => router.push(`${analysisHref(tool, boundary, params)}${anchor ? `#${anchor}` : ""}`, { scroll: false });
  const filter = (patch: Options, anchor?: string) => { if (board) move({ ...paramsOf(board), ...patch }, anchor); };
  return <>
    <AnalysisTabs active={tool} boundary={boundary} scope={board?.scope} through={board?.through} />
    {state.error ? <section className="panel analysis-error"><LedgerErrorNote>{state.error}</LedgerErrorNote><div className="analysis-links"><TextLink href={analysisHref(tool, boundary)}>Analize dön</TextLink>
      <button type="button" className="button button-neutral button-compact" onClick={() => { setState({}); setRetry((n) => n + 1); }}>Tekrar dene</button></div></section>
      : !board ? <div className="panel ledger-loading" role="status">Defter kesimi okunuyor…</div>
      : !board.scope.version ? <section className="panel"><EmptyState icon={BookOpenCheck} title="Analiz için finans defterinde kayıt gerekli" text="Özel alana örnek tutar eklenmedi. Doğrulanmış finans kayıtlarını aktarın veya ayrı örneği inceleyin." link={{ href: "/finans-defteri", label: "Finans defterini aç" }} /></section>
      : <><ScopeEditor board={board} boundary={boundary} move={move} />
        {board.kind === "channels" ? <ChannelsView board={board} boundary={boundary} onPage={(page) => filter({ page }, "analiz-dayanak")} />
          : board.kind === "returns" ? <ReturnsView board={board} boundary={boundary} apply={filter} /> : <VersionsView board={board} boundary={boundary} apply={filter} />}</>}
  </>;
}

export function AnalysisDesk({ tool }: { tool: AnalysisTool }) {
  const query = useSearchParams(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const mode = analysisMode(query, workspace, !!snapshot || signupAllowed !== null);
  const { title, description, Icon } = analysisMeta[tool];
  return <div className="page-flow analysis-page" data-analysis={tool}>
    <PageHeading eyebrow="ANALİZ MASALARI / FİNANS DEFTERİ" title={title} subtitle={description}>
      {mode === "private" && <TextLink href={analysisHref(tool, { demo: true })}>Örnek analizi aç</TextLink>}
      {mode === "demo" && workspace && <TextLink href={analysisHref(tool, { workspace })}>Özel analize dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ?
      <section className="panel"><EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu analiz başka bir çalışma alanına bağlı" : "Geçerli bir analiz bağlantısı gerekli"}
        text="Bu bağlantıya başka bir alanın kaydı ya da örnek veri yerleştirilmedi."
        link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: analysisHref(tool), label: "Yeni analiz aç" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" label="ÜÇ KANALLI KONTROL PAKETİ" title="Sentetik analiz verisi" icon={Icon} showLink={!workspace}
        text="Bu üç masanın iki sürümlü örneği ayrı bir kontrol paketidir. Özel alanınıza ve diğer demo defterlerine eklenmez." />}
      <Reader key={`${tool}:${mode}:${workspace ?? ""}:${query}`} tool={tool} search={query.toString()} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
