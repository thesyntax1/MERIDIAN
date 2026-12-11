"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, CalendarClock, Check, ChevronDown, ClipboardCheck, FileCheck2, FileQuestion, ListPlus, Search, ShieldCheck, Trash2 } from "lucide-react";
import { analysisHref } from "@/lib/analysis/query";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { maxCostRows, type CostCommandInput, type CostEntryInput, type CostPreview, type CostSaved } from "@/lib/growth/cost-plan";
import type { CostBoard, CostLine, CostSale } from "@/lib/growth/costs";
import { costStatuses, growthHref, type GrowthPath } from "@/lib/growth/query";
import { keyOf } from "@/lib/ledger/model";
import { orderHref } from "@/lib/ledger/order-links";
import { AnalysisMetric, rangeLabel } from "../analysis/common";
import { amount, LedgerErrorNote, Pages, signed } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient, WorkspaceRequestError } from "../workspace-client";
import { costLabels, GrowthHero } from "./common";

type DraftRow = { sale: CostSale; date: string; amount: string };
const tone = { missing: "amber", after: "blue", costed: "green" } as const;
const rowId = (s: CostSale) => keyOf(s.event);
const jump = () => {
  const el = document.getElementById("maliyet-taslagi"); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "start" });
};
function Source({ line: { sale, first }, board, boundary }: { line: CostLine; board: CostBoard; boundary: DecisionBoundary }) {
  const { event: e, origin, version } = sale;
  return <details className="growth-proof growth-cost-source"><summary><span><strong>Satış dayanağı</strong><small>{origin.file} · kayıt {origin.row} · v{version}</small></span><ChevronDown size={16} /></summary>
    <dl className="detail-list">
      <div><dt>Satış olayı</dt><dd>{e.id}</dd></div><div><dt>Sipariş / satır</dt><dd>{e.orderId} / {e.lineId}</dd></div><div><dt>Satış günü</dt><dd>{dateLabel(e.date, true)}</dd></div>
      <div><dt>Adet / indirim sonrası satış</dt><dd>{number(e.units)} / {amount(e.gross - e.discount)}</dd></div>
      <div><dt>İlk bağlı maliyet</dt><dd>{first ? `${amount(first.event.amount)} · ${dateLabel(first.event.date)} · ${first.event.id}` : "Bu sürümde kayıt yok"}</dd></div>
      {first && <div><dt>Maliyet kaynağı</dt><dd>{first.origin.file} · kayıt {first.origin.row} · v{first.version}</dd></div>}
    </dl>
    {boundary.workspace && <TextLink href={orderHref({ ...boundary, scope: { ...board.scope, channel: e.channel }, order: { id: e.orderId, channel: e.channel } })}>Sipariş dayanağını aç</TextLink>}
  </details>;
}
function CostSearch({ initial, filter }: { initial: string; filter: (q: string) => void }) {
  const [q, setQ] = useState(initial);
  return <form className="growth-filter" aria-label="Maliyet kalemi ara" onSubmit={(e) => { e.preventDefault(); filter(q.trim()); }}>
    <label className="field-label"><span>Ürün, SKU, satış veya sipariş</span><input className="ledger-select" type="search" value={q} maxLength={80} placeholder="Örn. Cam Matara" onChange={(e) => setQ(e.target.value)} /></label>
    <button type="submit" className="button button-neutral"><Search size={15} /> Ara</button>{initial && <button type="button" className="text-link" onClick={() => { setQ(""); filter(""); }}>Aramayı temizle</button>}
  </form>;
}
export function CostsView({ board, boundary, apply, refresh }: { board: CostBoard; boundary: DecisionBoundary; apply: (next: GrowthPath, anchor?: string) => void; refresh: () => void }) {
  const { invalidateWorkspace } = useWorkspace();
  const { scope, counts } = board;
  const [rows, setRows] = useState<DraftRow[]>([]), [document, setDocument] = useState("");
  const [preview, setPreview] = useState<CostPreview | null>(null), [consent, setConsent] = useState(false);
  const [saved, setSaved] = useState<CostSaved | null>(null), [stale, setStale] = useState(false);
  const [phase, setPhase] = useState<"preview" | "commit" | null>(null), [error, setError] = useState("");
  const call = useRef<AbortController | null>(null);
  useEffect(() => () => call.current?.abort(), []);
  const canPrepare = scope.version === board.head && !stale && !saved;
  const clear = () => { setPreview(null); setConsent(false); setError(""); };
  function change(key: string, patch: Partial<Pick<DraftRow, "date" | "amount">>) {
    clear(); setRows((prior) => prior.map((r) => rowId(r.sale) === key ? { ...r, ...patch } : r));
  }
  function remove(key: string) { clear(); setRows((prior) => prior.filter((r) => rowId(r.sale) !== key)); }
  function toggle(sale: CostSale) {
    const k = rowId(sale);
    if (rows.some((r) => rowId(r.sale) === k)) remove(k);
    else if (rows.length < maxCostRows) { clear(); setRows((prior) => [...prior, { sale, date: sale.event.date, amount: "" }]); }
  }
  function exampleInputs() {
    clear(); setDocument("ORNEK-2026-11");
    setRows((prior) => prior.map((r) => ({ ...r, amount: r.sale.event.id === "T-G-710-1" ? "114,00" : r.sale.event.id === "W-G-902-1" ? "126,00" : "0" })));
  }
  async function submit(e: FormEvent, action: "preview" | "commit") {
    e.preventDefault();
    if (call.current || !canPrepare || !rows.length || (action === "commit" && (!preview?.fingerprint || !consent || !boundary.workspace))) return;
    const payload = { scope, document: document.trim(), rows: rows.map(({ sale: { event: { channel, id } }, date, amount: cost }): CostEntryInput => ({ id, channel, date, amount: cost })) };
    const input: CostCommandInput = action === "preview" ? { ...payload, action } : { ...payload, action, fingerprint: preview!.fingerprint!, consent: true };
    const controller = new AbortController(); call.current = controller;
    setPhase(action); setError("");
    if (action === "preview") { setConsent(false); setPreview(null); }
    try {
      if (!boundary.workspace) {
        const plan = (await import("@/lib/growth/sample")).demoCosts(input);
        if (!controller.signal.aborted) setPreview(plan);
      } else {
        const response = await scopedClient(boundary.workspace, invalidateWorkspace)("ledger/growth", { signal: controller.signal, body: input });
        const data = await response.json() as { action: "preview"; plan: CostPreview } | { action: "commit"; saved: CostSaved };
        if (controller.signal.aborted) return;
        if (data.action === "preview") setPreview(data.plan);
        else { setSaved(data.saved); setRows([]); setDocument(""); setPreview(null); setConsent(false); }
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof WorkspaceRequestError && failure.status === 409) { setPreview(null); setConsent(false); setStale(true); }
      setError(failure instanceof Error ? failure.message : "Maliyet paketi hazırlanamadı.");
    } finally { if (!controller.signal.aborted) { setPhase(null); call.current = null; } }
  }
  return <>
    <GrowthHero kind="costs" tagline={`MALİYET KAPSAMI · v${scope.version}`} title="Eksik satırı bulun, maliyeti belgesiyle tamamlayın." note="Bu kuyruk yalnız seçili tarihlerdeki satış kalemlerini içerir. Kesimden sonra maliyet gelen satırlar ayrıca görünür; ikinci maliyet eklenmez."
      label="Kesimde maliyet kaydı olan satış" value={counts.all ? `${number(counts.costed)} / ${number(counts.all)}` : "—"} foot={`${rangeLabel(scope)} · Kayıt bulunması maliyetin tamlığını garanti etmez.`} />
    <section className="analysis-metrics" aria-label="Maliyet göstergeleri">
      <AnalysisMetric Icon={FileQuestion} label="Henüz maliyet kaydı olmayan" value={number(counts.missing)} note="Yalnız güncel sürümde belgeli taslağa alınabilir." tone="amber" />
      <AnalysisMetric Icon={CalendarClock} label="Maliyeti kesimden sonra olan" value={number(counts.after)} note="Kayıt var; tarih kapsamı nedeniyle bu kesimde görünmüyor." tone="blue" />
      <AnalysisMetric Icon={ClipboardCheck} label="Kesimde eksik maliyetli satış" value={amount(board.affectedSales)} note="İndirim sonrası satış tutarıdır; eksik maliyetin tahmini değildir." tone="plum" />
    </section>
    <div className="growth-cost-layout">
      <section className="panel growth-panel growth-jump" id="maliyet-listesi" tabIndex={-1} aria-label="Maliyet kuyruğu">
        <SectionTitle title="Maliyet kuyruğu" caption={`${number(board.lines.count)} eşleşme · ${costLabels[board.status]}`}>
          {!!rows.length && <button className="button button-neutral button-compact" type="button" onClick={jump}><ListPlus size={16} /> Taslağı gör ({rows.length})</button>}
        </SectionTitle>
        <div className="analysis-filters" role="group" aria-label="Maliyet kaydı durumu">{costStatuses.map((status) => <button type="button" key={status} aria-pressed={status === board.status}
          onClick={() => apply({ status, page: 1 }, "maliyet-listesi")}>{costLabels[status]} <small>{number(counts[status])}</small></button>)}</div>
        <CostSearch key={board.q} initial={board.q} filter={(q) => apply({ q, page: 1 }, "maliyet-listesi")} />
        {board.lines.count ? <ul className="growth-rows growth-cost-rows">{board.lines.items.map((line) => {
          const { sale, state } = line, e = sale.event, key = rowId(sale), picked = rows.some((r) => rowId(r.sale) === key);
          return <li key={key} className="growth-cost-line"><div className="growth-cost-line-top"><div><h3>{e.product}</h3><small>{e.sku} · {e.orderId} · {e.channel}</small></div><span className={`badge badge-${tone[state]}`}>{costLabels[state]}</span></div>
            <div className="growth-cost-line-meta"><span><strong>{amount(e.gross - e.discount)}</strong> satış · {number(e.units)} adet</span>
              {state === "missing" && canPrepare && <button className="button button-neutral button-compact" type="button" disabled={!!phase || (!picked && rows.length >= maxCostRows)} aria-pressed={picked} aria-label={`${e.id} ${picked ? "taslaktan çıkar" : "taslağa ekle"}`} onClick={() => toggle(sale)}>{picked ? <Check size={14} /> : <ListPlus size={14} />} {picked ? "Taslakta" : "Taslağa ekle"}</button>}
            </div><Source line={line} board={board} boundary={boundary} /></li>;
        })}</ul> : <EmptyState icon={ClipboardCheck} title={counts.all ? "Bu filtrede maliyet kalemi yok" : "Bu tarihlerde satış kalemi yok"} text="Başka bir durum, arama veya tarih aralığı seçebilirsiniz." />}
        <Pages result={board.lines} label="Maliyet kuyruğu" onPage={(page) => apply({ page }, "maliyet-listesi")} />
      </section>
      <section className="panel growth-panel growth-cost-editor growth-jump" id="maliyet-taslagi" tabIndex={-1} aria-busy={!!phase} aria-label="Belgeli maliyet taslağı">
        <SectionTitle title="Belgeli maliyet taslağı" caption={`${number(rows.length)} / ${maxCostRows} kalem · Defter v${scope.version}`}><ShieldCheck size={21} /></SectionTitle>
        {saved ? <div className="growth-saved" role="status"><span><Check size={18} /> Defter v{saved.version} kaydedildi</span><p>{saved.count} yeni ürün maliyeti · {saved.file}</p>
          <TextLink href={growthHref("costs", boundary, { scope: { ...scope, version: saved.version } })}>Yeni sürümde kuyruğu aç</TextLink>
          <TextLink href={analysisHref("versions", boundary, { scope: { ...scope, version: saved.version }, base: scope.version })}>Sürüm farkını aç</TextLink></div>
          : !canPrepare ? <div className="growth-editor-note"><strong>Bu kesim artık yazmaya kapalı.</strong><p>Geçmiş sürümün dayanağını inceleyebilirsiniz. Kayıt için güncel kuyruğu açın.</p><button type="button" className="button button-neutral" onClick={() => { clear(); setStale(false); setRows([]); setDocument(""); refresh(); }}>Güncel kuyruğu aç</button></div>
            : !rows.length ? <div className="growth-editor-note"><strong>Önce kuyruktan bir satış kalemi seçin.</strong><p>Tek belge referansına ait kalemleri birlikte doğrulayın. Belge yüklenmez; yalnızca kişisel bilgi içermeyen referans kullanılır.</p></div> : <>
              <form onSubmit={(e) => void submit(e, "preview")} className="growth-cost-form">
                <label className="field-label"><span>Belge referansı</span><input className="ledger-select" type="text" required maxLength={40} value={document} disabled={!!phase} placeholder="Örn. URUN-2026-11" onChange={(e) => { clear(); setDocument(e.target.value); }} /></label>
                <p>Satırın toplam gerçek maliyetini girin, birim maliyeti değil. Belge 0 gösteriyorsa açıkça <strong>0</strong> yazın. Önerilen satış günü yerine belgedeki geçerli gider gününü seçebilirsiniz.</p>
                <ul>{rows.map(({ sale, date, amount: cost }) => { const e = sale.event, key = rowId(sale); return <li key={key} className="growth-draft-line">
                  <header><div><strong>{e.product}</strong><small>{e.id} · {e.channel} · {number(e.units)} adet</small></div><button className="icon-button icon-outlined" type="button" aria-label={`${e.id} kalemini kaldır`} disabled={!!phase} onClick={() => remove(key)}><Trash2 size={15} /></button></header>
                  <div><label className="field-label"><span>Toplam maliyet (₺)</span><input className="ledger-select" aria-label={`${e.id} toplam maliyet`} required maxLength={12} inputMode="decimal" value={cost} disabled={!!phase} placeholder="125,50" onChange={(event) => change(key, { amount: event.target.value })} /></label>
                    <label className="field-label"><span>Gider günü</span><input className="ledger-select" aria-label={`${e.id} gider günü`} type="date" required min={e.date} max={scope.to} value={date} disabled={!!phase} onChange={(event) => change(key, { date: event.target.value })} /></label></div>
                </li>; })}</ul>
                <div className="growth-form-actions">{boundary.demo && <button type="button" className="button button-neutral" onClick={exampleInputs} disabled={!!phase}>Örnek tutarları doldur</button>}
                  <button type="submit" className="button button-primary" disabled={!!phase}><FileCheck2 size={17} /> {phase === "preview" ? "Doğrulanıyor…" : "Maliyet ön izlemesi"}</button></div>
              </form>
              {preview && <form className="growth-cost-preview" aria-label="Yeni sürüm ön izlemesi" onSubmit={(e) => void submit(e, "commit")}>
                <div className="growth-preview-label"><ShieldCheck size={18} /><span>ÖN İZLEME · {preview.rules}</span></div>
                <h3>Defter v{scope.version} → v{scope.version + 1}</h3>
                <dl className="detail-list"><div><dt>Maliyet toplamı</dt><dd>{amount(preview.sum)}</dd></div><div><dt>İşlem dönemi kayıtlı sonucu</dt><dd>{amount(preview.before.result)} → {amount(preview.after.result)}</dd></div>
                  <div><dt>Kayıtlı sonuç farkı</dt><dd>{signed(preview.delta)}</dd></div><div><dt>Kâr kesiminde eksik maliyet kalemi</dt><dd>{number(preview.before.missing)} → {number(preview.after.missing)}</dd></div></dl>
                <p>{preview.lines.length} satır · {preview.file}. Banka, ekstre ve stok hareketi oluşturulmaz.</p>
                {boundary.demo ? <p className="growth-demo-confirm">Sentetik ön izleme. Örnek deftere veya özel çalışma alanına kayıt yapılmaz.</p> : <>
                  <label className="growth-consent"><input type="checkbox" checked={consent} disabled={!!phase} onChange={(e) => setConsent(e.target.checked)} /><span>Belgeyi ve gider günlerini kontrol ettim. Bu maliyetleri yeni defter sürümüne eklemeyi onaylıyorum.</span></label>
                  <button type="submit" className="button button-primary" disabled={!consent || !!phase}>{phase === "commit" ? "Kaydediliyor…" : "Maliyetleri deftere kaydet"}<ArrowUpRight size={16} /></button>
                </>}
              </form>}
            </>}
        {error && <div className="growth-editor-error"><LedgerErrorNote>{error}</LedgerErrorNote></div>}
        <p className="card-note">Taslak açık sekmede ve bu kapsamda kalır. Tarih, kanal veya sürüm değişikliği taslağı kapatır. Kaydetmeden eski deftere dokunulmaz.</p>
      </section>
    </div>
  </>;
}
