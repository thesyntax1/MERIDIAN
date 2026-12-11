import type { Metadata } from "next";
import { Suspense } from "react";
import { PlanningDesk } from "@/components/plans/desk";
import "../../analysis.css";
import "../../plans.css";

export const metadata: Metadata = { title: "Hedef pusulası", description: "Kayıtlı net satış, dönem sonucu ve kalan günlerin hedef temposu." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Hedef pusulası hazırlanıyor…</div>}><PlanningDesk tool="goals" /></Suspense>;
}
