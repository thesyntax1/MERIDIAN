# Trendyol TR · Aynı ürünün iki varyantı (T12)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-VARIANTS-1`.** Bir satıcı, bir ürün ve tek yerel okuma: Onaylı Ürün V2 yanıtındaki iki ayrı varyantın bildirdiği stok, varyant başına bağımsız kontrolle karşılaştırılır. Toplam adet eşitliği yeterli değildir.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-variants-check
```

[Sentetik paket](../fixtures/finance/trendyol-inventory-variants) **18 Kasım 2026, 10.00** (İstanbul) yerel kesiminde aşağıdaki iki gözlemi doğrular. Konumlar sıfır tabanlıdır; iki kaynak satırı da `content[0]` altındadır.

| Kaynak varyant sırası | Bağımsız kontrol sırası | Bildirilen adet | Kaynağın bildirdiği son stok değişikliği (İstanbul) |
| ---: | ---: | ---: | --- |
| 0 | 1 | **0** | `null` (bilinmiyor) |
| 1 | 0 | **12** | 17 Kasım 2026, 18.00 |

Stok kodu iki satırda bilerek aynı, kontrol sırası ters. Buna rağmen her adet kendi `variantId` ve `barcode` çiftine bağlıdır. **0 ve 12 yer değiştirirse toplam aynı kalır ama prova bloke olur.** Kontrol satırları senaryoda ayrıca belirtilmiştir; ham yanıttan veya komut çıktısından türetilmez. Aynı iki varyantın daha geç okuması [T13 provasında](trendyol-iki-varyant-yeniden-okuma.md) bu fişle karşılaştırılır; ilk fiş değişmez. Ortak stok kodu iki farklı üründeyse [T14 provası](trendyol-iki-urun-ortak-stok-kodu.md) üst ürün kimliğini de ayrı doğrular.

## Girdi ve eşleştirme

Kendi sentetik kopyanız için `npm run -s trendyol:inventory-variants-check -- YEREL_SENTETİK_DİZİN`:

| Dosya | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `apiVersion: "v2"`, `service: "approved/inventory-and-price"`, `sellerId`, `contentId`, `productMainId`, `capturedAtMillis`. `variants` içinde tam iki `{variantId, barcode}` seçimi; `pageSha256` ham sayfa baytlarının küçük harfli SHA-256 değeri. |
| `inventory.v2.json` | Tek ürün: `page: 0`, `totalPages: 1`, `totalElements: 1`, `size` 1–100 ve tam bir `content` kaydı. `contentId` ve `productMainId` seçime uyar; `variants` tam iki kayıt içerir. Bağ, ham sayfayı yerel kesime sabitler, sağlayıcı imzası değildir. |
| `control.json` | Yakalamayla aynı satıcı, ürün, model, kapsam ve **aynı milisaniye**. `variants` içinde aynı iki kimlik çifti; her satırda ayrı `expectedQuantity` ve `expectedStockLastModifiedDate`. |

- **Tam birebir eşleme.** Üç belgenin her birinde hem `variantId` hem `barcode` ayrı ayrı tekil; bunların **çifti** belgeler arasında aynı olmalı. Bir çiftin barkodunu ötekine vermek, yinelenen kimlik, eksik veya üçüncü varyant bloke olur. Pozitif int64 kimlikler kayıpsız okunur, barkod/model metninin baştaki sıfırları korunur. Sıra, fiyat, stok kodu ve sayfa belirteci kimlik veya miktar karşılaştırmasında kullanılmaz.
- **Adet ve kaynak zamanı ayrı.** Her `quantity` 0–1.000.000 arası tam sayı ve kendi kontrolüyle aynı olmalı. Eksik ya da `null` adet sıfır sayılmaz. `stockLastModifiedDate` her varyantta açıkça bulunmalı; `null` ise aynı satırın kontrolü de `null` olmalı. Zaman yerel kesimden ileri olamaz; yerel saat eksik kaynak tarihinin yerine konmaz.
- **Dar kapsam.** Resmî servis örneği bu ürün ve varyant alanlarını gösterir; iki kayıtlı tek ürün burada **sentetik test biçimi**, sağlayıcının uçtan uca tamlık garantisi değildir. [Onaylı Ürün V2 belgeleri](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat). `nextPageToken` izlenmez. Satıcı ve yerel zaman, yanıtın dışındaki beyanlardır; sahipliği veya gerçek çekim saatini kanıtlamaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `read.capturedAt` ve `read.variants[]` içinde iki ayrı adet, kaynak değişiklik tarihi, `sourceRow` ve `controlRow`. `evidenceSha256` üç belgenin metnini ve kural sürümünü bağlar. |
| `1` | `blocked`: uyumsuz kapsam, adet, saat, kimlik veya sayfa bağı. `read: null`; hata alanı ve varsa satır konumu var, kısmi sonuç ya da tahmini adet yok. |
| `2` | `invalid_package` veya yanlış komut: eksik/okunamayan dosya, uygunsuz tür, bozuk UTF-8/JSON, yinelenen JSON anahtarı veya sınır aşımı. |

Node.js 22, normal yerel UTF-8 dosyalar; yakalama ve kontrol için 4.096, sayfa için 96.000 bayt sınırı. URL, sembolik bağlantı olan paket dizini ya da dosya kabul edilmez. Sayfa bağı komut tarafından yenilenmez. Fişe ham kimlik, barkod, stok kodu, fiyat, sayfa belirteci veya yerel yol girmez.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. Katalog tamlığı, stok hareketi, fizikî ya da güncel stok veya fiyat kabulü çıkmaz. Ağ, stok yazımı, veritabanı, defter ve arayüz değişikliği yok. [Tek varyant fişi (T04)](trendyol-urun-stok.md), [yeniden okuma fişi (T11)](trendyol-stok-yeniden-okuma.md), [gerçek Trendyol TR kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
