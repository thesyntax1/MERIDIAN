# Trendyol TR · Platform hizmet bedeli provası (T06)

**Sözleşme: `MERIDIAN-TRENDYOL-SERVICE-FEE-1`.** Bir sentetik TR/TRY satıcısının tek işlem tarihi kesiminde bir `otherfinancials` hareketi ile ayrı hazırlanmış sentetik panel kontrolünü karşılaştırır. Gerçek hizmet bedeli satırını otomatik sınıflandıran bir eşleyici değil.

## Neyi resmî kaynak doğruluyor?

- [Cari hesap entegrasyonu](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu#get-otherfinancials) ve [değişiklik duyurusu](https://developers.trendyol.com/changelog/changelog), `GET /integration/finance/che/sellers/{sellerId}/otherfinancials` için `transactionType=DeductionInvoices` ve `transactionSubType=PlatformServiceFee` seçimini belgeliyor. `DeductionInvoices` hizmet faturalarının üst grubudur; alt filtre olmadan her kesinti hizmet bedeli sayılmaz.
- [Yurtiçi OpenAPI şemasında](https://developers.trendyol.com/reference/getotherfinancials.md) alt tür **istek parametresi**. Ortak yanıtta `id` hareket kimliği, `transactionDate` Unix milisaniye, `debt` borç ve `credit` alacak. Ortak dönüş şemasında `transactionSubType` yok; rehberdeki `otherfinancials` örneği **`PaymentOrder` hareketi**. Bu belgeler hizmet bedelinin özel yanıt etiketini, o türe özgü borç/alacak işaret kuralını veya hangi tutarın fatura brüt/KDV/net tutarı olduğunu göstermiyor.
- [Satıcı Bilgi Merkezi](https://akademi.trendyol.com/satici-bilgi-merkezi/detay/platform-hizmet-bedeli), ayrı hizmet bedeli faturası için **Finans → Ödemeler** yolunu gösteriyor. Bu yol bağımsız kontrol için adaydır; dışa aktarım şeklinin, aynı hareket kimliği bağının veya panel erişiminin kanıtı değil. [Kargo faturası](https://developers.trendyol.com/docs/kargo-faturas%C4%B1-detaylar%C4%B1) aynı üst sorguda başka bir türdür; o türe belgelenen `id`/seri no ilişkisi bedel hareketine taşınmaz.

**Bu yüzden:** Sorgu filtresi yerel bağlam, satır etiketi ise değişmeden karşılaştırılan metin. `SENTETIK-HAM-ETIKET-T06` yalnız prova etiketi; sağlayıcı etiketi olduğu iddia edilmiyor. Aynı hareket için `control.json` içinde bağımsız **sentetik panel sınıfı**, kimlik, görülen ham etiket, işlem anı ve iki tutar tarafı yoksa sonuç bloke olur. `providerFeeMappingProven` her zaman `false`.

## Tek komutla prova

```sh
npm run -s trendyol:service-fee-check
```

[Depodaki örnek](../fixtures/finance/trendyol-service-fee), 17 Kasım 2026 İstanbul işlem gününde tek satır için **8.347 kuruş borç (83,47 TRY)**, **0 kuruş alacak** ve **−8.347 kuruş ekstre etkisi** verir. Örnekteki tutar politika/tarife hesabı değil; kontrol formunda ayrı yazılan sentetik değerdir. Negatif etki `debt: 83.4700` ile açık `credit: 0.0000` dışında bir alandan veya satır türünden çıkmaz. Aynı tutarı veren iki taraflı hareket, bir kuruş fark ya da boş `credit` geçmez.

Başka bir sentetik kopyayı yalnız okumak için `npm run -s trendyol:service-fee-check -- YEREL_SENTETİK_DİZİN`. Aynı üç dosya aynı fişi verir; birikim yok. Farklı kesim/geç kayıt/düzeltme veya güncellenen sağlayıcı kimliği için tekrar alma kuralı değildir. Gerçek satıcı dosyası, API adresi ve anahtar bu aracın girdisi değil.

## Yerel girdi sınırı

| Dosya | Kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `currency: "TRY"`; `service: "otherfinancials"`, `transactionType: "DeductionInvoices"`, `transactionSubType: "PlatformServiceFee"`. Pozitif int64 `sellerId` ve milisaniye `fromMillis`/`untilMillis`; en çok 15 gün, başlangıç dahil, bitiş hariç (yerel kural). `transactionTypes`, `paymentDate`, `paymentOrderId` alternatif sorgu seçicileri bu kesimde yok. Dosya bir API çağrısı ya da yetki kanıtı değil. |
| `otherfinancials.fee.json` | Sayfa 0, `size` 500/1000, `totalPages: 1`, `totalElements: 1` ve tek satır. Aynı `sellerId` ve `TRENDYOLTR`; varsa Türkiye/TRY, Marketplace `storeId` boş. Para alanı yoksa TRY yalnız sentetik kapsamdan gelir. Satırda alt tür varsayılmaz; şema dışı `transactionSubType` veya belgelenen satış/iade, ödeme ya da kargo etiketi bu profilde bloke olur. |
| `control.json` | Aynı hesap/pazar/para ve milisaniye penceresi. `source: "synthetic_panel"`, `feeCategory: "PlatformServiceFee"`, bağımsız `expectedMovementId`, `expectedSourceLabel`, `expectedTransactionMillis`, `expectedIstanbulDay`, `expectedDirection: "debit"` ve tam kuruş metni olarak pozitif `expectedDebtMinor` ile `expectedCreditMinor: "0"`. Kontrol doğrulayıcıdan türetilmez. |

- **Kimlik ve zaman:** Hareket `id`’si metin kalır; dekont, fatura no, sipariş veya ödeme emri kimliği yerine kullanılmaz. Bu tek fatura düzeyi örneğinde `orderNumber` ve `shipmentPackageId` boş; siparişe maliyet dağıtımı yok. Varsa kaynak `paymentOrderId` ve `paymentDate` ayrı saklanır ancak karşılaştırılmaz; kaynak vadesi (örnekte 19 Kasım) hareket tarihini belirlemez.
- **Para:** Her iki taraf da açık ondalık olmalı. Yalnız pozitif tam kuruş borç ve açık sıfır alacak geçer. Kuruş altı değer yuvarlanmaz; eksik = sıfır değil. Komisyon, hakediş, vergi, tarife ve başka tutar alanlarından borç/ödeme hesaplanmaz. Satır etkisi, mahsup edilmiş veya bankadan alınmış tutar değildir.
- **Dosya:** Node.js 22, geçerli UTF-8 normal yerel dosyalar. `capture` ve `control` en çok 4.096 bayt, sayfa 16.000 bayt. Biçim hatası, yinelenen JSON anahtarı, sembolik bağlantı ve eksik/çoklu sayfa geçmez. Sayı metni korunur; kuruş ve int64 yuvarlanmaz.

## Fiş ve gerçek kabul

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: sentetik kontrol ile hareket eşleşti. Kuruş, yön, işlem anı ve `sourceRow.contentIndex: 0`; `evidenceSha256` üç yerel belgeyi bağlar, sağlayıcı imzası veya gerçek kapsam kanıtı değil. |
| `1` | `blocked`: kaynak seçimi, kapsam, panel sınıfı, satır, zaman ya da tutar uymaz. `movement: null`; eksik tutar veya sınıf tahmin edilmez. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan, biçimi bozuk veya sınır dışı belge. |

Fişte ham etiket, hesap/hareket/ödeme emri kimliği ve yerel yol yok. `authorizesIntake`, `providerFeeMappingProven`, `payoutAllocationProven` ve `bankMovementProven` daima `false`. Ağ isteği, defter, Supabase/PostgreSQL veya arayüz değişikliği yok.

**Gerçek kabul için gereken kanıt:** Gerçek eşleme, yetkili filtreli ham yanıt ve aynı satıcı/dönem için ayrı panel/fatura kaydı gerektirir. Hareket kimliği ve tarih bağlantısı, gerçek yanıt etiketi/alt tür dayanağı, kesin para birimi ve borç/alacak karşılığı birlikte teyit edilmeli. Yalnız tutar benzerliğiyle fatura veya hakediş atanmaz. [Trendyol TR geçişi](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ile [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) geçilmiş sayılmaz.
