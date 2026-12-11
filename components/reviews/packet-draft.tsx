"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, PackagePlus, X } from "lucide-react";
import type { DecisionBoundary } from "@/lib/decision/location";
import { packetHref, packetLimits, type PacketPin } from "@/lib/reviews/packet-location";
import type { RadarRow } from "@/lib/reviews/radar";
import { Badge } from "../control/common";

type Picked = PacketPin & { title: string };
type Draft = { version: number; pins: Picked[] };
export function usePacketDraft(head: number) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const stale = !!draft && draft.version !== head;
  function remove(id: string) {
    setDraft((previous) => {
      const pins = previous?.pins.filter((p) => p.id !== id) ?? [];
      return previous && pins.length ? { ...previous, pins } : null;
    });
  }
  function toggle(row: RadarRow) {
    setDraft((previous) => {
      if (previous?.pins.some((p) => p.id === row.id)) {
        const pins = previous.pins.filter((p) => p.id !== row.id);
        return pins.length ? { ...previous, pins } : null;
      }
      if (!head || row.evidence === "unverified" || (previous && (previous.version !== head || previous.pins.length >= packetLimits.files))) return previous;
      const pin = { id: row.id, title: row.title, revision: row.revision };
      return { version: head, pins: [...(previous?.pins ?? []), pin] };
    });
  }
  return { draft, stale, toggle, remove, clear: () => setDraft(null) };
}
export type PacketDraft = ReturnType<typeof usePacketDraft>;
export function PacketDraftBar({ picking, boundary }: { picking: PacketDraft; boundary: DecisionBoundary }) {
  const { draft, stale, clear, remove } = picking;
  return <section className="packet-draft" aria-label="Paket seçimi">
    <div className="packet-draft-main"><div><PackagePlus size={19} aria-hidden="true" /><div><strong>İnceleme paketi hazırla</strong>
      <p>{draft ? `Defter v${draft.version} ve seçili revizyonlar sabit.` : `Dosyaları seçerek aynı defter kesiminde karşılaştır. En çok ${packetLimits.files} dosya.`}</p></div></div>
      <div className="packet-draft-actions"><span role="status" aria-live="polite"><Badge tone={draft ? "green" : "neutral"}>{draft?.pins.length ?? 0} / {packetLimits.files} seçili</Badge></span>
        {draft && <><button className="button button-neutral button-compact" type="button" onClick={clear}>Seçimi temizle</button>
          <Link href={packetHref(boundary, draft)} className="button button-primary button-compact" prefetch={false}>Sabit paketi aç <ArrowRight size={15} aria-hidden="true" /></Link></>}
      </div>
    </div>
    {stale && <p className="packet-draft-alert">Radar daha yeni bir kesim gösteriyor. Yeni dosya eklemek için seçimi temizleyin veya mevcut seçimi eski kesimiyle açın.</p>}
    {draft && <ul className="packet-draft-tags">{draft.pins.map((p) => <li key={p.id}><button type="button" aria-label={`${p.title} r${p.revision} seçimini kaldır`} onClick={() => remove(p.id)}><span>{p.title} · r{p.revision}</span><X size={14} aria-hidden="true" /></button></li>)}</ul>}
  </section>;
}
export function PacketPick({ row, picking }: { row: RadarRow; picking: PacketDraft }) {
  const selected = picking.draft?.pins.find((p) => p.id === row.id);
  const disabled = !selected && (picking.stale || row.evidence === "unverified" || (picking.draft?.pins.length ?? 0) >= packetLimits.files);
  return <label className="packet-pick" title={row.evidence === "unverified" && !selected ? "Dayanak doğrulanmadan pakete alınamaz." : undefined}>
    <input type="checkbox" checked={!!selected} disabled={disabled} onChange={() => picking.toggle(row)} aria-label={`${row.title} pakete al`} />
    {selected ? `Seçili r${selected.revision}` : "Pakete al"}
  </label>;
}
