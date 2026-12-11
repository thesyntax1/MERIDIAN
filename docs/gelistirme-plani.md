# MERIDIAN · Çalışma planı

**Açık ürün hedefi:** [Dokuz hedefin V1 yayın kabulü](ticari-urun-plani.md#v1-yayın-kapısı). Tek mağazalı Trendyol TR denemesi kapalı doğrulamadır; tek platformla genel satışa çıkmayız.

**İlk doğrulama hedefi:** Bir Trendyol TR satıcısının tek mağazasında, TRY cinsinden **üç hakedişi** güvenle inceleyip teslim etmek. Beklenen tutar, platform ekstresi ve bağımsız banka kaydı (veya henüz bulunmadığı) ayrı görülecek. Her açık farkın dayanağı ve sonraki adımı belli olacak. Başarı ölçüsü yeni ekran sayısı değil, bu işin satıcı tarafından doğrulanması ve tekrar kullanılmak istenmesi.

**Bugünkü gerçek:** Kapanış akışı, çevrimdışı kaynak doğrulayıcısı ve özel ortam provası sentetik veride çalışıyor. Gerçek satıcı kabulü ve canlı bağlantı henüz yok; gerçek veri alımı kapalı. Bu plan, [ürün mimarisinin](product-architecture.md) **B · Gerçek kaynak kabulü** aşamasından devam eder.

## Şimdi · Sıradaki tek geliştirme

**Odak Trendyol TR:** V1 için belirlenen Trendyol TR kapsamı kabul edilmeden başka bir platformun bağlayıcısı geliştirmeye alınmaz. Trendyol Global ayrı pazar ve kabul; TR kanıtı Global’i tamamlamaz. Bu odak kararı dokuz hedefi veya 9/9 yayın koşulunu değiştirmez.

**M01’deyiz; M02 şu an başlayabilecek durumda değil.** Kullanıcı, herkese açık ürün sitesinin ve özel müşteri uygulamasının üretimde olmadığını, MERIDIAN’ın kendi banka/tahsilat operasyonunun da hazır olmadığını belirtti. Yalnız Arena geliştirme önizlemesi çalışıyor; bu üretim ortamı değil. Bu nedenle üretime dağıtım, müşteri teması, ücret tahsilatı veya gerçek veri alımı yapılmıyor. Ayrıca yazılı yetkili Trendyol TR satıcısı ve onaylı özel HTTPS/PostgreSQL pilot ortamı yok. Kullanıcı müşteri arayışını teknik hazırlıklar tamamlanana kadar erteledi. M01’deki [Hepsiburada TR sentetik normalleştirme ve hakediş bağı ön hazırlığı](hepsiburada-tr-hazirlik.md) çevrimdışı sürüyor; ortak defterde kaynak dağıtımı, platform ekstresi ve ayrı banka hareketi sentetik modelleniyor, bu API eşlemesi ya da canlı bağlayıcı değil. MERIDIAN’ın kendi tahsilatı, M02’de gereken satıcının bağımsız banka kanıtından ayrıdır; ikisi de şu anda hazır sayılmaz. [M02 geçiş kartı](pilot-m02-gecis.md) ve [dokuz hedefin ürün planı](ticari-urun-plani.md) kapalı doğrulama koşullarını değiştirmez.

**T01 sentetik olarak tamamlandı.** [Satış ekstresi provası](trendyol-satis-ekstresi.md) `npm run -s trendyol:sale-check` ile 2 tekil `Sale` satırının **114.998 kuruş alacağını** ayrı kontrolle doğrular. Birebir tekrarda tutar artmaz, bir kuruş farkı veya eksik sayfa sonucu durdurur. Bu, gerçek ekstre kabulü veya canlı bağlantı değil.

**T02 sentetik olarak tamamlandı.** [Sipariş kalemi provası](trendyol-siparis-kalemi.md) `npm run -s trendyol:order-check` ile **1 paket, 2 kalem, 5 adet** doğrular. Yanlış hesap, eksik/tekrar kalem ve toplamı değiştirmeyen kalem-adet takası durur. T01 örnek satırı pakete işaret eder; iki kalemden birine kesin tutar atanmaz.

**T03 sentetik olarak tamamlandı.** [İade talebi provası](trendyol-iade-talebi.md) `npm run -s trendyol:claim-check` ile bir örnek talepte 3 adetlik sentetik başlangıçtan **2 talep birimini** (`Created` ve `Accepted`) ayrı doğrular. Tarih, talep, sipariş, iade ve giden paket referansları ayrı. Eksik/tekrar birim veya aynı toplamı veren durum takası bloke olur; talep, ödeme kanıtı sayılmaz.

**T04 sentetik olarak tamamlandı.** [Ürün ve stok gözlemi](trendyol-urun-stok.md) `npm run -s trendyol:inventory-check` ile seçili varyantın **açık `0` stok** değerini ve ayrı okuma/değişiklik zamanını doğrular. Eksik kaynakta gözlem üretilmez. Tek varyant tüm katalog, depo, fiyat veya anlık stok kanıtı değil.

**T05 sentetik olarak tamamlandı.** [Finansal iade ekstresi provası](trendyol-iade-ekstresi.md) `npm run -s trendyol:return-check` ile bir `Return` hareketinin **18.749 kuruş borç** ve **−18.749 kuruş ekstre etkisini** doğrular. Kimlik, kesin işlem anı, tutar ve yön ayrı kontrol edilir; eksik alan ve bir kuruş fark durur. Resmî tablo borç yönünü gösterir ama tam bir `Return` JSON örneği sunmaz; dar sentetik biçim gerçek ekstre kabulü, iade ödemesi veya banka kanıtı değildir.

**T06 sentetik eşleştirme tamamlandı; gerçek satır eşlemesi henüz doğrulanmadı.** [Platform hizmet bedeli provası](trendyol-platform-hizmet-bedeli.md) `npm run -s trendyol:service-fee-check` ile belgeli `otherfinancials` filtresi, ayrı sentetik panel sınıfı, hareket kimliği ve işlem anı üzerinden **8.347 kuruş borç / açık 0 alacak** değerini kontrol eder. Sadece sorgu filtresinden yanıt türü çıkarılmaz. Yetkili ham yanıt ve panel/fatura eşleşmesi olmadan gerçek hizmet bedeli, KDV, hakediş veya banka kanıtı oluşmaz.

**T07 sentetik olarak tamamlandı.** [İki sayfalı satış ekstresi](trendyol-satis-ekstresi-sayfalari.md) `npm run -s trendyol:sale-pages-check` ile **500 + 1 tekil hareketin 628.437 kuruş alacağını** aynı yerel kesime ve bağımsız satır kontrolüne bağlar. Eksik/tekrar sayfa, değişmiş bayt, iki sayfada aynı hareket veya toplamı değiştirmeyen satır farkı sonucu kapatır. T01 fişi değişmez; gerçek sağlayıcı tamlığı kanıtlanmadı.

**T08 sentetik olarak tamamlandı.** [Satış ekstresini yeniden okuma](trendyol-satis-ekstresi-yeniden-okuma.md) `npm run -s trendyol:sale-reread-check` ile aynı satıcı ve işlem penceresinin ayrı ayrı kontrol edilmiş iki kesimini karşılaştırır: **501 → 502 hareket, +3.742 kuruş satış alacağı**. T07 fişi değişmez. Birebir tekrar ve yalnız sayfa değişikliği fark yaratmaz; kaybolan veya değişen kimlik ve dayanaklar incelemeye kalır. İkinci kesimde gözlenmesi, sağlayıcının ekleme anını veya banka hareketini kanıtlamaz.

**T09 sentetik olarak tamamlandı.** [Kısmi iptal sonrası yeni paket](trendyol-kismi-iptal-paketi.md) `npm run -s trendyol:order-cancel-check` ile ilk paketi, devreden çıkan `Cancelled` kaydını ve `createdBy: "cancel"` ile oluşan yeni paketi ayrı gösterir: **8 ilk adet = 5 kalan + 3 iptal**. Açık köken bağı ve bağımsız kalem eşlemesi yoksa sonuç bloke olur. Eski paket iki kez sayılmaz; bu, teslimat veya para iadesi kanıtı değil.

**T10 sentetik olarak tamamlandı.** [İptalsiz paket bölünmesi](trendyol-iptalsiz-paket-bolunmesi.md) `npm run -s trendyol:order-split-check` ile bir `UnPacked` kökenin iki `split` paketine **9 = 4 + 5 adet** dağıldığını doğrular. Kalem bazında köken ve dağılım kontrolü ayrı; eksik yeni paket veya toplamı değiştirmeyen adet farkı sonucu kapatır. Eski paket tekrar sayılmaz, iptal ya da finans hareketi çıkmaz.

**T11 sentetik olarak tamamlandı.** [Aynı varyantın yeni stok gözlemi](trendyol-stok-yeniden-okuma.md) `npm run -s trendyol:inventory-reread-check` ile aynı satıcı ve varyantın iki bağlı, bağımsız kontrollü T04 kesimini karşılaştırır: **0 → 7 adet**. İlk fiş değişmez. Daha geç okuma ve kaynak değişiklik zamanı ayrı; birebir tekrar yeni gözlem değil, eksik veya çelişkili ikinci okumayla yeni adet yayımlanmaz. Fark fizikî stok girişi ya da bugünkü adet değildir.

**T12 sentetik olarak tamamlandı.** [Aynı ürünün iki varyantı](trendyol-iki-varyant-stok.md) `npm run -s trendyol:inventory-variants-check` ile tek üründe **0 ve 12 adedi** iki ayrı kimlik-barkod çifti ve bağımsız kontrolle doğrular. Toplamı değiştirmeyen adet takası, yinelenen kimlik veya eksik varyant sonucu kapatır. Sıra ve ortak stok kodu eşleme anahtarı değil; tüm katalog, fiyat veya güncel stok kabulü yok.

**T13 sentetik olarak tamamlandı.** [İki varyantın ikinci stok okuması](trendyol-iki-varyant-yeniden-okuma.md) `npm run -s trendyol:inventory-variants-reread-check` ile iki bağımsız kontrollü T12 kesiminde aynı varyant çiftlerini sıra değişse de eşler: **0 → 0** ve **12 → 7 adet**. İlk fiş değişmez; −5 yalnız gözlem farkı. Birebir tekrar, eksik veya karışmış ikinci kesim yeni stok değeri üretmez.

**T14 sentetik olarak tamamlandı.** [İki üründe ortak stok kodu](trendyol-iki-urun-ortak-stok-kodu.md) `npm run -s trendyol:inventory-products-check` ile aynı kodlu iki ürünü **0 ve 9 adet** olarak ayrı doğrular. Her kontrol kendi ürün/varyant/barkod bağına gider. Adet takası, yanlış üst ürün ve eksik kayıt sonucu kapatır; ortak kod veya toplam eşleme anahtarı değil.

**T15 sentetik olarak tamamlandı.** [İki sayfada ortak stok kodu](trendyol-iki-stok-sayfasi.md) `npm run -s trendyol:inventory-pages-check` ile T14’teki **0 ve 9 adedi** tek yerel kesime bağlı iki sayfada ayrı kontrol eder. Eksik ya da yinelenen sayfa, sayfalar arasında tekrar ürün ve yanlış adet kısmi fiş bırakmaz. T14 fişi değişmez; sağlayıcı sayfalama garantisi veya katalog tamlığı kanıtlanmaz.

**T16 sentetik olarak tamamlandı.** [İki stok sayfasını yeniden okuma](trendyol-iki-stok-sayfasi-yeniden-okuma.md) `npm run -s trendyol:inventory-pages-reread-check` ile iki tam, bağımsız kontrollü T15 kesiminde aynı ürünleri sayfa ve kontrol sırası değişse de eşleştirir: **0 → 0** ve **9 → 4 adet**. Birebir tekrar yeni gözlem sayılmaz; eksik veya çelişkili kesim kısmi karşılaştırma üretmez. İlk T15 fişi değişmez; −5 yalnız bildirim farkı, stok hareketi değil.

**M01 · Yerel kabul kontrolü sağlamlaştırıldı.** [Satıcı kabul paketi](seller-acceptance.md#kendi-cihazınızda-hazırlayın), çelişkili yinelenen JSON alanlarını ve tam kuruşa yuvarlanabilen kesirli kontrol sayılarını fiş üretmeden reddeder. Geçerli sentetik fiş aynı; gerçek kabul veya veri alımı açılmadı.

**M01 · Sentetik durdurma provası.** [`pilot:rehearse`](private-pilot-rehearsal.md#neyi-doğruluyor) geçerli oturum ve önceden doğrulanmış aktarımın kapalı modda reddedildiğini, geçici ortam yeniden açıldığında defterin ilerlemediğini sınar. Bu prova gerçek ortam onayı veya oturum iptali değildir.

**M01 · Sentetik dönüşte eski erişim taşınmıyor.** [Yedekten dönüş provası](private-pilot-rehearsal.md#neyi-doğruluyor) yedek öncesinde çalışan oturumu ve kullanılmamış daveti reddeder; izinli yeni girişte sabit rapor ve CSV aynı kalır. Hesap silme, gerçek yedek veya ortam onayı değildir.

**M01 · Tek hesap askısı sentetik olarak doğrulandı.** [Şema 11 ve operatör akışı](customer-access.md), üçüncü hesabın iki oturumunu, iki giriş yolunu ve onaylanmış ama uygulanmamış aktarımını kapatır. Yanlış seçim işlemi başlatmaz; iki kontrol hesabı ve finansal kanıt değişmez. Askı uygulama yeniden başlatıldığında ve askı sonrası yedekten ayrı kümeye dönüldüğünde kalır. M02 için gerçek ortam erişim ve geri dönüş kabulü hâlâ bekliyor.

**M01 · Askıdan önceki arşiv dönüşü sentetikte sınandı.** [Kapalı dönüş provasında](private-pilot-rehearsal.md#neyi-doğruluyor) boş oturum ve davet tabloları tek başına yeterli sayılmadı. Ayrı tutulan tam askı kararı ve yeni hedef teyidiyle işlem tamamlanmadan uygulama başlatılmadı. Eski ve yeni kesimde aynı sabit kanıt doğrulandı. Gerçek ortamda işletim ve ikinci kişi onayı hâlâ ayrı.

**M01 · Seçili alanın kaldırılması ve saklanan kopyalar sentetikte ayrıldı.** [Veri yaşam döngüsü provası](pilot-veri-yasam-dongusu.md) geçici kopyada 25 seçili satırı kaldırdı; diğer iki alanın sabit raporu ve CSV’si değişmedi. Eski arşiv ve verilmiş rapor bu işlemle silinmedi. Gerçek iade, saklama süreleri ve silme kanıtı M02’de ayrı onay ister.

**M01 · Silmeden sonra geri dönüş sentetik olarak sınandı.** [Ayrı silme kaydı](pilot-veri-yasam-dongusu.md#silmeden-sonra-arşivden-geri-dönüş) eksik veya yanlışsa, askı işareti olsa bile geri yüklenen kopya açılmaz. Doğru kesim ve yeni hedef teyidiyle 5 arşiv satırı çevrimdışı kaldırıldı; iki kontrol alanının raporu değişmedi. Gerçek saklama, geri dönüş ve ikinci kişi onayı ayrı kalır.

**M01 · Sınırlı finansal iade sentetik olarak doğrulandı.** [Dört CSV’lik iade](pilot-veri-yasam-dongusu.md#sınırlı-finansal-iade) tek çalışma alanı ve sabit v1 kesiminde iki banka gözlemini ve bir bekleyeni ayırır. Kaynak kapandıktan sonra dayanak tutarları ve ayrı teslim özeti doğrulanır; yanlış alan veya sürüm kabul edilmez. Bu, gerçek yetki veya tam iade değildir.

**M01 · İlk teslim özeti çevrimdışı karşılaştırılabiliyor.** [`ledger:delivery-check`](seller-acceptance.md#indirilen-hakediş-özetini-karşılaştırın) kabul paketindeki aynı üç hakedişle uygulamadan indirilen özeti kıyaslar. Tutarlar aynı olsa bile yanlış sürüm reddedilir. Bu M02’de ilk teslimi kontrol etmeyi kolaylaştırır; gerçek mağaza veya ortam onayı vermez.

**M01 · Hepsiburada TR sentetik ön hazırlığı başladı.** [Yerel preflight](hepsiburada-tr-hazirlik.md) iki sipariş kalemi, bir kısmi iade, iki kesinti ve bir ekstre sınıfı kaydını ortak normalleştirilmiş biçimde sınar; dört grup kontrolüne ek altı satır/kuruş pimi, toplamı bozmayan iki satır farkını da durdurur. Ham sağlayıcı alanı, API, gerçek mağaza veya banka kanıtı değildir; `authorizesIntake: false`.

**M01 · Ayrı Hepsiburada payout provası da sentetikte tamamlandı.** Altı-faktalı kaynak-intake örneğine bağlanmayan ortak defter paketi **21 olay pimini** ve **29 toplu kontrolü** doğrular. `HB-PAYOUT-A` için 6.500 kuruş banka toplamı iki sentetik transferde (2.500 + 4.000) ayrı gösterilir; payout B tek transfer, C ise banka hareketi yok/`null`. Net toplamı değiştirmeyen ekstre satır kaydırması, satır pimleri ve `line_review` kontrolü yenilense de bloklanır. 12 Kasım dahil erken kesim, tüm 21 paketi pimli tutarken daha sonraki banka satırlarını dışarıda bırakır ve banka tutarını `null` korur. Fiş yerel dosya-satır izini verir; bu, gerçek sağlayıcı davranışı, ham dosya eşlemesi veya M02 kabulü değildir.

**Müşteri arayışı kullanıcı isteğiyle ertelendi.** Bu M01 teknik hazırlığını durdurmuyor; şu anda aday araştırması veya temas yapılmıyor. Gerçek kayıt, izin ve satıcı kabulü olmadan M02 kapısı yine bekler.

## Sonraki sıra · Takvime değil kanıta bağlı

| Sıra | Çıktı | Ne olmadan ilerlemiyoruz? |
| --- | --- | --- |
| **M02 · Kapalı doğrulama** | Tek mağaza, iki banka kaydı olan ve bir bekleyen hakedişin ilk teslimi. | Önce [yazılı kapsam ve veri yetkisi](pilot-guvenli-teslim.md), ayrı onaylı ortamda [kapalı ön kontrol](pilot-devreye-alma.md), erişim, geri dönüş ve saklama/silme provası. Sonra [bağımsız satıcı kabulü](seller-acceptance.md): aynı kesimde tutarlar kuruşuna uyar, bekleyene sıfır yazılmaz, açıklanamayan fark açık kalır. Önizleme teslim ortamı değildir. |
| **M03 · Tekrarlanan kapanış** | Aynı iş ikinci kez yapılır; önceki ve yeni süre, açık kalan iş ve tekrar kullanım isteği kaydedilir. | Tekrar edilmezse önce nedenini öğren. Kendi mağazandaki prova süre/doğruluk kanıtıdır, müşteri geliri değildir. [Ücretli pilot denemesi](pilot-satis-baslangic.md) ayrı karardır; açık ürün veya geliştirme şartı değil. |
| **M04 · İlk gerçek okuma provası** | İhtiyaç kanıtlanan tek kaynak için, önce Trendyol TR’de kapalı ortamda resmî salt okunur bağlantı. Sipariş/iade ve finans kapsamı ayrı ayrı doğrulanır. | Sağlayıcı ve satıcı yetkisi, bağımsız kaynak toplamı, tekrar alım, eksik sayfa/geç kayıt ve yetki iptali sınanır. Test edilmemiş bir yetenek canlı destek diye sunulmaz; fiyat, stok veya iade yazılmaz. |
| **M05 · Çok mağaza ve dokuz hedef** | Önce Trendyol TR kapsamı tamamlanır ve ayrı mağaza/çalışma alanı sınırı sınanır. Ardından sıradaki **tek** platform/pazar seçilir. Talep, yetkili satıcı ve resmî salt okunur erişim varsa ilk değerlendirilecek aday **Hepsiburada TR**’dir; sağlayıcıya özgü bağlayıcı henüz seçilmiş veya başlatılmış değildir. [M01 sentetik ön hazırlığı](hepsiburada-tr-hazirlik.md) yalnız ortak normalleştirilmiş biçimi sınar. | [Trendyol TR geçiş koşulu](#trendyol-tr-ne-zaman-tamam) ve ikinci mağaza/çalışma alanı izolasyonu kanıtlanmadan başka platforma geçilmez. Global ve çok pazarlı Amazon’da özgün para birimi, kur ve banka kanıtı ayrı doğrulanır. |
| **M06 · V1 kararı** | İlan edilecek kapsamda dokuz hedef de kabul edilmiş, ortak akış ve işletim provası geçmiş. | [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) eksikse açık kayıt ve genel satış bekler. |

**V1 sağlayıcı bağlayıcı hedefleri (henüz aktif değil):** Trendyol Global, Hepsiburada, Amazon, n11, Pazarama, ikas, Shopify ve WooCommerce [kalıcı ürün kapsamında](kanal-entegrasyonlari.md). Sıraları, izinli mağaza ve tekrar eden müşteri ihtiyacıyla belirlenir. Yeni genel paneller, AI analisti ve otomatik fiyat/stok değişikliği şu an çalışılacak iş değil. [MERIDIAN’ın kendi tahsilatı](ticari-urun-plani.md#meridianın-kendi-tahsilatı) ayrı iş; Creem aday olarak not edildi, entegrasyon başlamadı.

## Trendyol TR ne zaman tamam?

T01–T16 dar sentetik denemeler; üç hakedişlik kapalı pilot da ilk gerçek kanıttır, tüm Trendyol TR desteği değil. Başka platform geliştirmesine geçmek için:

1. **Sipariş ve iade, ürün ve stok:** Satış kalemi, kısmi iade/iptal ve doğru varyant/stok kesimi aynı mağaza ve dönemin yetkili kaynağıyla uyuşur.
2. **Para hareketi:** Komisyon, ekstre ve hakediş kaynağı ayrı görülür. Banka dayanaklı örnek eşleştirilir; banka kaydı bekleyen ödeme açık kalır. Bir tutardan belge/satıra inilir; bilinmeyen gider veya tutar sıfır sayılmaz.
3. **Güvenli ve tekrarlanabilir kullanım:** Okuma/aktarım, tekrar, eksik sayfa, yetki iptali, ayrı mağaza sınırı ve geri dönüş sınanır. İlan edilecek Trendyol TR kapsamı gerçek yetkili mağaza verisinde [kabul ölçütlerini](ticari-urun-plani.md#hedef-başına-kabul-ölçütleri) geçer. Fiyat/stok yazma ve bütün Trendyol servisleri V1 için şart değil.

## Hepsiburada’ya ne zaman geçiyoruz?

**Takvim tarihi yok; resmî Hepsiburada bağlayıcısı M05 kapısında.** M02 için yazılı kapsamlı Trendyol TR satıcısı ve ayrı onaylı ortam henüz doğrulanmadı. Kullanıcı müşteri arayışını teknik hazırlık bitene kadar erteledi. Bu isteğe uygun olarak M01’de yalnız sentetik/çevrimdışı Hepsiburada normalleştirme provası başladı; API, ham dosya eşlemesi ve gerçek veri alımı başlamadı.

Sıra: **M02** gerçek, bağımsız Trendyol TR kabulü (tek mağaza, TRY, aynı kesimde iki banka dayanaklı ve bir bekleyen hakediş) → **M03** tekrarlanan kapanış → **M04** yetkili resmî salt okunur Trendyol okuması → ilan edilecek Trendyol TR V1 kapsamının karara bağlanması ve **ikinci mağaza/çalışma alanı izolasyonunun kanıtı** → **M05** tek yeni platformun seçimi. M05’te Hepsiburada TR ilk değerlendirilecek adaydır; ancak satıcı talebi, yetkili satıcı ve resmî salt okunur erişim yolu bulunursa başlanır. Bunlardan biri yoksa sırayı veya tarihi varsaymayız.

M05 başlarsa ilk kapsam dar tutulur: satış kalemleri, kısmi iadeler, komisyon/kesintiler ve ödeme dayanakları; her biri bağımsız toplamla doğrulanır. Yazma işlemi ve genel yayın yoktur. **9/9, genel V1 yayın kapısıdır; ikinci platform geliştirmesini başlatma şartı değildir.** M02’ye ilerlemek için sohbete yalnız aday durumu (`aday yok`, `görüşme aşaması`, `yazılı kapsam hazır`) yeterlidir; mağaza adı, kayıt, belge veya erişim sırrı göndermeyin.

## Özellik ekleme kuralı

**Yeni modül değil, mevcut uçtan uca akışı tamamlama.** Satıcı veri alabilmeli, kâr/hakediş/stok durumunu okuyabilmeli, bir farkın kaynağını ve sonraki adımı bulabilmeli. Önce bu akışı engelleyen veri, kullanım ve işletim boşlukları giderilir; yeni analiz ekranları veya otomasyon ancak ölçülen bir ihtiyaçla gündeme gelir.

- **Aynı anda bir geliştirme işi.** Bir fikri kaybetmemek için listeye yaz; aktif işe yalnız mevcut pilotu açıyorsa, tekrarlanan işi ölçülebilir azaltıyorsa veya finans/güvenlik hatasını önlüyorsa al. Diğerleri bekler.
- **Bir kart, bir kabul testi.** `Kimin hangi işini çözüyor? · Bu hafta niye? · Bittiğini hangi örnekte nasıl göreceğiz?` Cevap yoksa kart başlamaz. Birkaç günlük işe sığmıyorsa önce en küçük kanıtlanabilir parçayı ayır.
- **Bitti ≠ canlı.** Sentetik test, hata/replay kontrolü ve açık veri sınırı geliştirme işini bitirir. Gerçek veri, ayrıca yetkili ortam ve bağımsız kabul ister. `PAID` banka değildir; eksik tutar sıfır değildir. Yanlış tutar veya erişim şüphesinde yayın durur.
- **Haftalık 15 dakika:** Bir ilerleme kanıtına, bir en büyük engele ve tek sonraki işe bak. Kullanıldığı kanıtlanan bir özelliğe yenisini ekleyebilirsin; sorun bulunmadıysa sırf geliştirme yapmak için yeni modül açma.

**T16 tamamlandı; M01 Hepsiburada TR sentetik/çevrimdışı hazırlığı sürüyor.** Altı-kayıtlı intake fixture’ı ile ayrı **21 olay pimli / 29 kontrollü** payout fixture’ı otomatik birleştirilmedi. Payout örneğinde A’nın iki banka transferi ayrı izlenir; payout C’nin banka tutarı `null` kalır. Bu alt işler M02 kabulü değildir. Kullanıcı müşteri arayışını teknik hazırlık bitene kadar erteledi; şu an temas veya veri toplama yok. Gerçek Hepsiburada alan eşlemesi/bağlayıcısı için resmî sözleşme ve M05 kapısı, gerçek veri için de M02 yetki/ortam/kabul şartları değişmez; **9/9 genel yayın kapısı sentetik geliştirmeyi başlatma şartı değildir.**
