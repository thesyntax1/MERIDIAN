"use client";

import Link from "next/link";
import { Activity, ArrowRight, BookOpenCheck, ChevronRight, Clock3 } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { controlPath } from "@/lib/control/location";
import type { CostPulseBoard, PulseState } from "@/lib/control/pulse";
import { controlHref, pulseAges, type PulseFilter } from "@/lib/control/query";
import { growthHref } from "@/lib/growth/query";
import { rangeLabel } from "../analysis/common";
import { Pages } from "../ledger/common";
import { SectionTitle, TextLink } from "../ui";
import { Badge, Blank, cash, ControlHero, ControlSources, delta, ScopeNotice, ValuePairs, type DeskProps } from "./common";
import { SkuSearch } from "./sku-search";

const pulseLabels: Record<PulseFilter, string> = { all: "Tüm kanal–SKU’lar", rise: "Birim maliyet arttı", fall: "Birim maliyet azaldı", stable: "Birim maliyet aynı", review: "Pencere veya maliyet eksik", unpaired: "Tek dönemde görüldü" };
const pulseTone = { rise: "amber", fall: "green", stable: "neutral", review: "blue", unpaired: "neutral" } as const;
const labels: Record<PulseState, string> = { ready: "Pencere tamam", late: "Geç kayıt", missing: "Bağlı kayıt yok", pending: "Pencere açık" };
export function PulseView({ board, boundary, move }: DeskProps & { board: CostPulseBoard }) {
  const { scope, through, age, counts, before, after, selected } = board;
  const comparable = counts.rise + counts.fall + counts.stable, paired = comparable + counts.review;
  return <>
    <ControlHero tool="pulse" title={comparable ? "Birim maliyeti aynı yaşta kıyaslayın." : "Karşılaştırma için dayanak bekleniyor."}
      note="Satış satırına bağlı ürün maliyetlerini, iki dönemde de aynı sayıda işlem günü boyunca gözleyin. Eksik satırın maliyeti sıfır sayılmaz."
      label="Karşılaştırılabilen ortak kanal–SKU" value={paired ? `${number(comparable)} / ${number(paired)}` : "—"}
      foot={`${number(counts.rise)} arttı · ${number(counts.fall)} azaldı · ${number(counts.stable)} aynı · ${number(counts.review)} bekliyor / eksik`}>
      <a className="control-hero-link" href="#kontrol-liste">Ürün maliyetlerini incele <ArrowRight size={15} /></a>
    </ControlHero>
    <section className="panel control-panel" aria-label="Maliyet gözlem kuralı">
      <SectionTitle title="Maliyet gözlem kuralı" caption={`Kesim: ${dateLabel(through, true)} · Satış günü + ${age} takvim günü, son gün dahil`}><Clock3 size={19} /></SectionTitle>
      <div className="control-age" aria-label="Maliyet penceresi">{pulseAges.map((k) => <Link key={k} prefetch={false} href={controlHref("pulse", boundary, { ...controlPath(board), age: k, page: 1, proofPage: 1 })} aria-current={k === age ? "true" : undefined}>{k === 0 ? "Aynı gün" : `+${k} gün`}</Link>)}</div>
      <ScopeNotice>Gözlem yaşını değiştirmek satış dönemini değiştirmez. Daha ileri bir kayıt kesimi için üstteki tarih seçimini açın. Yaş veya kesim değişince geç / eksik sınıfı değişebilir.</ScopeNotice>
    </section>
    <section className="panel control-panel" aria-label="Satış kalemlerinin maliyet kapsamı"><SectionTitle title="Maliyet kapsamı" caption="Sayım satış kalemi bazında. Pencerenin bitmesi ve bağlı maliyet kaydı birlikte gerekir."><Activity size={19} /></SectionTitle>
      <div className="control-pulse-periods"><Coverage label="Önceki dönem" period={board.first && rangeLabel(board.first)} data={before} /><Coverage label="Bu dönem" period={rangeLabel(scope)} data={after} /></div>
      <ScopeNotice>Geç kayıt pencere dışında, fakat seçili kesimde görülür. Pencere hâlâ açıksa maliyet yazılmış olsa da karşılaştırma yapılmaz. Belgeli sıfır geçerli bir maliyet kaydıdır.</ScopeNotice>
    </section>
    <section className="panel control-panel control-jump" id="kontrol-liste" tabIndex={-1} aria-label="Kanal ve SKU maliyet tablosu"><SectionTitle title="Kanal–SKU birim maliyeti" caption="Yalnız kendi kanalı, satış adediyle ağırlıklandırılmış maliyet. Karma üzerinden ortalama farkı üretilmez."><Badge>{number(board.items.count)} ürün kapsamı</Badge></SectionTitle>
      <SkuSearch key={JSON.stringify([board.q, board.filter])} q={board.q} state={board.filter} label="Maliyet durumu" options={pulseLabels} move={(path, pulseFilter, anchor) => move({ ...path, pulseFilter }, anchor)} />
      {board.items.count ? <ul className="control-results control-skus">{board.items.items.map((r) => <li key={`${r.focus.channel}:${r.focus.sku}`}>
        <Link href={`${controlHref("pulse", boundary, { ...controlPath(board), sku: r.focus, proofPage: 1 })}#kontrol-dayanak`} prefetch={false} scroll={false} aria-label={`${r.product} · ${r.focus.channel} maliyet dayanağı`}
          aria-current={selected?.focus.channel === r.focus.channel && selected.focus.sku === r.focus.sku ? "true" : undefined}>
          <span className="control-result-name"><strong>{r.product}</strong><small>{r.focus.channel} · {r.focus.sku}</small></span>
          <span><small>Önceki birim maliyet</small><strong>{cash(r.before.unitCost)}</strong></span><span><small>Bu dönem</small><strong>{cash(r.after.unitCost)}</strong></span>
          <span className="control-result-state"><Badge tone={pulseTone[r.state]}>{pulseLabels[r.state]}</Badge><strong>{delta(r.delta)}</strong></span><ChevronRight size={16} />
        </Link></li>)}</ul> : <Blank title={!before.lines && !after.lines ? "Bu iki dönemde satış kaydı yok" : undefined} />}
      <Pages result={board.items} label="Birim maliyet listesi" onPage={(page) => move({ page }, "kontrol-liste")} />
    </section>
    {selected && <section className="panel control-panel control-jump" id="kontrol-dayanak" tabIndex={-1} aria-label="Birim maliyet dayanağı"><SectionTitle title="Birim maliyet dayanağı" caption={`${selected.product} · ${selected.focus.channel} · ${selected.focus.sku} · v${scope.version}`}><Badge tone={pulseTone[selected.state]}>{pulseLabels[selected.state]}</Badge><BookOpenCheck size={18} /></SectionTitle>
      <div className="control-pulse-periods">{([["Önceki dönem", selected.before], ["Bu dönem", selected.after]] as const).map(([label, x]) => <article className="control-cohort" key={label}><div><strong>{label}</strong><small>{number(x.states.ready)} / {number(x.lines)} satış kalemi hazır · {number(x.units)} adet</small></div>
        <ValuePairs values={[["Pencere içinde görülen maliyet", cash(x.observed)], ["Birim maliyet", cash(x.unitCost)], ["İndirim sonrası birim satış", cash(x.unitSales)], ["Satış − ürün maliyeti / adet", cash(x.spread)]]} />
      </article>)}</div>
      <ScopeNotice>Birim farkı, her dönemin kuruşa yuvarlanan tutarından hesaplanır. Satış eksi ürün maliyeti; iade, komisyon ve diğer giderleri kapsamaz, kâr değildir.</ScopeNotice>
      <div className="control-links"><TextLink href={`${controlHref("bridge", boundary, { scope, sku: selected.focus })}#kontrol-dayanak`}>Aynı SKU’nun satış köprüsü</TextLink>
        {boundary.workspace && <TextLink href={growthHref("costs", boundary, { scope, q: selected.focus.sku, status: "all" })}>Dönem sonu maliyet kayıtları</TextLink>}</div>
      <ControlSources records={board.proof.items} scope={scope} boundary={boundary} /><Pages result={board.proof} label="Maliyet dayanağı" onPage={(proofPage) => move({ proofPage }, "kontrol-dayanak")} />
    </section>}
  </>;
}
function Coverage({ label, period, data }: { label: string; period: string | null; data: CostPulseBoard["before"] }) {
  return <article className="control-cohort"><div><strong>{label}</strong><small>{period ?? "Önceki eşit dönem bulunamadı"}</small></div>
    <p><b>{number(data.states.ready)} / {number(data.lines)}</b> satış kalemi hazır</p>
    {!!data.lines && <div className="control-coverage-track" aria-hidden="true">{Object.entries(data.states).filter(([, v]) => v > 0).map(([k, v]) => <span key={k} data-state={k} style={{ flexGrow: v, flexBasis: 0 }} />)}</div>}
    <ul className="control-coverage-key">{(Object.keys(labels) as PulseState[]).map((k) => <li key={k} data-state={k}><i aria-hidden="true" /> <span>{labels[k]}</span> <strong>{number(data.states[k])}</strong></li>)}</ul>
    <small>{number(data.outside)} pencere dışı maliyet kaydı</small>
  </article>;
}
