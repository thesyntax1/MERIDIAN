import { dateLabel, number } from "@/lib/commerce";
import { chargeLabels, type StoredRow } from "@/lib/ledger/model";
import type { ProfitEvidence } from "@/lib/ledger/profit";
import { TextLink } from "../ui";
import { amount, signed } from "./common";

export function ProfitRecord({ entry: { row, sale, impact }, orderPath, className = "" }: { entry: ProfitEvidence<StoredRow>; orderPath?: string; className?: string }) {
  const { event, origin, version } = row;
  const title = event.kind === "sale" ? "Satış" : event.kind === "refund" ? event.reverses ? "İade iptali" : "İade" : event.kind === "charge" ? chargeLabels[event.category] : "Kayıt";
  return <details className={`ledger-record profit-record ${className}`}>
    <summary><span><strong>{title} · {event.id}</strong><small>{dateLabel(event.date, true)} · {origin.file} · kayıt {origin.row} · v{version}</small></span><b className={impact < 0 ? "negative-text" : ""}>{signed(impact)}</b></summary>
    <dl className="detail-list">
      {event.kind === "sale" && <><div><dt>Brüt satış / satıcı indirimi</dt><dd>{amount(event.gross)} / {amount(event.discount)}</dd></div><div><dt>Satılan adet</dt><dd>{number(event.units)}</dd></div></>}
      {event.kind === "refund" && <><div><dt>İade tutarı / adedi</dt><dd>{amount(event.amount)} / {number(event.units)}</dd></div>{event.reverses && <div><dt>Ters kaydın kaynağı</dt><dd>{event.reverses}</dd></div>}</>}
      {event.kind === "charge" && <div><dt>Kayıtlı tutar / nakit kaynağı</dt><dd>{signed(event.amount)} · {event.cash === "platform" ? "Pazaryeri" : "Platform dışı"}</dd></div>}
      {sale.event.kind === "sale" && <><div><dt>Bağlı satış / sipariş kalemi</dt><dd>{sale.event.id} / {sale.event.lineId} · {sale.event.sku} · {sale.event.product}</dd></div>
        {event.kind !== "sale" && <div><dt>Satışın kaynağı</dt><dd>{dateLabel(sale.event.date, true)} · {sale.origin.file} · kayıt {sale.origin.row} · v{sale.version}</dd></div>}</>}
    </dl>
    {orderPath && <TextLink href={orderPath}>Siparişin tamamını bu kesimde aç</TextLink>}
  </details>;
}

