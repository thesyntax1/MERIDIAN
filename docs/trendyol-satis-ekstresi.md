# Trendyol TR · Satış ekstresi provası (T01)

**Sözleşme: `MERIDIAN-TRENDYOL-SALE-1`.** [Resmî cari hesap örneğinin](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) `settlements`, `Sale` biçiminde **bir sentetik TR/TRY hesabının tek sayfası**. Ödeme emri veya sipariş kalemi üretmez, mevcut defteri değiştirmez. Satıcının gerçek kapsamını, API erişimini, net hakedişi veya banka tahsilatını doğrulamaz.

## Tek komutla prova

```sh
npm run -s trendyol:sale-check
```

[Depodaki sentetik paket](../fixtures/finance/trendyol-sale) `synthetic_pass`, `authorizesIntake: false`, **2 tekil satır** ve **114998 `saleCreditMinor`** (1.149,98 TRY alacak) verir. Kontrol dosyasındaki 2 satır ve 114.998 kuruş, `44.999 + 69.999` olarak ayrı yazılmış beklenen değerler; doğrulayıcıdan üretilmez. Bu toplam **ciro, kâr, banka bakiyesi veya net hakediş değil**.

Aynı paketi ve dosya tekrarını yerel geçici dizinde sınamak için:

```sh
sample_dir=$(mktemp -d)
cp fixtures/finance/trendyol-sale/*.json "$sample_dir/"
cp "$sample_dir/settlements.sale.json" "$sample_dir/settlements.sale.replay.json"
npm run -s trendyol:sale-check -- "$sample_dir"
```

Tekrarda `distinctRows: 2`, `replayedRows: 2`, toplam yine **114998**. Tekrarda herhangi bir bayt değişirse, kontrol edilen alacak toplamı aynı kalsa bile bloke olur. Tek sayfanın *içinde* aynı ekstre kimliğinin tekrar etmesi sayfa hatasıdır; sessizce silinmez.

## Dar girdi sözleşmesi

| Dosya | Ne doğrulanır? |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `market: "TR"`, `currency: "TRY"`, `transactionType: "Sale"`, pozitif int64 `sellerId`, `fromMillis` ve `untilMillis`. En fazla 15 günlük **işlem zamanı** aralığı; başlangıç dahil, bitiş hariç. Bu yerel denemenin sınırı, sağlayıcıda yapılmış bir istek veya sahiplik kanıtı değil. |
| `settlements.sale.json` | Sayfa `0`, `totalPages: 1`, `size: 500` veya `1000`, boş olmayan `content`, `totalElements` tam satır sayısı. Çok sayfalı, kesilmiş ve boş yanıt burada geçmez. Satır `sellerId`, `affiliate: "TRENDYOLTR"` ve `transactionType: "Satış"` ile sınırlı. Varsa ülke Türkiye, para birimi TRY; belgedeki örnek gibi para birimi alanı yoksa yalnız açık sentetik TR/TRY kapsamı kullanılır. |
| `control.json` | Aynı hesap/para/tür/zaman kapsamı, ayrı hazırlanmış `expectedRowCount` ve tam sayı **metni** olarak `expectedCreditMinor`. Kapsam veya bir kuruş bile tutmazsa toplam yayımlanmaz. |
| `settlements.sale.replay.json` *(isteğe bağlı)* | Aynı tam sayfanın birebir kopyası. Yeni sorgu, düzeltme, başka kesim veya sağlayıcı ID değişikliği bu prova kapsamında değil. |

Dosyalar geçerli UTF-8 ve normal yerel dosya olmalı: iki küçük belge en fazla 4.096 bayt, ekstre/tekrar en fazla 640.000 bayt. JSON’da yinelenen alan adları, kaçışla yazılmış eşdeğer adlar dahil, geçmez. Node.js 22 ile kaynak sayı metni korunur; kimlikler JS `Number` değerine yuvarlanmaz. Satıcı, ekstre, sipariş, paket ve varsa ödeme emri kimliği birbirinden ayrı. `transactionDate` ve varsa `paymentDate` özgün milisaniye ve İstanbul rapor günüyle ayrı kalır; ödeme tarihi işlem penceresini veya tahsilatı belirlemez.

**Para:** Yalnız `debt = 0` ve negatif olmayan, tam kuruşa çevrilebilen `credit` kontrol edilir. Örneğin `449.9900` **44999** kuruş olur, `449.9901` bloke edilir. `commissionAmount: 67.4985` ve `sellerRevenue: 382.4915` gibi özgün değerler okuyucuda korunur fakat **kuruşa yuvarlanmaz, toplanmaz ve bunlardan net hakediş türetilmez**. Bu alan yoksa bilinmiyor kalır. `Return`, komisyon düzeltmesi, ödemelerin gerçekleşmesi ve banka bu sözleşmede yok.

## Fiş ve çıkış durumu

| Kod | Anlam |
| --- | --- |
| `0` | `synthetic_pass`: sayfa ve bağımsız sentetik adet/tutar tutuyor. `sourceRows` elemanları `settlements.sale.json` içindeki sıfır tabanlı `contentIndex`. `evidenceSha256` okunan belgeleri bağlar; sağlayıcı imzası ya da gerçek tamlık kanıtı değil. |
| `1` | `blocked`: kapsam, satır, sayfa, tutar veya tekrar uyuşmazlığı. `totals: null`. |
| `2` | `invalid_package`: okunamayan/çok büyük dosya, bozuk JSON, yinelenen alan veya yanlış komut. Başarılı fiş yok. |

Fişte ham satır, kimlik ve dosya yolu yazılmaz. Komut **yalnız sentetik yerel paket** için; `synthetic` etiketi gerçek dosyaya izin vermez. Supabase/PostgreSQL bağlantısı, ağ isteği, veritabanı ve uygulama verisi yazımı yok. Bu araç [`sources:verify`](kaynak-paketi.md) paketinden ayrıdır; `Sale` alacağını defter ekstresine dönüştürmez. Gerçek mağaza kabulü ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmez.
