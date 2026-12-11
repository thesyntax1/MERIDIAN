"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, ChartNoAxesColumnDecreasing, ListFilter, ReceiptText } from "lucide-react";
import { number, percent } from "@/lib/commerce";
import type { ExpenseAtlasBoard } from "@/lib/control/expenses";
import { controlHref, expenseLinks, expenseSorts, type ExpenseLink, type ExpenseSort } from "@/lib/control/query";
import { chargeCategories, chargeLabels } from "@/lib/ledger/model";
import { Pages } from "../ledger/common";
import { SectionTitle, TextLink } from "../ui";
import { Badge, Blank, cash, ControlHero, ControlSources, ScopeNotice, ValuePairs, type DeskProps } from "./common";

const linkLabels: Record<ExpenseLink, string> = { all: "Tüm bağlantılar", linked: "Satışa bağlı", unassigned: "Satışa atanmamış gider", cash_only: "Yalnız nakit kesintileri" };
const sortLabels: Record<ExpenseSort, string> = { amount: "Tutar büyüklüğü", date: "En yeni işlem" };
const categoryLabel = (c: ExpenseAtlasBoard["category"]) => c === "all" ? "Tüm türler" : chargeLabels[c];
export function ExpensesView({ board, boundary, move }: DeskProps & { board: ExpenseAtlasBoard }) {
  const { scope, profit, cashOnly, top, groups } = board;
  return <>
    <ControlHero tool="expenses" title={top ? `En büyük gider türü: ${chargeLabels[top.category]}.` : profit.count ? "Gideri ters kayıtlardan ayırın." : "Gider dayanağı bekleniyor."}
      note={top ? `Pozitif gider kayıtlarının ${percent(top.share)}’i bu türde. Alacaklar pozitif paya eklenmez; net giderden düşülür.` : "Pay hesabı için pozitif gider kaydı gerekir. Nakit kesintileri kayıtlı kârı değiştirmez."}
      label="Dönemin net kayıtlı gideri" value={cash(profit.count ? profit.net : null)} foot={`${number(profit.count)} sonuç hareketi · yalnız kayıtlı giderler`}>
      <a className="control-hero-link" href="#kontrol-liste">Dosya kayıtlarına in <ArrowUpRight size={15} /></a>
    </ControlHero>
    <div className="control-expense-grid">
      <section className="panel control-panel" aria-label="Gider türlerinin dağılımı">
        <SectionTitle title="Gider türlerinin dağılımı" caption="Çubuklar yalnız pozitif giderlerin payını gösterir. Net tutar, ters kayıtları da içerir."><ChartNoAxesColumnDecreasing size={19} /></SectionTitle>
        {profit.count ? <ul className="control-expense-bars">{groups.filter((r) => r.affects && r.count).map((r) => {
          const share = profit.booked > 0 ? 100 * r.booked / profit.booked : null;
          return <li key={r.category}><Link prefetch={false} scroll={false} href={`${controlHref("expenses", boundary, { scope, category: r.category, sort: board.sort })}#kontrol-liste`} aria-label={`${chargeLabels[r.category]} kayıtlarını göster`} aria-current={board.category === r.category ? "true" : undefined}>
            <span><strong>{chargeLabels[r.category]}</strong><small>{number(r.count)} kayıt{r.credits ? ` · ${cash(r.credits)} alacak` : ""}</small></span><span><strong>{cash(r.net)}</strong><small>{share === null ? "Pay yok" : percent(share)}</small></span><ArrowUpRight size={15} />
            <span className="control-expense-meter" aria-hidden="true"><i style={{ width: `${share ?? 0}%` }} /></span>
          </Link></li>;
        })}</ul> : <Blank title="Sonuca giren gider kaydı yok" text="Gider kaydı yokluğu, giderin olmadığı anlamına gelmez." />}
        <div className="control-pad"><ValuePairs values={[["Pozitif giderler", cash(profit.count ? profit.booked : null)], ["Düşülen alacaklar", cash(profit.count ? profit.credits : null)]]} /></div>
      </section>
      <section className="panel control-panel control-side" aria-label="Atama ve nakit ayrımı">
        <SectionTitle title="Atama ve nakit ayrımı" caption="Net kayıt tutarlarını ayrı okuyun."><ReceiptText size={19} /></SectionTitle>
        <div className="control-expense-side"><ValuePairs values={[["Satışa bağlı gider", cash(profit.count ? profit.linked : null)], ["Atanmamış gider", cash(profit.count ? profit.unassigned : null)]]} />
          <TextLink href={`${controlHref("expenses", boundary, { scope, link: "unassigned" })}#kontrol-liste`}>Atanmamış giderleri aç</TextLink>
          <div className="control-cash-separate"><small>SONUÇTAN AYRI</small><strong>{cash(cashOnly.count ? cashOnly.net : null)}</strong><p>{number(cashOnly.count)} nakit kesintisi kaydı</p>
            {groups.filter((r) => !r.affects && r.count).map((r) => <div key={r.category}><span>{chargeLabels[r.category]}</span><b>{cash(r.net)}</b></div>)}
            <TextLink href={`${controlHref("expenses", boundary, { scope, link: "cash_only" })}#kontrol-liste`}>Nakit kesintilerini aç</TextLink></div>
        </div>
      </section>
    </div>
    <section className="panel control-panel control-jump" id="kontrol-liste" tabIndex={-1} aria-label="Gider kaynak kayıtları"><SectionTitle title="Gider kaynak kayıtları" caption="Giderin işlem günü esas alınır; özgün satış daha eski olabilir."><Badge tone="blue">{number(board.items.count)} kayıt</Badge><ListFilter size={18} /></SectionTitle>
      <ExpenseSearch key={JSON.stringify([board.q, board.category, board.link, board.sort])} board={board} move={move} />
      {board.items.count ? <ControlSources records={board.items.items} scope={scope} boundary={boundary} /> : <Blank title={!profit.count && !cashOnly.count ? "Bu dönemde gider hareketi yok" : undefined} />}
      <Pages result={board.items} label="Gider kayıtları" onPage={(page) => move({ page }, "kontrol-liste")} />
      <ScopeNotice>Üstteki tutarlar kapsamın tamamına ait. Arama ve tür filtresi yalnız kaynak listesini ve CSV’deki hareketleri daraltır. Nakit kesintisi, banka tahsilatı değildir.</ScopeNotice>
    </section>
  </>;
}
function ExpenseSearch({ board, move }: { board: ExpenseAtlasBoard; move: DeskProps["move"] }) {
  const [q, setQ] = useState(board.q), [category, setCategory] = useState(board.category), [link, setLink] = useState(board.link), [sort, setSort] = useState(board.sort);
  function submit(e: FormEvent) { e.preventDefault(); move({ q, category, link, sort, page: 1 }, "kontrol-liste"); }
  return <form className="analysis-search control-search" aria-label="Gider filtresi" onSubmit={submit}>
    <label className="field-label"><span>Gider kaydı ara</span><input className="ledger-select" type="search" value={q} maxLength={80} placeholder="Kimlik, SKU veya dosya…" onChange={(e) => setQ(e.target.value)} /></label>
    <label className="field-label"><span>Gider türü</span><select className="ledger-select" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>{(["all", ...chargeCategories] as const).map((k) => <option key={k} value={k}>{categoryLabel(k)}</option>)}</select></label>
    <label className="field-label"><span>Bağlantı</span><select className="ledger-select" value={link} onChange={(e) => setLink(e.target.value as ExpenseLink)}>{expenseLinks.map((k) => <option key={k} value={k}>{linkLabels[k]}</option>)}</select></label>
    <label className="field-label"><span>Sıralama</span><select className="ledger-select" value={sort} onChange={(e) => setSort(e.target.value as ExpenseSort)}>{expenseSorts.map((k) => <option key={k} value={k}>{sortLabels[k]}</option>)}</select></label>
    <button className="button button-neutral" type="submit">Giderleri filtrele</button>
  </form>;
}
