"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Command, Layers2, Search } from "lucide-react";
import { searchKey, searchRank } from "@/lib/search";
import { navigation, type Module } from "./navigation";
import { Dialog, EmptyState } from "./ui";
import { useWorkspace } from "./workspace";

const shortcuts: readonly Module[] = ["brifing", "operasyon-merkezi", "kar-denetimi", "kapanis-kontrolu", "urun-kararlari", "karar-defteri", "pazar-acilimi", "finans-defteri", "siparis-zekasi", "stok-planlayici", "tedarik-defteri", "nakit-takvimi", "entegrasyonlar"];
const contexts: Partial<Record<Module, string>> = {
  overview: "ciro satış gösterge performans",
  brifing: "özet günlük çalışma öncelik dayanak karar durum",
  "operasyon-merkezi": "görev inceleme kuyruk risk karar",
  "kar-denetimi": "zarar negatif sku tahsilat farkı kayıp hakediş düşük kâr",
  pilot: "ücretli teklif Trendyol satıcı başvuru denetim",
  "urun-kararlari": "ürün karar masası sku fiyat stüdyosu başabaş hedef dönem farkı kâr köprüsü A/B",
  "karar-defteri": "takip takvimi inceleme vade hipotez taslak fiyat planı sonuç ölçüm",
  "kanal-radari": "kanal performansı marj net satış önceki dönem günlük grafik gider köprüsü",
  "iade-mercegi": "iade kohort ters kayıt gözlem satış ilişkisi iade oranı",
  "defter-surumleri": "aktarım sürümü fark değişiklik geç kayıt kaynak makbuz defter v1 v2",
  "pazar-acilimi": "global uluslararasi yurt disi ihracat pazar karşılaştırma döviz kur fiyat bütçe stres deneme sepeti başabaş lansman hazırlığı maliyet köprüsü",
  "urun-portfoyu": "abc pareto satış payı sku ürün grubu çeşit katalog yoğunlaşma büyüme",
  "sepet-laboratuvari": "birlikte alınan ürünler sepet kombinasyon aksesuar çift ortak sipariş birliktelik",
  "maliyet-tamamlama": "eksik cogs maliyet kaydı belge kuyruk gider düzeltme sıfır maliyet ön izleme",
  "satis-ritmi": "haftanın günü satış takvimi ısı haritası haftalık adet sipariş yoğunluğu",
  "paket-planlayici": "ürün paketi bundle kampanya ikame indirim sınırı sepet katkısı başabaş",
  "hedef-pusulasi": "dönem bütçesi ciro net satış hedefi kalan gün tempo hedef takibi planlama",
  "kapanis-kontrolu": "dönem kapanış kontrol fişi ekstre banka dağıtım hakediş kaynak mutabakat",
  "kontrol-dosyasi": "takip radarı takip günü inceleme dosyası kapanış notları arşiv revizyon dönem bekleyen geciken takvim dayanak farkı inceleme paketi ortak dayanak zip",
  "paket-atolyesi": "zip doğrulama manifest sha256 arşiv kıyas a/b toplantı fişi paket bütünlüğü kaynak eşleştirme",
  "inceleme-oturumu": "oturum tutanak gündem karar takip açık maddeler toplantı kaynak bekleme takvim arşiv",
  "gider-atlasi": "gider dağılımı atanmamış komisyon reklam alacak bloke mahsup kesinti",
  "satis-koprusu": "fiyat hacim adet ürün karması pvm şelale ciro dönem farkı",
  "maliyet-nabzi": "ürün birim maliyet cogs gözlem penceresi geç eksik karşılaştırma",
  karlilik: "marj gider ürün kâr maliyet",
  stok: "depo kapsam tükenme sayım",
  "stok-planlayici": "talep tahmin fonlanan alım sepeti bütçe",
  "tedarik-defteri": "sipariş satın alma tedarikçi teyit irsaliye teslim iptal",
  mutabakat: "ödeme farkları banka",
  "siparis-zekasi": "sipariş order katkı kârı iadeler maliyet dayanak",
  "finans-defteri": "finans kâr ekstre hakediş banka gider iade",
  "nakit-takvimi": "kasa tahsilat ödeme vade stres likidite",
  entegrasyonlar: "yükle csv dosya veri kaynakları",
  "calisma-alani": "hesap oturum giriş kayıt",
};

export function QuickSearch({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const { report, setDetail } = useWorkspace();
  const input = useRef<HTMLInputElement>(null), results = useRef<HTMLDivElement>(null);
  const needle = searchKey(query);
  const pages = useMemo(() => needle ? navigation.map((item) => ({ item, rank: searchRank(needle, item.label, contexts[item.key]) }))
    .filter(({ rank }) => Number.isFinite(rank)).sort((a, b) => a.rank - b.rank).slice(0, 8).map(({ item }) => item)
    : shortcuts.flatMap((key) => navigation.filter((item) => item.key === key)), [needle]);
  const products = useMemo(() => needle ? report.products.map((p) => ({ p, rank: searchRank(needle, p.name, p.sku) })).filter(({ rank }) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank).slice(0, 5).map(({ p }) => p) : [], [needle, report.products]);
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    // Escape in a search input would otherwise clear its value before closing the dialog.
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
    const hits = Array.from(results.current?.querySelectorAll<HTMLElement>("[data-command-hit]") ?? []);
    if (!hits.length) return;
    const i = hits.indexOf(event.target as HTMLElement);
    if (event.key === "Enter") {
      if (event.target === input.current) { event.preventDefault(); hits[0].click(); }
      return;
    }
    event.preventDefault();
    if (event.key === "ArrowDown") hits[Math.min(hits.length - 1, i + 1)]?.focus();
    else if (i > 0) hits[i - 1].focus();
    else if (i === 0) input.current?.focus();
    else hits.at(-1)?.focus();
  }
  return <Dialog title="Hızlı arama" description="Sayfaya geçin veya seçili dönemin ürününü açın." onClose={onClose} variant="search" icon={Command}>
    <div className="command-body" onKeyDown={navigate}>
      <label className="search-field command-input"><Search size={18} /><input ref={input} data-dialog-autofocus type="search" maxLength={120} placeholder="Sayfa, ürün veya SKU ara…" aria-label="Sayfa, ürün veya SKU ara" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <span className="sr-only" aria-live="polite">{needle && `${pages.length + products.length} arama sonucu`}</span>
      <div className="search-results" ref={results} role="region" aria-label="Arama sonuçları">
        {!!pages.length && <div className="menu-label">{needle ? "Sayfalar" : "Sık kullanılan masalar"}</div>}
        {pages.map(({ key, href, label, icon: Icon }) => <Link data-command-hit="" href={href} prefetch={false} key={key} onClick={onClose}><i className="command-mark"><Icon size={17} /></i><span>{label}</span><ArrowUpRight size={15} /></Link>)}
        {!!products.length && <div className="menu-label">Ürünler</div>}
        {products.map((p) => <button data-command-hit="" type="button" key={p.sku} onClick={() => { onClose(); setDetail({ type: "product", id: p.sku }); }}><i className="command-mark"><Layers2 size={17} /></i><span>{p.name}</span><small>{p.sku}</small></button>)}
        {!pages.length && !products.length && <EmptyState title="Sonuç bulunamadı" text="Farklı bir ürün adı, SKU veya sayfa adı deneyin." />}
      </div>
      <div className="command-help"><span><kbd>↑</kbd><kbd>↓</kbd> Gezin</span><span><kbd>Enter</kbd> Aç</span><span><kbd>Esc</kbd> Kapat</span></div>
    </div>
  </Dialog>;
}
