# Trendyol TR · İki üründe ortak stok kodu (T14)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-PRODUCTS-1`.** Bir satıcı ve tek yerel stok okuması: Aynı `stockCode` metnini taşıyan iki ürünün birer seçili varyantı, kendi ürün kimliği ve bağımsız adet kontrolüyle doğrulanır. Ortak kod iki ürünü tek satıra indirmez.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-products-check
```

[Sentetik paket](../fixtures/finance/trendyol-inventory-products) **18 Kasım 2026, 12.00** (İstanbul) kesiminde aşağıdaki ayrı stok bildirimlerini doğrular. Her ürünün seçili varyantı `variants[0]`; konumlar sıfır tabanlıdır.

| Kaynak ürün konumu | Kontrol konumu | Bildirilen adet | Kaynağın bildirdiği son stok değişikliği (İstanbul) |
| ---: | ---: | ---: | --- |
| 0 | 1 | **0** | `null` (bilinmiyor) |
| 1 | 0 | **9** | 17 Kasım 2026, 18.00 |

İki kaynak satırının stok kodu aynıdır, kontrol sırası terstir. Kontrol adedi ve kaynak tarihi senaryoda ayrı belirtilir; kaynak yanıtından veya fişten türetilmez. **0 ve 9 takas edilirse toplam yine 9 olsa da sonuç bloke olur.** Varyantı barkoduyla birlikte öteki ürünün altına taşımak da geçmez. Aynı iki ürünün ayrı sayfalardaki hali [T15 provasında](trendyol-iki-stok-sayfasi.md) doğrulanır; bu fiş değişmez.

## Paket ve eşleme

Kendi sentetik kopyanız için `npm run -s trendyol:inventory-products-check -- YEREL_SENTETİK_DİZİN`:

| Dosya | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `apiVersion: "v2"`, `service: "approved/inventory-and-price"`, `sellerId`, `capturedAtMillis`. `products` içinde tam iki `{contentId, productMainId, variantId, barcode}` seçimi; `pageSha256` ham sayfanın küçük harfli SHA-256 değeri. |
| `inventory.v2.json` | Sayfa `0`, `totalPages: 1`, `totalElements: 2`, `size` 2–100, tam iki `content` kaydı. Her ürünün `contentId` ve `productMainId` değerleri seçime, altındaki tek `variants` kaydının `variantId` ve `barcode` değerleri **o ürünün** seçimine uyar. |
| `control.json` | Aynı satıcı, kapsam ve yerel milisaniye. `products` içinde aynı iki tam kimlik, her biri için ayrı `expectedQuantity` ve `expectedStockLastModifiedDate`. |

- **Ürüne bağlı kimlik.** Her belgede `contentId`, `variantId` ve `barcode` kendi alanında tekil; `productMainId` ait olduğu içerikle tam uyuşur. Sıra, model etiketi veya stok kodu tek başına anahtar değildir. Büyük pozitif int64 değerler kayıpsız okunur; barkod ve modelin baştaki sıfırları korunur. Yanlış ürünün altındaki varyant, yinelenen kimlik ve eksik/fazladan kayıt tüm sonucu bloke eder.
- **Ortak kod senaryo koşulu.** İki kaynak varyantında geçerli, boş olmayan ve birebir aynı `stockCode` aranır; karşılaştırma metni dönüştürmez. Kod birleştirme, adet hesabı ya da ürün/kalem eşlemesi için kullanılmaz. `sharesSourceStockCode: true` yalnız iki kaynak alanının eşit olduğunu söyler; kodun sağlayıcıda tekil olduğu veya başka üründe kullanılmadığı anlamına gelmez.
- **Adet ve zaman ayrı.** `quantity` 0–1.000.000 arası tam sayı ve kendi kontrolüyle aynı olmalı. Açık `0` geçebilir; eksik ya da `null` adet sıfır sayılmaz. `stockLastModifiedDate` ayrı bir alan: `null` ancak kontrol de açık `null` ise korunur; bilinen tarih yerel kesimden ileri olamaz.
- **Sentetik sınır.** [Onaylı Ürün V2 belgeleri](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat) yanıtın ürün ve varyant alanlarını tanımlar. Bu iki ürün, tek sayfalık seçili bir test kesimi; tüm katalog, yetkili satıcı sahipliği veya gerçek çekim saati kanıtı değildir. İmleç izlenmez; fiyat doğrulanmaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `read.capturedAt`, `sharesSourceStockCode` ve `read.products[]` içinde ayrı adet, kaynak tarihi, `sourceRow` ve `controlRow`. Toplam adet çıkarılmaz. `evidenceSha256` üç belgeyi kural sürümüne bağlar; sağlayıcı imzası değildir. |
| `1` | `blocked`: kapsam, ürün/varyant bağı, kod, miktar, tarih veya sayfa uyuşmazlığı. `read: null`; hata alanı ve varsa satır konumu verilir, kısmi sonuç yayımlanmaz. |
| `2` | `invalid_package` veya yanlış komut: eksik/okunamayan dosya, uygunsuz tür, bozuk UTF-8/JSON, yinelenen JSON anahtarı ya da sınır aşımı. |

Node.js 22; normal yerel UTF-8 dosyalar. Yakalama ve kontrol için 4.096, sayfa için 96.000 bayt üst sınır. URL, sembolik bağlantı olan paket dizini veya dosya kabul edilmez; sayfa bağı otomatik yenilenmez. Fişe ham hesap/ürün kimliği, barkod, stok kodu, fiyat, imleç veya yerel dosya yolu yazılmaz.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. Canlı API, veritabanı, defter, arayüz veya stok yazımı yok. [T12 tek ürün fişi](trendyol-iki-varyant-stok.md), [T13 yeniden okuma fişi](trendyol-iki-varyant-yeniden-okuma.md), [gerçek Trendyol TR kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
