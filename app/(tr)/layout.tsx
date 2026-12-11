import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "../fonts.css";
import "../theme.css";
import "../globals.css";
import "../modules.css";
import "../responsive.css";
import "../ledger.css";
import "../studio.css";
import { appearanceBootstrap, lightThemeColor } from "@/lib/appearance";
import { AppFrame } from "@/components/app-frame";

export const viewport: Viewport = { themeColor: lightThemeColor, viewportFit: "cover" };

export const metadata: Metadata = {
  title: { default: "MERIDIAN — Commerce Intelligence", template: "%s | MERIDIAN" },
  description: "Açıklanabilir kâr, stok riski ve finansal mutabakat için ticaret zekâsı çalışma alanı.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="tr" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} /></head><body><AppFrame>{children}</AppFrame></body></html>;
}
