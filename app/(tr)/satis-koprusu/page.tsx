import type { Metadata } from "next";
import { Suspense } from "react";
import { ControlDesk } from "@/components/control/desk";
import "../../analysis.css";
import "../../control.css";

export const metadata: Metadata = { title: "Satış köprüsü", description: "İki eşit dönemin indirim sonrası satışlarını adet, karma ve fiyat etkileriyle karşılaştırın." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Satış köprüsü hazırlanıyor…</div>}><ControlDesk tool="bridge" /></Suspense>;
}
