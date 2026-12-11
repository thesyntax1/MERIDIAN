# Trendyol TR · İade talebi provası (T03)

**Sözleşme: `MERIDIAN-TRENDYOL-CLAIM-1`.** [Resmî `getClaims` örneği](https://developers.trendyol.com/docs/i%CC%87adesi-olu%C5%9Fturulan-sipari%C5%9Fleri-%C3%A7ekme-getclaims) biçiminde bir sentetik kısmi iade talebi. Talep kimliği, ilgili sipariş, paket referansları ve durumu bilinen birimler ayrı doğrulanır. **Onaylanan bir iade talebi, gerçekleşmiş para iadesi değildir.**

## Tek komutla prova

```sh
npm run -s trendyol:claim-check
```

[Sentetik paket](../fixtures/finance/trendyol-claim) sonucu: **1 talep, 1 sipariş satırı grubu; 3 adetlik sentetik başlangıçtan 2 birim talebe konu**. Biri `Created` (talep oluştu), biri `Accepted` (talep kabul edildi). Fişte `refundPaymentProven: false` ve `authorizesIntake: false`. İki birimin statüsünü yer değiştirirseniz toplam ve durum sayıları aynı kalsa bile hangi ürün referansında fark olduğu yakalanır.

Kopyalanan sentetik paketi salt okunur sınamak için `npm run -s trendyol:claim-check -- YEREL_SENTETİK_DİZİN`. URL, mağaza anahtarı, gerçek müşteri veya banka verisi bu aracın girdisi değil.

## Girdi ve kapsam

| Belge | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `service: "getClaims"`, `market: "TR"`, seçili `sellerId`, `claimId` ve `orderNumber`. Satıcı bu yerel belge ve bağımsız kontrol arasında karşılaştırılır; belgelenen örnek yanıtta `sellerId` yoktur. Bu seçim, sağlayıcıda hesabın sahipliği veya izin kanıtı değil. |
| `claims.json` | Sayfa 0, `totalPages: 1`, `totalElements: 1`, `size` 1–200, tek `content` kaydı ve TR ana kanal `channelId: 1`. `claimId` ve sipariş seçime uyar; yanında `id` varsa çatışamaz. Tek `items[].orderLine` grubu ve o grubun ayrı `claimItems[]` birimleri. |
| `control.json` | Aynı kapsam, iade paketi ve giden paket referansı, `orderLineId`, özgün `claimDate`, `expectedRequestedUnits`, `priorOrderedUnits` ve her birim için `{claimItemId, orderLineItemId, status}`. Kontrol veriden türetilmez; satır kimlikleri ve çiftleri tek tek karşılaştırılır. Önceki adet ayrı yazılmış **sentetik başlangıç**. Bu prova yalnız `0 < talebe konu adet < önceki adet` örneğini kabul eder. |

- `orderShipmentPackageId` **iade paketi**; `orderOutboundPackageId` ayrı giden paket referansıdır. Birinin yokluğunda öteki kullanılmaz. İade talebi (`claimId`), talep birimi (`claimItems[].id`), gruptaki `orderLine.id` ve tekil `orderLineItemId` ayrı alanlar. Dar prova küçük harfli UUID biçimindeki talep kimliklerini ve kayıpsız pozitif int64 referanslarını kabul eder.
- Birim sayısı bu örnekte bağımsız kontrolle doğrulanan **tekil talep ve ürün referansı çiftleri**; aynı referans iki kez görülürse adet yazılmaz. Yalnız `Created` ve `Accepted` desteklenir. `acceptedBySeller`, notlar ve fiyatlar durum, tutar ya da iade ödeme kanıtı olarak okunmaz. Değişim/red takip paketi, çoklu sayfa ve çoklu satır grubu kapsam dışı.
- `claimDate` ve `lastModifiedDate` ayrı milisaniye ve **İstanbul günü** olarak korunur. Talep anı kontrolle eşleşir; son değişim talep anından önce olamaz. Sipariş tarihi, tahsilat tarihi veya geri ödeme tarihi üretilmez.
- UTF-8 ve normal yerel dosyalar: sırasıyla 4.096, 192.000 ve 32.000 bayt. En çok 128 talep birimi; bağımsız başlangıç adedi en çok 10.000. Bozuk JSON, kaçışla yazılmış eşdeğer yinelenen anahtarlar ve sembolik bağlantı kabul edilmez. Sayı metni için Node.js 22 gerekir.

### Sipariş ve para ile sınır

[T02 sipariş provası](trendyol-siparis-kalemi.md) ile aynı **sentetik sipariş ve giden paket referansı** kullanılır. Talep grubundaki `orderLine.id` ile T02’deki `lineId` eşit varsayılmaz; `orderLineItemId` de satır kimliği yerine geçmez. Önceki üç adet, kontrolü hazırlayanın senaryo bilgisi; bağlayıcının gerçek siparişten bulduğu otomatik kalem eşlemesi değil. Talep adedi satıştan düşülmez. Kuruş, net iade tutarı, ekstre düzeltmesi, banka veya stok değişimi yok.

## Fiş

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: kapsam, tarih ve her birimin durum/referansı tutar. `sourceRows` sıfır tabanlı paket, grup ve talep birimi konumudur. `evidenceSha256` üç yerel belgeyi bağlar; sağlayıcı imzası değildir. |
| `1` | `blocked`: yanlış hesap/seçim, eksik veya tekrar birim, tarih/adet/durum uyuşmazlığı. `counts: null`; hatayı dosya türü, konum ve alanla bildirir. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan veya biçimi bozuk belge. |

Fiş kimlik, kişi, kargo, not ve dosya yolu içermez. Ağ isteği, Supabase/PostgreSQL yazımı, iade başlatma, defter ve önizleme değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 açık ürün kararı](ticari-urun-plani.md#v1-yayın-kapısı) bu provayla verilmez.
