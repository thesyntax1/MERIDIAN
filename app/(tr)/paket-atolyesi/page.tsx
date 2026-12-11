import type { Metadata } from "next";
import { Suspense } from "react";
import { PacketWorkbench } from "@/components/reviews/workbench";
import "../../analysis.css";
import "../../packet-workshop.css";

export const metadata: Metadata = { title: "Paket atölyesi", description: "MERIDIAN inceleme paketlerini yerelde doğrulayın, iki sabit paketi kıyaslayın ve toplantı fişi çıkarın." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Paket atölyesi hazırlanıyor…</div>}><PacketWorkbench /></Suspense>;
}
