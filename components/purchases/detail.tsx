"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, FileCheck2, RefreshCw, Truck } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { purchaseCsv } from "@/lib/purchases/export";
import { purchaseRef, type PurchaseDetail, type PurchaseMovement, type PurchaseStatus } from "@/lib/purchases/model";
import { paginate } from "@/lib/ledger/view";
import { amount, LedgerErrorNote, Pages } from "../ledger/common";
import { Dialog, TextLink } from "../ui";
import { downloadBlob } from "../workspace";
import type { WorkspaceClient } from "../workspace-client";

export const purchaseStates: Record<PurchaseStatus, [string, string]> = { draft: ["Taslak", "neutral"], ordered: ["Teyitli", "blue"], partial: ["Kısmi işlem", "amber"], received: ["Teslim tamam", "green"], closed: ["İptalle kapandı", "neutral"], void: ["Geri çekildi", "neutral"] };
export const movementLabels: Record<PurchaseMovement["kind"], string> = { confirm: "Teyidi kaydet", receive: "Teslim al", cancel: "Açık adet iptali", reschedule: "Teslim gününü değiştir", void: "Taslağı geri çek" };
const timestamp = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
export function OrderBadge({ status }: { status: PurchaseStatus }) { const [text, tone] = purchaseStates[status]; return <span className={`badge badge-${tone}`}>{text}</span>; }

function ActivityForm({ p, today, staleDraft, client, focusSku, onDone }: { p: PurchaseDetail; today: string; staleDraft: boolean; client: WorkspaceClient; focusSku?: string; onDone: (order: PurchaseDetail) => void }) {
  const applicable: PurchaseMovement["kind"][] = p.state === "draft" ? (staleDraft ? ["void"] : ["confirm", "void"]) : ["receive", "reschedule", "cancel"];
  const open = p.rows.filter((r) => r.remaining > 0);
  const [kind, setKind] = useState<PurchaseMovement["kind"]>(applicable[0]);
  const [sku, setSku] = useState(open.some((r) => r.sku === focusSku) ? focusSku! : open[0]?.sku ?? "");
  const [date, setDate] = useState(today), [eta, setEta] = useState("");
  const [units, setUnits] = useState(""), [document, setDocument] = useState(""), [note, setNote] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const retry = useRef<{ body: string; id: string } | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const hasSku = kind !== "confirm" && kind !== "void";
  async function submit(e: FormEvent) {
    e.preventDefault(); if (active.current) return;
    const movement = { kind, date, note, ...(kind === "void" ? {} : { document: document.trim() }), ...(hasSku ? { sku } : {}),
      ...(kind === "confirm" || kind === "reschedule" ? { eta } : {}), ...(kind === "receive" || kind === "cancel" ? { units: Number(units) } : {}) };
    const body = JSON.stringify(movement);
    if (!retry.current || retry.current.body !== body) retry.current = { body, id: crypto.randomUUID() };
    const controller = new AbortController(); active.current = controller; setError(""); setBusy(true);
    try {
      const result: { order: PurchaseDetail } = await (await client("purchases", { signal: controller.signal, body: { action: "move", order: p.seed.id, revision: p.revision, requestId: retry.current.id, movement } })).json();
      if (!controller.signal.aborted) onDone(result.order);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Hareket yazılamadı."); }
    finally { if (!controller.signal.aborted) setBusy(false); active.current = null; }
  }
  return <form className="order-form" onSubmit={submit}>
    <h3>Belgeye bağlı hareket</h3>
    <label className="field-label"><span>Hareket türü</span><select aria-label="Hareket türü" className="ledger-select" disabled={busy} value={kind} onChange={(e) => { setKind(e.target.value as PurchaseMovement["kind"]); setError(""); }}>{applicable.map((x) => <option key={x} value={x}>{movementLabels[x]}</option>)}</select></label>
    <div className="order-fields">
      <label className="field-label"><span>İşlem günü</span><input aria-label="İşlem günü" required type="date" min={p.lastDate} max={today} value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} /></label>
      {hasSku && <label className="field-label"><span>İşlem SKU’su</span><select aria-label="İşlem SKU’su" className="ledger-select" value={sku} disabled={busy} onChange={(e) => setSku(e.target.value)}>{open.map((r) => <option value={r.sku} key={r.sku}>{r.sku} · {number(r.remaining)} açık</option>)}</select></label>}
      {kind !== "void" && <label className="field-label"><span>Belge referansı</span><input aria-label="Belge referansı" required maxLength={80} value={document} disabled={busy} onChange={(e) => setDocument(e.target.value)} placeholder={kind === "confirm" ? "Sipariş teyit no" : kind === "receive" ? "İrsaliye no" : "Değişiklik belge no"} /></label>}
      {(kind === "confirm" || kind === "reschedule") && <label className="field-label"><span>Teyitli geliş günü</span><input aria-label="Teyitli geliş günü" required type="date" min={date} max="2099-12-31" value={eta} disabled={busy} onChange={(e) => setEta(e.target.value)} /></label>}
      {(kind === "receive" || kind === "cancel") && <label className="field-label"><span>İşlenen adet</span><input aria-label="İşlenen adet" required type="number" min="1" max={open.find((row) => row.sku === sku)?.remaining} step="1" value={units} disabled={busy} onChange={(e) => setUnits(e.target.value)} /></label>}
    </div>
    <label className="field-label"><span>İşlem notu</span><textarea aria-label="İşlem notu" required minLength={4} maxLength={300} rows={2} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} /></label>
    <p className="ledger-table-note">Belge ve tek satır not zorunludur (taslağı geri çekmek için yalnız not). Hareket stok sayımını veya kasa kaydını değiştirmez.</p>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    <button type="submit" className="button button-primary" disabled={busy}><FileCheck2 size={15} /> {busy ? "Kaydediliyor…" : "Hareketi kaydet"}</button>
  </form>;
}

export function PurchaseDrawer({ detail, client, workspace, today, inventory, pinned, focusSku, onClose, onSelect, onDone }: { detail: PurchaseDetail; client: WorkspaceClient | null;
  workspace?: string; today: string; inventory?: string; pinned: boolean; focusSku?: string; onClose: () => void; onSelect: (rev: number | null) => void; onDone: (order: PurchaseDetail) => void;
}) {
  const [eventPage, setEventPage] = useState(1), [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false), task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const { seed, totals: t } = detail;
  const staleDraft = detail.state === "draft" && inventory !== seed.source.inventory;
  const canWrite = !!client && !pinned && (detail.state === "draft" || t.remaining > 0);
  const events = paginate([...detail.events].reverse(), eventPage, 10);
  const planHref = workspace ? `/stok-planlayici?${new URLSearchParams({ workspace, plan: seed.source.plan })}` : "/stok-planlayici?demo=1";
  async function exportVersion(report: "order" | "journal") {
    if (task.current) return;
    const name = `meridian-tedarik-${report}-v${detail.revision}.csv`;
    if (!client) { downloadBlob(name, new Blob([purchaseCsv(detail, report)], { type: "text/csv;charset=utf-8" })); return; }
    const controller = new AbortController(); task.current = controller; setExporting(true); setExportError("");
    try {
      const response = await client(`purchases/export?${new URLSearchParams({ order: seed.id, revision: String(detail.revision), report })}`, { signal: controller.signal });
      const blob = await response.blob(); if (!controller.signal.aborted) downloadBlob(name, blob);
    } catch (e) { if (!controller.signal.aborted) setExportError(e instanceof Error ? e.message : "Sürüm CSV’si indirilemedi."); }
    finally { task.current = null; if (!controller.signal.aborted) setExporting(false); }
  }
  return <Dialog title={purchaseRef(seed.id)} description={`${seed.supplier} · ${seed.supplierCode} · Sürüm ${detail.revision}`} variant="drawer" icon={Truck} onClose={onClose}>
    <div className="order-drawer">
      <div className="studio-action-group"><OrderBadge status={detail.state} />{pinned && <span className="badge badge-blue">Sabit dayanak</span>}{staleDraft && client && <span className="badge badge-amber">Eski stok kesimi</span>}</div>
      <div className="order-meter" role="img" aria-label={`${t.units} planlanan, ${t.received} alınan, ${t.cancelled} iptal, ${t.remaining} teyitli açık adet`}>
        <i className="received" style={{ width: `${t.received / t.units * 100}%` }} /><i className="canceled" style={{ width: `${t.cancelled / t.units * 100}%` }} /><i className="outstanding" style={{ width: `${t.remaining / t.units * 100}%` }} /></div>
      <dl className="detail-list"><div><dt>Plan / teslim / iptal / teyitli açık</dt><dd>{number(t.units)} / {number(t.received)} / {number(t.cancelled)} / {number(t.remaining)}</dd></div>
        <div><dt>Planlanan / açık maliyet</dt><dd>{amount(t.cost)} / {amount(t.openCost)}</dd></div>
        <div><dt>Stok kesimi</dt><dd>{dateLabel(seed.source.cut, true)}</dd></div>
        {detail.confirmation && <div><dt>İlk teyit</dt><dd>{detail.confirmation.document} · {dateLabel(detail.confirmation.eta, true)}</dd></div>}
      </dl>
      <TextLink href={planHref}>Sabit stok planını aç</TextLink>
      {staleDraft && client && !pinned && <p className="quality-note">Bu taslak artık etkin olmayan stok kesimine bağlı. Teyit yerine geri çekebilir, yeni kesimden plan oluşturabilirsiniz.</p>}
      <div className="order-drawer-tools">
        {client && <label className="field-label"><span>Gösterilen sürüm</span><select aria-label="Gösterilen sürüm" className="ledger-select" value={pinned ? String(detail.revision) : "latest"} onChange={(e) => onSelect(e.target.value === "latest" ? null : Number(e.target.value))}><option value="latest">Güncel · v{detail.head}</option>{Array.from({ length: detail.head + 1 }, (_, i) => <option key={i} value={i}>v{i}{i === 0 ? " · İlk taslak" : ""}</option>).reverse()}</select></label>}
        {client && !pinned && <button type="button" className="button button-neutral button-compact" onClick={() => onSelect(null)}><RefreshCw size={14} /> Kaydı yenile</button>}
        <button type="button" className="button button-neutral button-compact" disabled={exporting} onClick={() => void exportVersion("order")}><Download size={14} /> Kalem CSV</button>
        <button type="button" className="button button-neutral button-compact" disabled={exporting} onClick={() => void exportVersion("journal")}><Download size={14} /> Hareket CSV</button>
      </div>
      {exportError && <LedgerErrorNote>{exportError}</LedgerErrorNote>}
      {focusSku && <p className="quality-note">İnceleme odağı: <strong>{focusSku}</strong></p>}
      <section className="order-lines"><h3>Sipariş kalemleri</h3><ul className="studio-simple-list">{detail.rows.map((r) => <li key={r.sku} className={r.sku === focusSku ? "order-highlight" : ""}>
        <div className="order-line-title"><strong>{r.sku} · {r.product}</strong><small>{amount(r.unitCost)} / adet</small></div>
        {detail.confirmation && r.eta && <div className="order-dates"><span>İlk vade <b>{dateLabel(detail.confirmation.eta, true)}</b></span><span>Son vade <b>{dateLabel(r.eta, true)}</b></span>{!pinned && r.eta < today && r.remaining > 0 && <span className="badge badge-amber">Gecikmiş</span>}</div>}
        <dl className="order-qty"><div><dt>Planlanan</dt><dd>{number(r.units)}</dd></div><div><dt>Teslim</dt><dd>{number(r.received)}</dd></div><div><dt>İptal</dt><dd>{number(r.cancelled)}</dd></div><div><dt>Teyitli açık</dt><dd>{number(r.remaining)}</dd></div></dl>
      </li>)}</ul></section>
      {canWrite && client && <ActivityForm key={`${detail.revision}:${staleDraft}`} p={detail} today={today} staleDraft={staleDraft} client={client} focusSku={focusSku} onDone={onDone} />}
      {!client && <p className="detail-note">Örnek defter salt okunur. Bir belge kaydından sonra teslim edilen adet yoldaki stoka yeniden girmez.</p>}
      <section className="ops-timeline"><h3>Hareket geçmişi</h3><ol>{events.items.map(({ revision, movement: m, at, actor }) => <li key={revision}><strong>v{revision} · {movementLabels[m.kind]}{("sku" in m) && ` · ${m.sku}`}</strong>
        <small>İşlem {dateLabel(m.date, true)} · Kayıt {timestamp.format(new Date(at))} · {actor}</small>
        <p>{"units" in m && `${number(m.units)} adet · `}{"eta" in m && `Vade ${dateLabel(m.eta, true)} · `}{"document" in m && `${m.document} · `}{m.note}</p></li>)}
        {events.page === events.pages && <li><strong>v0 · Fonlanan plandan taslak</strong><small>{timestamp.format(new Date(seed.createdAt))} · {seed.actor}</small><p>{seed.note}</p></li>}
      </ol><Pages result={events} onPage={setEventPage} label="Hareket geçmişi" /></section>
    </div>
  </Dialog>;
}
