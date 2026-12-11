# Trendyol TR · Aynı varyantın yeni stok gözlemi (T11)

**Sözleşme: `MERIDIAN-TRENDYOL-INVENTORY-REREAD-1`.** Aynı satıcı ve varyantın ayrı ayrı doğrulanmış iki yerel stok gözlemini karşılaştırır. İlk fiş korunur. Daha geç ikinci bildirim, birebir tekrar ve eksik ya da çelişkili ikinci kesim ayrı sonuç verir.

## Tek komutla prova

```sh
npm run -s trendyol:inventory-reread-check
```

[İlk kesim](../fixtures/finance/trendyol-inventory) mevcut T04 paketi. [İkinci kesim ve karşılaştırma](../fixtures/finance/trendyol-inventory-reread) ayrı dosyalarda.

| Kesim | Yerel okuma (İstanbul) | Kaynağın bildirdiği son stok değişikliği (İstanbul) | Bildirilen adet |
| --- | --- | --- | ---: |
| İlk | 18 Kasım 2026, 00.00 | 17 Kasım 2026, 00.00 | 0 |
| İkinci | 19 Kasım 2026, 10.00 | 18 Kasım 2026, 16.30 | 7 |

İki bağımsız kontrolün sonucu **0 → 7**, yani **+7 adet gözlem farkı**. İkinci kontrol, senaryoda bildirilen yedi adedi ve ayrı değişiklik zamanını belirtir; ham yanıttan veya komut çıktısından türetilmez. Fark stok girişi, depo teslimi, rezervasyon değişimi veya bugün satışa açık adet değildir.

## Paket ve karşılaştırma kuralları

Kendi **sentetik** kopyanız için `npm run -s trendyol:inventory-reread-check -- YEREL_SENTETİK_DİZİN`. Dizin `comparison.json` ve `before/`, `after/` altında birer tam [T04 paketi](trendyol-urun-stok.md#girdi-ve-kabul-sınırı) içerir. Varsayılan komut `before` için doğrudan mevcut T04 dizinini okur.

- **Bağ ve kapsam.** `comparison.json` içinde `rules`, `synthetic: true` ve her T04 fişinin `evidenceSha256` değeri (`beforeEvidenceSha256`, `afterEvidenceSha256`) bulunur. Her değer o kesimdeki `capture.json`, `inventory.v2.json` ve ayrı `control.json` metnini bağlar. Önce her kesimin T04 kuralları geçer, sonra bağ ve tam `sellerId`, `contentId`, `productMainId`, `variantId`, `barcode` eşitliği kontrol edilir. Başka hesap veya aynı barkoda sahip başka varyant karşılaştırılmaz. Yerel satıcı ve okuma bağlamı, sağlayıcı sahipliği veya çekimin gerçekleştiği anın kanıtı değildir.
- **Tekrar ve yeni okuma.** Üç belgesi de aynı kesim `mode: "replay"`, `quantityDelta: 0`; yeni gözlem değildir. Farklı bir paket ancak `capturedAtMillis` milisaniye olarak ilerlediyse `mode: "later_observation"` olur. Bağımsız ikinci okuma aynı ham sayfayı, adedi ve kaynak zamanını gösterebilir; bu durumda yeni yerel kesim vardır fakat miktar farkı yoktur. Aynı okuma zamanındaki farklı baytlar yeni okuma kabul edilmez.
- **Kaynak zamanı ayrı.** Resmî Onaylı Ürün V2 yanıtı `quantity` ve stok güncellemesi yoksa `null` olabilen `stockLastModifiedDate` alanını tanımlar. [2](https://developers.trendyol.com/docs/%C3%BCr%C3%BCn-filtreleme-onayl%C4%B1-%C3%BCr%C3%BCn-v2-stok-ve-fiyat) İki bilinen zaman için `stockLastModifiedRelation`: `unchanged` veya `advanced`. Bilinen kaynak tarihinin gerilemesi ya da aynı bilinen tarihte farklı adet bu **yerel kuralda** incelemeye kalır; sağlayıcının tüm yanıtlarında tarih garantisi olduğu varsayılmaz. İki kesimden birinde kontrolle doğrulanan açık `null` varsa ilişki `unknown`; tarih yerine okuma saati yazılmaz. Eksik tarih alanı geçmez. İleri kaynak tarihi de farkın iki okuma arasında oluştuğunu kanıtlamaz.
- **Eksik veri sıfır değil.** Açık `quantity: 0` tutuyorsa gözlem olarak kalır. Eksik, `null`, metin olarak geçersiz veya bağımsız kontrolle uyuşmayan adetle yeni fiş üretilmez. İlk fiş, ikinci okuma yerine “güncel” diye sunulmaz. Fiyata, stok koduna veya sayfa belirtecine göre stok farkı çıkarılmaz.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `comparison.before` ve `comparison.after` ayrı zaman, adet, kaynak satırı ve özetle görünür. `quantityDelta` yalnız `after.quantity - before.quantity`. `evidenceSha256` karşılaştırma belgesi ve sıralı iki kesim özetini bağlar. |
| `1` | `blocked`: doğrulanmayan kesim, bağ/kapsam/zaman farkı veya çelişkili gözlem. `comparison: null`; sebep ve varsa kesim/kaynak konumu verilir, yeni veya varsayılan adet yayımlanmaz. |
| `2` | `invalid_package` veya yanlış komut: eksik/okunamayan dosya, uygunsuz tür, bozuk UTF-8/JSON, yinelenen anahtar veya sınır dışı belge. |

Node.js 22; normal yerel UTF-8 dosyalar. `comparison` en çok 4.096 bayt, kesimler T04 dosya sınırlarına tabi. URL, sembolik bağlantı veya kesim dizini yönlendirmesi kabul edilmez. Aynı girdi aynı fişi verir; bağlar otomatik yenilenmez. Ham satır, barkod, hesap/ürün kimliği, fiyat veya yerel yol fişe girmez.

`authorizesIntake`, `catalogCompletenessProven`, `physicalStockProven` ve `stockFreshnessProven` daima `false`. API çağrısı, stok yazımı, defter, Supabase veya arayüz değişikliği yok. [Trendyol TR gerçek kabulü](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) değişmedi.
