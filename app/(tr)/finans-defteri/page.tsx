import { Suspense } from "react";
import type { Metadata } from "next";
import { LedgerWorkbench } from "@/components/ledger/workbench";

export const metadata: Metadata = { title: "Finans defteri", description: "Olay bazlı kârlılık, hakediş ve banka mutabakatı." };
export default function LedgerPage() { return <Suspense fallback={<div className="panel ledger-loading">Finans defteri hazırlanıyor…</div>}><LedgerWorkbench /></Suspense>; }
