import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditDesk } from "@/components/audit-desk";
import "../../audit.css";

export const metadata: Metadata = { title: "Kâr denetimi", description: "Zarar yazan SKU’ları, ekstre ve banka farklarını aynı finans defteri kesiminde inceleyin." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Kâr denetimi hazırlanıyor…</div>}><AuditDesk /></Suspense>;
}
