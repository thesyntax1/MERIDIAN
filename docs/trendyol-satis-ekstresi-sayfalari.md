# Trendyol TR · İki sayfalı satış ekstresi provası (T07)

**Sözleşme: `MERIDIAN-TRENDYOL-SALE-PAGES-1`.** Bir sentetik TR/TRY satıcısının tek işlem tarihi kesiminde, `settlements` / `Sale` için **tam iki sayfayı** birlikte kontrol eder. [T01’in tek sayfalık provası](trendyol-satis-ekstresi.md) ayrı; satırın kimlik, tarih ve tutar kuralları ortak, T01 fişi değişmez.

## Tek komutla prova

```sh
npm run -s trendyol:sale-pages-check
```

[Sentetik paket](../fixtures/finance/trendyol-sale-pages) birinci sayfada **500**, ikinci sayfada **1** hareket içerir. Bağımsız kontrolün **501 kimliği ve satır başına kuruş tutarı**, ayrıca **628.437 kuruş (6.284,37 TRY) satış alacağı** tutar. Bu sentetik senaryonun toplamı `499 × 1.234 + 4.495 + 8.176` kuruş; kontrol dosyası doğrulayıcının çıktısından üretilmez. Bu alacak **net hakediş, ciro ya da banka bakiyesi değildir**.

Başka bir sentetik kopyayı yalnız okumak için `npm run -s trendyol:sale-pages-check -- YEREL_SENTETİK_DİZİN`. Aynı dört dosya aynı fişi verir; çalıştırma yeni hareket yazmaz. İki sayfanın **içinde** kimlik tekrar ederse, satır metni birebir aynı olsa da sessizce sayılmaz veya silinmez: tüm fiş bloke olur. İki ayrı kesimin karşılaştırması [T08 provasında](trendyol-satis-ekstresi-yeniden-okuma.md) yapılır; bu fiş değişmez.

## Sayfa ve kesim sözleşmesi

[Yurtiçi Settlements şeması](https://developers.trendyol.com/reference/getsettlements.md) sıfır tabanlı `page`, `size` 500/1000 ve dönüşte `totalPages`/`totalElements` alanlarını tanımlar. [Cari hesap rehberi](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) `Sale` sorgu örneğini ve işlem tarihi filtresinin 15 gün sınırını gösterir. Burada iki sayfanın aynı boyut/sayıları bildirmesi, ilk sayfanın dolu olması ve ikincinin kalan sayıyı taşıması **yerel prova kuralı**. Sağlayıcıdaki sayfaların aynı anda donduğu ya da belge dışı bir devam belirteci olduğu varsayılmaz.

| Dosya | Ne karşılaştırılır? |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `service: "settlements"`, `market: "TR"`, `currency: "TRY"`, `transactionType: "Sale"`, pozitif int64 `sellerId`, yerel `captureRef`, `pageSize` ve milisaniye `fromMillis`/`untilMillis`. En fazla 15 gün; başlangıç dahil, bitiş hariç. `paymentDate`, `paymentOrderId` ve `transactionTypes` sorgu seçicileri kabul edilmez. `pages` sırasıyla `0` ve `1` için iki ayrı `{page, sha256}` bağı içerir. |
| `settlements.sale.page-0.json` ve `settlements.sale.page-1.json` | Önce dosya baytları kesimdeki özete uyar. Sonra sayfa numarası, aynı `size` ve `totalElements`, `totalPages: 2` ve `content` sayıları doğrulanır. `size < totalElements ≤ 2 × size`; sayfa 0’da `size`, sayfa 1’de `totalElements − size` kadar satır olmalı. |
| `control.json` | Aynı hesap, pazar, kesim referansı, süre ve boyut; bağımsız `expectedRowCount`, `expectedCreditMinor` ve `expectedMovements[]` içinde benzersiz `statementId`/`creditMinor` çiftleri. Kuruşlar tam sayı metni. Satır listesi sıra ile değil hareket kimliğiyle eşleşir; eşit adet veya toplam tek başına yeterli değil. |

**Bayt bağı:** SHA-256, eldeki ham UTF-8 dosyanın baytlarına (BOM ve satır sonları dahil) aittir. Kaydedilen bağ değişmeden başka bir sayfa ya da yeniden biçimlendirilmiş kopya bu kesime karışamaz. Doğrulayıcı bağları kendisi yenilemez. Bir yerel manifest sağlayıcı imzası, çekim anı veya gerçek ekstre tamlığı kanıtı değildir. Yetkili çekim kaydı, canlı erişim, geç gelen kayıt ve farklı kesimdeki kimlik değişimi ayrıca kabul ister. [Trendyol’un kimlik değişikliği duyurusu](https://developers.trendyol.com/v2.0/changelog/changelog) nedeniyle kapsam içi hareket kimliği dönemler arasında sabit sayılmaz.

**Satır ve para:** Yalnız doğru satıcı / `TRENDYOLTR` / `Satış` ve işlem penceresindeki satırlar. Açık `debt = 0` ve negatif olmayan, tam kuruşa çevrilebilen `credit` gerekir. Eksik tutar sıfıra çevrilmez. Satır kimliği int64 hassasiyetinde korunur; sipariş/paket/ödeme emri başka referanslardır. Varsa `paymentDate` işlem zamanından ayrıdır. Komisyon/hakediş ondalıkları kaynak hassasiyetinde kalır, toplamda kullanılmaz. Bir satıra bir kuruş ekleyip ötekinden bir kuruş almak **toplamı değiştirmese de** geçmez.

**Dosya sınırı:** Node.js 22, normal yerel UTF-8 dosyalar. `capture` en çok 4.096, `control` 256.000, her sayfa 640.000 bayt. Bozuk JSON, yinelenen anahtar, sembolik bağlantı ve URL kabul edilmez. Yalnız tablodaki dört sabit dosya okunur, dizin diğer dosyalar için taranmaz. Depodaki dosyalarda satır sonları LF olarak sabitlenir.

## Fiş ve kanıt sınırı

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: iki sayfa, tekil hareket sayısı, yalnız `saleCreditMinor`, kaynak sayfa dosyaları/adetleri ve `evidenceSha256` (dört belgeyi bağlar). Ham satır ve hareket kimliği yok. |
| `1` | `blocked`: eksik sayfa, yanlış kesim, tutarsız başlık/sayı veya kontrol farkı. `counts: null` ve `totals: null`. Tekrar kimliğinde `firstSeen` ve güncel sayfa/satır konumu sıfır tabanlıdır; kimlik fişe basılmaz. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan, geçersiz UTF-8/JSON, geçersiz dosya türü ya da sınır dışı belge. |

`authorizesIntake`, `providerCompletenessProven` ve `bankMovementProven` daima `false`. Ağ isteği, otomatik ekstre alımı, defter/Supabase yazımı veya ekran değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) değişmez.
