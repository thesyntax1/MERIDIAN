"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BookMarked, CalendarDays, LockKeyhole } from "lucide-react";
import { addDays, dateLabel, number } from "@/lib/commerce";
import type { PriceContext } from "@/lib/decision/exports";
import { lastLedgerDay, periodDays } from "@/lib/decision/location";
import { priceRules, type PriceComparison } from "@/lib/decision/price";
import { istanbulDay } from "@/lib/purchases/model";
import { trialHref } from "@/lib/trials/location";
import { trialLimits, trialWindow, type TrialBasis, type TrialWindow } from "@/lib/trials/model";
import { LedgerErrorNote, signed } from "../ledger/common";
import { Dialog, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { useTrialMutation } from "./mutation";

function DraftDialog({ basis, workspace, product, projection, onClose }: { basis: TrialBasis; workspace: string; product: string; projection: PriceComparison; onClose: () => void }) {
  const router = useRouter();
  const { setToast } = useWorkspace();
  const days = periodDays(basis), minStart = addDays(basis.to, 1);
  const [title, setTitle] = useState(`${basis.sku} · fiyat takibi`.slice(0, 84)), [hypothesis, setHypothesis] = useState("");
  const [choice, setChoice] = useState<"a" | "b">("a"), [start, setStart] = useState(minStart);
  let window: TrialWindow | undefined;
  try { window = trialWindow(basis, start); } catch { /* Native date limits and the checked preview keep invalid dates out. */ }
  const { submit, error, busy } = useTrialMutation(workspace);
  function save(event: FormEvent) {
    event.preventDefault();
    if (!window) return;
    void submit({ action: "create", title, hypothesis, basis, start, plan: { rules: priceRules, input: projection.data, choice } }, ({ id, replay }) => {
      setToast(replay ? "Bu taslak zaten kaydedilmiş." : "Karar taslağı kaydedildi. Takip henüz başlamadı.");
      router.push(trialHref({ workspace, trial: id }));
    });
  }
  return <Dialog title="Karar taslağı kaydet" description={`${product} · ${basis.sku} · ${basis.channel} · Defter v${basis.version}`} icon={BookMarked} onClose={() => { if (!busy) onClose(); }}>
    <form className="trial-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <label className="field-label"><span>Karar adı</span><input className="ledger-select" data-dialog-autofocus required minLength={4} maxLength={84} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field-label"><span>Hipotez</span><textarea className="ledger-select" rows={3} required minLength={8} maxLength={600} value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} placeholder="Neyi gözleyeceksiniz? Örn. fiyat artarken iade ve adetleri birlikte izlemek." /></label>
        <label className="field-label"><span>İzlenecek varsayım</span><select className="ledger-select" aria-label="İzlenecek varsayım" value={choice} onChange={(e) => setChoice(e.target.value === "b" ? "b" : "a")}>
          <option value="a">Plan A · model {signed(projection.a.quantities.base.earnings)}</option>{projection.b && <option value="b">Plan B · model {signed(projection.b.quantities.base.earnings)}</option>}
        </select></label>
        <label className="field-label"><span>Takip başlangıcı</span><input className="ledger-select" type="date" required min={minStart} max={addDays(lastLedgerDay, -days)} value={start} onChange={(e) => setStart(e.target.value)} /></label>
      </fieldset>
      <div className="trial-form-window"><CalendarDays size={17} /><div><strong>Taban {dateLabel(basis.from, true)} – {dateLabel(basis.to, true)}</strong>
        {window ? <><span>Takip {dateLabel(window.from, true)} – {dateLabel(window.to, true)} · {number(days)} gün</span><span>İnceleme {dateLabel(window.review, true)}</span></> : <span>Tabandan sonra geçerli bir takip tarihi seçin.</span>}</div></div>
      {error && <LedgerErrorNote>{error.message}</LedgerErrorNote>}
      <p>İki fiyat girdisi ve taban sabitlenir; seçilen plan yalnız takip etiketidir. Mağazaya fiyat gönderilmez, finans defteri değişmez.</p>
      <div className="trial-actions"><button className="button button-primary" type="submit" disabled={busy || !window}><BookMarked size={16} /> {busy ? "Kaydediliyor…" : "Taslağı kaydet"}</button>
        <button className="button button-neutral" type="button" disabled={busy} onClick={onClose}>Vazgeç</button></div>
    </form>
  </Dialog>;
}

export function SaveTrial({ context, projection, product, hasBasis }: { context: PriceContext; projection: PriceComparison; product: string; hasBasis: boolean }) {
  const [open, setOpen] = useState(false);
  const { scope, focus, boundary } = context;
  const { workspace } = boundary;
  const basis = { ...scope, ...focus };
  const days = periodDays(scope);
  const unavailable = !hasBasis ? "Bu dönemde SKU kâr hareketi yok. Tabanı değiştirin; önceki dönem otomatik seçilmez."
    : days > trialLimits.days ? `Takip için ${trialLimits.days} günü aşmayan bir taban dönemi seçin.`
    : scope.to > istanbulDay() ? "Gelecekteki dönem karar tabanı olamaz." : addDays(scope.to, days + 1) > lastLedgerDay ? "Bu tabana eşit takip dönemi tarih sınırını aşıyor." : "";
  return <div className="trial-capture"><span className="trial-icon"><BookMarked size={20} /></span><div className="trial-capture-copy"><strong>Bu fiyat planını takip edin</strong>
    <p>{!workspace ? "Örnek planı kaydetmeden örnek takvimi ve ölçümü inceleyin." : unavailable || "Seçili SKU’ya ait bu dönemi taban alın. Eşit uzunlukta takip takvimi ve yazılı hipotez oluşturun."}</p></div>
    {workspace ? <button className="button button-primary" type="button" disabled={!!unavailable} onClick={() => setOpen(true)}><LockKeyhole size={15} /> Karar taslağı kaydet</button>
      : <TextLink href={trialHref({ demo: true })}>Örnek karar defteri</TextLink>}
    {open && workspace && !unavailable && <DraftDialog basis={basis} workspace={workspace} product={product} projection={projection} onClose={() => setOpen(false)} />}
  </div>;
}
