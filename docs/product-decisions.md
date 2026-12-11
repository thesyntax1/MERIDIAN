# Ürün karar masası · v0.11

`/urun-kararlari`: **gerçek kayıt → dönem farkı → fiyat seçeneği**. Genel menüde **Ürün kararları**, Kâr Denetimi’nde SKU bulgusundaki **Dönem ve fiyat kıyası** veya Finans defteri’ndeki seçili SKU’dan açılır. Eski satış CSV’sinin Senaryo simülatörü ayrıdır; iki veri tabanı toplanmaz.

**v0.12:** Hesaplanan planı özel çalışma alanına açıkça kaydedip gözlem takvimine almak için [Karar defteri kılavuzuna](decision-journal.md) bakın. Fiyat hesabı ve yerel JSON hâlâ tek başına yazma işlemi yapmaz.

## 1. Gerçekleşen kâr köprüsü · `SKU-BRIDGE-TRY-1`

- Başlangıç ve kesim günü dahildir. Önceki aralık, başlangıcın hemen öncesindeki **aynı sayıda takvim günü**dür. Her iki dönem **aynı defter sürümünü** ve seçili SKU + kanalı okur. Örneğin 12–18 Kasım ile 5–11 Kasım. Gerçek veri kapsamını eşit gün sayısı tek başına kanıtlamaz.
- SKU listesi iki dönemden biri hareketli olan ürünleri içerir. İki kanalda aynı kod birleşmez. Arama ve sayfalama sadece listeyi değiştirir. İşlem gününde kayıtlı satış, indirim, net iade ve atanmış giderler `calculateProfit` ile toplanır. Ayrı dönem bağlantısı, hareketin dosya/satırını açar. Eski satışın yeni tarihli iadesi yeni dönemde kalır. Banka, ekstre, rezerv/mahsup ve atanmamış gider SKU’ya girmez.
- Her bileşenin **bu dönem − önceki dönem** imzalı farkı toplanınca kayıtlı sonuç farkı çıkar. En büyük mutlak bileşen vurgulanır; “fiyat yüzünden” veya “hacim yüzünden” gibi nedensel iddia yoktur. Dönem yoksa, önceki tarihler desteklenen aralığın dışındaysa veya etkilenen satış kalemlerinde ürün maliyeti yoksa fark gösterilmez. Bilinen parçalı tutarlar gözükür. Önceki geçerli COGS kesimde kapsam sağlayabilir ama sonraki döneme gider taşınmaz. Sıfır maliyet kaydı, kayıtsız maliyet değildir.
- **Ortalama fiyat** = dönem içi `(brüt satış − satıcı indirimi) / yeni satılan adet`, yakın kuruşa. İade öncesi ağırlıklı satış fiyatıdır; liste fiyatı veya ileri fiyat değildir. Yeni satış yoksa boş.
- **Kesimi sabitle** oluşturduğu URL’de alan (veya açık demo), sürüm, dönem, kapsam kanalı ve SKU + ürün kanalı taşır. Aylık çalışma için 7/14/30 gün kısayolu veya tarihleri seçin. Eski sürüme yeni satır girmez; güncel görünüm ayrıca açılır.

**Sentetik kontrol:** `SKU-T01 / Trendyol` 5–11 Kasım **₺498,25** → 12–18 Kasım **−₺25,65**; fark **−₺523,90**. İkinci dönemde yeni satış yok, net ₺25,65 iade hareketi var. Önceki brüt satış ₺1.150 olduğu için en büyük imzalı kalem **−₺1.150,00**. Bu, fiyat veya talep düşüşü kanıtı değildir. `SKU-T04` önceki maliyet eksik olduğu için farkı boş; `SKU-T05` önceki hareket yok, güncel −₺10,00 kayıtlı sonuç.

## 2. Fiyat Stüdyosu · `SKU-PRICE-TRY-1`

Fiyat, komisyon, iade karşılığı ve giderleri **elle girin**. Boş alan bilinmiyor; uygulanmayan kaleme `0` yazın. A’dan B üretip sadece değişecek girdiyi güncelleyebilirsiniz. Düşük/baz/yüksek adetler ve hedef dönem kârı iki plan için ortaktır. Düşük adet 0 olabilir; baz ≥ 1. Adetler bir talep modeli değildir. Özel alanda maliyet veya gider varsayımları kendiliğinden doldurulmaz. **Ortalamayı A’ya al**, sadece gözlenen indirim sonrası fiyatı liste alanına alır ve plan indirimini 0 yapar; başka kalem taşımaz. Demo A/B varsayımları tarihsel SKU bedelleri değildir.

### Hesap ve eşikler

Tüm parasal girişler kuruş, oranlar baz puandır. Virgül veya nokta ile iki ondalık kabul edilir; binlik ayraç yok. Basit model:

1. `p = liste fiyatı − birim satıcı indirimi` ve `p > 0`.
2. `k = tavan(p × (komisyon + iade karşılığı) / 10.000)`: iki oran **birlikte**, adet başına yukarı kuruşa yuvarlanır. Bu bütçe kuralıdır, pazaryerinin gerçek tahakkuk kuralı değil. İade gerçekleşirse varsayılan komisyon iadesi yok. Girilecek vergi vb. gideri diğer veya sabit giderde hesaba katın; bu bir vergi hesabı değildir.
3. `katkı = p − k − (ürün + kargo/paket + diğer birim gider)`; `plan sonucu = katkı × adet − dönem sabit gideri`. Model marjı bu sonucun `p × adet` tabanına oranı; sıfır ciroda boş. Normal fiyat, stok, nakit ve borç tutulmaz.
4. **Başabaş** için hedef 0; **hedef kâr** için girilen tutar. Baz adette hedefi sağlayan **en küçük liste kuruşu** ve mevcut fiyatta hedefi sağlayan **en küçük satış adedi** ayrı çözülür. Birim katkı pozitif değil ve gerekli gider/ hedef karşılanamıyorsa gereken adet yok. Oran toplamı %100, pozitif maliyet veya hedef varsa hiçbir fiyat çözmez. Gider ve hedef sıfırken sıfır adet başabaş olabilir. Model sınırı: 100.000 adet, ₺1.000.000 liste/birim girdi, ₺100.000.000 sabit dönem gideri/hedef. Sınır dışı teorik eşik etiketlidir, ulaşılmış kabul edilmez.

**Sentetik fiyat kontrolü:** 20/50/80 adet, ₺300 hedef. B’de ₺49,90 liste − ₺5,00 indirim, %15 komisyon + %4 karşılık, ₺28,00 birim gider → **₺8,36** sabit öncesi katkı. ₺250 sabit giderle bazda **+₺168,00**, A **−₺237,00**; fark **+₺405,00**. B başabaş: 50 adette **₺45,75 liste** veya ₺49,90 listede **30 adet**. ₺300 hedef için **₺53,15 liste** (50 adet) veya **66 adet** (₺49,90 liste). Bunlar sadece seçilen varsayımlardır.

## 3. Teslim ve tekrar

- **Dönem kıyası CSV**: kanonik kayıtlar, bileşen, imzalı fark, maliyet kapsamı ve iki döneme sabit dayanak yolu. Boş bilinmeyen, `0.00` modelde gerçekten ölçülen sıfır. Bileşenlerde yalnız kayıtlı hareket etkisi hesaplanır; bütün verginin/giderin sıfır olduğunu göstermez.
- **Fiyat raporu CSV** ayrı: `scenario_not_actual`; A/B varsayımları, üç hacim, eşikler, baz farkı ve sabit ürün bağlamı. Para TRY (nokta ondalık), oran baz puan, marj yüzde. Ciro veya kazanım olarak deftere eklenmez.
- **Senaryoyu indir / Senaryo dosyası aç**: yerel JSON, yalnızca girdiler ve kesim kimliği. En fazla 12 KB, tam şema/kurallar, sayısal sınır ve bağlam kontrolü; farklı alan, SKU, kanal, dönem veya versiyon kabul edilmez. Dosya sonuçlarına güvenilmez; varsayımlar yeniden hesaplanır. Bu bir imza veya erişim anahtarı değildir. Tarayıcıda açılır, sunucuya ve yerel depolamaya yazılmaz; filtre veya sayfa değişecekse taslağı indirin. Bir özel raporu yalnız yetkili kişilerle paylaşın.
- **Özel okuma:** `GET /api/workspace/ledger/sku-decisions`. Oturum ve eşleşen `X-Meridian-Workspace`, tek salt okunur anlık görüntü. Pinsiz çağrı son yedi günü gösterir. `version`, `from`, `to`, `channel` birlikte; `sku` + `skuChannel` birlikte ve tam pinle. `q` (en çok 100 karakter) ve `page` 12’lik seçici içindir. Örnek defter tarayıcıda ayrı; yanlış/oturumsuz alan, örneğe düşmez. Kesim yollarının kendisi erişim yetkisi vermez.
