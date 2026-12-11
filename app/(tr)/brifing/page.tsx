import type { Metadata } from "next";
import { BriefingDesk } from "@/components/briefing";
import { briefingFromQueue } from "@/lib/ops/briefing";
import { briefingSampleDay, exampleQueue } from "@/lib/ops/sample";
import "../../briefing.css";

export const metadata: Metadata = { title: "Çalışma brifingi", description: "Öncelikli bulgular, kaynakların durumu ve son operasyon kararları." };
export default function Page() {
  const sample = briefingFromQueue(exampleQueue(), briefingSampleDay, null, []);
  return <BriefingDesk sample={sample} />;
}
