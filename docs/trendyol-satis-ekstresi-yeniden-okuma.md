# Trendyol TR · Geç gözlenen satış ekstresi kaydı (T08)

**Sözleşme: `MERIDIAN-TRENDYOL-SALE-REREAD-1`.** Kapanışı yapan kişi aynı satıcı ve işlem penceresinin iki ayrı sentetik okumasını karşılaştırır. İlk fiş ile sonraki gözlem ayrı kalır. Yalnız aynı `settlements` / `Sale` / TR / TRY kapsamında, ilk kesimde gözlenmeyip ikincide bağımsız kontrolle doğrulanan hareketlerin adedi ve alacak farkı çıkar.

## Tek komutla prova

```sh
npm run -s trendyol:sale-reread-check
```

İşlem penceresi **18 Kasım 2026, İstanbul saatiyle 00.00 dahil – 19 Kasım 00.00 hariç**. [İlk kesim](../fixtures/finance/trendyol-sale-pages) mevcut T07 paketidir; [karşılaştırma ve ikinci kesim](../fixtures/finance/trendyol-sale-reread) ayrı dosyalardır.

| Okuma | Yerel beyan (İstanbul) | Tekil `Sale` | Satış alacağı |
| --- | --- | ---: | ---: |
| İlk | 19 Kasım 09.00 | 501 | 628.437 kuruş |
| İkinci | 20 Kasım 09.00 | 502 | 632.179 kuruş |
| **Yeni gözlenen fark** | | **+1** | **+3.742 kuruş (37,42 TRY)** |

Yeni gözlem ikinci kesimin `settlements.sale.page-0.json` dosyasındaki sıfır tabanlı `contentIndex: 499` satırıdır. Satışın `transactionDate` değeri **18 Kasım 00:08:18.123**; bu, kaydın sağlayıcıya eklendiği an değildir. İlk kesimdeki sayfa 0'ın son hareketi ikinci kesimde sayfa 1'e taşınır; o hareket fark değildir. İkinci bağımsız kontrolün senaryosu ilk 501 beklenen hareketin üzerine ayrı beyan edilen 3.742 kuruşluk tek hareketi ekler. Kontrol, ikinci okumanın ham sayfaları taranarak ya da doğrulayıcı çıktısı kopyalanarak üretilmez.

## Yerel paket ve karar kuralları

Kendi **sentetik** kopyanız için `npm run -s trendyol:sale-reread-check -- YEREL_SENTETİK_DİZİN`. Dizinde `comparison.json` ve `before/`, `after/` altında birer eksiksiz [T07 paketi](trendyol-satis-ekstresi-sayfalari.md#sayfa-ve-kesim-sözleşmesi) gerekir. Varsayılan komut `before` için doğrudan değişmemiş T07 dizinini okur.

- **Önce iki doğrulama.** Her kesim kendi `capture.json` dosyasıyla ham sayfa baytlarına bağlıdır. Kendi `control.json` dosyasıyla kimlikler, satır başına kuruş, adet ve toplam doğrulanır. `comparison.json` (`rules`, `synthetic: true`) her iki kesim için ayrı `evidenceSha256` (T07 fişindeki dört belge bağı) ve `capturedAtMillis` (yerel beyan, işlem tarihi değil) taşır. Özet uymazsa daha önce kabul edilmiş kesim sessizce değiştirilemez. Bağlar otomatik yenilenmez; yerel hash ve zaman beyanı, sağlayıcı imzası veya çekim saati kanıtı değildir.
- **Aynı işlem aralığı.** İki kesimin satıcı ve milisaniye başlangıç/bitişi aynı olmalı. Boyut, sayfa ve satır sırası ayrı ayrı doğrulanır, kimliğe katılmaz. Her kesim T07'nin dar **tam iki sayfa** sınırında kalır. Okuma zamanı pencere bitişinden önce olamaz. Farklı paket ancak yeni `captureRef` ve daha ileri okuma zamanı ile ikinci kesim sayılır; birebir tekrar aynı beyanı korur.
- **Kimlik ve uyuşmazlık.** Yalnız aynı kapsam içindeki kesin ekstre `id` eşleşir. Mevcut bir kimliğin işlem/vade zamanı, sipariş/paket/ödeme emri referansı, özgün borç/alacak ya da korunan komisyon/hakediş tutarı farklıysa `prior_statement_changed`; ilk kimlik ikinci kesimde yoksa `prior_statement_not_observed`. Tekrar kontrolü T07'nin okuduğu alanlarla sınırlı; diğer alanlara anlam yüklenmez. Tutar ve sipariş benzerliği yeni kimliği eski satıra bağlamaz. Tamamı incelemeye kalır: silme, üzerine yazma, kısmi fark veya karışık kimliklerle toplam yok.
- **Aritmetik.** `newlyObservedRows` ikinci kesime özgü hareket sayısı, `saleCreditDeltaMinor` bu satırların tam sayı kuruş toplamı. İki doğrulanmış kesimin `saleCreditMinor` değerleri ayrı görünür. Birebir tekrar (`mode: "replay"`) ve yalnız konum değişikliği (`mode: "reread"`) sıfır yeni satır ve `"0"` fark verir. Yeni ve açıkça `0` alacaklı hareket varsa adet artar, tutar artmaz; eksik tutar sıfır sayılmaz.

## Fiş ve kanıt sınırı

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: pencere, `before`/`after` özetleri, `delta` ve ikinci kesimdeki `newSourceRows`. Kaynak satırı konum, işlem zamanı ve kuruşla gösterilir. `evidenceSha256` karşılaştırma metnini ve sıralı iki T07 özetini bağlar. |
| `1` | `blocked`: geçersiz kesim kontrolü, farklı kapsam, değiştirilmiş bağ veya çözülemeyen satır farkı. `comparison: null`; neden ve varsa inceleme konumu verilir, hesaplanmış fark verilmez. |
| `2` | `invalid_package` veya yanlış komut: okunamayan/çok büyük belge, bozuk UTF-8/JSON, yinelenen anahtar veya normal dosya değil. |

Node.js 22, normal yerel dosyalar; karşılaştırma en çok 4.096 bayt, kesimler T07 dosya sınırlarına tabi. URL, sembolik bağlantı ve kesim dizini yönlendirmesi kabul edilmez. Fişe ham satır, kimlik veya yerel yol yazılmaz. Aynı geçerli paket aynı fişi verir; eski fiş, hiçbir girdi ve hiçbir defter kaydı değiştirilmez.

[Trendyol duyurularında](https://developers.trendyol.com/changelog/changelog) 28 Ağustos 2026'da belirli finans verilerinin tekrar çekilmesi istendi; 6 Temmuz duyurusu `id` ve `paymentOrderId` değişimini bildirdi. Bunlar yeni bir satırın ilk yayımlandığı zamanı veya kimliğin dönemler boyunca sabit kaldığını göstermez. [Cari hesap rehberindeki](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) ödeme emri sonrası güncelleme notu da bu işlem tarihi kesimi için tamlık garantisi değildir.

`authorizesIntake`, `providerCompletenessProven`, `providerInsertionTimeProven` ve `bankMovementProven` daima `false`. Alacak farkı net hakediş veya banka hareketi değildir. Zamanlanmış okuma, canlı API, hesap ataması, Supabase veya arayüz değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
