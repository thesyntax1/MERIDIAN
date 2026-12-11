"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpenCheck, CalendarRange, ChevronDown, Download, Fingerprint, LockKeyhole, RefreshCw } from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import { addDays, channels, dateLabel, type ChannelFilter } from "@/lib/commerce";
import { controlFile, controlPath } from "@/lib/control/location";
import { checkControlScope, controlDays, controlHref, controlParams, type ControlPath, type ControlTool } from "@/lib/control/query";
import type { ControlBoard } from "@/lib/control/report";
import { firstLedgerDay, periodDays, type DecisionBoundary } from "@/lib/decision/location";
import { rangeLabel } from "../analysis/common";
import { DeskBanner } from "../desk-banner";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { BridgeView } from "./bridge";
import { CloseView } from "./close";
import { Badge, controlMeta, ControlTabs } from "./common";
import { ExpensesView } from "./expenses";
import { PulseView } from "./pulse";

const allowedAnchors = new Set(["kontrol-liste", "kontrol-dayanak", "kontrol-acik", "kontrol-listesi", "kontrol-selale"]);
function jump(anchor: string) {
  if (!allowedAnchors.has(anchor)) return;
  const target = document.getElementById(anchor); target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: "start" });
}
function CsvDownload({ board, boundary }: { board: ControlBoard; boundary: DecisionBoundary }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), task = useRef<AbortController | null>(null);
  const { invalidateWorkspace } = useWorkspace();
  useEffect(() => () => task.current?.abort(), []);
  async function download() {
    if (task.current) return;
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    const q = controlParams(board.kind, { ...controlPath(board), page: 1, openPage: 1, proofPage: 1 }); q.set("format", "csv");
    try {
      let blob: Blob;
      if (boundary.workspace) {
        q.set("view", board.kind);
        blob = await (await scopedClient(boundary.workspace, invalidateWorkspace)(`ledger/control?${q}`, { signal: controller.signal })).blob();
      } else {
        const { readControlSample } = await import("@/lib/control/sample"), report = readControlSample(board.kind, q);
        if (report.format !== "csv") throw new Error("CSV hazırlanamadı.");
        blob = new Blob([report.csv], { type: "text/csv;charset=utf-8" });
      }
      if (!controller.signal.aborted) downloadBlob(controlFile(board.kind, board, boundary), blob);
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "CSV hazırlanamadı."); }
    finally { if (!controller.signal.aborted) { task.current = null; setBusy(false); } }
  }
  return <div className="analysis-export"><button className="button button-neutral button-compact" type="button" onClick={() => void download()} disabled={busy}><Download size={16} /> {busy ? "Hazırlanıyor…" : "Dayanak CSV"}</button>{error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}
function ControlScope({ board, boundary, apply, exportKey }: { board: ControlBoard; boundary: DecisionBoundary; apply: (path: ControlPath) => void; exportKey: string }) {
  const { scope, today, head } = board;
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [through, setThrough] = useState(board.through), [channel, setChannel] = useState(scope.channel), [version, setVersion] = useState(String(scope.version)), [error, setError] = useState("");
  const throughMax = to ? [today, addDays(to, 90)].sort()[0] : today;
  function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    const next = { version: Number(version), from, to, channel };
    try {
      checkControlScope(board.kind, next, through, today);
      if (next.version > head) throw new Error("Bu defter sürümü bulunamadı.");
      apply({ scope: next, ...(board.kind === "pulse" ? { through, age: board.age } : {}) });
    } catch (err) { setError(err instanceof Error ? err.message : "Kapsam geçersiz."); }
  }
  return <section className="panel analysis-scope control-scope" aria-label="Kontrol kapsamı">
    <div className="analysis-scope-head"><span className="analysis-tab-icon"><Fingerprint size={19} /></span><div><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong>
      <small>{rangeLabel(scope)} · {periodDays(scope)} gün · {board.rules}</small></div>
      <div className="analysis-links">{board.pinned ? <Badge>Sabit kesim</Badge> : <TextLink href={controlHref(board.kind, boundary, controlPath(board))}>Kapsamı sabitle</TextLink>}
        {scope.version < head && <button type="button" className="text-link" onClick={() => apply({ ...controlPath(board), scope: { ...scope, version: head }, proofPage: 1, page: 1, openPage: 1 })}><RefreshCw size={15} /> Aynı tarihte günceli aç (v{head})</button>}</div>
      <CsvDownload key={exportKey} board={board} boundary={boundary} />
    </div>
    <details className="analysis-disclosure"><summary><CalendarRange size={16} /> Tarih, kanal ve sürüm <ChevronDown size={16} /></summary>
      <form className="analysis-scope-form" aria-label="Kontrol tarih ve kanal filtresi" onSubmit={submit}>
        <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" required min={firstLedgerDay} max={to || today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field-label"><span>Dönem sonu</span><input className="ledger-select" type="date" required min={from || firstLedgerDay} max={today} value={to} onChange={(e) => {
          const value = e.target.value; setTo(value);
          if (value && (value > through || through > addDays(value, 90))) setThrough(value);
        }} /></label>
        {board.kind === "pulse" && <label className="field-label"><span>Maliyet gözlem kesimi</span><input className="ledger-select" type="date" required min={to || firstLedgerDay} max={throughMax} value={through} onChange={(e) => setThrough(e.target.value)} /></label>}
        <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Kontrol kanalı" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field-label"><span>Defter sürümü</span><input className="ledger-select" type="number" min={1} max={head} step={1} required value={version} onChange={(e) => setVersion(e.target.value)} /></label>
        <button type="submit" className="button button-neutral">Kapsamı uygula</button>
      </form>
      <div className="control-scope-note"><small>En çok {controlDays} gün · Son {board.kind === "close" ? "defter hareketi" : board.kind === "expenses" ? "gider hareketi" : "satış"}: {board.latest ? dateLabel(board.latest, true) : "yok"}. Kayıtların tamlığını göstermez.</small><TextLink href={controlHref(board.kind, boundary)}>Son kapsamı aç</TextLink></div>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    </details>
  </section>;
}
function Reader({ tool, workspace, search }: { tool: ControlTool; workspace?: string; search: string }) {
  const router = useRouter(), { invalidateWorkspace } = useWorkspace();
  const boundary: DecisionBoundary = workspace ? { workspace } : { demo: true };
  const [retry, setRetry] = useState(0), [status, setStatus] = useState<{ key: string; board?: ControlBoard; error?: string }>({ key: "" });
  const key = `${retry}:${search}`, pending = key !== status.key, board = status.board;
  useEffect(() => {
    const controller = new AbortController(), params = new URLSearchParams(search); params.delete("workspace"); params.delete("demo");
    const request: Promise<ControlBoard> = workspace ? (() => {
      params.set("view", tool);
      return scopedClient(workspace, invalidateWorkspace)(`ledger/control?${params}`, { signal: controller.signal }).then((r) => r.json());
    })() : import("@/lib/control/sample").then(({ readControlSample }) => {
      const result = readControlSample(tool, params); if (result.format !== "json") throw new Error("Kontrol masası okunamadı."); return result.view;
    });
    request.then((next) => { if (!controller.signal.aborted) setStatus({ key, board: next }); })
      .catch((err) => { if (!controller.signal.aborted) setStatus({ key, error: err instanceof Error ? err.message : "Kontrol masası okunamadı." }); });
    return () => controller.abort();
  }, [tool, workspace, search, key, invalidateWorkspace]);
  useEffect(() => { if (!pending && board) jump(location.hash.slice(1)); }, [pending, board]);
  function apply(path: ControlPath, anchor?: string) {
    const href = controlHref(tool, boundary, path);
    if (href === `${location.pathname}${location.search}`) {
      if (anchor) jump(anchor); else setRetry((n) => n + 1);
    } else router.push(href + (anchor ? `#${anchor}` : ""), { scroll: !anchor });
  }
  const move = (path: ControlPath, anchor?: string) => { if (board) apply({ ...controlPath(board), ...path }, anchor); };
  return <>
    <ControlTabs tool={tool} boundary={boundary} board={pending ? undefined : board} />
    {pending && <div className="panel ledger-loading control-loading" role="status">{board ? "Yeni seçim okunuyor…" : "Kontrol kesimi okunuyor…"}</div>}
    {!pending && status.error && <section className="panel analysis-error"><LedgerErrorNote>{status.error}</LedgerErrorNote><div className="analysis-links"><TextLink href={controlHref(tool, boundary)}>Masaya dön</TextLink><button className="button button-neutral button-compact" type="button" onClick={() => setRetry((n) => n + 1)}>Tekrar dene</button></div></section>}
    {board && (board.scope.version === 0 ? !pending && <section className="panel"><EmptyState title="Özel finans defterinde henüz kayıt yok" text="Kontrol masaları özel alana örnek rakam yerleştirmez. Rapor için kendi test defterinizi ekleyin ya da ayrı örneği açın." icon={BookOpenCheck} link={{ href: "/finans-defteri", label: "Finans defterini aç" }} /></section>
      : <div className="control-content" inert={pending || undefined} aria-busy={pending}>
        <ControlScope key={`${board.scope.version}:${board.scope.channel}:${board.scope.from}:${board.scope.to}:${board.through}`} board={board} boundary={boundary} apply={apply} exportKey={controlParams(tool, controlPath(board)).toString()} />
        {board.kind === "close" ? <CloseView board={board} boundary={boundary} move={move} /> : board.kind === "expenses" ? <ExpensesView board={board} boundary={boundary} move={move} />
          : board.kind === "bridge" ? <BridgeView board={board} boundary={boundary} move={move} /> : <PulseView board={board} boundary={boundary} move={move} />}
      </div>)}
  </>;
}
export function ControlDesk({ tool }: { tool: ControlTool }) {
  const query = useSearchParams(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const mode = analysisMode(query, workspace, !!snapshot || signupAllowed !== null), { title, caption, Icon } = controlMeta[tool];
  return <div className="page-flow analysis-page control-page" data-control={tool}>
    <PageHeading eyebrow="KONTROL MASALARI / FİNANS DEFTERİ" title={title} subtitle={caption}>
      {mode === "private" && <TextLink href={controlHref(tool, { demo: true })}>Örnek masayı aç</TextLink>}{mode === "demo" && workspace && <TextLink href={controlHref(tool, { workspace })}>Özel masaya dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ? <section className="panel">
      <EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu kontrol bağlantısı başka bir çalışma alanına bağlı" : "Geçerli bir kontrol bağlantısı gerekli"}
        text="Bağlantının ait olmadığı kayıt veya örnek veriler burada gösterilmez." link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: controlHref(tool), label: "Yeni masa aç" }} />
    </section> : <>
      {mode === "demo" && <DeskBanner tone="finance" label="İKİ SÜRÜMLÜ KONTROL" title="Sentetik satış ve hakediş defteri" icon={Icon} showLink={!workspace}
        text="Dört masa aynı salt okunur örneği kullanır. Özel defterinizden ve diğer örneklerden ayrıdır." />}
      <Reader key={`${tool}:${mode}:${workspace ?? ""}`} tool={tool} workspace={mode === "private" ? workspace : undefined} search={query.toString()} />
    </>}
  </div>;
}
