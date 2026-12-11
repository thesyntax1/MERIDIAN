import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, FlaskConical } from "lucide-react";
import { CloseAssistant } from "@/components/customer/close-assistant";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import "../customer.css";
import "../command.css";

export const metadata: Metadata = { title: "Close Assistant demo", description: "Check a synthetic statement, compare a later bank observation, and print a one-page payout close sheet. No real files or uploads." };
export default function CloseAssistantPage() {
  return <><SiteHeader /><main id="main" tabIndex={-1}>
    <section className="cw-hero en-dark cw-close-hero"><div className="en-wrap cw-hero-inner cw-close-hero-grid">
      <div><span className="en-chip en-chip-dark"><FlaskConical size={14} aria-hidden="true" /> CLOSE ASSISTANT · SYNTHETIC PRACTICE</span><h1>From file to <em>first finding.</em></h1><p>Match a practice statement to its template, resolve a marked record, and open the payout review without assigning files by hand.</p>
        <div className="cw-actions"><a className="en-btn en-btn-lime" href="#import">Try the statement <ArrowDown size={15} aria-hidden="true" /></a><Link className="en-btn en-btn-invert" href="/workspace" prefetch={false}>Private workspace <ArrowRight size={15} aria-hidden="true" /></Link></div></div>
      <div className="cw-close-hero-note"><p className="en-kicker en-light-kicker">NO CUSTOMER DATA</p><p>The sample never leaves this browser. Reload to start over.</p></div>
    </div></section>
    <CloseAssistant />
  </main><SiteFooter /></>;
}
