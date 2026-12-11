"use client";

import { ChevronRight, ReceiptText, Unlink } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import type { LedgerView } from "@/lib/ledger/contracts";
import { eventLabels, statusInfo } from "@/lib/ledger/presentation";
import { batchStatuses, type BatchSummary } from "@/lib/ledger/reconcile";
import { EmptyState, SectionTitle } from "../ui";
import type { LedgerClient, LedgerQuery } from "./client";
import { amount, BatchBadge, ExportButton, Pages, signed } from "./common";

export function Payments({ view, client, busy, update, onBatch }: { view: LedgerView; client: LedgerClient; busy: boolean; update: (patch: LedgerQuery) => void; onBatch: (batch: BatchSummary) => void }) {
  const { scope, cash: { batches, totals, open, status } } = view;
  return <>
    <section className="panel table-panel ledger-table ledger-batches">
      <SectionTitle title="Hakediş karşılaştırması" caption="Dönemde hareket gören hakedişler; farklar önce, tutarlar kesim gününe kadar birikir.">
        <div className="ledger-table-tools"><label className="sr-only" htmlFor="batch-status">Hakediş durumu</label><select className="ledger-select" id="batch-status" value={status} disabled={busy} onChange={(event) => update({ status: event.target.value as LedgerQuery["status"], batchPage: 1 })}>
          <option value="all">Tüm durumlar</option>{batchStatuses.map((key) => <option value={key} key={key}>{statusInfo[key].title} ({totals.statuses[key]})</option>)}
        </select><ExportButton client={client} query={{ ...scope, status, report: "batches" }} /></div>
      </SectionTitle>
      {!batches.items.length ? <EmptyState title="Hakediş bulunamadı" text="Geçerli tarih, kanal ve durum içinde dağıtım, ekstre veya banka hareketi yok." icon={ReceiptText} /> : <>
        <ul className="ledger-compact-batches" aria-label="Hakedişler">
          {batches.items.map((batch) => <li key={`${batch.channel}:${batch.id}`}>
            <div className="ledger-compact-head"><button className="product-link slim-identity ledger-identity" type="button" aria-label={`${batch.id} dayanakları`} onClick={() => onBatch(batch)}><strong>{batch.id} <ChevronRight size={13} /></strong><small>{batch.channel} · {dateLabel(batch.lastDate)}</small></button><BatchBadge status={batch.status} /></div>
            <dl className="ledger-compact-amounts"><div><dt>Beklenen</dt><dd>{amount(batch.expected)}</dd></div><div><dt>Ekstre</dt><dd>{amount(batch.posted)}</dd></div><div><dt>Banka</dt><dd>{amount(batch.bank)}</dd></div></dl>
            <dl className="ledger-compact-amounts ledger-compact-deltas"><div><dt>Ekstre farkı</dt><dd className={batch.platformDelta ? "ledger-deviation" : "muted"}>{signed(batch.platformDelta)}</dd></div><div><dt>Banka farkı</dt><dd className={batch.bankDelta ? "ledger-deviation" : "muted"}>{signed(batch.bankDelta)}</dd></div></dl>
          </li>)}
        </ul>
        <div className="table-scroll ledger-batch-table"><table>
          <thead><tr><th>Hakediş / Son hareket</th><th className="table-right">Beklenen (dağıtılan)</th><th className="table-right">Ekstre</th><th className="table-right">Banka</th><th className="table-right">Ekstre farkı</th><th className="table-right">Banka farkı</th><th>Durum</th><th><span className="sr-only">Dayanak</span></th></tr></thead>
          <tbody>{batches.items.map((batch) => <tr key={`${batch.channel}:${batch.id}`}>
            <td><button className="product-link slim-identity ledger-identity" type="button" onClick={() => onBatch(batch)}><strong>{batch.id}</strong><small>{batch.channel} · {dateLabel(batch.lastDate)}</small></button></td>
            <td className="table-right">{amount(batch.expected)}</td><td className="table-right">{amount(batch.posted)}</td><td className="table-right">{amount(batch.bank)}</td>
            <td className={`table-right ${batch.platformDelta ? "ledger-deviation" : "muted"}`}>{signed(batch.platformDelta)}</td><td className={`table-right ${batch.bankDelta ? "ledger-deviation" : "muted"}`}>{signed(batch.bankDelta)}</td>
            <td><BatchBadge status={batch.status} /></td><td><button type="button" className="icon-button row-arrow" aria-label={`${batch.id} dayanakları`} onClick={() => onBatch(batch)}><ChevronRight size={16} /></button></td>
          </tr>)}</tbody>
        </table></div><Pages result={batches} label="Hakediş" busy={busy} onPage={(page) => update({ batchPage: page })} />
      </>}
      <div className="ledger-table-note">Ekstre farkı = ekstre − beklenen; banka farkı = banka − ekstre. <strong>—</strong> veri eksik, <strong>₺0,00</strong> hesaplanan veya kaydedilen sıfırdır. Fark tek başına ödenmemiş borç kanıtı değildir.</div>
    </section>
    <section className="panel table-panel ledger-table ledger-open">
      <SectionTitle title="Dağıtıma bağlanmamış kaynaklar" caption={`Kesim dahil tüm geçmiş · ${number(open.count)} hareket · ${amount(totals.openCredits)} artı / ${amount(totals.openDebits)} eksi bakiye`}>
        {open.count > 0 && <ExportButton client={client} query={{ ...scope, report: "open" }} />}
      </SectionTitle>
      {!open.items.length ? <EmptyState title="Dağıtım bekleyen kayıt bulunamadı" text="Kesime kadarki kayıtlı pazaryeri nakit hareketlerinin bu görünümde açık bakiyesi yok." icon={Unlink} /> : <>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Açık kaynak tutarları tablosu"><table><thead><tr><th>Kaynak olay</th><th>Dosya / Kayıt</th><th className="table-right">Kaynak</th><th className="table-right">Dağıtılan</th><th className="table-right">Açık bakiye</th></tr></thead>
          <tbody>{open.items.map(({ row: { event, origin, version }, capacity, assigned, remaining }) => <tr key={`${event.kind}:${event.channel}:${event.id}`}>
            <td><div className="slim-identity ledger-identity"><strong>{event.id}</strong><small>{eventLabels[event.kind]} · {event.channel} · {dateLabel(event.date)}</small></div></td>
            <td><div className="slim-identity ledger-identity"><strong>{origin.file}</strong><small>v{version} · kayıt {origin.row}</small></div></td>
            <td className="table-right">{signed(capacity)}</td><td className="table-right">{signed(assigned)}</td><td className="table-right">{signed(remaining)}</td>
          </tr>)}</tbody></table></div>
        <Pages result={open} label="Açık nakit kaynağı" busy={busy} onPage={(page) => update({ openPage: page })} />
      </>}
      <div className="ledger-table-note">Açık bakiye = kaynak − dağıtılan. Henüz bir hakedişe bağlanmadığı için ekstre veya banka eksiği olarak sayılmaz.</div>
    </section>
  </>;
}
