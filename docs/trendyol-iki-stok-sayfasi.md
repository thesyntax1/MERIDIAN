# Trendyol TR · İki sayfada ortak stok kodu (T15)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-PAGES-1`.** Tek satıcının tek yerel okuma kesimindeki iki sabit stok sayfasını doğrular. Her sayfada farklı bir ürün ve bir seçili varyant var. İki satırın stok kodu aynı olsa da her biri kendi ürün kimliği ve bağımsız kontrolüyle eşleşir.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-pages-check
```

[Sentetik paket](../fixtures/finance/trendyol-inventory-pages), [T14’teki](trendyol-iki-urun-ortak-stok-kodu.md) iki ürünü aynı beyanlı yerel kesimde (**18 Kasım 2026, 12.00**, İstanbul) ayrı sayfalara yerleştirir. T14’ün bağımsız kontrol değerleri korunur; sayfalardan veya fişten yeniden üretilmez.

| Sayfa | `contentIndex` / `variantIndex` | Kontrol `productIndex` | Bildirilen adet | Kaynağın bildirdiği son stok değişikliği (İstanbul) |
| ---: | --- | ---: | ---: | --- |
| 0 | 0 / 0 | 1 | **0** | `null` (bilinmiyor) |
| 1 | 0 / 0 | 0 | **9** | 17 Kasım 2026, 18.00 |

Aynı sıra numarası veya ortak stok kodu iki ürünü birleştirmez. Sayfa 1 yoksa ya da sayfa 0 tekrar geldiyse kısmi fiş çıkmaz. Sayfa numarası 1’e çevrilse bile sayfa 0’daki ürünün tekrar görünmesi çift sayılmaz; sonuç bloke olur. Adetler takas edilirse toplam değişmese bile satır kontrolü geçmez. [T16](trendyol-iki-stok-sayfasi-yeniden-okuma.md) bu fişi değiştirmeden, iki ürünün sayfa değiştirdiği ikinci bir kesimle karşılaştırır.

## Girdi ve bağlar

Kendi sentetik kopyanız için `npm run -s trendyol:inventory-pages-check -- YEREL_SENTETİK_DİZİN`:

| Dosya | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `apiVersion: "v2"`, `service: "approved/inventory-and-price"`, `sellerId`, `capturedAtMillis`. `products` tam iki `{contentId, productMainId, variantId, barcode}` seçimi. `pages` tam iki `{page, sha256}` girdisi, önce 0 sonra 1; SHA-256 küçük harfli ve o sayfanın ham baytlarına ait. |
| `inventory.v2.page-0.json` | Sabit sayfa `0`, `size: 1`, `totalPages: 2`, `totalElements: 2`, bir `content` ve altında bir `variants` kaydı. |
| `inventory.v2.page-1.json` | Sabit sayfa `1`, aynı boyut ve sayımlar; öteki seçili ürün. Her dosya kendi bağıyla okunur. |
| `control.json` | Aynı satıcı, kapsam ve yerel milisaniye. `products` aynı iki tam kimlik; her satırda bağımsız `expectedQuantity` ve `expectedStockLastModifiedDate`. Kontrol sırası sayfa sırasını belirlemez. |

- **Tekillik sayfa sınırında sıfırlanmaz.** İki sayfanın tamamında `contentId`, `variantId` ve `barcode` ayrı ayrı tekil olmalı; model, varyant ve barkod kendi üst ürününe tam uymalı. Sayfa konumu kayıt için dayanak, eşleme anahtarı değil. İki kaynak varyantının boş olmayan `stockCode` değerleri bu prova için aynı olmalı; kod adetleri birleştirmek için kullanılmaz.
- **Adet ve zaman ayrı.** Her `quantity` açık ve kendi kontrolüyle aynı olmalı; 0 geçer, eksik veya `null` adet geçmez. `stockLastModifiedDate` açık `null` olabilir ve kendi kontrolü de öyle olmalı. Bilinen tarih yerel kesimden ileri olamaz. Okuma saati kaynak tarihi yerine yazılmaz.
- **Bağ, sağlayıcı garantisi değil.** [Onaylı Ürün V2 belgelerindeki yanıt biçimi](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat) kullanılır. Manifest yalnız iki yerel dosyayı tek beyana bağlar; sağlayıcının değişmez/kesintisiz sayfalamasını, gerçek satıcı sahipliğini veya katalog tamlığını kanıtlamaz. `nextPageToken` izlenmez, fiyat alanları karşılaştırılmaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `read.capturedAt`, `read.pages[]`, `sharesSourceStockCode` ve `read.products[]` içinde ayrı adet, kaynak tarihi, `sourceRow` (sayfa ve satır) ve `controlRow`. Toplam stok çıkarılmaz. `evidenceSha256` yakalama, sayfa 0, sayfa 1, kontrol metinlerini ve kuralı sırasıyla bağlar. |
| `1` | `blocked`: eksik sayfa (`missing_page`), yinelenen sayfa (`duplicate_page`), yinelenen ürün (`duplicate_content_id`), yanlış bağ veya kontrol. `read: null`; varsa `firstSeen` ilk sayfa/satır konumunu belirtir. Kısmi veya tahmini adet yayımlanmaz. |
| `2` | `invalid_package` veya yanlış komut: eksik yakalama/kontrol, okunamayan veya uygunsuz dosya, bozuk UTF-8/JSON, yinelenen JSON anahtarı ya da bayt sınırı aşımı. |

Node.js 22 ve normal yerel UTF-8 dosyalar. Yakalama/kontrol en çok 4.096 bayt, **her sayfa** en çok 96.000 bayt. URL, sembolik bağlantı olan paket dizini veya dosya kabul edilmez. Sayfa bağları otomatik yenilenmez; fişte ham kimlik, barkod, stok kodu, fiyat, imleç veya yerel yol yok.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. Canlı ağ isteği, stok yazımı, Supabase/DB, defter veya arayüz değişikliği yok. T14 fişi, [gerçek Trendyol TR kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
