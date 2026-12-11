import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "../fonts.css";
import "./base.css";

export const metadata: Metadata = {
  title: { default: "MERIDIAN — Know what you keep", template: "%s | MERIDIAN" },
  description: "Trace recorded sales, costs and payout differences in a file-first commerce workspace. Explore a synthetic demo; private access is invitation-only.",
};
export const viewport: Viewport = { themeColor: "#0d1611", viewportFit: "cover" };

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
