import type { Metadata } from "next";
import { Suspense } from "react";
import { PlanningDesk } from "@/components/plans/desk";
import "../../analysis.css";
import "../../plans.css";

export const metadata: Metadata = { title: "Paket planlayıcı", description: "İki ürünün sepet katkısı, indirim tabanı ve yeni sipariş gereksinimi." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Paket planlayıcı hazırlanıyor…</div>}><PlanningDesk tool="bundle" /></Suspense>;
}
