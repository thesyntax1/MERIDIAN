"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Check, ChevronDown, Copy, Mail, Printer, ShieldCheck } from "lucide-react";
import { pilotAmount, pilotContact, pilotDraft, pilotDraftFields, type PilotDraftField, type PilotDraftInput } from "@/lib/pilot-offer";
import type { PilotSampleCase } from "@/lib/pilot-sample";

export function PilotCaseTabs({ cases }: { cases: PilotSampleCase[] }) {
  const [current, setCurrent] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = cases.length;
    const to = event.key === "ArrowRight" ? (index + 1) % count
      : event.key === "ArrowLeft" ? (index + count - 1) % count
      : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : null;
    if (to === null) return;
    event.preventDefault();
    setCurrent(to);
    refs.current[to]?.focus();
  }
  return <div className="pilot-case-studio">
    <div className="pilot-case-tabs" role="tablist" aria-label="Sentetik hakediş örnekleri">
      {cases.map(({ id, title }, index) => <button
        key={id} id={`pilot-tab-${id}`} type="button" role="tab" aria-selected={index === current} aria-controls={`pilot-panel-${id}`}
        tabIndex={index === current ? 0 : -1} ref={(el) => { refs.current[index] = el; }} onClick={() => setCurrent(index)} onKeyDown={(event) => handleKey(event, index)}>
        <span>0{index + 1} <span className="pilot-tab-slash" aria-hidden="true">/</span> {id}</span><strong>{title}</strong>
      </button>)}
    </div>
    {cases.map(({ id, expected, posted, bank, platformDelta, bankDelta, status, tone, findings, next }, index) => <div
      key={id} className="pilot-case-panel" id={`pilot-panel-${id}`} role="tabpanel" aria-labelledby={`pilot-tab-${id}`} tabIndex={0} hidden={index !== current}>
      <div className="pilot-case-numbers">
        <span className={`pilot-state pilot-state-${tone}`}><i aria-hidden="true" />{status}</span>
        <dl className="pilot-number-list"><div><dt>Beklenen hakediş</dt><dd>{pilotAmount(expected)}</dd></div><div><dt>Trendyol ekstresi</dt><dd>{pilotAmount(posted)}</dd></div><div><dt>Bağımsız banka kaydı</dt><dd>{bank === null ? <span className="pilot-unknown">Kayıt yok</span> : pilotAmount(bank)}</dd></div></dl>
        <dl className="pilot-deltas">
          <div><dt>Ekstre − beklenen</dt><dd className={platformDelta < 0 ? "pilot-negative" : undefined}>{pilotAmount(platformDelta, true)}</dd></div>
          <div><dt>Banka − ekstre</dt><dd className={bankDelta === null ? "pilot-unknown" : bankDelta < 0 ? "pilot-negative" : undefined}>{bankDelta === null ? "Bilinmiyor" : pilotAmount(bankDelta, true)}</dd></div>
        </dl>
      </div>
      <div className="pilot-case-proof">
        <h3>{findings.length} inceleme maddesi</h3>
        <ul>{findings.map(({ ref, note, open }, item) => <li key={`${ref}-${item}`}><span className="pilot-ref">{ref}</span><div>{open && <strong className="pilot-open-label">Veri bekliyor · </strong>}{note}</div></li>)}</ul>
        <div className="pilot-next"><ArrowRight size={16} aria-hidden="true" /><p><strong>Sonraki adım</strong><br />{next}</p></div>
      </div>
    </div>)}
  </div>;
}

export function PilotMeetingDraft({ email }: { email: string | null }) {
  const id = useId();
  const [selections, setSelections] = useState<PilotDraftInput>({});
  const [message, setMessage] = useState("");
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const copySequence = useRef(0);
  const draft = pilotDraft(selections);
  const contact = pilotContact(email, selections);
  async function copyDraft() {
    const action = ++copySequence.current;
    try {
      await navigator.clipboard.writeText(draft);
      if (action === copySequence.current) setMessage("Taslak kopyalandı. Mesaj gönderilmedi.");
    } catch {
      if (action !== copySequence.current) return;
      draftRef.current?.focus();
      draftRef.current?.select();
      setMessage("Otomatik kopyalanamadı. Seçili metni cihazınızın kopyalama komutuyla alın.");
    }
  }
  return <div className="pilot-meeting-card">
    <div className="pilot-draft-top"><span className="pilot-draft-icon"><Mail size={19} aria-hidden="true" /></span><h3>Görüşme taslağı</h3><span className="pilot-draft-mode">{contact ? "E-POSTA" : "ÖNİZLEME"}</span></div>
    <fieldset className="pilot-draft-fields">
      <legend>İsteğe bağlı seçimler</legend>
      <div>
        {(Object.keys(pilotDraftFields) as PilotDraftField[]).map((field) => <div className="pilot-draft-select-field" key={field}>
          <label htmlFor={`${id}-${field}`}>{pilotDraftFields[field].label}</label>
          <span className="pilot-select"><select id={`${id}-${field}`} value={selections[field] ?? ""} onChange={(event) => {
            const value = event.target.value;
            setSelections((current) => ({ ...current, [field]: value }));
            copySequence.current++;
            setMessage("");
          }}><option value="">Belirtilmedi</option>{pilotDraftFields[field].options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={15} aria-hidden="true" /></span>
        </div>)}
      </div>
    </fieldset>
    <div className="pilot-draft-preview"><label htmlFor={`${id}-draft`}>E-posta metni</label><textarea id={`${id}-draft`} ref={draftRef} readOnly rows={8} value={draft} spellCheck={false} /></div>
    <div className="pilot-draft-actions">
      {contact && <a className="pilot-button pilot-button-dark" href={contact.href}><Mail size={17} aria-hidden="true" /> E-postada aç</a>}
      <button type="button" onClick={copyDraft} className={`pilot-button ${contact ? "pilot-button-outline" : "pilot-button-dark"}`}>{message.startsWith("Taslak kopyalandı") ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />} Taslağı kopyala</button>
    </div>
    <p className="pilot-copy-status" role="status">{message}</p>
    {contact ? <p className="pilot-draft-detail">Alıcı: <strong>{contact.email}</strong>. Taslağı sizin e-posta uygulamanız açar. Gönderme ve saat teyidi sizde; burada rezervasyon yapılmaz.</p>
      : <p className="pilot-draft-detail"><strong>Gönderim kapalı.</strong> Yetkili iş adresi tanımlanana kadar taslağı burada deneyebilir veya kopyalayabilirsiniz.</p>}
    <p className="pilot-draft-safe"><ShieldCheck size={16} aria-hidden="true" /><span>Seçimler bu sayfadan gönderilmez veya saklanmaz. Belge, müşteri bilgisi veya erişim anahtarı eklemeyin.</span></p>
    <noscript><p className="pilot-draft-detail">Etkileşimli taslak için JavaScript gerekir.{contact && <> <a href={contact.href}>Varsayılan e-posta taslağını açın.</a></>}</p></noscript>
  </div>;
}

export function PilotPrintButton() {
  return <button type="button" className="pilot-button pilot-button-dark" onClick={() => window.print()}><Printer size={17} aria-hidden="true" /> Yazdır / PDF kaydet</button>;
}
