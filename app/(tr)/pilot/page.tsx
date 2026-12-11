import Link from "next/link";
import type { Metadata } from "next";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleHelp, Clock3, Download, FileCheck2, FileText, GitCompareArrows, Landmark, ShieldCheck } from "lucide-react";
import { PilotHeader } from "@/components/pilot/pilot-header";
import { PilotCaseTabs, PilotMeetingDraft } from "@/components/pilot/pilot-interactions";
import { pilotAmount, pilotContact, pilotOffer, pilotPrice, pilotPriceWithTax } from "@/lib/pilot-offer";
import { pilotSampleCases, pilotSampleRange, pilotSampleRules } from "@/lib/pilot-sample";
import "../../pilot.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: pilotOffer.title,
  description: "Tek Trendyol mağazasında üç hakediş: beklenen, platform ekstresi ve banka ayrı. Örnek kapanışı, pilot bedelini ve teslimi inceleyin.",
  robots: { index: false, follow: false },
};

const appDemo = "/kar-denetimi?demo=1&version=1&from=2026-11-06&to=2026-11-18&channel=Trendyol";
const steps = [
  { icon: FileCheck2, title: "Kapsamı seçin", text: "Tek mağaza, iki banka kaydı bulunan hakediş ve bir bekleyen hakediş seçilir. Önce izin, kapsam ve kaynakları yazılı netleştiririz." },
  { icon: GitCompareArrows, title: "Farkı kaynağına bağlayın", text: "Beklenen tutarı, platform ekstresini ve bağımsız banka kaydını ayrı okuruz. Belgelenmeyen bir farkı ‘hatalı kesinti’ saymayız." },
  { icon: Landmark, title: "Kapanış işini devredin", text: "Kesimi sabit özet, inceleme CSV’si ve açık işler listesi. Her açık işin dayanağı ve sonraki adımı, takip görüşmesinde netleşir." },
];
const faq = [
  { question: "Ne zaman belge paylaşmam gerekir?", answer: "İlk görüşmede hiç belge gerekmez. Yazılı kapsam ve veri yetkisi doğrulanmadan, ayrı güvenli teslim yolu kurulmadan gerçek kayıt alınmaz. E-posta ve bu önizleme belge gönderme kanalı değil." },
  { question: "Banka hareketi henüz yoksa ne olur?", answer: "Üç örnekten biri zaten bekleyen hakediştir. Banka kaydı yoksa tutar bilinmiyor olarak kalır; PAID, bankaya yattığı anlamına gelmez. İki diğer hakediş için de banka kanıtı sağlanamıyorsa bu kapsamda tam mutabakat sözü verilmez." },
  { question: "Bu çalışma muhasebe denetimi veya para iadesi garantisi mi?", answer: "Hayır. Bu, seçili operasyon kayıtlarının karşılaştırılmasıdır; resmî muhasebe denetimi, vergi beyanı veya banka hizmeti değildir. Fark bulunması veya sonradan bankaya gelen bir tutar tek başına geri kazanım değildir." },
  { question: "Abonelik veya mağaza bağlantısı açılıyor mu?", answer: "Hayır. İlk pilot tek seferliktir. Otomatik yenileme, canlı API bağlantısı, mağazada değişiklik, banka girişi ve ödeme başlatma kapsam dışıdır. Sonraki dönem için ayrı bir teklif gerekir." },
];

function sampleDate(date: string) {
  return date.split("-").reverse().join(".");
}

export default function PilotPage() {
  const contact = pilotContact(process.env.MERIDIAN_PILOT_CONTACT_EMAIL);
  const example = pilotSampleCases[0];
  return <div className="pilot-public">
    <PilotHeader />
    <main id="pilot-main" tabIndex={-1}>
      <section className="pilot-hero" aria-labelledby="pilot-title">
        <div className="pilot-bound pilot-hero-grid">
          <div className="pilot-hero-text">
            <p className="pilot-kicker"><span /> TRENDYOL SATICILARI İÇİN</p>
            <h1 id="pilot-title">Hakedişteki farkı<br className="pilot-hero-break" /> <em>satırına kadar</em> bulun.</h1>
            <p className="pilot-intro">Pazaryeri ödedi diyor. Banka ne diyor? Tek mağazada üç hakedişi karşılaştırın; hangi farkın neden açık kaldığını ve ne yapılması gerektiğini görün.</p>
            <div className="pilot-hero-actions"><a href="#pilot-gorusme" className="pilot-button pilot-button-acid">{contact ? "Pilot görüşmesi iste" : "Görüşme taslağını hazırla"} <ArrowRight size={19} aria-hidden="true" /></a><a href="#ornek-kapanis" className="pilot-quiet-link">Örnek kapanışı gör <ArrowDown size={16} aria-hidden="true" /></a></div>
            <p className="pilot-hero-note"><Clock3 size={15} aria-hidden="true" /> {pilotOffer.meetingMinutes} dk ön görüşme · Belge veya API anahtarı gerekmez.</p>
          </div>
          <aside className="pilot-hero-card" aria-label="Örnek hakediş kaydı">
            <div className="pilot-hero-card-head"><span className="pilot-kicker">HAKEDİŞ FİŞİ / 01</span><span className="pilot-sample-badge"><i aria-hidden="true" /> SENTETİK</span></div>
            <div className="pilot-hero-card-title"><strong>{example.id}</strong><span>Trendyol · TRY</span></div>
            <dl className="pilot-hero-amounts">
              <div><dt>Beklenen hakediş</dt><dd>{pilotAmount(example.expected)}</dd></div>
              <div><dt>Trendyol ekstresi</dt><dd>{pilotAmount(example.posted)}</dd></div>
              <div><dt>Bağımsız banka kaydı</dt><dd>{pilotAmount(example.bank)}</dd></div>
            </dl>
            <div className="pilot-hero-deltas"><div><span>Ekstre − beklenen</span><strong>{pilotAmount(example.platformDelta, true)}</strong></div><div><span>Banka − ekstre</span><strong>{pilotAmount(example.bankDelta, true)}</strong></div></div>
            <div className="pilot-hero-card-foot"><span><i aria-hidden="true" /> İki fark, iki ayrı inceleme</span><a href="#ornek-kapanis" aria-label="Örnek kaydı incele"><ArrowUpRight size={19} aria-hidden="true" /></a></div>
          </aside>
        </div>
      </section>

      <div className="pilot-scope-strip"><dl className="pilot-bound">
        <div><dt>MAĞAZA</dt><dd><strong>01</strong><span>Trendyol hesabı</span></dd></div>
        <div><dt>KAPSAM</dt><dd><strong>03</strong><span>Hakediş · TRY</span></dd></div>
        <div><dt>İLK TESLİM HEDEFİ</dt><dd><strong>{pilotOffer.deliveryDays} gün</strong><span>Veri kabulünden sonra</span></dd></div>
        <div><dt>STANDART PİLOT BEDELİ</dt><dd><strong>{pilotPrice}</strong><span>+ KDV · Tek sefer</span></dd></div>
      </dl></div>

      <section className="pilot-bound pilot-section pilot-demo" id="ornek-kapanis" aria-labelledby="pilot-example-title">
        <div className="pilot-section-head">
          <div><p className="pilot-kicker"><span /> 01 / ÖRNEK KAPANIŞ</p><h2 id="pilot-example-title">Üç hakediş. Üç farklı karar.</h2><p>90 saniyelik örnek: iki farkı ayırın, eşit toplamın altındaki satırlara inin, banka kanıtı olmayanı açık bırakın.</p></div>
          <a href="/pilot/ornek" className="pilot-button pilot-button-outline"><Download size={17} aria-hidden="true" /> Örnek CSV’yi indir</a>
        </div>
        <PilotCaseTabs cases={pilotSampleCases} />
        <div className="pilot-demo-foot"><p><strong>Sentetik örnek · {sampleDate(pilotSampleRange.from)}–{sampleDate(pilotSampleRange.to)}</strong><br />{pilotSampleRules} · Gerçek satıcı, gelir veya geri kazanım sonucu değildir.</p><Link prefetch={false} href={appDemo} className="pilot-text-link">Uygulamadaki ayrı örnek denetimi aç <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
      </section>

      <section className="pilot-delivery" id="pilot-kapsami" aria-labelledby="pilot-scope-title"><div className="pilot-bound pilot-section">
        <div className="pilot-section-head"><div><p className="pilot-kicker"><span /> 02 / ÜCRET VE KAPSAM</p><h2 id="pilot-scope-title">Bir kontrol listesi değil,<br className="pilot-hero-break" /> kapatılabilir bir iş teslimi.</h2><p>Ay sonunda bu işi Excel’de yapan ve banka dayanağına yetkili erişimi olan Trendyol satıcıları için.</p></div></div>
        <div className="pilot-scope-grid">
          <ol className="pilot-step-list">{steps.map(({ icon: Icon, title, text }, index) => <li key={title}><span className="pilot-step-icon"><Icon size={21} aria-hidden="true" /></span><div><span>0{index + 1}</span><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
          <aside className="pilot-price-card" aria-label="Standart teklif bedeli">
            <p className="pilot-kicker">TEK SEFERLİK HİZMET</p><h3>{pilotOffer.title}</h3>
            <p className="pilot-price"><strong>{pilotPrice}</strong> <span>+ KDV</span></p>
            <ul><li><Check size={18} aria-hidden="true" /> 1 mağaza, 3 hakediş, TRY</li><li><Check size={18} aria-hidden="true" /> Kapanış özeti ve dayanaklı CSV</li><li><Check size={18} aria-hidden="true" /> 1 takip kesimi ve görüşmesi</li></ul>
            <Link prefetch={false} href="/pilot/teklif" className="pilot-button pilot-button-dark"><FileText size={17} aria-hidden="true" /> Yazılı teklifi aç <ArrowRight size={16} aria-hidden="true" /></Link>
            <p className="pilot-terms">Veri uygunluğuna ve yazılı onaya bağlı. Otomatik abonelik yok; ödeme uygulama dışında.</p>
          </aside>
        </div>
      </div></section>

      <section className="pilot-bound pilot-section pilot-meeting" id="pilot-gorusme" aria-labelledby="pilot-meeting-title">
        <div className="pilot-meeting-copy"><p className="pilot-kicker"><span /> 03 / İLK GÖRÜŞME</p><h2 id="pilot-meeting-title">Son kapanışınızdan başlayalım.</h2><p>{pilotOffer.meetingMinutes} dakikada son farkı, kullanılan kayıtları ve bu pilotun iş yükünüzü azaltıp azaltamayacağını konuşuruz.</p>
          <div className="pilot-meeting-safe"><ShieldCheck size={22} aria-hidden="true" /><p><strong>İlk görüşmede dosya istemiyoruz.</strong><br />Müşteri verisi, banka hareketi veya parola paylaşmayın. Bu sayfa veri kabul etmez.</p></div>
          <Link prefetch={false} href="/pilot/teklif" className="pilot-text-link">{pilotPriceWithTax} · Kapsamı yazılı görün <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        <PilotMeetingDraft email={contact?.email ?? null} />
      </section>

      <section className="pilot-bound pilot-section pilot-faq" aria-labelledby="pilot-faq-title">
        <div><p className="pilot-kicker"><span /> BİLMENİZ GEREKENLER</p><h2 id="pilot-faq-title">Sık sorulanlar</h2></div>
        <div>{faq.map(({ question, answer }) => <details key={question}><summary><CircleHelp size={18} aria-hidden="true" /><span>{question}</span><ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>
      </section>
    </main>
    <footer className="pilot-footer"><div className="pilot-bound"><div><strong>MERIDIAN</strong><span>Bağımsız pilot · Trendyol’un resmî hizmeti değildir.</span></div><Link prefetch={false} href="/genel-bakis" className="pilot-text-link">Çalışma alanı <ArrowUpRight size={16} aria-hidden="true" /></Link></div></footer>
  </div>;
}
