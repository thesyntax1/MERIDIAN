import type { Metadata } from "next";
import { DemoWorkspace } from "@/components/customer/demo";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import "../customer.css";

export const metadata: Metadata = { title: "Interactive demo", description: "Explore Meridian with synthetic sales, costs and payouts. Try a test CSV without an account." };
export default function DemoPage() {
  return <><SiteHeader /><main id="main" tabIndex={-1}><DemoWorkspace /></main><SiteFooter /></>;
}
