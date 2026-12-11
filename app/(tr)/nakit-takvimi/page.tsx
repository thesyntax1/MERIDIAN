import "../../cash.css";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CashWorkbench } from "@/components/cash/workbench";
export const metadata: Metadata = { title: "Nakit takvimi", description: "Kasa tamponu, vade riski ve alım sepeti için izlenebilir nakit projeksiyonu." };
export default function Page() { return <Suspense fallback={<div className="panel ledger-loading" role="status">Nakit takvimi hazırlanıyor…</div>}><CashWorkbench /></Suspense>; }
