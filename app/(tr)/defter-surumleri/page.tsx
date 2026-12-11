import type { Metadata } from "next";
import { Suspense } from "react";
import { AnalysisDesk } from "@/components/analysis/desk";
import "../../analysis.css";

export const metadata: Metadata = { title: "Defter sürüm farkı", description: "Aynı dönemde iki finans aktarımı arasındaki yeni satırların dayanağı." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Defter sürüm farkı hazırlanıyor…</div>}><AnalysisDesk tool="versions" /></Suspense>;
}
