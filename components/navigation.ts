import {
  Activity, Banknote, ChartNoAxesColumnDecreasing, FileStack, Globe2, GitBranch, ListTodo, BookMarked, BookOpenCheck, Boxes, CalendarClock, CalendarDays, ChartNoAxesCombined, ClipboardCheck, ClipboardList, FileCheck2, GitCompareArrows, Truck, LayoutDashboard, ListChecks, Package, PackagePlus, PackageSearch, Radar, ReceiptText, NotebookText, ScanSearch, ScrollText, ShieldCheck, ShoppingBasket, SlidersHorizontal, Cable, Sparkles, LockKeyhole, Target, Undo2,
} from "lucide-react";

export const navigation = [
  { key: "overview", href: "/genel-bakis", label: "Genel bakış", icon: LayoutDashboard },
  { key: "brifing", href: "/brifing", label: "Çalışma brifingi", icon: ListChecks },
  { key: "operasyon-merkezi", href: "/operasyon-merkezi", label: "Operasyon merkezi", icon: ClipboardList },
  { key: "kar-denetimi", href: "/kar-denetimi", label: "Kâr denetimi", icon: ScanSearch },
  { key: "pilot", href: "/pilot", label: "Ücretli pilot", icon: Banknote },
  { key: "urun-kararlari", href: "/urun-kararlari", label: "Ürün kararları", icon: PackageSearch },
  { key: "karar-defteri", href: "/karar-defteri", label: "Karar defteri", icon: BookMarked },
  { key: "kanal-radari", href: "/kanal-radari", label: "Kanal radarı", icon: Radar },
  { key: "iade-mercegi", href: "/iade-mercegi", label: "İade merceği", icon: Undo2 },
  { key: "defter-surumleri", href: "/defter-surumleri", label: "Defter sürüm farkı", icon: GitCompareArrows },
  { key: "pazar-acilimi", href: "/pazar-acilimi", label: "Pazar açılımı", icon: Globe2 },
  { key: "urun-portfoyu", href: "/urun-portfoyu", label: "Ürün portföyü", icon: Boxes },
  { key: "sepet-laboratuvari", href: "/sepet-laboratuvari", label: "Sepet laboratuvarı", icon: ShoppingBasket },
  { key: "maliyet-tamamlama", href: "/maliyet-tamamlama", label: "Maliyet tamamlama", icon: FileCheck2 },
  { key: "satis-ritmi", href: "/satis-ritmi", label: "Satış ritmi", icon: CalendarDays },
  { key: "paket-planlayici", href: "/paket-planlayici", label: "Paket planlayıcı", icon: PackagePlus },
  { key: "hedef-pusulasi", href: "/hedef-pusulasi", label: "Hedef pusulası", icon: Target },
  { key: "kapanis-kontrolu", href: "/kapanis-kontrolu", label: "Kapanış kontrolü", icon: ListTodo },
  { key: "kontrol-dosyasi", href: "/kontrol-dosyasi", label: "Kontrol dosyası", icon: FileStack },
  { key: "paket-atolyesi", href: "/paket-atolyesi", label: "Paket atölyesi", icon: ShieldCheck },
  { key: "inceleme-oturumu", href: "/inceleme-oturumu", label: "İnceleme oturumu", icon: NotebookText },
  { key: "gider-atlasi", href: "/gider-atlasi", label: "Gider atlası", icon: ChartNoAxesColumnDecreasing },
  { key: "satis-koprusu", href: "/satis-koprusu", label: "Satış köprüsü", icon: GitBranch },
  { key: "maliyet-nabzi", href: "/maliyet-nabzi", label: "Maliyet nabzı", icon: Activity },
  { key: "karlilik", href: "/karlilik", label: "Kârlılık analizi", icon: ChartNoAxesCombined },
  { key: "stok", href: "/stok", label: "Stok zekâsı", icon: Package },
  { key: "stok-planlayici", href: "/stok-planlayici", label: "Stok planlayıcı", icon: Truck },
  { key: "tedarik-defteri", href: "/tedarik-defteri", label: "Tedarik defteri", icon: ClipboardCheck },
  { key: "siparis-zekasi", href: "/siparis-zekasi", label: "Sipariş zekâsı", icon: ScrollText },
  { key: "mutabakat", href: "/mutabakat", label: "Mutabakat", icon: ReceiptText },
  { key: "finans-defteri", href: "/finans-defteri", label: "Finans defteri", icon: BookOpenCheck },
  { key: "nakit-takvimi", href: "/nakit-takvimi", label: "Nakit takvimi", icon: CalendarClock },
  { key: "anomaliler", href: "/anomaliler", label: "Anomaliler", icon: Activity },
  { key: "simulator", href: "/simulator", label: "Senaryo simülatörü", icon: SlidersHorizontal },
  { key: "entegrasyonlar", href: "/entegrasyonlar", label: "Entegrasyonlar", icon: Cable },
  { key: "intelligence", href: "/intelligence", label: "Meridian Intelligence", icon: Sparkles },
  { key: "calisma-alani", href: "/calisma-alani", label: "Özel çalışma alanı", icon: LockKeyhole },
] as const;

export type Module = (typeof navigation)[number]["key"];

export const navigationGroups = [
  { label: "ÇALIŞMA ALANI", keys: ["overview", "brifing", "operasyon-merkezi", "pilot"] },
  { label: "KONTROL", keys: ["kapanis-kontrolu", "kontrol-dosyasi", "paket-atolyesi", "inceleme-oturumu", "gider-atlasi", "satis-koprusu", "maliyet-nabzi"] },
  { label: "ANALİZ", keys: ["kanal-radari", "iade-mercegi", "defter-surumleri"] },
  { label: "BÜYÜME", keys: ["pazar-acilimi", "urun-portfoyu", "sepet-laboratuvari", "maliyet-tamamlama"] },
  { label: "PLANLAMA", keys: ["satis-ritmi", "paket-planlayici", "hedef-pusulasi"] },
  { label: "FİNANS", keys: ["kar-denetimi", "urun-kararlari", "karar-defteri", "karlilik", "finans-defteri", "siparis-zekasi", "mutabakat", "nakit-takvimi"] },
  { label: "STOK VE TEDARİK", keys: ["stok", "stok-planlayici", "tedarik-defteri"] },
  { label: "ARAÇLAR", keys: ["anomaliler", "simulator", "entegrasyonlar"] },
] as const satisfies readonly { label: string; keys: readonly Module[] }[];

export const mobileNavigation = [
  { key: "overview", label: "Genel" },
  { key: "operasyon-merkezi", label: "Operasyon" },
  { key: "stok-planlayici", label: "Stok planı" },
  { key: "nakit-takvimi", label: "Nakit" },
] as const satisfies readonly { key: Module; label: string }[];
