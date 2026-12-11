"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpenCheck, CalendarRange, ChevronDown, Download, Fingerprint, LockKeyhole, RefreshCw } from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import { addDays, channels, dateLabel, type ChannelFilter } from "@/lib/commerce";
import { firstLedgerDay, lastLedgerDay, periodDays, type DecisionBoundary } from "@/lib/decision/location";
import { checkGrowthScope, growthDays, growthHref, growthParams, scopeKey, type GrowthPath, type GrowthTool } from "@/lib/growth/query";
import { growthFilename, type GrowthBoard } from "@/lib/growth/report";
import type { LedgerScope } from "@/lib/ledger/contracts";
import { rangeLabel } from "../analysis/common";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { BasketsView } from "./baskets";
import { GrowthTabs, growthMeta } from "./common";
import { CostsView } from "./costs";
import { PortfolioView } from "./portfolio";

const anchors = ["portfoy-listesi", "portfoy-dayanak", "sepet-listesi", "sepet-dayanak", "maliyet-listesi", "maliyet-taslagi"];
function jump(id: string) {
  if (!anchors.includes(id)) return;
  const el = document.getElementById(id); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "start" });
}
function optionsOf(board: GrowthBoard): GrowthPath {
  const { scope, q } = board;
  if (board.kind === "portfolio") return { scope, q, segment: board.segment, portfolioSort: board.sort, page: board.items.page, proofPage: board.proof.page,
    sku: board.selected ? { sku: board.selected.sku, channel: board.selected.channel } : null };
  if (board.kind === "baskets") return { scope, q, minimum: board.minimum, basketSort: board.sort, pair: board.selected, page: board.items.page, proofPage: board.proof.page };
  return { scope, q, status: board.status, page: board.lines.page };
}
function GrowthExport({ board, boundary }: { board: GrowthBoard; boundary: DecisionBoundary }) {
  const { invalidateWorkspace } = useWorkspace();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function download() {
    if (task.current) return;
    const controller = new AbortController(); task.current = controller;
    setBusy(true); setError("");
    const query = growthParams(board.kind, { ...optionsOf(board), page: 1, proofPage: 1 }); query.set("format", "csv");
    try {
      let file: Blob;
      if (boundary.workspace) {
        query.set("view", board.kind);
        file = await (await scopedClient(boundary.workspace, invalidateWorkspace)(`ledger/growth?${query}`, { signal: controller.signal })).blob();
      } else {
        const report = (await import("@/lib/growth/sample")).readGrowthSample(board.kind, query);
        if (report.format !== "csv") throw new Error("Rapor hazırlanamadı.");
        file = new Blob([report.csv], { type: "text/csv;charset=utf-8" });
      }
      if (!controller.signal.aborted) downloadBlob(growthFilename(board.kind, board, boundary), file);
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Rapor hazırlanamadı."); }
    finally { if (!controller.signal.aborted) { task.current = null; setBusy(false); } }
  }
  return <div className="growth-export"><button className="button button-neutral button-compact" type="button" onClick={download} disabled={busy}><Download size={16} /> {busy ? "Hazırlanıyor…" : "Büyüme CSV"}</button>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}
function Scope({ board, boundary, move, refresh, exportKey }: { board: GrowthBoard; boundary: DecisionBoundary; move: (path: GrowthPath) => void; refresh: () => void; exportKey: string }) {
  const { scope } = board;
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [channel, setChannel] = useState(scope.channel), [v, setV] = useState(String(scope.version)), [error, setError] = useState("");
  function setScope(next: LedgerScope) {
    setError("");
    try { move({ scope: checkGrowthScope(next) }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Kapsam geçersiz."); }
  }
  function submit(e: FormEvent) { e.preventDefault(); setScope({ from, to, channel, version: Number(v) }); }
  return <section className="panel analysis-scope growth-scope" aria-label="Büyüme kapsamı">
    <div className="analysis-scope-head"><span className="growth-symbol"><Fingerprint size={19} /></span><div><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong>
      <small>{rangeLabel(scope)} · {periodDays(scope)} gün · {board.rules}</small></div>
      <div className="analysis-links">{!board.pinned ? <TextLink href={growthHref(board.kind, boundary, optionsOf(board))}>Kapsamı sabitle</TextLink> : <span className="badge badge-neutral">Sabit kesim</span>}
        {scope.version < board.head && <button className="text-link" type="button" onClick={refresh}><RefreshCw size={14} /> Günceli aç (v{board.head})</button>}</div>
      <GrowthExport key={exportKey} board={board} boundary={boundary} />
    </div>
    <details className="analysis-disclosure"><summary><CalendarRange size={16} /> Tarih, kanal ve sürüm <ChevronDown size={16} /></summary>
      <form className="analysis-scope-form" aria-label="Büyüme tarih ve kanal filtresi" onSubmit={submit}>
        <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" min={firstLedgerDay} max={to || lastLedgerDay} required value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field-label"><span>Son işlem günü</span><input className="ledger-select" type="date" min={from || firstLedgerDay} max={lastLedgerDay} required value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Büyüme kanalı" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        <label className="field-label"><span>Defter sürümü</span><input className="ledger-select" type="number" min={1} max={board.head} step={1} required value={v} onChange={(e) => setV(e.target.value)} /></label>
        <button className="button button-neutral" type="submit">Kapsamı uygula</button>
      </form>
      <div className="analysis-shortcuts"><span>Seçili son günde bitir:</span>{[7, 14, 30].map((d) => <button type="button" key={d} className="button button-neutral button-compact" onClick={() => {
        const start = addDays(scope.to, 1 - d); setScope({ ...scope, from: start < firstLedgerDay ? firstLedgerDay : start });
      }}>{d} gün</button>)} <small>{growthDays} güne kadar · Kaynak günleri {dateLabel(board.bounds.from)} – {dateLabel(board.bounds.to, true)}</small></div>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    </details>
  </section>;
}
function GrowthReader({ tool, search, workspace }: { tool: GrowthTool; search: string; workspace?: string }) {
  const { invalidateWorkspace } = useWorkspace(), router = useRouter();
  const boundary: DecisionBoundary = workspace ? { workspace } : { demo: true };
  const [retry, setRetry] = useState(0), [result, setResult] = useState<{ key: string; board?: GrowthBoard; error?: string }>({ key: "" });
  const requestKey = `${retry}:${search}`, pending = result.key !== requestKey;
  useEffect(() => {
    const controller = new AbortController(), q = new URLSearchParams(search);
    q.delete("workspace"); q.delete("demo");
    const request: Promise<GrowthBoard> = workspace ? (() => {
      q.set("view", tool);
      return scopedClient(workspace, invalidateWorkspace)(`ledger/growth?${q}`, { signal: controller.signal }).then((r) => r.json());
    })() : import("@/lib/growth/sample").then(({ readGrowthSample }) => {
      const r = readGrowthSample(tool, q);
      if (r.format !== "json") throw new Error("Büyüme ekranı okunamadı.");
      return r.view;
    });
    request.then((board) => { if (!controller.signal.aborted) setResult({ key: requestKey, board }); })
      .catch((failure) => { if (!controller.signal.aborted) setResult({ key: requestKey, error: failure instanceof Error ? failure.message : "Büyüme ekranı okunamadı." }); });
    return () => controller.abort();
  }, [tool, search, workspace, requestKey, invalidateWorkspace]);
  useEffect(() => { if (!pending && result.board) jump(window.location.hash.slice(1)); }, [result.board, pending]);
  const current = result.board;
  function go(href: string, anchor?: string) {
    if (href === `${window.location.pathname}${window.location.search}`) {
      if (anchor) jump(anchor); else setRetry((n) => n + 1);
    } else router.push(`${href}${anchor ? `#${anchor}` : ""}`, { scroll: !anchor });
  }
  const move = (path: GrowthPath, anchor?: string) => go(growthHref(tool, boundary, path), anchor);
  const apply = (patch: GrowthPath, anchor?: string) => { if (current) move({ ...optionsOf(current), ...patch }, anchor); };
  const refresh = () => go(growthHref(tool, boundary));
  return <>
    <GrowthTabs current={tool} boundary={boundary} scope={pending ? undefined : current?.scope} />
    {pending && <div className="panel ledger-loading growth-loading" role="status">{current ? "Yeni seçim okunuyor…" : "Defter kesimi okunuyor…"}</div>}
    {!pending && result.error && <section className="panel analysis-error"><LedgerErrorNote>{result.error}</LedgerErrorNote><div className="analysis-links">
      <TextLink href={growthHref(tool, boundary)}>Masaya dön</TextLink><button className="button button-neutral button-compact" type="button" onClick={() => setRetry((n) => n + 1)}>Tekrar dene</button></div></section>}
    {current && (!current.scope.version ? !pending && <section className="panel"><EmptyState icon={BookOpenCheck} title="Özel finans defterinde henüz kayıt yok"
      text="Bu masaya örnek tutar yerleştirilmedi. Finans defterine doğrulanmış kayıt ekleyin veya ayrı örneği açın." link={{ href: "/finans-defteri", label: "Finans defterini aç" }} /></section> :
      <div className="growth-content" inert={pending} aria-busy={pending}>
        <Scope key={scopeKey(current.scope)} board={current} boundary={boundary} move={move} refresh={refresh} exportKey={requestKey} />
        {current.kind === "portfolio" ? <PortfolioView key={result.key} board={current} boundary={boundary} apply={apply} /> : current.kind === "baskets" ? <BasketsView key={result.key} board={current} boundary={boundary} apply={apply} />
          : <CostsView key={scopeKey(current.scope)} board={current} boundary={boundary} apply={apply} refresh={refresh} />}
      </div>)}
  </>;
}
export function GrowthDesk({ tool }: { tool: GrowthTool }) {
  const query = useSearchParams(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const mode = analysisMode(query, workspace, !!snapshot || signupAllowed !== null);
  const { title, caption, Icon } = growthMeta[tool];
  return <div className="page-flow analysis-page growth-page" data-growth={tool}>
    <PageHeading eyebrow="BÜYÜME MASALARI / FİNANS DEFTERİ" title={title} subtitle={caption}>
      {mode === "private" && <TextLink href={growthHref(tool, { demo: true })}>Örnek masayı aç</TextLink>}
      {mode === "demo" && workspace && <TextLink href={growthHref(tool, { workspace })}>Özel masaya dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ?
      <section className="panel"><EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu büyüme bağlantısı başka bir çalışma alanına bağlı" : "Geçerli bir büyüme bağlantısı gerekli"}
        text="Bağlantının ait olmadığı veri veya örnek, bu ekranda gösterilmez."
        link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: growthHref(tool), label: "Yeni masa aç" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" label="İKİ SÜRÜMLÜ ÖRNEK" title="Sentetik ürün ve sepet defteri" icon={Icon} showLink={!workspace}
        text="Bu örnek yalnız büyüme masalarına aittir. Maliyet ön izlemesi burada kayıt oluşturmaz; özel defterinize eklenmez." />}
      <GrowthReader key={`${tool}:${mode}:${workspace ?? ""}`} tool={tool} search={query.toString()} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
