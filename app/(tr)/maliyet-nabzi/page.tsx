import type { Metadata } from "next";
import { Suspense } from "react";
import { ControlDesk } from "@/components/control/desk";
import "../../analysis.css";
import "../../control.css";

export const metadata: Metadata = { title: "Maliyet nabzı", description: "İki eşit gözlem penceresinde SKU birim maliyeti ve kaynak kapsamı." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Maliyet nabzı hazırlanıyor…</div>}><ControlDesk tool="pulse" /></Suspense>;
}
