import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewDesk } from "@/components/reviews/desk";
import "../../analysis.css";
import "../../control.css";
import "../../reviews.css";
import "../../review-packets.css";

export const metadata: Metadata = { title: "Kontrol dosyası", description: "Sabit defter dayanağı, takip radarı, inceleme paketi ve eklemeli geçmiş." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Kontrol dosyası hazırlanıyor…</div>}><ReviewDesk /></Suspense>;
}
