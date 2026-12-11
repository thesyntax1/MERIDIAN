"use client";

import { BarChart3 } from "lucide-react";
import { number, percent } from "@/lib/commerce";
import type { LedgerView } from "@/lib/ledger/contracts";
import { affectsProfit, chargeCategories, chargeLabels, keyOf } from "@/lib/ledger/model";
import { decisionHref } from "@/lib/decision/location";
import { orderHref } from "@/lib/ledger/order-links";
import { ProfitRecord } from "./profit-record";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import type { LedgerClient } from "./client";
import { amount, ExportButton, Pages } from "./common";

export function LedgerProfit({ view: { scope, profit }, client, busy, onPage, onClearSku, onRecordPage, boundary }: { view: LedgerView; client: LedgerClient; busy: boolean; onPage: (page: number) => void; onClearSku: () => void; onRecordPage: (page: number) => void; boundary: { workspace?: string; demo?: boolean } }) {
  const { totals: p, channels, skus, focusSku, focusRecords } = profit;
  return <>
    <section className="panel ledger-profit">
      <SectionTitle title="Dönem kâr köprüsü" caption="Satış, iade ve gider kendi işlem tarihinde yer alır. Banka ve ekstre kârı değiştirmez."><ExportButton client={client} query={{ ...scope, report: "profit" }} /></SectionTitle>
      {p.result === null ? <EmptyState title="Kâr hareketi bulunamadı" text="Bu dönemde seçilen kanalda satış, iade veya işletme gideri yok." icon={BarChart3} /> : <>
        <div className="ledger-profit-body">
          <dl className="detail-list"><div><dt>Brüt satış</dt><dd>{amount(p.gross)}</dd></div><div><dt>Satıcı indirimi</dt><dd>{amount(p.discounts)}</dd></div><div><dt>Net iade</dt><dd>{amount(p.refunds)}</dd></div><div><dt>Net satış</dt><dd>{amount(p.netSales)}</dd></div><div><dt>Sipariş / Satılan adet</dt><dd>{number(p.orders)} / {number(p.soldUnits)}</dd></div><div><dt>İade edilen net adet</dt><dd>{number(p.returnedUnits)}</dd></div></dl>
          <dl className="detail-list">{chargeCategories.filter(affectsProfit).map((category) => <div key={category}><dt>{chargeLabels[category]}</dt><dd>{amount(p.charges[category])}</dd></div>)}<div><dt>Toplam kayıtlı gider</dt><dd>{amount(p.expenses)}</dd></div></dl>
        </div>
        <div className="ledger-profit-result"><span><strong>Kayıtlı sonuç</strong><small>{p.costedLines} maliyetli / {p.costedLines + p.missingCostLines} etkilenen satış kalemi</small></span><strong>{amount(p.result)}</strong></div>
        <div className="ledger-table-note">{p.missingCostLines > 0 ? `${p.missingCostLines} satış kaleminin ürün maliyeti eksik. Bu nedenle marj gösterilmez. ` : ""}Rezerv ve mahsup, işletme gideri değildir. Orijinal dosyada olmayan reklam, vergi veya iade otomatik hesaplanmaz.</div>
      </>}
    </section>
    {channels.length > 0 && <section className="panel table-panel ledger-table ledger-profit-table">
      <SectionTitle title="Kanal bazında sonuç" caption="Ürüne bağlanmayan giderler kanalın toplamına dahildir, SKU’lara dağıtılmaz." />
      <div className="table-scroll" role="region" aria-label="Kanal sonucu tablosu" tabIndex={0}><table><thead><tr><th>Kanal</th><th className="table-right">Net satış</th><th className="table-right">Atanmamış gider</th><th className="table-right">Kayıtlı sonuç</th><th className="table-right">Marj</th><th className="table-right">Maliyeti eksik</th></tr></thead>
        <tbody>{channels.map((row) => <tr key={row.channel}><td>{row.channel}</td><td className="table-right">{amount(row.netSales)}</td><td className="table-right">{amount(row.overhead)}</td><td className="table-right">{amount(row.result)}</td><td className="table-right">{row.margin === null ? "—" : percent(row.margin)}</td><td className="table-right">{number(row.missingCostLines)}</td></tr>)}</tbody></table></div>
    </section>}
    {focusSku && <div className="panel studio-focus"><span>İnceleme odağı: <strong>{focusSku}</strong> · Dönem toplamları ve CSV tüm seçili kanalı kapsar.</span><button className="text-link" type="button" onClick={onClearSku}>Tüm SKU’lar</button></div>}
    {focusSku && !skus.count && <div className="panel"><EmptyState title="Bu SKU kesimde yok" text="Seçili süre veya kanal içinde kayıt bulunamadı." /></div>}
    {skus.count > 0 && <section className="panel table-panel ledger-table ledger-profit-table">
      <SectionTitle title="SKU bazında sonuç" caption="Kayıtlı sonuca göre sıralı; maliyeti eksik SKU kârlı kabul edilmez." />
      <div className="table-scroll pin-first" role="region" aria-label="Defter ürün sonucu tablosu" tabIndex={0}><table><thead><tr><th>Ürün / Kanal</th><th className="table-right">Net satış</th><th className="table-right">Net iade</th><th className="table-right">Gider</th><th className="table-right">Kayıtlı sonuç</th><th className="table-right">Marj</th></tr></thead>
        <tbody>{skus.items.map((row) => <tr key={`${row.channel}:${row.sku}`}>
          <td><div className="slim-identity ledger-identity"><strong>{row.product}</strong><small>{row.sku} · {row.channel}</small>{row.missingCostLines > 0 && <small className="ledger-deviation">{row.missingCostLines} eksik maliyet</small>}{focusSku && <TextLink href={decisionHref({ ...boundary, scope, focus: row })}>Dönem ve fiyat kıyası</TextLink>}</div></td>
          <td className="table-right">{amount(row.netSales)}</td><td className="table-right">{amount(row.refunds)}</td><td className="table-right">{amount(row.expenses)}</td><td className="table-right">{amount(row.result)}</td><td className="table-right">{row.margin === null ? "—" : percent(row.margin)}</td>
        </tr>)}</tbody></table></div><Pages result={skus} label="SKU" busy={busy} onPage={onPage} />
    </section>}
    {!!focusRecords?.count && <section className="panel ledger-sku-evidence">
      <SectionTitle title="SKU hareketlerinin dayanağı" caption="Seçili dönemin satış, iade ve gider hareketleri. Daha eski kayıtlar yalnız bağlı satış bilgisi olarak gösterilir." />
      <div className="ledger-records">{focusRecords.items.map((entry) => <ProfitRecord key={keyOf(entry.row.event)} entry={entry}
        orderPath={entry.sale.event.kind === "sale" ? orderHref({ ...boundary, scope, order: { id: entry.sale.event.orderId, channel: entry.sale.event.channel } }) : undefined} />)}</div>
      <Pages result={focusRecords} label="SKU hareketi" busy={busy} onPage={onRecordPage} />
    </section>}
  </>;
}
