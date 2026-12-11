import Link from "next/link";
import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { PilotHeader } from "@/components/pilot/pilot-header";
import { PilotPrintButton } from "@/components/pilot/pilot-interactions";
import { pilotOffer, pilotPriceWithTax } from "@/lib/pilot-offer";
import "../../../pilot.css";

export const metadata: Metadata = { title: "Pilot teklif taslağı", robots: { index: false, follow: false } };

export default function PilotProposal() {
  return <div className="pilot-public pilot-proposal">
    <PilotHeader proposal />
    <main className="pilot-bound pilot-proposal-main" id="pilot-main" tabIndex={-1}>
      <div className="pilot-proposal-tools"><p>Kapsamı, bedeli ve kabul koşullarını tek sayfada inceleyin.</p><PilotPrintButton /></div>
      <article className="pilot-proposal-paper" aria-labelledby="pilot-proposal-title">
        <div className="pilot-proposal-overline"><strong>MERIDIAN</strong><span>STANDART TEKLİF TASLAĞI</span></div>
        <h1 id="pilot-proposal-title">{pilotOffer.title}</h1>
        <p className="pilot-proposal-lead">Tek Trendyol mağazasında beklenen hakediş, platform ekstresi ve bağımsız banka hareketinin karşılaştırılması.</p>
        <dl className="pilot-proposal-facts">
          <div><dt>Tek seferlik pilot bedeli</dt><dd>{pilotPriceWithTax}</dd></div>
          <div><dt>İlk teslim hedefi</dt><dd>Veri kabulünden sonra {pilotOffer.deliveryDays} takvim günü</dd></div>
        </dl>
        <section><h2>01 · Kapsam</h2><p>Bir satış hesabı ve TRY, iki banka dayanağı bulunan hakediş ve bir banka kanıtı bekleyen hakediş. Dönem, hesaba dahil hareketler ve dosyalar yazılı kapsamda belirlenir. Satıcı, kaynak dosyalara ve bağımsız banka kaydına yetkili erişimi sağlar.</p></section>
        <section><h2>02 · Teslim</h2><p>Kesimi sabit kapanış özeti; beklenen, ekstre ve banka tutarları ile iki fark; kanıt referansları ve açık işler listesi; CSV. Bir ilk teslim ve bir takip kesimi/görüşmesi. Açık işlerde sorumlu ve sonraki kontrol tarihi belgelenir.</p></section>
        <section><h2>03 · Kabul ve güvenli veri</h2><p>Bağımsız kontrol toplamları ve kaynak kapsamı müşteriyle teyit edilir. Banka kaydı yoksa sonuç açık kalır. Veri yetkisi, saklama ve ayrı güvenli aktarım onaylanmadan kayıt alınmaz. Belge, müşteri bilgisi ve anahtar e-postaya veya önizlemeye girmez.</p></section>
        <section><h2>04 · Ücret ve kapsam dışı</h2><p>Yazılı kabul ve faturalama sonrası ödeme uygulama dışında. Otomatik abonelik yok. Canlı bağlantı, mağaza değişikliği, resmî muhasebe/denetim, banka hizmeti ve geri kazanım garantisi dahil değil. İlave mağaza veya dönem ayrıca teklif edilir.</p></section>
        <p className="pilot-proposal-caption">Bu belge standart örnektir; sipariş veya bağlayıcı sözleşme değildir. Taraflar, fatura/ödeme şartı, kapsam, teslim, saklama ve iptal koşulları ayrıca yazılı onaylanır.</p>
      </article>
      <div className="pilot-proposal-links"><Link prefetch={false} href="/pilot#ornek-kapanis" className="pilot-text-link">Sentetik kapanışı incele <ArrowUpRight size={16} aria-hidden="true" /></Link><Link prefetch={false} href="/pilot#pilot-gorusme" className="pilot-text-link">Görüşme taslağına dön <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
    </main>
  </div>;
}
