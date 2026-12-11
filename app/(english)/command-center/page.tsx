import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, FlaskConical } from "lucide-react";
import { DemoDecisionDesk } from "@/components/command/demo";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import "../customer.css";
import "../command.css";

export const metadata: Metadata = { title: "Decision desk demo", description: "Try Money Recovery, Profit Guard, Cash Runway and Daily Command with an entirely synthetic ledger." };
export default function CommandDemo() {
  return <><SiteHeader /><main id="main" tabIndex={-1}>
    <section className="sig-hero en-dark"><div className="en-wrap sig-hero-grid"><div><span className="en-chip en-chip-dark"><FlaskConical size={13} aria-hidden="true" /> INTERACTIVE DEMO · SYNTHETIC</span><h1>Turn signals into<br /><em>next steps.</em></h1><p>Review payout evidence, check campaign prices and cash timing, then work the priorities that matter today.</p></div><div className="sig-hero-side"><p className="en-kicker en-light-kicker">THE DECISION DESK</p><p>Try the tools on a sample ledger. Your demo decisions live only until you reload.</p><div className="cw-actions"><Link prefetch={false} className="en-btn en-btn-lime" href="/close-assistant">Try Close Assistant <ArrowUpRight size={15} aria-hidden="true" /></Link><Link prefetch={false} className="en-btn en-btn-invert" href="/workspace/command">Private decision desk <ArrowUpRight size={15} aria-hidden="true" /></Link></div></div></div></section>
    <DemoDecisionDesk />
  </main><SiteFooter /></>;
}
