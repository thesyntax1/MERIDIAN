"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Banknote, BookOpenCheck, Download, FileSearch, Fingerprint, Layers3, LockKeyhole, PackageSearch, ReceiptText, SearchCheck } from "lucide-react";
import { channels, dateLabel, number, type ChannelFilter } from "@/lib/commerce";
import { decisionHref } from "@/lib/decision/location";
import { auditEvidenceHref, auditFilename, auditHref, auditMode, auditParams, type AuditBoundary } from "@/lib/ledger/audit-query";
import { auditLanes, type AuditBaseline, type AuditLane, type AuditView } from "@/lib/ledger/audit";
import { auditFindingTitle, auditNextCheck } from "@/lib/ledger/audit-presentation";
import { ledgerHref, orderHref } from "@/lib/ledger/order-links";
import { DeskBanner } from "./desk-banner";
import { amount, signed, LedgerErrorNote, Pages } from "./ledger/common";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { downloadBlob, useWorkspace } from "./workspace";
import { scopedClient } from "./workspace-client";

const laneInfo = { product: ["Ürün", PackageSearch], statement: ["Ekstre", ReceiptText], bank: ["Banka", Banknote], coverage: ["Veri boşluğu", Layers3] } as const;
const negative = (value: number | null) => value === null ? null : -value || 0;
const boundaryOf = (workspace?: string): AuditBoundary => workspace ? { workspace } : { demo: true };

function ExportAudit({ data, workspace }: { data: AuditView; workspace?: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const owner = useRef<AbortController | null>(null);
  useEffect(() => () => owner.current?.abort(), []);
  async function run() {
    if (busy) return;
    const controller = new AbortController(); owner.current = controller;
    setBusy(true); setError("");
    const q = auditParams({ scope: data.scope, lane: data.lane, baseline: data.followUp?.baseline }); q.set("format", "csv");
    try {
      let blob: Blob;
      if (workspace) blob = await (await scopedClient(workspace, invalidateWorkspace)(`ledger/audit?${q}`, { signal: controller.signal })).blob();
      else {
        const { readExampleAudit } = await import("@/lib/ledger/audit-sample");
        const report = readExampleAudit(q);
        if (!("csv" in report) || report.csv === undefined) throw new Error("Örnek CSV hazırlanamadı.");
        blob = new Blob([report.csv], { type: "text/csv;charset=utf-8" });
      }
      if (!controller.signal.aborted) downloadBlob(auditFilename(data.scope, boundaryOf(workspace)), blob);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "CSV hazırlanamadı."); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="ledger-export"><button className="button button-neutral button-compact" type="button" disabled={busy} onClick={run}><Download size={15} />{busy ? "Hazırlanıyor…" : "Denetim CSV’si"}</button>{error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}

function AuditScopeTools({ data, boundary, pinned }: { data: AuditView; boundary: AuditBoundary; pinned: boolean }) {
  const router = useRouter();
  const [from, setFrom] = useState(data.scope.from), [to, setTo] = useState(data.scope.to), [channel, setChannel] = useState(data.scope.channel), [version, setVersion] = useState(String(data.scope.version));
  function apply(e: FormEvent) {
    e.preventDefault();
    router.push(auditHref({ ...boundary, scope: { from, to, channel, version: Number(version) }, lane: data.lane }), { scroll: false });
  }
  return <section className="panel audit-scope" aria-label="Denetim kapsamı"><div className="audit-scope-top"><BookOpenCheck size={20} /><div><strong>Defter v{data.scope.version} · {data.scope.channel === "all" ? "Tüm kanallar" : data.scope.channel}</strong><small>{dateLabel(data.scope.from, true)} – {dateLabel(data.scope.to, true)} · İşlem tarihi · {data.rules}{pinned && " · Sabit kesim"}</small></div>
    <div className="audit-scope-links">{!pinned && <TextLink href={auditHref({ ...boundary, scope: data.scope, lane: data.lane })}>Kesimi sabitle</TextLink>}{data.scope.version < data.head && <TextLink href={auditHref(boundary)}>Güncel defteri aç</TextLink>}<TextLink href={ledgerHref(data.scope, boundary)}>Dönem köprüsü</TextLink><TextLink href={orderHref({ ...boundary, scope: data.scope })}>Siparişler</TextLink></div></div>
    <form className="audit-form" aria-label="Denetim kapsamını değiştir" onSubmit={apply}>
      <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" value={from} onChange={(e) => setFrom(e.target.value)} max={to} required /></label>
      <label className="field-label"><span>Son kesim (dahil)</span><input className="ledger-select" type="date" value={to} onChange={(e) => setTo(e.target.value)} min={from} required /></label>
      <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Kanal" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field-label"><span>Defter sürümü</span><input className="ledger-select" type="number" value={version} onChange={(e) => setVersion(e.target.value)} min={1} max={data.head} step={1} required /></label>
      <button className="button button-neutral" type="submit">Kapsamı uygula</button>
    </form><p className="audit-hint">Kapsam değişirse tahsilat kıyası yeniden seçilir.</p>
  </section>;
}

function AuditPriority({ data, boundary }: { data: AuditView; boundary: AuditBoundary }) {
  const first = data.priority;
  return <section className="audit-hero" aria-label="İlk inceleme"><div><span className="audit-tag"><SearchCheck size={16} /> İLK İNCELEME</span>
    <h2>{first ? auditFindingTitle(first) : "Bu kapsamda sıralanacak bulgu yok"}</h2>
    <p>{first ? <><strong>{first.title} · {first.channel}</strong> — {auditNextCheck(first)}</> : "Sonuç yalnız kayıtlı veriye ve bu denetim kurallarına dayanır. Bulgu olmaması bütün kaynakların eksiksiz olduğunu göstermez."}</p>
    {first && <TextLink href={auditEvidenceHref(data.scope, boundary, first)}>İlk dayanağı aç</TextLink>}</div>
    <div className="audit-hero-number"><small>{first && first.lane !== "coverage" ? "Gözlenen tutar · kazanım değil" : "Kayıtlı dönem sonucu"}</small><strong>{signed(first && first.lane !== "coverage" ? first.difference : data.totals.result)}</strong><span>{number(data.totals.costedLines)} kalem maliyet kayıtlı · {number(data.totals.missingCostLines)} eksik</span></div>
  </section>;
}

function AuditFindings({ data, workspace }: { data: AuditView; workspace?: string }) {
  const { totals, counts, scope, items, followUp } = data;
  const router = useRouter(), boundary = boundaryOf(workspace);
  const browse = (patch: { lane?: AuditLane | "all"; page?: number }) => router.push(auditHref({ ...boundary, scope, lane: data.lane, baseline: followUp?.baseline, followPage: followUp?.rows.page, ...patch }), { scroll: false });
  return <>
    <div className="audit-metrics" aria-label="Ayrı denetim ölçüleri">
      {[{ lane: "product", title: "Negatif SKU sonucu", value: signed(negative(totals.skuDeficit)), note: `${number(totals.comparableSkus)} maliyeti kayıtlı SKU` },
        { lane: "statement", title: "Ekstre − beklenen", value: signed(negative(totals.platformBelow)), note: `${number(totals.comparablePlatform)} kıyas · yalnız eksi fark` },
        { lane: "bank", title: "Banka − ekstre", value: signed(negative(totals.bankBelow)), note: `${number(totals.comparableBank)} kıyas · yalnız eksi fark` },
        { lane: "coverage", title: "İnceleme / veri boşluğu", value: number(counts.coverage), note: `${number(totals.missingCostLines)} kalemde maliyet kaydı yok` }].map(({ lane, title, value, note }) => {
          const Icon = laneInfo[lane as AuditLane][1];
          return <button type="button" key={lane} className="panel audit-metric" aria-pressed={data.lane === lane} onClick={() => browse({ lane: lane as AuditLane })}><span><Icon size={16} />{title}</span><strong>{value}</strong><small>{note}</small></button>;
        })}
    </div>
    <p className="audit-disclosure"><strong>Kayıtlı dönem sonucu {amount(totals.result)}</strong> · Atanmamış gider etkisi {signed(-totals.unassigned || 0)} yalnız dönemde kalır. Yukarıdaki üç para ölçüsü toplanmaz. SKU sonucu işlem tarihlidir; kayıtsız gideri veya birim marjı ölçmez.</p>
    <section className="panel audit-findings"><SectionTitle title="İnceleme sırası" caption="Önce ölçülmüş negatif tutarlar, sonra kaynak boşlukları. Bir fark otomatik hata, alacak veya kâr değildir."><ExportAudit data={data} workspace={workspace} /></SectionTitle>
      <div className="audit-lanes" aria-label="İnceleme türü"><button type="button" className="button button-neutral button-compact" aria-pressed={data.lane === "all"} onClick={() => browse({ lane: "all" })}>Tümü</button>{auditLanes.map((lane) => <button key={lane} type="button" className="button button-neutral button-compact" aria-pressed={data.lane === lane} onClick={() => browse({ lane })}>{laneInfo[lane][0]} · {number(counts[lane])}</button>)}</div>
      {items.count ? <ul className="audit-list">{items.items.map((item) => {
        const [label, Icon] = laneInfo[item.lane];
        return <li key={item.key}><span className="audit-mark"><Icon size={19} /></span><div className="audit-item-copy"><span>{label} · {item.channel} · {item.id}</span><strong>{auditFindingTitle(item)}{item.target === "sku" ? ` · ${item.title}` : ""}</strong><p>{auditNextCheck(item)}</p></div><div className="audit-item-end"><strong className={(item.difference ?? 0) < 0 ? "negative-text" : ""}>{item.lane === "coverage" ? item.count !== null ? `${number(item.count)} kayıt` : "Ölçülmedi" : signed(item.difference)}</strong>{item.lane === "statement" && <small>Ekstre {amount(item.observed)} / Beklenen {amount(item.reference)}</small>}{item.lane === "bank" && <small>Banka {amount(item.observed)} / Ekstre {amount(item.reference)}</small>}<TextLink href={auditEvidenceHref(scope, boundary, item)}>Dayanağı aç</TextLink>{item.target === "sku" && <TextLink href={decisionHref({ ...boundary, scope, focus: { sku: item.id, channel: item.channel } })}>Dönem ve fiyat kıyası</TextLink>}</div></li>;
      })}</ul> : <EmptyState icon={FileSearch} title={totals.movements ? "Bu türde bulgu yok" : "Bu kapsamda hareket yok"} text="Tarih, kanal ve veri kapsamını kontrol edin. Boş ölçüm, sorun olmadığının kanıtı değildir." />}
      <Pages result={items} label="Denetim bulgusu" onPage={(page) => browse({ page })} />
    </section>
  </>;
}

function AuditFollowUp({ data, boundary }: { data: AuditView; boundary: AuditBoundary }) {
  const router = useRouter(), { scope, lane, followUp } = data;
  const [firstCut, setFirstCut] = useState(followUp?.baseline.to ?? scope.from), [firstVersion, setFirstVersion] = useState(String(followUp?.baseline.version ?? scope.version));
  const [formError, setFormError] = useState("");
  const go = (baseline: AuditBaseline | null, followPage = 1) => router.push(auditHref({ ...boundary, scope, lane, page: data.items.page, baseline, followPage }), { scroll: false });
  const demoCut = "2026-11-15";
  const useExample = boundary.demo && scope.from <= demoCut && demoCut < scope.to;
  function compare(e: FormEvent) {
    e.preventDefault();
    if (firstCut < scope.from || firstCut >= scope.to) { setFormError("İlk kesim dönem içinde ve son kesimden önce olmalı."); return; }
    go({ version: Number(firstVersion), to: firstCut });
  }
  return <section className="panel audit-follow"><SectionTitle title="Tahsilat takibi" caption="İlk kesimde bankaya eksik yansıyan hakedişlerde, değişmeyen ekstreye karşı sonraki kayıtlı banka satırlarını görün.">
    {useExample && !followUp && <TextLink href={auditHref({ ...boundary, scope, lane, baseline: { version: 1, to: demoCut } })}>Örnek takibi aç</TextLink>}{followUp && <button type="button" className="button button-neutral button-compact" onClick={() => go(null)}>Kıyası kaldır</button>}</SectionTitle>
    <form className="audit-form audit-follow-form" aria-label="Tahsilat için ilk kesim" onSubmit={compare}>
      <label className="field-label"><span>İlk kesim</span><input className="ledger-select" type="date" required value={firstCut} onChange={(event) => { setFormError(""); setFirstCut(event.target.value); }} min={scope.from} max={scope.to} /></label>
      <label className="field-label"><span>İlk defter sürümü</span><input className="ledger-select" type="number" required value={firstVersion} onChange={(event) => setFirstVersion(event.target.value)} min={1} max={scope.version} step={1} /></label>
      <button type="submit" className="button button-neutral" disabled={scope.from === scope.to}>Tahsilatı kıyasla</button>
    </form>{formError && <div className="audit-hint"><LedgerErrorNote>{formError}</LedgerErrorNote></div>}
    <p className="audit-hint">{scope.from === scope.to && "Kıyas için bir günden uzun dönem seçin. "}İlk kesimde banka kaydı yoksa fark hesaplanmaz. Burada yalnız ilk kesimden sonraki tarihli banka satırları ölçülür; MERIDIAN getirisi ya da kayıp geri kazanımı değildir.</p>
    {followUp && <div className="audit-follow-results"><div className="audit-follow-total"><div><small>İlk kesim: {dateLabel(followUp.baseline.to, true)} · v{followUp.baseline.version}</small><h3>Sonraki kayıtlı banka neti</h3></div><strong>{signed(followUp.netMovement)}</strong></div>
      <p className="audit-hint">{number(followUp.rows.count)} / {number(followUp.candidates)} hakediş kıyaslanabildi. {number(followUp.excluded.changedStatement)} değişen ekstre, {number(followUp.excluded.olderBankArrived)} sonradan gelen eski tarihli banka kaydı kapsam dışı.</p>
      {followUp.rows.count ? <div className="audit-tracked">{followUp.rows.items.map((row) => <details key={`${row.channel}:${row.batch}`} className="ledger-record audit-track-record"><summary><span><strong>{row.batch} · {row.channel}</strong><small>İlk fark {signed(row.beforeGap)} → Son fark {signed(row.afterGap)}</small></span><b>{signed(row.netMovement)}</b></summary>
        <dl className="detail-list"><div><dt>Değişmeyen ekstre</dt><dd>{amount(row.statement)}</dd></div><div><dt>İlk banka / son banka</dt><dd>{amount(row.beforeBank)} / {amount(row.afterBank)}</dd></div></dl>
        {!!row.records.length && <ul>{row.records.map((record) => <li key={record.id}>{record.id} · {dateLabel(record.date, true)} · {signed(record.amount)} <small>{record.file} · kayıt {record.row} · v{record.version}</small></li>)}</ul>}
        <p className="audit-hint">{number(row.movements)} yeni tarihli hareket.{row.movements > row.records.length && " İlk 6 burada, tamamı hakediş dayanağında."}</p>
        <TextLink href={ledgerHref(scope, boundary, { id: row.batch, channel: row.channel })}>Hakediş dayanağı</TextLink></details>)}</div> : <EmptyState icon={Banknote} title="Karşılaştırılabilir banka açığı yok" text="Aynı ekstreyle ölçülebilen önceki banka açığı bulunmadı." />}
      <Pages result={followUp.rows} label="Tahsilat takibi" onPage={(page) => go(followUp.baseline, page)} />
    </div>}
  </section>;
}

function AuditReport({ data, workspace, pinned }: { data: AuditView; workspace?: string; pinned: boolean }) {
  const boundary = boundaryOf(workspace);
  if (data.scope.version === 0) return <section className="panel"><EmptyState icon={BookOpenCheck} title="Önce finans defterine kayıt ekleyin" text="Özel denetim boş. Satış CSV’si ve örnek defter kendi verinizle karışmaz." link={{ href: "/finans-defteri", label: "Finans defterine git" }} /></section>;
  return <><AuditPriority data={data} boundary={boundary} /><AuditScopeTools data={data} boundary={boundary} pinned={pinned} /><AuditFindings data={data} workspace={workspace} /><AuditFollowUp data={data} boundary={boundary} />
    <div className="panel audit-bottom"><span>Kararı belgeyle takip edin; denetim, deftere veya mağaza ayarlarına yazmaz.</span><TextLink href="/operasyon-merkezi">Operasyon merkezi</TextLink></div></>;
}

function AuditReader({ workspace, search }: { workspace?: string; search: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [result, setResult] = useState<{ view?: AuditView; error?: string }>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(), q = new URLSearchParams(search);
    q.delete("demo"); q.delete("workspace");
    const task: Promise<AuditView | undefined> = workspace ? scopedClient(workspace, invalidateWorkspace)(`ledger/audit?${q}`, { signal: controller.signal }).then((r) => r.json())
      : import("@/lib/ledger/audit-sample").then(({ readExampleAudit }) => readExampleAudit(q).view);
    task.then((view) => { if (!controller.signal.aborted) setResult(view ? { view } : { error: "Denetim verisi okunamadı." }); })
      .catch((e: unknown) => { if (!controller.signal.aborted) setResult({ error: e instanceof Error ? e.message : "Denetim okunamadı." }); });
    return () => controller.abort();
  }, [workspace, search, retry, invalidateWorkspace]);
  if (result.error) return <div className="panel audit-bottom"><LedgerErrorNote>{result.error}</LedgerErrorNote><TextLink href={auditHref(boundaryOf(workspace))}>Denetime dön</TextLink>
    <button type="button" className="button button-neutral button-compact" onClick={() => { setResult({}); setRetry((r) => r + 1); }}>Tekrar dene</button></div>;
  return result.view ? <AuditReport data={result.view} workspace={workspace} pinned={new URLSearchParams(search).has("version")} /> : <div className="panel ledger-loading" role="status">Defter dayanakları okunuyor…</div>;
}

export function AuditDesk() {
  const params = useSearchParams();
  const { snapshot, signupAllowed } = useWorkspace();
  const workspace = snapshot?.workspace.id;
  const mode = auditMode(params, workspace, !!snapshot || signupAllowed !== null);
  return <div className="page-flow audit-page">
    <PageHeading eyebrow="FİNANS / KARAR" title="Kâr denetimi" subtitle="Negatif SKU sonuçlarını, hakediş farklarını ve kaynak boşluklarını aynı defter kesiminde ayırın."><TextLink href="/pilot">Ücretli pilot</TextLink>
      {mode === "private" && <TextLink href="/kar-denetimi?demo=1">Örnek denetim</TextLink>}{mode === "demo" && workspace && <TextLink href="/kar-denetimi">Özel denetime dön</TextLink>}</PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ? <section className="panel"><EmptyState icon={LockKeyhole}
      title={mode === "mismatch" ? "Bu denetim başka bir çalışma alanına bağlı" : "Geçerli bir denetim bağlantısı gerekli"} text="Yanlış kapsam veya örnek veri bu bağlantının yerine gösterilmez."
      link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: "/kar-denetimi", label: "Güncel denetime dön" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" label="SALT OKUNUR" title="Örnek kâr denetimi" icon={Fingerprint} showLink={!workspace} text="Sentetik finans defteri. Tutarlar gerçek satıcı performansı veya kazanım vaadi değildir." />}
      <AuditReader key={`${mode}:${workspace ?? ""}:${params}`} workspace={mode === "private" ? workspace : undefined} search={params.toString()} />
    </>}
  </div>;
}
