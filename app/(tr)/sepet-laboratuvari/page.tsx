import type { Metadata } from "next";
import { Suspense } from "react";
import { GrowthDesk } from "@/components/growth/desk";
import "../../analysis.css";
import "../../growth.css";

export const metadata: Metadata = { title: "Sepet laboratuvarı", description: "Kanal bazında birlikte sipariş edilen SKU çiftleri ve belge dayanakları." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Sepet laboratuvarı hazırlanıyor…</div>}><GrowthDesk tool="baskets" /></Suspense>;
}
