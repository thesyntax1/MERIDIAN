import type { Metadata } from "next";
import { Suspense } from "react";
import { GrowthDesk } from "@/components/growth/desk";
import "../../analysis.css";
import "../../growth.css";

export const metadata: Metadata = { title: "Ürün portföyü", description: "Finans defterinde kanal–SKU satış payı, ABC dağılımı ve kayıtlı sonuç." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Ürün portföyü hazırlanıyor…</div>}><GrowthDesk tool="portfolio" /></Suspense>;
}
