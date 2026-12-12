// Product scope only. These IDs are not ledger channel values, connector credentials, or access grants.
export const platformGroups = [
  { id: "marketplace", label: "Pazaryerleri" },
  { id: "storefront", label: "Mağaza altyapıları" },
] as const;

type PlatformGroup = typeof platformGroups[number]["id"];
type PlatformTarget = {
  id: string;
  provider: string;
  label: string;
  group: PlatformGroup;
  marketScope: "tr" | "outside-tr" | "per-market";
  stage: "synthetic-pilot" | "planned";
  scope: string;
  nextCheck: string;
};

export const platformTargets = [
  {
    id: "trendyol-tr", provider: "trendyol", label: "Trendyol TR", group: "marketplace", marketScope: "tr", stage: "synthetic-pilot",
    scope: "Türkiye · Tek mağaza / TRY", nextCheck: "İki banka kaydı ve bir bekleyen hakedişle bağımsız satıcı kabulü.",
  },
  {
    id: "trendyol-global", provider: "trendyol", label: "Trendyol Global", group: "marketplace", marketScope: "outside-tr", stage: "planned",
    scope: "E-ihracat · Pazar bazında", nextCheck: "Pazar ve satıcı hesabını ayır; işlem, hakediş ve banka para birimlerini doğrula.",
  },
  {
    id: "hepsiburada", provider: "hepsiburada", label: "Hepsiburada", group: "marketplace", marketScope: "tr", stage: "planned",
    scope: "Türkiye", nextCheck: "Sipariş kalemi, kısmi iade ve kesinti dayanaklarını eşleştir.",
  },
  {
    id: "amazon", provider: "amazon", label: "Amazon", group: "marketplace", marketScope: "per-market", stage: "planned",
    scope: "Türkiye ve diğer pazarlar", nextCheck: "Her pazarda satıcı yetkisi, ücret ve ödeme kapsamını ayrı doğrula.",
  },
  {
    id: "n11", provider: "n11", label: "n11", group: "marketplace", marketScope: "tr", stage: "planned",
    scope: "Türkiye", nextCheck: "Sipariş, iade ve ödeme dayanağının kapsamını ayrı doğrula.",
  },
  {
    id: "pazarama", provider: "pazarama", label: "Pazarama", group: "marketplace", marketScope: "tr", stage: "planned",
    scope: "Türkiye", nextCheck: "Satıcı yetkisini, sipariş ve ödeme referanslarını doğrula.",
  },
  {
    id: "ebay", provider: "ebay", label: "eBay", group: "marketplace", marketScope: "per-market", stage: "planned",
    scope: "Pazar bazında", nextCheck: "Marketplace hesabı, sipariş, ücret ve payout raporlarını pazar başına doğrula.",
  },
  {
    id: "etsy", provider: "etsy", label: "Etsy", group: "marketplace", marketScope: "per-market", stage: "planned",
    scope: "Pazar bazında", nextCheck: "OAuth kapsamı, sipariş, iade, ücret ve ödeme verisini izinli örnekle doğrula.",
  },
  {
    id: "walmart-marketplace", provider: "walmart-marketplace", label: "Walmart Marketplace", group: "marketplace", marketScope: "per-market", stage: "planned",
    scope: "Pazar bazında", nextCheck: "Marketplace API erişimini ve settlement kapsamını pazar başına doğrula.",
  },
  {
    id: "tiktok-shop", provider: "tiktok-shop", label: "TikTok Shop", group: "marketplace", marketScope: "per-market", stage: "planned",
    scope: "Pazar bazında", nextCheck: "Shop API izinlerini, sipariş, iade, ücret ve payout kapsamını doğrula.",
  },
  {
    id: "ikas", provider: "ikas", label: "ikas", group: "storefront", marketScope: "per-market", stage: "planned",
    scope: "Kendi mağazan", nextCheck: "Varyant, sipariş ve iade kimliklerini ödeme kaynağından ayrı doğrula.",
  },
  {
    id: "shopify", provider: "shopify", label: "Shopify", group: "storefront", marketScope: "per-market", stage: "planned",
    scope: "Kendi mağazan", nextCheck: "Mağaza yetkisini, sipariş para birimini ve ödeme kapsamını ayrı doğrula.",
  },
  {
    id: "woocommerce", provider: "woocommerce", label: "WooCommerce", group: "storefront", marketScope: "per-market", stage: "planned",
    scope: "Kendi mağazan", nextCheck: "Mağaza sürümü ve eklentilere göre sipariş, iade ve ödeme kapsamını doğrula.",
  },
] as const satisfies readonly PlatformTarget[];

export type PlatformTargetId = typeof platformTargets[number]["id"];
