# Planlama masaları · MERIDIAN v0.15

**Planlama** bölümündeki üç masa, Büyüme masalarıyla aynı finans defterini okur. Genel bakışın satış CSV’siyle birleştirme, mağazaya fiyat gönderme, stok ayırma, ödeme, reklam ya da defter yazma yoktur. Girişsiz örnek, Büyüme masalarındaki iki sürümlü sentetik ürün defteridir. Özel alan boşsa örnek tutar gösterilmez.

## Kullanım

- Genel bakıştan **Planlama masaları** veya sol menü **Planlama**; `Ctrl/⌘+K` ile `satış ritmi`, `paket`, `hedef pusulası`. Ürün Portföyü’nün açık SKU dayanağından ritme; Sepet Laboratuvarı’nın açık çift dayanağından **Çifti paket olarak modelle** bağlantısına geçin. Bağlantılar aynı defter sürümü ve kanalı korur.
- **Tarih, kanal ve sürüm**: 1–90 takvim günü. Satış Ritmi ve Paket Planlayıcı varsayılan son satış gününde biten 14 günü açar. Hedef Pusulası son kayıtlı sonuç hareketi (yoksa İstanbul iş günü) üzerinden ilgili takvim ayını açar. Örneğin iş günü 18 Kasım 2026’dır. Varsayılan kaynak günü veri tamlığını kanıtlamaz.
- **Kapsamı sabitle** seçimi URL’ye geçirir; özel bağlantı yetki vermez. **Dayanak CSV** filtreli takvim/ürün tabanını ve seçili gün veya çiftin tüm dayanak satırlarını içerir. Ekranda dayanak sayfası 10 satır; sayfalamak CSV’yi değiştirmez. Paket ve hedef girdileri URL’de veya tarayıcı deposunda tutulmaz: **Taslak CSV** açıkça indirilir, geçmiş kayıt raporundan ayrı bir dosyadır. Başka tarihe, kanala, kesime, çifte veya sürüme geçince yeniden hesaplayın.

## Satış Ritmi · hangi günlerde kayıt yoğunlaşıyor?

`/satis-ritmi?demo=1`

1. Pazartesi başlayan ısı takviminde **Satılan adet**, **İndirim sonrası satış** (iade öncesi) veya **Sipariş** seçin. Bir hücreyi açınca o günün satırları, dosyası, kayıt numarası, defter sürümü ve özel alandaki sipariş bağlantıları görünür. İade/gider/banka hareketi satış gününe eklenmez.
2. Sipariş anahtarı **kanal + sipariş**; aynı SKU ya da sipariş satırları tekil sayıyı artırmaz. Bir siparişin farklı günlere ait satış satırı varsa ilgili her gün bir kere görünür; dönem toplamı o siparişi bir kere sayar, günlük toplamların toplamı değildir.
3. Tek kanal seçip SKU yazın. **Satış kaydı yok** ile **kanalın başka ürünlerinin kaydı var** ayrı; ikisi de o SKU için sıfır talep kanıtı değildir. Gerçek bedelsiz satır ise satış kaydı ve **₺0,00** gösterir. Tüm kanallar seçiliyken bir günün kaydı bütün kanalların kaynağı gönderdiğini kanıtlamaz.
4. Haftanın günü ortalaması, sadece ilgili ölçüsü kayıtlı günlerden oluşur; paydayı `gözlenen / takvimde mümkün` olarak görün. Bu, stok veya talep tahmini değildir.

**Örnek 5–18 Kasım v2:** 40 satır → 41 adet ve 23 farklı kanal–sipariş. İndirim sonrası satış **₺9.663,00**. Perşembe **4,5 adet** ortalama (2/2 kayıtlı gün). Hepsiburada `SKU-G00` Hediye Klips, 15 Kasım’da **₺0,00**; 5 Kasım’da başka ürün var, 6 Kasım’da kanal satışı yok.

## Paket Planlayıcı · indirim ve yeni sipariş sınırı

`/paket-planlayici?demo=1`

- İki farklı, aynı kanalda satışı kaydedilmiş SKU seçin. Gözlenen birim fiyat = `indirim sonrası satış toplamı / adet`. Birim ürün maliyeti = `kesime kadar tüm bağlı COGS / adet`; bir satışın kaydı bile eksikse birim maliyet verilmez. 0 maliyet geçerli kaynak kaydıdır. Bu değerler liste fiyatı veya gelecekteki maliyet değildir; **Gözlenen değerleri al** ancak açık seçimle doldurur. Özel varsayımlar başlangıçta boştur.
- A ve B adedi, ayrı fiyatlar ve birim maliyetler; paket fiyatı, komisyon, aynı sepette ayrı ürün ve paket gideri, paket başına ek iade payı, kampanya sabit gideri, hacim ve **ikame** sayısı. Her iki karşılaştırma **bir sepet**; iki ayrı kargo varsayılmaz. Komisyon oranı %0–50, fiyattan hesaplanır, yarım kuruş yukarı. Gider yoksa açıkça `0`. İade payı sabit varsayım, gerçekleşen iade veya olasılık değil.
- `paket birim katkısı = paket fiyatı − komisyon − ürün maliyetleri − paket sepet gideri − ek iade payı`. `kampanya etkisi = paket sayısı × paket katkısı − ikame sayısı × ayrı sepet katkısı − sabit gider`. İkame, iki ürünü zaten birlikte alacak varsayımsal sipariştir; kalanlar modelde yeni sipariştir, tahmin değildir.
- **Zararsız paket tabanı** ve **istenen birim katkı tabanı** ayrı, kuruşta en küçük geçerli fiyatlar. Ayrı ürünlerin fiyat toplamı aşılmaz. İstenen katkıya o fiyatta bile ulaşılamıyorsa indirim eşiği **Mümkün değil**. Yeni paket eşiği varsayılan ikame sayısı sabitken hesaplanır; açık pozitif fark ve sıfır/negatif paket katkısında ek paketlerle başabaş yoktur.

**Örnek:** Kamp Termosu **₺470,00 / ₺210,00**, Termos Kılıfı **₺125,00 / ₺44,00** (gözlenen birim fiyat / maliyet). **Örnek varsayımları doldur → Paketi hesapla**: ₺595,00 ayrı toplam, ₺529,00 paket, %10 komisyon; **₺199,10 paket katkısı**, **₺251,50 ayrı sepet katkısı**. 24 paketin 16’sı ikame ve ₺500 sabit giderle **+₺254,40** model etkisi. Başabaş için **7 yeni paket** gerekir; 8 varsayıldı. ₺170,00 istenen birim katkı için **₺496,67** taban, **₺98,33** azami indirim. **İkame değişirse ne olur?** paneli, aynı hacimle tümü yeni olursa **+₺4.278,40**, tümü ikame olursa **−₺1.757,60** gösterir.

## Hedef Pusulası · kalan günlerde ne gerekiyor?

`/hedef-pusulasi?demo=1`

- Dönem başlangıcı ve sonu ile **Gerçekleşen kesimi** ayrıdır. Kesim dahil, dönem içinde ve İstanbul iş gününden ileri olamaz. Net satış ve/veya kayıtlı sonuç için pozitif hedef girin. Net satış **satış − indirim − işaretli iadeler**, kayıtlı sonuç ise defterin işlem günü esaslı kâr köprüsü. Banka, ekstre, rezerv ve mahsup edilen kesinti kâr değildir. Maliyet eksiği varken kayıtlı sonuç görünür, fakat ilerleme oranı, fark ve gereksinim hesaplanmaz.
- `kesime kadar plan = hedef × geçen takvim günü / toplam takvim günü` (en yakın kuruş), `kalan fark = max(0, hedef − kayıtlı)`, `günlük gereksinim = kalan fark / kalan takvim günü` (kuruşa yukarı). Hedefe zaten ulaşıldıysa kalan sıfır; dönem bitti ve hedef eksikse günlük gereksinim yok. Sonuç sadece **kayıtlı** tutarlarla kıyas; kapanış ya da gelecek satış garantisi değil.
- Çizelgede eksik günlerde nokta/çizgi yok, kesim sonrasında sadece plan. Kümülatif sonuç, kayda giren hareketlerin birikimidir. Gider hareketi olan ama satış/iadesi olmayan gün net satışta bilinmez. Gerçek sıfır (örneğin imzalı iadelerin birbirini kapatması) ayrı; kaynak gününe inilebilir.

**Örnek:** 1–30 Kasım, 18 Kasım kesimi. ₺16.000 net satış hedefinde **₺9.828,00 kayıtlı** ve **₺9.600,00 plana düşen**. **+₺228,00** fark; **₺6.172,00** kalan, 12 takvim günü için günde **₺514,34**. Kayıtlı dönem sonucu **₺4.788,20** ama 3 eksik maliyet dayanağı nedeniyle ₺7.500 sonuç hedefine tempo yazılmaz.

## Sözleşme ve doğrulama

- `PLAN-TRY-1`: `GET /api/workspace/ledger/planning?view=rhythm|bundle|goals`. Özel oturum + eşleşen çalışma alanı başlığı, tutarlı salt okunur defter kesimi ve `private, no-store`. Filtre veya CSV için `version`, `from`, `to`, `channel`, hedeflerde ayrıca `through`. Planlama uç noktası yazma işlemi kabul etmez. Sürüm alanı aynı kalır; şema değişikliği yok.
- `PAKET-TRY-1`, `TEMPO-TRY-1`: form girdisi ve model çıktısı sekmeye özeldir. Taslak raporları `assumption`, `modeled`, `sensitivity`, `recorded`, `computed` ve `coverage` türleriyle fiili dayanağı varsayımdan ayırır. Tarih, sürüm, kaynak modu ve pin dışa aktarımda belirtilir; satır metinleri tablo formülleri olarak çalıştırılmaz.
- `npm test` kapsamı: tekil sipariş, kayıtsız/sıfır, ay sınırı, birim maliyet bloke, kuruş eşiği, ikame, geçmiş sürüm ve tenant izolasyonu. Sentetik kontrol; gerçek satıcı talep, fiyat veya hedef doğrulaması değildir.
