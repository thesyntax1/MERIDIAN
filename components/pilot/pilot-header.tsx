import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/ui";

export function PilotHeader({ proposal = false }: { proposal?: boolean }) {
  return <>
    <a href="#pilot-main" className="pilot-skip pilot-button">İçeriğe atla</a>
    <header className="pilot-header">
      <div className="pilot-bound pilot-header-inner">
        <Link prefetch={false} className="pilot-brand" href="/pilot" aria-label="MERIDIAN pilot sayfası">
          <span className="pilot-logo"><BrandMark size={22} /></span>
          <span><b>MERIDIAN</b><small>PİLOT PROGRAMI</small></span>
        </Link>
        {proposal ? <Link prefetch={false} href="/pilot" className="pilot-header-cta"><ArrowLeft size={16} aria-hidden="true" /> Pilota dön</Link>
          : <>
            <nav className="pilot-nav" aria-label="Pilot bölümleri"><a href="#ornek-kapanis">Örnek kapanış</a><a href="#pilot-kapsami">Ücret ve kapsam</a></nav>
            <a href="#pilot-gorusme" className="pilot-header-cta">Görüşme <ArrowUpRight size={16} aria-hidden="true" /></a>
          </>}
      </div>
    </header>
  </>;
}
