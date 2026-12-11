# Trendyol TR · Finansal iade ekstresi provası (T05)

**Sözleşme: `MERIDIAN-TRENDYOL-RETURN-1`.** Bir sentetik TR/TRY satıcısı, bir işlem tarihi penceresi, `settlements` içinden bir `Return` hareketi. İade talebi, müşteri geri ödemesi ve banka hareketi ayrı olgular; bu prova son ikisini doğrulamaz.

## Resmî dayanak ve açık kalan nokta

- [Cari hesap entegrasyonu](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) `Return` ile siparişlerin iade kayıtlarını seçer. Sayfanın işlem türü tablosunda `Return` → **İade / Borç (−)**; `Sale` → **Satış / Alacak (+)**. `ManualRefund`, düzeltmeler ve `otherfinancials` içindeki `ReturnInvoice` ayrı türlerdir.
- [Yurtiçi Settlements OpenAPI şeması](https://developers.trendyol.com/reference/getsettlements.md), ortak `FinancialTransaction` içinde `id` için işlem kimliği (metin), `transactionDate` için Unix milisaniye, `debt` için borç, `credit` için alacak tanımlar. Satıcı, sipariş/paket ve ödeme referansları ayrı. `paymentDate` için işlem tarihi yerine **vade/ödeme** ekseninde filtre uygulanabilir; T05 bu filtreyi kullanmaz.
- Cari hesap belgesindeki `settlements` JSON örneği **`Sale`**, tam bir `Return` yanıtı değil. T05 tablodaki yönle uyumlu **pozitif `debt`, açık `credit = 0`** sentetik alt biçimini sınar; her gerçek `Return` satırının aynı değer biçiminde geldiğini, alanların her zaman dolu olduğunu, `id`’nin dönemler boyunca değişmediğini veya iade kaleminin siparişe kesin bağlandığını varsaymaz. `commissionAmount`/`sellerRevenue` tablosundan JSON işareti veya net tutar formülü çıkarılmaz. Canlı kabulden önce yetkili `Return` örneği ile değer biçimi, para birimi, referanslar ve kapsam bağımsız satıcı kaynağından doğrulanmalı.

## Tek komutla prova

```sh
npm run -s trendyol:return-check
```

[Sentetik paket](../fixtures/finance/trendyol-return) **1 hareket, 18.749 kuruş borç (187,49 TRY)** verir. `direction: "debit"`, `debtMinor: "18749"` ve **`statementEffectMinor: "-18749"`** ayrı. `debt: 187.4900` sayısının özgün basamakları korunur; kontrol dosyası 187,49 × 100 = 18.749 kuruşu, yönü, kimliği ve tarihi doğrulayıcının çıktısından değil **ayrı hazırlanmış** beklenen değerler olarak tutar.

İşlem kesimi İstanbul’da **18 Kasım 2026**, satırın kaynak `paymentDate` günü **25 Kasım 2026**. Yalnız işlem tarihi bağımsız kontrolün ve pencerenin parçası. Kaynağın vade/ödeme tarihi ve varsa ödeme emri referansı, para iadesi ya da bankaya giriş/çıkış kanıtı değil.

Başka bir sentetik kopyayı dosyaları değiştirmeden denemek için `npm run -s trendyol:return-check -- YEREL_SENTETİK_DİZİN`. Aynı üç dosyayla tekrar aynı fişi verir; birikim veya yeni kayıt yok. Bu, farklı tarihte gelen düzeltme ya da sağlayıcı kimliği değişimi için tekrar alma sözleşmesi değildir. URL, mağaza anahtarı ve gerçek satıcı dosyaları bu provanın girdisi değil.

## Dar girdi sözleşmesi

| Dosya | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `currency: "TRY"`, `service: "settlements"`, `transactionType: "Return"`, pozitif int64 `sellerId`, işlem zamanı `fromMillis`/`untilMillis`. En fazla 15 gün, başlangıç dahil ve bitiş hariç (yerel kural). `transactionTypes`, `paymentDate` ve `paymentOrderId` alternatif sorgu seçicileri bu belgede ve kontrolde geçmez. Bu belge sağlayıcı isteği veya yetki kanıtı değil. |
| `settlements.return.json` | Sayfa `0`, `size` 500 veya 1000, `totalPages: 1`, `totalElements: 1`, tam olarak bir `content` satırı. `sellerId` kapsamla, `affiliate` ise `TRENDYOLTR` ile eşleşir; varsa ülke Türkiye, para birimi TRY, `storeId` boş. Para alanı yoksa TRY yalnız açık sentetik kapsamdan gelir. Satır etiketi bu provada `İade`. Başka sayfa/tür, boş yanıt veya ikinci satır geçmez. |
| `control.json` | Aynı kapsam ve işlem penceresi; ayrı `expectedStatementId`, `expectedOrderNumber`, `expectedTransactionMillis`, `expectedIstanbulDay`, `expectedDirection: "debit"` ve pozitif tam kuruş metni `expectedDebtMinor`. Aynı tutar/takvim günü tek başına yetmez; farklı kimlik, milisaniye veya işaret durur. |

- **Kimlik:** `id` finansal hareketin kimliği; `orderNumber` ayrı. Yerel prova bunları 1–80 karakterlik, harf/rakamla başlayan ve yalnız ASCII harf/rakam veya `_.-` içeren metin olarak kabul eder; baştaki sıfırı ve büyük işlem numarasını korur. `sellerId`, varsa `shipmentPackageId` ve `paymentOrderId` pozitif int64 metne kayıpsız alınır. Paket ve ödeme referansları kaynak bilgisi olarak kalır; [T03 talebi](trendyol-iade-talebi.md), sipariş kalemi, satış satırı veya banka kaydıyla otomatik eşlenmez.
- **Para:** İki alanın da bulunması gerekir. Null/eksik değer, negatif/sıfır borç, sıfır olmayan alacak ve kuruş altı borç bloke olur. Örneğin `187.4901` yuvarlanmaz, iki taraflı tutarlar netleştirilmez. Varsa `commissionAmount`/`sellerRevenue` özgün ondalık olarak saklanır; borca eklenmez veya eksik borç yerine kullanılmaz. Satır etkisi net hakediş, iade edilen toplam ürün bedeli veya banka bakiyesi değildir.
- **Dosya:** Node.js 22, normal UTF-8 dosyalar; `capture` ve `control` için 4.096 bayt, `page` için 16.000 bayt. Yinelenen JSON anahtarları (eşdeğer kaçışlar dahil), sembolik bağlantı ve biçimi bozuk belgeler reddedilir. Kuruş hesabı ve sayısal referanslar kayan noktaya yuvarlanmaz.

## Fiş ve yayın sınırı

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: bir hareket, kaynak satır konumu (`sourceRow.contentIndex: 0`), hareket/vade günleri ve işaretli kuruş. `sourcePaymentDate` yalnız kaynak alanıdır. `evidenceSha256` okunan üç belgeyi bağlar; kaynak imzası veya gerçek ekstre tamlığı kanıtı değil. |
| `1` | `blocked`: kapsam, sayfa, kimlik, zaman, yön veya tutar uymaz. `movement: null`; kısmi veya varsayılan tutar gösterilmez. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan, biçimi bozuk ya da sınır dışı belge. |

Fiş ham satır, hesap/hareket/sipariş/paket/ödeme kimliği, komisyon tutarı veya yerel yol içermez. `authorizesIntake`, `refundPaymentProven` ve `bankMovementProven` daima `false`. Ağ isteği, iade başlatma, deftere aktarım, Supabase/PostgreSQL yazımı veya ekran değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) değişmez.
