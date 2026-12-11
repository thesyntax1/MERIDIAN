# Trendyol TR · İki varyantın ikinci stok okuması (T13)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-VARIANTS-REREAD-1`.** Aynı satıcı ve ürünün iki ayrı doğrulanmış yerel okumasını karşılaştırır. Hangi varyantın bildirilen adedinin değiştiği, hangisinin aynı kaldığı ayrı görülür. Satır sırası değişiklik sayılmaz; ilk T12 fişi güncellenmez.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-variants-reread-check
```

[İlk kesim](../fixtures/finance/trendyol-inventory-variants) **18 Kasım 2026, 10.00**, [ikinci kesim](../fixtures/finance/trendyol-inventory-variants-reread/after) **19 Kasım 2026, 10.00** (İstanbul). Her kesimin kendi T12 kontrolü vardır; ikinci kontrol ham yanıttan veya ilk fişten türetilmez. İkinci sayfada varyant sırası ters, iki varyantın stok kodu aynı.

| Varyant (ilk → ikinci kaynak sırası) | İlk adet | İkinci adet | Gözlem farkı | Kaynak son stok değişikliği (İstanbul) |
| --- | ---: | ---: | ---: | --- |
| 0 → 1 | **0** | **0** | **0**, aynı adet | `null` → `null` (bilinmiyor) |
| 1 → 0 | **12** | **7** | **−5**, farklı adet | 17 Kasım 18.00 → 18 Kasım 16.30 |

−5 bir **bildirim farkı**; satış, stok çıkışı, rezervasyon, fizikî depo veya bugün satılabilir adet değildir. Kaynak tarihi yerel okuma saatinin yerine yazılmaz.

## İki kesimin bağı

Kendi sentetik kopyanız için `npm run -s trendyol:inventory-variants-reread-check -- YEREL_SENTETİK_DİZİN`. Dizin, `comparison.json` ile `before/` ve `after/` altında birer tam [T12 paketi](trendyol-iki-varyant-stok.md#girdi-ve-eşleştirme) içerir. Varsayılan komut ilk kesim için doğrudan mevcut T12 dizinini kullanır.

- `comparison.json` içinde `rules`, `synthetic: true`, `beforeEvidenceSha256` ve `afterEvidenceSha256` yer alır. Özetler, sırasıyla ilk ve ikinci **T12 fişinin** `evidenceSha256` alanlarıdır. Önce her kesimin ham sayfa bağı, iki varyantın kimliği, adedi ve zamanı kendi bağımsız kontrolüyle doğrulanır; sonra iki fişin özetleri kontrol edilir. Komut bağları yenilemez.
- İki kesimde `sellerId`, `contentId` ve `productMainId` aynı; iki **`variantId` + `barcode` çifti** birebir aynı olmalı. Tam iki kayıt ve iki tekil barkod her kesimde zaten T12 koşulu. İki barkodu farklı kimliklere takas etmek, yeni bir varyantı eksik olanın yerine koymak veya başka mağazayı karşılaştırmak geçmez. Çiftler sıra, stok kodu, fiyat veya toplam adede göre eşlenmez.
- **Yeni gözlem veya tekrar.** Birebir aynı üç dosya `mode: "replay"`, her iki varyantın farkı 0. Başka baytlar ancak yerel kesim milisaniye olarak ilerlediyse `mode: "later_observation"` olur. Aynı saatte yeniden sıralama yeni okuma değildir; daha geç bir okumada iki adet de aynı kalabilir.
- **Kaynak saati varyant başına ayrı.** [T11’deki](trendyol-stok-yeniden-okuma.md) yerel kural uygulanır: iki bilinen kaynak tarihi `unchanged` veya `advanced`; tarih gerilerse ya da aynı bilinen tarihle adet değişirse karşılaştırma bloke olur. Bir tarih açık `null` ise ilişki `unknown`. İleri kaynak tarihi, miktar farkının iki okuma arasında oluştuğunu kanıtlamaz. Açık `quantity: 0` geçebilir; eksik/`null` adede geçmiş değer veya sıfır yazılmaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `comparison.before` ve `.after` yerel zamanı ve kesim özetini gösterir. `comparison.variants[]` ilk kaynak sırasındadır; eşleşen önceki/sonraki adet, `stockLastModifiedDate`, `sourceRow` ve `controlRow` ayrı. `quantityDelta` yalnız sonraki eksi önceki adet; `quantityChanged` yalnız bu fark sıfır değilse `true`. Ürün toplamı çıkarılmaz. |
| `1` | `blocked`: eksik/çelişkili satır, başka kapsam, yanlış bağ veya geçersiz kesim sırası. `comparison: null`; kesim ve varsa `sourceIssue` ya da ikinci kesim `sourceRow` konumu verilir. İlk fiş değiştirilmez, kısmi veya tahmini adet yayımlanmaz. |
| `2` | `invalid_package` veya yanlış komut: dosya eksik, okunamayan, uygunsuz türde, bozuk UTF-8/JSON, yinelenen JSON anahtarı ya da sınır aşımı. |

Node.js 22; normal yerel UTF-8 dosyalar. Karşılaştırma belgesi en çok 4.096 bayt, kesimler T12 dosya sınırlarında. URL veya sembolik bağlantı olan paket/kesim dizini ya da dosya kabul edilmez. `evidenceSha256` karşılaştırma metnini ve sırayla iki T12 özetini bağlar; sağlayıcı imzası değildir. Fişte ham kimlik, barkod, fiyat, stok kodu, imleç ve yerel yol yok.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. Canlı istek, stok yazımı, defter, Supabase/DB veya arayüz değişikliği yok. [Gerçek Trendyol TR kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
