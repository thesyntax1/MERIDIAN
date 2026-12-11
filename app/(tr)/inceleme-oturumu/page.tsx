import type { Metadata } from "next";
import { Suspense } from "react";
import { MeetingDesk } from "@/components/meetings/desk";
import "../../analysis.css";
import "../../review-meetings.css";

export const metadata: Metadata = { title: "İnceleme oturumu", description: "Sabit inceleme paketinden gündem, takip tarihleri ve revizyonlu karar tutanakları." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">İnceleme oturumu hazırlanıyor…</div>}><MeetingDesk /></Suspense>;
}
