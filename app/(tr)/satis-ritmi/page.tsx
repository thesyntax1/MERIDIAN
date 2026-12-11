import type { Metadata } from "next";
import { Suspense } from "react";
import { PlanningDesk } from "@/components/plans/desk";
import "../../analysis.css";
import "../../plans.css";

export const metadata: Metadata = { title: "Satış ritmi", description: "Kaynaklı satış takvimi ve haftanın günü ortalamaları." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Satış ritmi hazırlanıyor…</div>}><PlanningDesk tool="rhythm" /></Suspense>;
}
