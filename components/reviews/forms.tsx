"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, FilePlus2, PenLine } from "lucide-react";
import { addDays, dateLabel } from "@/lib/commerce";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { reviewApi, reviewHref } from "@/lib/reviews/location";
import { datesReview, dueMax, reviewLimits, transitions, verifiesBasis, type LiveReview, type ReviewAction, type ReviewDetail, type ReviewProposal } from "@/lib/reviews/model";
import { reviewActionButton } from "@/lib/reviews/presentation";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, SectionTitle } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";

export type OnSaved = (id: string, revision: number) => void;
function useAppend(workspace: string, saved: OnSaved) {
  const { invalidateWorkspace } = useWorkspace();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const attempt = useRef<{ serialized: string; requestId: string } | null>(null), task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function append(body: Record<string, unknown>) {
    if (task.current) return;
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    try {
      const serialized = JSON.stringify(body);
      if (serialized !== attempt.current?.serialized) attempt.current = { serialized, requestId: crypto.randomUUID() };
      const response = await scopedClient(workspace, invalidateWorkspace)(reviewApi, { signal: controller.signal, body: { ...body, requestId: attempt.current!.requestId } });
      const r = await response.json() as { id: string; revision: number };
      if (!controller.signal.aborted) { attempt.current = null; saved(r.id, r.revision); }
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "İnceleme hareketi kaydedilemedi."); }
    finally { if (!controller.signal.aborted) { setBusy(false); task.current = null; } }
  }
  return { busy, error, append };
}
function Followup({ date, set, today }: { date: string; set: (d: string) => void; today: string }) {
  return <label className="field-label"><span>Takip tarihi (TSİ)</span><input className="ledger-select" type="date" value={date} required min={today} max={dueMax(today)} onChange={(e) => set(e.target.value)} /></label>;
}
const defaultDue = (today: string) => [addDays(today, 3), dueMax(today)].sort()[0];
function CreateForm({ data, workspace, saved, reload }: { data: ReviewProposal; workspace: string; saved: OnSaved; reload: () => void }) {
  const { busy, error, append } = useAppend(workspace, saved);
  const [title, setTitle] = useState(""), [note, setNote] = useState(""), [due, setDue] = useState(defaultDue(data.today)), [confirm, setConfirm] = useState(false);
  function submit(e: FormEvent) { e.preventDefault(); if (confirm && data.fingerprint) void append({ action: "create", scope: data.basis.scope, fingerprint: data.fingerprint, title, note, due, confirm }); }
  return <section className="panel control-panel" aria-label="Kontrol dosyası oluşturma"><SectionTitle title="İncelemeyi başlat" caption="Bir dönem ve kanal için tek dosya. Sonraki dayanaklar aynı dosyaya eklenir."><FilePlus2 size={19} /></SectionTitle>
    <form className="review-form" onSubmit={submit}>
      <fieldset disabled={busy}><label className="field-label"><span>Dosya adı</span><input className="ledger-select" value={title} required minLength={4} maxLength={84} placeholder="Örn. Kasım II · hakediş" onChange={(e) => setTitle(e.target.value)} /></label>
        <Followup date={due} set={setDue} today={data.today} />
        <label className="field-label review-wide"><span>İlk inceleme notu</span><textarea value={note} required minLength={8} maxLength={600} rows={3} placeholder="Neyi kontrol edeceksin?" onChange={(e) => setNote(e.target.value)} /></label>
        <label className="review-confirm review-wide"><input type="checkbox" required checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /><span>Bu kesimi inceleme için sabitliyorum. Kayıt dönem kapatmaz, ödeme veya onay oluşturmaz.</span></label>
      </fieldset>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      <div className="review-tools"><button type="submit" className="button button-primary" disabled={busy || !confirm}><FilePlus2 size={16} /> {busy ? "Kaydediliyor…" : "Kontrol dosyasını oluştur"}</button>
        {error && <button type="button" className="button button-neutral" onClick={reload}>Ön izlemeyi yeniden oku</button>}</div>
    </form>
  </section>;
}
export function ReviewCreate({ data, boundary, saved, reload }: { data: ReviewProposal; boundary: DecisionBoundary; saved: OnSaved; reload: () => void }) {
  if (data.existing) return <section className="panel"><EmptyState title="Bu kapsamın kontrol dosyası var" text="Yeni bir dosya açmak yerine takip notlarını ve yeni defter dayanaklarını var olan dosyada tutun."
    link={{ href: reviewHref(boundary, { id: data.existing }), label: "Var olan dosyayı aç" }} /></section>;
  if (!boundary.workspace) return <section className="panel"><EmptyState title="Örnek kesim salt okunur" text="Örnek dosyalar özel çalışma alanına aktarılmaz. Kendi defterinizle Kapanış Kontrolü’nden yeni bir inceleme başlatabilirsiniz."
    link={{ href: reviewHref(boundary), label: "Örnek dosyalara dön" }} /></section>;
  if (data.head !== data.basis.scope.version) return <section className="panel"><EmptyState title="Tarih aynı, defter sürümü daha yeni" text="Yeni dosya yalnız güncel defter kesiminden açılır. Bu ön izleme eski sürümü değiştirmez."
    link={{ href: reviewHref(boundary, { scope: { ...data.basis.scope, version: data.head } }), label: `Aynı dönemin v${data.head} kesimini ön izle` }} /></section>;
  if (!data.fingerprint) return <section className="panel"><EmptyState title="Bu kesimde dayanak kaydı yok" text="Boş bir kesimle inceleme başlatılmaz. Finans defterinden kayıt içeren bir tarih ve kanal seçin."
    link={{ href: controlHref("close", boundary), label: "Kapanış Kontrolü’nü aç" }} /></section>;
  return <CreateForm key={data.fingerprint} data={data} workspace={boundary.workspace} saved={saved} reload={reload} />;
}

export function ReviewActions({ detail, workspace, saved, reload }: { detail: ReviewDetail & LiveReview; workspace: string; saved: OnSaved; reload: () => void }) {
  const { entry, comparison } = detail;
  const available = transitions[entry.state].filter((action) => action === "rebase" ? comparison.state === "changed" : action !== "finish" || comparison.state !== "changed");
  if (entry.revision >= reviewLimits.revisions) return <section className="panel"><EmptyState title="Revizyon sınırına ulaşıldı" text="Bu dosya görüntülenebilir ve dışa aktarılabilir; yeni hareket eklenemez." /></section>;
  if (!available.length) return null;
  return <ActionForm detail={detail} workspace={workspace} available={available} saved={saved} reload={reload} />;
}
function ActionForm({ detail, workspace, available, saved, reload }: { detail: ReviewDetail & LiveReview; workspace: string; available: ReviewAction[]; saved: OnSaved; reload: () => void }) {
  const { entry, comparison, today } = detail, { busy, error, append } = useAppend(workspace, saved);
  const [action, setAction] = useState(available.includes("rebase") ? "rebase" : available[0]), [note, setNote] = useState(""),
    [due, setDue] = useState(entry.due && entry.due >= today ? entry.due : defaultDue(today)), [confirm, setConfirm] = useState(false);
  const verified = verifiesBasis(action), dated = datesReview(action);
  function submit(e: FormEvent) {
    e.preventDefault(); if (verified && !confirm) return;
    void append({ id: entry.id, revision: entry.revision, action, note, ...(dated ? { due } : {}), ...(verified ? { expectedVersion: comparison.current.scope.version, fingerprint: comparison.fingerprint, confirm } : {}) });
  }
  return <section className="panel control-panel" aria-label="İnceleme hareketi"><SectionTitle title="İnceleme hareketi" caption={`Her hareket yeni bir revizyon. Şu an r${entry.revision}.`}><PenLine size={18} /></SectionTitle>
    <div className="analysis-filters review-action-options" role="group" aria-label="İşlem türü">{available.map((a) => <button type="button" key={a} aria-pressed={a === action} disabled={busy} onClick={() => { setAction(a); setConfirm(false); }}>{reviewActionButton[a]}</button>)}</div>
    <form className="review-form" onSubmit={submit}><fieldset disabled={busy}>
      {dated && <Followup date={due} set={setDue} today={today} />}
      <label className="field-label review-wide"><span>İşlem notu</span><textarea value={note} required minLength={8} maxLength={600} rows={3} placeholder="Kararı ve sonraki adımı kaydet…" onChange={(e) => setNote(e.target.value)} /></label>
      {verified && <label className="review-confirm review-wide"><input type="checkbox" required checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /><span>{action === "finish" ? "Dayanağı okudum. İnceleme notu, açık farkların çözüldüğü, tahsilat veya muhasebe onayı anlamına gelmez." : `Defter v${comparison.current.scope.version} dayanağını inceledim. Yeni revizyona ekle; daha önceki kayıtlar ve dayanaklar kalsın.`}</span></label>}
    </fieldset>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      <div className="review-tools"><button type="submit" className="button button-primary" disabled={busy || verified && !confirm}><CalendarDays size={16} /> {busy ? "Ekleniyor…" : "Hareketi kaydet"}</button>
        {error && <button type="button" className="button button-neutral" onClick={reload}>Dosyayı yeniden oku</button>}</div>
    </form>
  </section>;
}
