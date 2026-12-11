# Trendyol TR · Ürün ve stok gözlemi (T04)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-1`.** Resmî **Onaylı Ürün V2 Stok ve Fiyat** okuma yanıtının dar provası: seçili bir sentetik ürün ve varyant. Servis `content` altında `variants[].quantity` ve `stockLastModifiedDate` verir; son stok değişikliği yoksa tarih alanı `null` olabilir. [1](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat)

Burada doğrulanan `quantity`, **o varyant için kaynak dosyada bildirilen stok adedi**. Fizikî depo, rezervasyon, stok değeri, anlık satılabilir adet garantisi veya tüm katalog sonucu değildir. Fiyat alanları hesaba katılmaz.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-check
```

[Sentetik paket](../fixtures/finance/trendyol-inventory) `synthetic_pass` verir: **1 varyant, bildirilen stok `0`**; yerel okuma kesimi **18 Kasım 2026**, kaynak stok değişikliği **17 Kasım 2026** (İstanbul günleri). Miktar ve değişiklik zamanı kontrol dosyasında ayrı hazırlanmıştır. `quantity` kaldırılırsa veya `null` yapılırsa sonuç **bloklanır ve `observation: null`** döner; sıfır üretilmez.

Başka bir sentetik dosya kopyasını salt okunur denemek için `npm run -s trendyol:inventory-check -- YEREL_SENTETİK_DİZİN`. Ağ adresi, mağaza sırrı veya gerçek satıcı dosyası kabul yolu değil. Aynı varyantın iki ayrı kesimi [T11 provasında](trendyol-stok-yeniden-okuma.md) karşılaştırılır; tek kesimde iki varyant [T12 provasında](trendyol-iki-varyant-stok.md) ayrı doğrulanır. Bu fiş değişmez.

## Girdi ve kabul sınırı

| Dosya | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `apiVersion: "v2"`, `service: "approved/inventory-and-price"`. Açık `sellerId`, `contentId`, `productMainId`, `variantId`, `barcode` ve milisaniye `capturedAtMillis`. Satıcı ve kesim yerel belge bağlamı; örnek yanıtta satıcı kimliği olmadığı için sahiplik veya gerçek çekim kanıtı değil. |
| `inventory.v2.json` | Sayfa 0, `totalElements: 1`, `totalPages: 1`, `size` 1–100, tek içerik ve tek `variants` kaydı. Dört ürün/varyant referansı seçime birebir uyar. Resmî tek sayfalık örnekte `nextPageToken` bulunabilir; bu prova imleci kullanmaz, kataloğun tamamlandığını söylemez. [1](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat) |
| `control.json` | Aynı kapsam ve aynı milisaniye kesimi; ayrı `expectedQuantity` ve `expectedStockLastModifiedDate`. Kontrol provanın çıktısından türetilmez. Başka hesap, ürün veya aynı günün farklı kesimi de bloke olur. |

- **Kimlik:** `contentId` ve `variantId` pozitif int64 metni olarak kayıpsız kalır. Barkod, model ve varsa satıcı stok kodu metindir; örnekteki baştaki sıfırlar korunur. Barkod veya stok kodu tek başına başka hesap ya da sipariş kalemi eşleştirmesi oluşturmaz. Stok kodu burada yalnız kaynak alanı, bağımsız eşleştirme anahtarı değil.
- **Adet:** Açık `0` dahil tam sayı, yerel prova sınırı 1.000.000. Negatif, kesirli, boş, eksik ve kontrolle uyuşmayan değer geçmez. Bu üst sınır sağlayıcı kotası değil.
- **Zaman:** `capturedAtMillis` (yerel okuma kesimi) ile kaynak `stockLastModifiedDate` ayrı. Açık `null`, kontrol de `null` ise korunur; alana okuma zamanı uydurulmaz. Eksik tarih alanı, kontrolle uyuşmayan tarih ve kesimden sonraki değişiklik durdurur. Eski değişiklik tarihi tek başına stoğun şu anda eski ya da güncel olduğunu söylemez.
- **Dosya:** Geçerli UTF-8 ve normal yerel dosya, sırasıyla 4.096, 96.000, 4.096 bayt. Bozuk JSON ve kaçışla yazılmış eşdeğer yinelenen anahtarlar kabul edilmez. Kayıpsız sayı metni için Node.js 22 kullanılır.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: adet ve değişiklik tarihi aynı kapsam ve kesimde tutuyor. `sourceRow` sıfır tabanlı `contentIndex` / `variantIndex`; `evidenceSha256` üç belgeyi birbirine bağlar, sağlayıcı imzası değildir. |
| `1` | `blocked`: hesap/ürün/kesim/adet uyumsuz veya beklenen bilgi yok. `observation: null`; önceki ya da varsayılan adet yayımlanmaz. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan, uygunsuz veya hatalı belge. |

Fişte ham satır, barkod, hesap/ürün kimliği, fiyat, sayfa imleci ve yerel yol yok. `authorizesIntake` ve `catalogCompletenessProven` daima `false`. Ağ isteği, ürün ya da stok yazımı, Supabase/PostgreSQL, stok planı veya ekran değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) bu provayla geçilmiş sayılmaz.
