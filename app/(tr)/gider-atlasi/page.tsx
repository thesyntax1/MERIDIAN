import type { Metadata } from "next";
import { Suspense } from "react";
import { ControlDesk } from "@/components/control/desk";
import "../../analysis.css";
import "../../control.css";

export const metadata: Metadata = { title: "Gider atlası", description: "Kayıtlı giderleri, alacakları ve yalnız nakit kesintilerini ayıran kaynak atlası." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Gider atlası hazırlanıyor…</div>}><ControlDesk tool="expenses" /></Suspense>;
}
