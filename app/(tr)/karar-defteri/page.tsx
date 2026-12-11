import type { Metadata } from "next";
import { Suspense } from "react";
import { TrialDesk } from "@/components/trials/desk";
import "../../trials.css";

export const metadata: Metadata = { title: "Karar defteri", description: "Fiyat varsayımlarını, takip takvimini ve sabit defter ölçümlerini ayrı ayrı görün." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Karar defteri hazırlanıyor…</div>}><TrialDesk /></Suspense>;
}
