import type { Metadata } from "next";
import { Suspense } from "react";
import { ControlDesk } from "@/components/control/desk";
import "../../analysis.css";
import "../../control.css";

export const metadata: Metadata = { title: "Kapanış kontrolü", description: "Dönem kontrol listesi, ekstre ve banka farklarının kayıt dayanakları." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Kapanış kontrolü hazırlanıyor…</div>}><ControlDesk tool="close" /></Suspense>;
}
