# Büyüme masaları · MERIDIAN v0.14

**Pazar açılımına geçiş (v0.24):** Ürün portföyünde bir kanal–SKU dayanağı seçin ve **Pazar açılımında maliyeti incele** bağlantısını açın. Aynı sabit kesimde satışa bağlı ürün maliyeti okunur; eksik maliyet aktarılmaz. [Maliyet köprüsü ve lansman hazırlığı](pazar-acilimi.md).

Ürün Portföyü, Sepet Laboratuvarı ve Maliyet Tamamlama **aynı finans defterini** kullanır. Genel bakışın eski satış CSV’siyle birleştirme, stok hareketi, mağazaya fiyat yazma veya otomatik kampanya yoktur. Kayıtlı sonuç, tam net kâr değildir.

## Başlangıç

- Sol menü **Büyüme** altında üç masa, genel bakışta **Büyüme masaları** ve `Ctrl/⌘+K` araması vardır. Sipariş zekâsından sepetlere, finans defterinden maliyet kuyruğuna geçebilirsiniz. Geçerli özel kapsam 90 günü aşmıyorsa taşınır. Örnek defterler birbirine bağlanmaz.
- Giriş yoksa örnek açılır. Özel alanda boş defter örnek toplamlarla doldurulmaz. **Örnek masayı aç** ve `?demo=1` iki sürümlü sentetik ürün/sepet defterine aittir; diğer demo sayfalarından ve özel alandan ayrıdır.
- **Tarih, kanal ve sürüm** en çok 90 günlük dahil sınırlar alır. Girişte son kaynak günüyle biten 14 gün: portföyde kârı etkileyen hareket, sepet ve maliyet kuyruğunda satış günü. Başlangıç ve kesim, kaynak tamlığını kanıtlamaz. **Kapsamı sabitle** ile eski sürümde aynı rapora dönebilirsiniz. Özel URL yetki vermez.
- **Büyüme CSV** tam filtrelenmiş, sayfadan bağımsız UTF‑8 rapordur. Seçtiğiniz ürün/çift dayanakları ayrıca rapora girer. Bu, finans defterine yüklenebilen gider şablonu değildir.

## Ürün Portföyü — ABC ve satış yoğunlaşması

`/urun-portfoyu?demo=1`

1. Her **kanal + SKU** ayrı kimliktir. ABC’ye giren tutar **brüt satış eksi satıcı indirimi**, iadeden öncedir. Pozitif tutarlar azalan sırada paylaştırılır. Bir ürünün önündeki birikim %80’e gelmediyse A, %95’e gelmediyse B, sonrası C. Eşit tutarlar eşik geçerken bölünmez ve aynı sıra numarasını alır. Bedelsiz satış veya yalnız iade/gider hareketi **Satış payı yok** sınıfındadır; sıfır kâr varsayılmaz.
2. Satış payı, birikim, adet ve kayıtlı sonuç farklı sütunlardır. Kayıtlı sonuç işlem tarihine göre iade ve bağlı giderleri içerir; maliyet eksikse **parçalı**. Ürüne atanmamış gider ürünlere tahminen bölünmez. Ürün toplamı eksi atanmamış gider, defterin dönem sonucuyla eşleşir.
3. Sınıf, arama ve sıralama yalnız listeyi değiştirir. Ürünü açınca dosya/kayıt/sürüm ile hareket kanıtı, sepet araması, satış maliyeti kuyruğu, özel alanda mevcut Ürün Kararları ve sipariş bağlantısı bulunur.

**Örnek v2, 5–18 Kasım 2026:** ilk üç kanal–SKU, ₺9.663,00 indirim sonrası satışın **%67,9**’unu taşır. A 5 SKU / ₺7.890,00, B 3 / ₺1.380,00, C 4 / ₺393,00. ₺4.696,70 ürün sonucu − ₺25,00 atanmamış gider = **₺4.671,70** kayıtlı dönem sonucu; maliyet kapsamı eksik. Aynı `SKU-G01`, Trendyol’da Kamp Termosu, Hepsiburada’da Ofis Termosu; birleştirilmez.

## Sepet Laboratuvarı — Sipariş sayısı ve iki yönlü oran

`/sepet-laboratuvari?demo=1`

- Satış anındaki kayıtlı **kanal + sipariş** sepetleri. Aynı SKU’nun tekrarlı satırı/adedi çifti ikinci kez saydırmaz. Tek SKU’lu sipariş de kanal paydasına girer. İade veya sonradan eklenen maliyet, görülen satın alma sepetini yeniden yazmaz. Hiç müşteri, kişi veya davranış profili kullanılmaz.
- Bilinen satış satırları tarih sınırını aşan sepet kısaltılmaz; tamamı dışarıda. 20’den fazla farklı SKU’lu sepet de çıkarılır. Her iki dışlama sayısı görünür. Liste en az 2/3/5/10 ortak sipariş, ürün araması, ortak sayıya veya katsayıya göre sıra sunar.
- Ortak pay `A ve B / kanal siparişi`. Yönlü oran `A ve B / A` ile `A ve B / B` ayrıdır. Katsayı, yönlü oranın diğer ürünün kanal geneline oranı; `ortak × kanal / (A × B)`. Kanalda 20’den az sipariş veya çiftte 5’ten az ortak sipariş **Küçük örnek** diye işaretlenir. Bu sayı nedensellik, kampanya önerisi veya tahmin değildir.
- Çiftin siparişlerini açın; her kayıtta bağlı iki SKU’nun dosya, kayıt, sürüm ve adet kanıtı vardır. Sipariş başına ekranda en çok 12 bağlı satır; tüm bağlı satırlar CSV’de. Özel alanda tam sipariş dayanağına geçebilirsiniz.

**Örnek:** 22 uygun sepetin 14’ü çok SKU’lu, 1 sepet tarih sınırını aşıyor. Trendyol’da **Kamp Termosu + Termos Kılıfı** 12 siparişin 4’ünde beraber. Termos olan 7 siparişin **%57,1**’inde kılıf var; kılıfın kanal tabanı 5/12 (**%41,7**). Ters yönde **%80,0** ve katsayı **1,37×**. `G-701` iki termos satırı içerse de bir kez sayılır; aynı Hepsiburada kimliği başka sepet.

## Maliyet Tamamlama — Önce etkisini doğrulayın

`/maliyet-tamamlama?demo=1`

1. Sadece seçili günlerde **satışı olan kalemler** kuyruktadır. Üç durum: bu defter sürümünde hiç maliyet yok; ilk maliyet kesimden sonra; kesimde en az bir maliyet kaydı var. **0,00** açık kaynak kaydı kapsama girer. Kayıt varlığı gerçek tutarın tam olduğunu kanıtlamaz. Geç maliyet satırı tekrar eklenemez.
2. Güncel defterden bir belgeye ait en fazla 12 açık kalemi taslağa alın. Belgenin kendisi uygulamaya yüklenmez; müşteri bilgisi taşımayan 1–40 karakterlik referansı kullanın. Her satış kalemine **toplam** gerçek maliyet (birim değil) ve gider günü girin. Virgül veya nokta ondalık ayracı, binlik ayracı yok. Belgeli sıfır yazılmalıdır; boş değer geçersizdir. Tarih satıştan önce, kapsamın son gününden sonra veya İstanbul’da bugünden sonra olamaz.
3. **Maliyet ön izlemesi** tutarı, eksik maliyet kapsamını ve kayıtlı dönem sonucunu önce/sonra gösterir. Taslak sekmede ve aynı kesimde kalır; liste filtresi taslağı silmez. Tarih/kanal/sürüm değişikliği veya sayfayı kapatma taslağı kapatır. Yerel depoya yazılmaz.
4. Örnekte adım burada biter. Özel alanda açık onayla **Maliyetleri deftere kaydet**; bu, kaynak belge referansıyla `cogs` / `external` kayıtları içeren tek yeni sürüm yazar. Stok, nakit, banka, ekstre, satış ve hakediş ödeme talimatı yazılmaz. İşlem arasında defter güncellenirse güncel kuyruğu yeniden açın; otomatik yeniden onay yok. Sürüm farkı ve yeni kuyruk doğrudan açılabilir.

**Örnek v2:** 40 satış kalemi, 37’si kesimde maliyetli, 2 kayıtsız ve 1’i kesim sonrası. `T-G-710-1` ve `W-G-902-1` için örnek **₺114,00 + ₺126,00** ön izlemesi, kayıtlı sonucu **₺4.671,70 → ₺4.431,70** gösterir. **−₺240,00** gerçekleşmiş maliyet olarak onaylanmadığı sürece taslaktır. `T-G-712-1` 19 Kasım maliyeti nedeniyle taslağa alınamaz.

## Uygulama sözleşmesi

- `GROWTH-TRY-1`: `GET /api/workspace/ledger/growth?view=portfolio|baskets|costs`. Defter sürümü ve iş günü penceresi tek tutarlı okuma anından. Filtre veya CSV için `version`, `from`, `to`, `channel` birlikte zorunlu. Aynı çalışma alanının doğrulanmış oturumu ve başlığı gerekir. Yanıtlar `private, no-store`.
- `COGS-TRY-1`: aynı yola yalnız aynı kökenden, 12.000 bayt altı `preview` / `commit`. Belge, seçili sürüm, kapsam, çalışma alanı, kaynak kimlikleri, günler ve tutarlardan sunucuda bağlanan ön izleme parmak izi. Gerekli onay ve güncel sürüm ikinci kez kontrol edilir. Normal defter yazarının aynı kilit ve sürüm kontrolünden geçer; paralel aktarım eski ön izlemeyi geçersiz kılar. Başarılı kayıt onayı yolda kaybolursa güncel sürümün kaynaklarını kontrol edin; tekrar aynı maliyet üretilmez.
- Şema değişikliği yok. Scope, kuruş, eşiğin sınırı, sıfır/kayıtsız ayrımı, veri izolasyonu, geç kayıt ve eşzamanlı onay testleri `npm test` içindedir. Gerçek satıcı verisi, maliyet doğruluğu ve pazarlama etkisi sentetik örnekle doğrulanmış sayılmaz.
