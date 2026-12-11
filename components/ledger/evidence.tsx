"use client";

import { useEffect, useState } from "react";
import { Fingerprint, ReceiptText } from "lucide-react";
import { dateLabel, type Channel } from "@/lib/commerce";
import { orderHref } from "@/lib/ledger/order-links";
import type { LedgerEvidence, LedgerScope } from "@/lib/ledger/contracts";
import { chargeLabels, keyOf, type LedgerEvent, type StoredRow } from "@/lib/ledger/model";
import { eventLabels, issueLabels, statusInfo } from "@/lib/ledger/presentation";
import type { BatchSummary } from "@/lib/ledger/reconcile";
import { Dialog, EmptyState, TextLink } from "../ui";
import type { LedgerClient } from "./client";
import { amount, BatchBadge, ExportButton, LedgerErrorNote, Pages, signed } from "./common";

function describe(event: LedgerEvent): [string, string][] {
  switch (event.kind) {
    case "sale": return [["Sipariş / Kalem", `${event.orderId} / ${event.lineId}`], ["Ürün", `${event.product} · ${event.sku}`], ["Brüt / İndirim", `${amount(event.gross)} / ${amount(event.discount)}`], ["Adet", String(event.units)]];
    case "refund": return [["Satış", event.saleId], ["Tutar / Adet", `${amount(event.amount)} / ${event.units}`], ...(event.reverses ? [["İptal edilen iade", event.reverses] as [string, string]] : [])];
    case "charge": return [["Satış", event.saleId ?? "Kanal gideri / kesintisi"], ["Kategori", chargeLabels[event.category]], ["Tutar", signed(event.amount)], ["Nakit kaynağı", event.cash === "platform" ? "Pazaryeri" : "Platform dışı"]];
    case "allocation": return [["Kaynak", `${eventLabels[event.sourceKind]} · ${event.sourceId}`], ["Tutar", signed(event.amount)], ...(event.reverses ? [["İptal edilen dağıtım", event.reverses] as [string, string]] : [])];
    case "statement": return [["Kaynak", event.sourceKind && event.sourceId ? `${eventLabels[event.sourceKind]} · ${event.sourceId}` : "Bağlantı yok"], ["Tutar", signed(event.amount)]];
    case "transfer": return [["Banka hareketi", signed(event.amount)]];
  }
}

type Boundary = { workspace?: string; demo?: boolean };
function EvidenceEvent({ role, row: { event, origin, version }, scope, boundary }: { role: string; row: StoredRow; scope: LedgerScope; boundary: Boundary }) {
  return <details className="ledger-record"><summary><span><strong>{event.id}</strong><small>{role === "batch" ? "Hakediş kaydı" : "Bağlı kaynak"} · {eventLabels[event.kind]} · {dateLabel(event.date)}</small></span></summary>
    <dl className="detail-list">{describe(event).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div><dt>Kaynak dosya</dt><dd>{origin.file} · kayıt {origin.row} · v{version}</dd></div></dl>
    {event.kind === "sale" && <div className="ledger-order-jump"><TextLink href={orderHref({ ...boundary, scope: { ...scope, channel: event.channel, from: event.date < scope.from ? event.date : scope.from }, order: { id: event.orderId, channel: event.channel } })}>{event.date < scope.from ? "Satış gününden siparişi incele" : "Sipariş sonucunu açıkla"}</TextLink></div>}
  </details>;
}

export function EvidenceDrawer({ target, initial, scope, boundary, onClose, client }: { target: { id: string; channel: Channel }; initial?: BatchSummary; scope: LedgerScope; boundary: Boundary; onClose: () => void; client: LedgerClient }) {
  const { id, channel } = target;
  const { version, from, to, channel: filter } = scope;
  const [pages, setPages] = useState({ sourcePage: 1, recordPage: 1 });
  const [data, setData] = useState<LedgerEvidence | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setError(""); setBusy(true);
    client.evidence({ version, from, to, channel: filter, batch: id, batchChannel: channel, ...pages }, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setData(value); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Dayanaklar yüklenemedi."); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [client, version, from, to, filter, id, channel, pages]);
  const batch = data?.summary ?? initial;
  return <Dialog title={`${id} · Hakediş dayanakları`} description={`${channel} · ${dateLabel(to, true)} kesimi · Defter v${version}`} icon={Fingerprint} variant="drawer" onClose={onClose}>
    <div className="ledger-evidence" aria-busy={busy}>
      {batch && <><div className="ledger-evidence-status"><BatchBadge status={batch.status} /><p>{statusInfo[batch.status].note}</p></div>
      <dl className="detail-list"><div><dt>Beklenen · {batch.allocationCount} dağıtım</dt><dd>{amount(batch.expected)}</dd></div><div><dt>Ekstre · {batch.statementCount} satır</dt><dd>{amount(batch.posted)}</dd></div><div><dt>Ekstre − beklenen</dt><dd className={batch.platformDelta ? "ledger-deviation" : ""}>{signed(batch.platformDelta)}</dd></div><div><dt>Banka · {batch.transferCount} hareket</dt><dd>{amount(batch.bank)}</dd></div><div><dt>Banka − ekstre</dt><dd className={batch.bankDelta ? "ledger-deviation" : ""}>{signed(batch.bankDelta)}</dd></div></dl>
      <ExportButton label="Dayanak CSV’sini indir" client={client} query={{ ...scope, report: "evidence", batch: id, batchChannel: channel }} /></>}
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      {!data && busy && <p role="status">Dayanaklar yükleniyor…</p>}
      {data && <>
        <section><h3>Ekstre farkının bileşenleri</h3><p>Dağıtım ve ekstre aynı kaynak olayında toplanır. Tüm katkılar ekstre farkını verir; boş taraf, eksik kayıttır.</p>
          {!data.lines.count ? <EmptyState title="Karşılaştırılabilir satır yok" text="Bu hakedişte dağıtım ya da ekstre detayı henüz yok." icon={ReceiptText} /> : <>
            <ul className="ledger-source-lines">{data.lines.items.map((line) => <li key={line.key}>
              <div><strong>{line.sourceId ?? "Bağlantısız satırlar"}</strong> {line.sourceKind && <small>{eventLabels[line.sourceKind]}</small>}<strong className={line.delta ? "ledger-deviation" : "muted"}>{signed(line.delta)}</strong></div>
              <p>Beklenen {amount(line.expected)} · Ekstre {amount(line.posted)}</p>
              {!!line.issues.length && <div className="ledger-issues">{line.issues.map((issue) => <span key={issue} className="badge badge-amber">{issueLabels[issue]}</span>)}</div>}
            </li>)}</ul><Pages result={data.lines} label="Kaynak karşılaştırması" busy={busy} onPage={(sourcePage) => setPages((prev) => ({ ...prev, sourcePage }))} />
          </>}
        </section>
        <section><h3>Kaynak kayıtları <small>{data.rows.count}</small></h3><p>Olay kimlikleri, özgün dosya ve deftere ilk girdikleri sürüm.</p>
          <div className="ledger-records">{data.rows.items.map((record) => <EvidenceEvent key={keyOf(record.row.event)} {...record} scope={scope} boundary={boundary} />)}</div>
          <Pages result={data.rows} label="Dayanak kaydı" busy={busy} onPage={(recordPage) => setPages((prev) => ({ ...prev, recordPage }))} />
        </section>
      </>}
    </div>
  </Dialog>;
}
