# Trendyol TR · İki stok sayfasını yeniden okuma (T16)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-PAGES-REREAD-1`.** Aynı satıcının ayrı ayrı doğrulanmış iki [T15 kesimini](trendyol-iki-stok-sayfasi.md) karşılaştırır. Ürün sayfa değiştirse de kendi önceki bildirimiyle eşleşir. İlk T15 fişi olduğu gibi kalır.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-pages-reread-check
```

[İlk kesim](../fixtures/finance/trendyol-inventory-pages) **18 Kasım 2026, 12.00**, [ikinci kesim](../fixtures/finance/trendyol-inventory-pages-reread/after) **19 Kasım 2026, 12.00** (İstanbul). İkinci okumada iki ürünün hem sayfa konumu hem de kontrol sırası değişir. İkinci kontrolün adet ve tarihleri senaryoda ayrı belirtilir; sayfalardan veya ilk fişten türetilmez.

| Kaynak sayfası (ilk → ikinci) | Kontrol `productIndex` (ilk → ikinci) | Bildirilen adet | Gözlem farkı | Kaynak son stok değişikliği (İstanbul) |
| --- | --- | --- | --- | --- |
| 0 → 1 | 1 → 0 | **0 → 0** | **0**, aynı adet | `null` → `null` (bilinmiyor) |
| 1 → 0 | 0 → 1 | **9 → 4** | **−5**, farklı adet | 17 Kasım 18.00 → 18 Kasım 16.30 |

−5 iki **bildirim arasındaki farktır**. Satış, depo çıkışı, rezervasyon veya değişikliğin iki okuma arasında gerçekleştiği sonucunu vermez. Sayfa değişikliği tek başına adet değişikliği sayılmaz.

## İki kesimin bağı

Kendi sentetik kopyanız için `npm run -s trendyol:inventory-pages-reread-check -- YEREL_SENTETİK_DİZİN`. Dizin, `comparison.json` ile `before/` ve `after/` altında birer tam [T15 paketi](trendyol-iki-stok-sayfasi.md#girdi-ve-bağlar) içerir. Her pakette `capture.json`, `inventory.v2.page-0.json`, `inventory.v2.page-1.json` ve `control.json` bulunur. Varsayılan komut `before` için doğrudan değişmemiş T15 paketini kullanır.

- **Önce iki tam kesim.** `comparison.json` içinde T16 `rules` değeri, `synthetic: true`, `beforeEvidenceSha256` ve `afterEvidenceSha256` gerekir. Özetler sırasıyla iki T15 fişindeki küçük harfli `evidenceSha256` değerleridir. Her kesim kendi manifestine bağlı ham sayfalarıyla ve bağımsız ürün kontrolleriyle doğrulanır. İki kesim de özetine uymadan eşleme yapılmaz; komut bağları yenilemez.
- **Sonra tam kimlik.** İki kesimde `sellerId` ve `contentId` + `productMainId` + `variantId` + `barcode` ile tanımlanan aynı iki ürün-varyant kaydı gerekir. Sayfa, seçim ve kontrol sırası eşleme anahtarı değildir. Her T15 kesiminde iki ürün ortak stok kodu taşır; kodun kendisi, fiyat ve toplam adet karşılaştırmada kimlik veya satır kanıtı sayılmaz.
- **Birebir tekrar yeni gözlem değildir.** Dört dosyası da aynı olan kesimler `mode: "replay"`; iki ürün için de fark `0`. Baytlar farklıysa yeni kesim milisaniye olarak kesinlikle daha geç olmalı (`later_observation`). Aynı saatte sayfaları yeniden dizmek geçmez. Daha geç bir kesimde yerler değişse bile adetler aynı kalabilir.
- **Kaynak tarihi ürün başına ayrı.** [T11](trendyol-stok-yeniden-okuma.md) ve [T13](trendyol-iki-varyant-yeniden-okuma.md) kuralı uygulanır. İki bilinen `stockLastModifiedDate` değeri aynıysa `unchanged`, ikincisi ilerlemişse `advanced`. Tarih gerilerse ya da aynı bilinen tarihle adet değişirse sonuç bloke olur. Tarihlerden biri açık `null` ise ilişki `unknown`. Bilinen tarih kendi kesiminden ileri olamaz. Açık `quantity: 0` geçer; eksik veya `null` adet önceki değerle veya sıfırla doldurulmaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `comparison.before` ve `.after` yerel kesim zamanını ve özetini verir. `comparison.products[]` ilk kaynak sayfası sırasındadır. Her ürünün iki adedi, kaynak tarihleri, `sourceRow` (dosya, sayfa, içerik ve varyant sırası) ve `controlRow` (dosya ve `productIndex`) ayrı. `pageChanged` yalnız sayfa farkı; `quantityDelta` ikinci eksi ilk adet; `quantityChanged` yalnız bu fark sıfır değilse `true`. |
| `1` | `blocked`: eksik/yinelenen sayfa veya ürün, yanlış bağ veya bağımsız kontrol, kimlik/kapsam uyuşmazlığı ya da çelişkili zaman. `comparison: null`; kesim ve varsa `sourceIssue` veya `sourceRow` konumu verilir. Kısmi adet veya karşılaştırma özeti çıkmaz; ilk fiş değişmez. |
| `2` | `invalid_package` veya yanlış komut: eksik dizin/kontrol/manifest, okunamayan veya uygunsuz dosya, bozuk UTF-8/JSON, yinelenen JSON anahtarı ya da sınır aşımı. |

Node.js 22 ve normal yerel UTF-8 dosyalar. Karşılaştırma belgesi, her yakalama ve her kontrol en çok 4.096 bayt; her sayfa en çok 96.000 bayt. URL veya sembolik bağlantı olan paket/kesim dizini ya da dosya kabul edilmez. T16 `evidenceSha256`, kuralı, ham karşılaştırma metnini ve sırayla iki T15 özetini bağlar; sağlayıcı imzası değildir. Fişte ham kimlik, barkod, stok kodu, fiyat, imleç veya yerel yol yok.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. Canlı API, yazım, veri aktarımı, Supabase/DB, dağıtım, defter, arayüz veya başka platform yok. [Gerçek Trendyol TR kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
