import type { Metadata } from "next";
import { Suspense } from "react";
import { AnalysisDesk } from "@/components/analysis/desk";
import "../../analysis.css";

export const metadata: Metadata = { title: "İade merceği", description: "Satışa bağlı iadeler, ters kayıtlar ve ayrı gözlem kesimi." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">İade merceği hazırlanıyor…</div>}><AnalysisDesk tool="returns" /></Suspense>;
}
