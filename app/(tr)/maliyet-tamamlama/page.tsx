import type { Metadata } from "next";
import { Suspense } from "react";
import { GrowthDesk } from "@/components/growth/desk";
import "../../analysis.css";
import "../../growth.css";

export const metadata: Metadata = { title: "Maliyet tamamlama", description: "Eksik satış maliyeti kuyruğu, belgeli ön izleme ve onaylı finans defteri aktarımı." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Maliyet kuyruğu hazırlanıyor…</div>}><GrowthDesk tool="costs" /></Suspense>;
}
