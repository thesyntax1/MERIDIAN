"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Archive, CirclePlus, Download, FileJson, FileSpreadsheet, FileUp, HardDrive, RotateCcw, Save } from "lucide-react";
import { expansionFileBytes, expansionStorageKey, parsePlanJson, type ExpansionPlan } from "@/lib/expansion/model";
import { expansionCsv } from "@/lib/expansion/presentation";
import { sampleExpansion } from "@/lib/expansion/sample";
import { Dialog } from "../ui";
import { downloadBlob } from "../workspace";

export function PlanFiles({ plan, onClose, onNew, onReplace }: { plan: ExpansionPlan; onClose: () => void; onNew: () => void; onReplace: (plan: ExpansionPlan, reason: string) => void }) {
  const [failure, setFailure] = useState("");
  const [message, setMessage] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const readSequence = useRef(0);
  const filename = `meridian-pazar-${plan.on}`;
  function saveDevice() {
    if (plan.owner) return;
    try {
      localStorage.setItem(expansionStorageKey, JSON.stringify(plan));
      setFailure(""); setMessage("Plan bu tarayıcıya kaydedildi. Aynı cihazda kayıtlı planı açabilirsiniz.");
    } catch { setMessage(""); setFailure("Tarayıcı kayda izin vermedi. JSON indirerek planı saklayabilirsiniz."); }
  }
  function openDevice() {
    try {
      const text = localStorage.getItem(expansionStorageKey);
      if (!text) throw new Error("Bu tarayıcıda kayıtlı pazar planı yok.");
      const loaded = parsePlanJson(text);
      if (loaded.owner) throw new Error("Özel planları yalnız yetkili çalışma alanında JSON dosyasıyla açabilirsiniz.");
      onReplace(loaded, "Tarayıcıdaki plan");
    } catch (e) { setMessage(""); setFailure(e instanceof Error ? e.message : "Yerel plan açılamadı."); }
  }
  function deleteDevice() {
    try { localStorage.removeItem(expansionStorageKey); setFailure(""); setMessage("Tarayıcıdaki kopya silindi. Açık plan değişmedi."); }
    catch { setMessage(""); setFailure("Tarayıcıdaki kopya silinemedi."); }
  }
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, chosen = input.files?.[0];
    input.value = "";
    if (!chosen) return;
    const sequence = ++readSequence.current;
    try {
      if (chosen.size > expansionFileBytes) throw new Error("Plan dosyası 64 KB sınırını aşıyor.");
      const loaded = parsePlanJson(await chosen.text());
      if (input.isConnected && sequence === readSequence.current) onReplace(loaded, "JSON plan dosyası");
    } catch (e) { if (input.isConnected && sequence === readSequence.current) { setMessage(""); setFailure(e instanceof Error ? e.message : "Dosya açılamadı."); } }
  }
  return <Dialog title="Plan dosyası" description="Plan deftere yazılmaz. Banka, müşteri ve erişim verisi eklemeyin." onClose={onClose} icon={Archive}>
    <div className="exp-file-tools">
      <section><h3>Taşınabilir kopya</h3><p>JSON planı yeniden açar. CSV her senaryonun girdi ve sonuç tablosudur.{plan.owner ? " Özel çıktıları yalnız yetkili kişilerle paylaşın. JSON şifreli değildir; uygulamada bu çalışma alanında açılır." : ""}</p><div>
        <button className="button button-neutral" type="button" onClick={() => downloadBlob(`${filename}.json`, new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }))}><FileJson size={16} aria-hidden="true" /> JSON indir</button>
        <button className="button button-neutral" type="button" disabled={!plan.markets.length} onClick={() => downloadBlob(`${filename}.csv`, new Blob([expansionCsv(plan)], { type: "text/csv;charset=utf-8" }))}><FileSpreadsheet size={16} aria-hidden="true" /> CSV indir</button>
        <button className="button button-neutral" type="button" onClick={() => file.current?.click()}><FileUp size={16} aria-hidden="true" /> JSON aç</button>
        <input ref={file} hidden type="file" accept=".json,application/json" onChange={importFile} aria-label="Pazar planı JSON dosyası" />
      </div></section>
      <section><h3><HardDrive size={16} aria-hidden="true" /> Bu cihaz</h3><p>{plan.owner ? "Özel plan tarayıcının ortak plan yuvasına kaydedilmez. Saklamak için JSON indirin." : "Hesaba senkronlanmaz. Yalnız açık istekle bir plan kopyası saklanır; ortak cihazda kaydetmeyin."}</p><div>
        <button className="button button-primary" type="button" onClick={saveDevice} disabled={!!plan.owner}><Save size={16} aria-hidden="true" /> Cihaza kaydet</button>
        <button className="button button-neutral" type="button" onClick={openDevice}><Download size={16} aria-hidden="true" /> Kayıtlı planı aç</button>
        <button className="button button-neutral" type="button" onClick={deleteDevice}>Cihaz kopyasını sil</button>
      </div></section>
      <section><h3>Başlangıç</h3><div><button type="button" className="button button-neutral" onClick={onNew}><CirclePlus size={16} aria-hidden="true" /> Yeni plan</button>
        <button type="button" className="button button-neutral" onClick={() => onReplace(sampleExpansion(), "Sentetik başlangıç planı")}><RotateCcw size={16} aria-hidden="true" /> Örneğe dön</button></div>
      </section>
      {failure && <div className="exp-feedback exp-error" role="alert">{failure}</div>}
      <p className="exp-file-status" role="status">{message}</p>
    </div>
  </Dialog>;
}
