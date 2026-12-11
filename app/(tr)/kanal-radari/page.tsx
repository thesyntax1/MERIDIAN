import type { Metadata } from "next";
import { Suspense } from "react";
import { AnalysisDesk } from "@/components/analysis/desk";
import "../../analysis.css";

export const metadata: Metadata = { title: "Kanal radarı", description: "Aynı defter kesiminde kanal, dönem ve günlük gider köprüsü." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Kanal radarı hazırlanıyor…</div>}><AnalysisDesk tool="channels" /></Suspense>;
}
