"use client";

import { useEffect, useState } from "react";
import { dateLabel, number } from "@/lib/commerce";
import { comparePlans } from "@/lib/replenishment/compare";
import type { PlanReceipt, SavedPlan } from "@/lib/replenishment/model";
import { amount, LedgerErrorNote, signed } from "../ledger/common";
import { SectionTitle } from "../ui";
import type { WorkspaceClient } from "../workspace-client";

const quantity = (n: number | null) => n === null ? "—" : number(n);
const delta = (n: number | null) => n !== null && n > 0 ? `+${number(n)}` : quantity(n);
export function PlanComparison({ base, choices, client }: { base: SavedPlan; choices: PlanReceipt[]; client: WorkspaceClient }) {
  const options = choices.filter(({ id }) => id !== base.receipt.id);
  const [target, setTarget] = useState("");
  const [other, setOther] = useState<SavedPlan | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setOther(null); setError("");
    if (!target) return;
    const controller = new AbortController();
    client(`stock-plans?${new URLSearchParams({ plan: target })}`, { signal: controller.signal }).then((response) => response.json())
      .then(({ selected }) => { if (!controller.signal.aborted) setOther(selected); })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [client, target]);
  if (!options.length) return null;
  const result = other ? comparePlans(base, other) : null;
  return <section className="panel studio-table studio-compare">
    <SectionTitle title="A/B stok planı karşılaştırması" caption="A ekrandaki plan; B seçilen kayıt. Değişim = B − A." />
    <div className="studio-table-tools"><label className="field-label"><span>Karşı plan (B)</span><select aria-label="Karşı plan (B)" className="ledger-select" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Kayıt seçin</option>{options.map((p) => <option key={p.id} value={p.id}>{dateLabel(p.source.date)} · {amount(p.settings.budget)} · {p.settings.reviewDays} gün · %{p.settings.percentile}</option>)}</select></label></div>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    {!!target && !other && !error && <p className="ledger-table-note" role="status">Karşı plan yükleniyor…</p>}
    {other && !result && <p className="ledger-table-note">Stok kesimi, talep, geliş veya alım verisi farklı. Kontrollü senaryo kıyası yapılmadı.</p>}
    {result && <><div className="ledger-table-note"><strong>{result.onlyBudget ? "Yalnız bütçe değişimi" : "Plan ayarları değişti"}</strong> · Bütçe {signed(result.budgetChange)} · Sepet {signed(result.cashChange)} · Erken riskli SKU değişimi {delta(result.earlySkuChange)} · Önerisiz SKU değişimi {delta(result.unknownSkuChange)}</div>
      {result.rows.length ? <div className="table-scroll pin-first" role="region" tabIndex={0} aria-label="Plan farkları tablosu"><table><thead><tr><th>Ürün</th><th>Sepet A → B</th><th>Sepet maliyeti Δ</th><th>Kalan ihtiyaç Δ</th><th>Erken açık Δ</th></tr></thead><tbody>{result.rows.map((row) => <tr key={row.sku}><td><span className="slim-identity"><strong>{row.sku}</strong><small>{row.product}</small></span></td><td>{quantity(row.aQty)} → {quantity(row.bQty)}</td><td>{signed(row.cashChange)}</td><td>{delta(row.openChange)}</td><td>{delta(row.earlyChange)}</td></tr>)}</tbody></table></div> : <p className="ledger-table-note">SKU sepeti ve ihtiyaçları değişmedi.</p>}
    </>}
  </section>;
}
