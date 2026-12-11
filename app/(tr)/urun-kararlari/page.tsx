import type { Metadata } from "next";
import { Suspense } from "react";
import { DecisionDesk } from "@/components/decision/desk";
import "../../decision.css";
import "../../trials.css";

export const metadata: Metadata = { title: "Ürün karar masası", description: "İki dönemlik SKU kâr köprüsü ve ayrı varsayımlarla A/B fiyat kararı." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Ürün karar masası hazırlanıyor…</div>}><DecisionDesk /></Suspense>;
}
