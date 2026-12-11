import type { Metadata } from "next";
import { Suspense } from "react";
import { StockPlannerPage } from "@/components/replenishment/workbench";

export const metadata: Metadata = { title: "Stok planlayıcı", description: "Teyitli talep, açık satın alma ve bütçeden alım planı." };
export default function Page() { return <Suspense fallback={<div className="panel ledger-loading">Stok planlayıcı hazırlanıyor…</div>}><StockPlannerPage /></Suspense>; }
