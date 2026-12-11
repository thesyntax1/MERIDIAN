"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Archive, ChartNoAxesCombined, CircleDollarSign, ClipboardCheck, ListChecks, Plus, Trash2 } from "lucide-react";
import { matchesSnapshot, type MarketBasis } from "@/lib/expansion/basis";
import { basisContext, type BasisLocation } from "@/lib/expansion/basis-location";
import { evaluateBasket, projectMarket, proposeBasket, rankMarkets } from "@/lib/expansion/calculate";
import { followupFor, launchReview } from "@/lib/expansion/launch";
import { expansionLimits, readPlan, type ExpansionPlan, type LaunchAction, type Market } from "@/lib/expansion/model";
import { sampleExpansion } from "@/lib/expansion/sample";
import { Dialog } from "../ui";
import { useWorkspace } from "../workspace";
import { AppliedBasis, BasisApplyDialog, BasisBoundaryNotice, BasisGuide, BasisStart, ExpansionHeading } from "./basis-panel";
import { FollowupEditor, MarketEditor, NewPlanEditor, PlanEditor, ProofEditor } from "./editors";
import { PlanFiles } from "./files";
import { ExpansionLaunch } from "./launch";
import { ExpansionBasket, ExpansionCompare, ExpansionEconomy, ExpansionHero } from "./views";

const tabs = [
  { key: "compare", label: "Pazar kıyası", icon: ChartNoAxesCombined },
  { key: "economy", label: "Birim ekonomisi", icon: CircleDollarSign },
  { key: "basket", label: "Deneme planı", icon: ListChecks },
  { key: "launch", label: "Lansman hazırlığı", icon: ClipboardCheck },
] as const;
type Tab = (typeof tabs)[number]["key"];
type Modal = { kind: "settings" | "files" | "new" }
  | { kind: "market"; market?: Market; edit?: string }
  | { kind: "remove" | "followup"; market: Market }
  | { kind: "proof"; market: Market; via: "basket" | "launch" }
  | { kind: "basis-rate"; data: MarketBasis }
  | { kind: "replace"; plan: ExpansionPlan; reason: string };
type Opened = { plan: ExpansionPlan; data: MarketBasis };

export function ExpansionDesk() {
  const search = useSearchParams().toString(), { snapshot, signupAllowed } = useWorkspace(), workspace = snapshot?.workspace.id;
  const checked = !!snapshot || signupAllowed !== null;
  const context = useMemo(() => basisContext(new URLSearchParams(search), workspace, checked), [search, workspace, checked]);
  if (context.mode === "linked") return <LinkedPlan key={search} location={context.location} />;
  if (context.mode !== "manual") return <BasisBoundaryNotice mode={context.mode} />;
  return <PlanWorkbench key={workspace ?? "guest"} workspace={workspace} />;
}

function LinkedPlan({ location }: { location: BasisLocation }) {
  const [initial, setInitial] = useState<Opened | null>(null);
  if (initial) return <PlanWorkbench initial={initial} workspace={location.boundary.workspace} />;
  return <BasisStart location={location} onStart={(plan, data) => {
    setInitial({ plan, data });
    requestAnimationFrame(() => document.getElementById("exp-plan-title")?.focus({ preventScroll: true }));
  }} />;
}

function PlanWorkbench({ initial, workspace }: { initial?: Opened; workspace?: string }) {
  const [plan, setPlan] = useState(() => initial?.plan ?? sampleExpansion());
  const [evidence, setEvidence] = useState<MarketBasis | null>(initial?.data ?? null);
  const [generation, setGeneration] = useState(0);
  const [tab, setTab] = useState<Tab>("compare");
  const [id, setId] = useState(initial ? "" : "de-web");
  const [modal, setModal] = useState<Modal | null>(null);
  const [status, setStatus] = useState(initial ? "Kayıtlı maliyet plan girdisi olarak alındı. Defter değişmedi." : "");
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({});
  const results = useMemo(() => plan.markets.map((market) => projectMarket(plan, market)), [plan]);
  const basket = useMemo(() => evaluateBasket(plan, results), [plan, results]);
  const proposal = useMemo(() => proposeBasket(plan, results), [plan, results]);
  const verified = !!(evidence && plan.basis && matchesSnapshot(evidence, plan.basis));
  const review = launchReview(plan, basket, verified);
  const row = results.find(({ market }) => market.id === id) ?? rankMarkets(results)[0];
  const close = () => setModal(null);
  const settings = () => setModal({ kind: "settings" });
  const add = () => { if (plan.markets.length < expansionLimits.markets) setModal({ kind: "market" }); };
  function go(next: Tab, focus = false) {
    setTab(next);
    if (focus) requestAnimationFrame(() => {
      tabButtons.current[next]?.focus({ preventScroll: true });
      tabButtons.current[next]?.scrollIntoView({ block: "nearest" });
    });
  }
  function economy(market: string) { setId(market); go("economy", true); }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const n = tabs.length;
    const to = event.key === "ArrowRight" ? (index + 1) % n : event.key === "ArrowLeft" ? (index + n - 1) % n : event.key === "Home" ? 0 : event.key === "End" ? n - 1 : null;
    if (to === null) return;
    event.preventDefault(); go(tabs[to].key); tabButtons.current[tabs[to].key]?.focus();
  }
  function update(next: ExpansionPlan, message: string) {
    setPlan(readPlan(next));
    if (!next.basis) setEvidence(null);
    setStatus(message);
  }
  function assertOwner(next: ExpansionPlan) {
    if (next.owner && next.owner !== workspace) throw new Error("Özel plan bu çalışma alanına ait değil. Plan içeriği açılmadı.");
  }
  function replace(next: ExpansionPlan) {
    assertOwner(next);
    setPlan(next); setEvidence(null); setGeneration((n) => n + 1); setId(next.markets[0]?.id ?? ""); go("compare", true);
    setStatus(next.basis ? "Plan açıldı. Dosya dayanağı, kaynak kesimden yeniden doğrulanana kadar bir referanstır." : next.source === "sample" ? "Sentetik plan açıldı." : "Yerel plan açıldı."); close();
  }
  function changeAction(next: ExpansionPlan, market: Market, action: LaunchAction | null) {
    const followups = { ...next.followups };
    if (action) followups[market.id] = action;
    else delete followups[market.id];
    const updated = { ...next };
    if (Object.keys(followups).length) updated.followups = followups;
    else delete updated.followups;
    return updated;
  }
  function saveMarket(market: Market, target: "economy" | "basket" | "launch") {
    const existing = plan.markets.find(({ id }) => id === market.id);
    let next = { ...plan, markets: existing ? plan.markets.map((item) => item.id === market.id ? market : item) : [...plan.markets, market] };
    if (existing && (existing.region !== market.region || existing.route !== market.route || existing.currency !== market.currency)) next = changeAction(next, market, null);
    update(next, target !== "economy" ? "Dayanak notları güncellendi." : existing ? "Pazar senaryosu güncellendi." : "Pazar senaryosu eklendi.");
    setId(market.id); close();
    if (tab !== target) go(target, true);
  }
  function remove(market: Market) {
    update(changeAction({ ...plan, markets: plan.markets.filter(({ id }) => id !== market.id), selected: plan.selected.filter((id) => id !== market.id) }, market, null), "Senaryo ve takip kaydı kaldırıldı.");
    close(); go("compare", true);
  }
  const basis = plan.basis;
  return <div className="page-flow expansion-desk">
    <ExpansionHeading><button className="button button-neutral" type="button" onClick={() => setModal({ kind: "files" })}><Archive size={17} aria-hidden="true" /> Plan dosyası</button><button className="button button-primary" type="button" onClick={add} disabled={plan.markets.length >= expansionLimits.markets}><Plus size={17} aria-hidden="true" /> Senaryo ekle</button></ExpansionHeading>
    <ExpansionHero plan={plan} results={results} basket={basket} onSettings={settings} />
    {basis ? <AppliedBasis key={generation} plan={{ ...plan, basis }} data={verified ? evidence : null} onRead={setEvidence} edit={(data) => setModal({ kind: "basis-rate", data })} /> : <BasisGuide />}
    <div className="exp-tabs-shell"><div className="exp-tabs" role="tablist" aria-label="Pazar çalışma akışı">{tabs.map(({ key, label, icon: Icon }, index) => <button type="button" key={key} role="tab" id={`exp-tab-${key}`} aria-selected={tab === key} aria-controls={`exp-panel-${key}`} tabIndex={tab === key ? 0 : -1}
      ref={(el) => { if (el) tabButtons.current[key] = el; else delete tabButtons.current[key]; }} onClick={() => go(key)} onKeyDown={(event) => tabKey(event, index)}><Icon size={17} aria-hidden="true" /><span>{label}</span></button>)}</div><span className="exp-tabs-caption">Deftere yazmaz</span></div>
    <p className="exp-status" role="status">{status}</p>
    {tabs.map(({ key }) => <section className="exp-panel" key={key} id={`exp-panel-${key}`} role="tabpanel" aria-labelledby={`exp-tab-${key}`} hidden={tab !== key} tabIndex={0}>
      {key === "compare" && <ExpansionCompare plan={plan} results={results} proposal={proposal} openEconomy={economy} openBasket={() => go("basket", true)} add={add} />}
      {key === "economy" && <ExpansionEconomy plan={plan} row={row} rows={results} select={setId} edit={(market) => setModal({ kind: "market", market, edit: market.id })} copy={(market) => setModal({ kind: "market", market })} add={add} />}
      {key === "basket" && <ExpansionBasket plan={plan} results={results} basket={basket} proposal={proposal} toggle={(market) => update({ ...plan, selected: plan.selected.includes(market) ? plan.selected.filter((id) => id !== market) : [...plan.selected, market] }, "Deneme sepeti güncellendi.")}
        apply={() => update({ ...plan, selected: proposal.ids }, "Önerilen senaryolar sepete alındı; işlem başlatılmadı.")} proof={(market) => setModal({ kind: "proof", market, via: "basket" })} settings={settings} launch={() => go("launch", true)} />}
      {key === "launch" && <ExpansionLaunch plan={plan} basket={basket} review={review} basisVerified={verified} basketTab={() => go("basket", true)} settings={settings} economy={economy}
        proof={(market) => setModal({ kind: "proof", market, via: "launch" })} followup={(market) => setModal({ kind: "followup", market })} />}
    </section>)}
    {modal?.kind === "settings" && <PlanEditor plan={plan} onClose={close} onSave={(next) => { update(next, basis && !next.basis ? "Maliyet bağlantısı kaldırıldı. Tutar artık varsayım." : "Plan ayarları değiştirildi."); close(); }} />}
    {modal?.kind === "market" && <MarketEditor plan={plan} seed={modal.market} editId={modal.edit} onClose={close} onSave={(market) => saveMarket(market, "economy")} onRemove={() => { if (modal.market) setModal({ kind: "remove", market: modal.market }); }} />}
    {modal?.kind === "proof" && <ProofEditor plan={plan} market={modal.market} onClose={close} onSave={(market) => saveMarket(market, modal.via)} />}
    {modal?.kind === "followup" && <FollowupEditor plan={plan} market={modal.market} action={followupFor(plan, modal.market.id) ?? undefined} onClose={close}
      onSave={(action) => { update(changeAction(plan, modal.market, action), action ? "Sorumlu ve takip günü kaydedildi." : "Takip kaydı kaldırıldı."); close(); }} />}
    {modal?.kind === "basis-rate" && <BasisApplyDialog data={modal.data} plan={plan} demo={!plan.owner} close={close} apply={(applied) => { update({ ...plan, ...applied }, "Maliyet dönüşümü güncellendi. Satış tekliflerini ve takip günlerini kontrol edin."); close(); }} />}
    {modal?.kind === "files" && <PlanFiles plan={plan} onClose={close} onNew={() => setModal({ kind: "new" })} onReplace={(candidate, reason) => { assertOwner(candidate); setModal({ kind: "replace", plan: candidate, reason }); }} />}
    {modal?.kind === "new" && <NewPlanEditor onClose={close} onCreate={replace} />}
    {modal?.kind === "replace" && <Dialog icon={Archive} title="Plan değiştirilsin mi?" description={`${modal.reason}: ${modal.plan.title}, ${modal.plan.base}, ${modal.plan.markets.length} senaryo. Açık planın yerini alacak.`} onClose={close}><div className="exp-editor-actions"><button type="button" className="button button-neutral" onClick={close} data-dialog-autofocus="">Vazgeç</button><button type="button" className="button button-primary" onClick={() => replace(modal.plan)}>Planı aç</button></div></Dialog>}
    {modal?.kind === "remove" && <Dialog icon={Trash2} title="Senaryo kaldırılsın mı?" description={`${modal.market.name} açık plandan, deneme sepetinden ve takip listesinden kaldırılır. Daha önce kaydedilen cihaz ve dosya kopyaları değişmez.`} onClose={close}><div className="exp-editor-actions"><button type="button" className="button button-neutral" onClick={close} data-dialog-autofocus="">Vazgeç</button><button type="button" className="button button-primary" onClick={() => remove(modal.market)}>Senaryoyu kaldır</button></div></Dialog>}
  </div>;
}
