# MERIDIAN · Çok kanallı ticari ürün

**Kalıcı ürün kapsamı:** MERIDIAN, Trendyol ile başlayan ama tek pazaryerine bağlı kalmayan ticari karar platformudur. Satıcının pazaryerleri ve kendi mağazalarındaki sipariş, ürün ve finans kanıtını aynı çalışma alanında tutar. İlk doğrulama adımı **tek Trendyol TR mağazası / TRY**; bu sınır ürünün hedefi değildir.

**Bugünkü durum:** Standart Meridian TRY CSV şablonları çalışır (`Trendyol`, `Hepsiburada`, `Web mağazası`). Bunlar kanal etiketleridir; bir mağazaya bağlanmaz ve sağlayıcıdan indirilen ham dosyayı otomatik eşlemez. Trendyol TR’nin pilot akışı sentetik veride doğrulandı; bağımsız gerçek satıcı kabulü henüz yok. Bu sürümde hiçbir platformun canlı bağlantısı yok, gerçek veri kabulü kapalı. [Entegrasyonlar ekranındaki hedefler](/entegrasyonlar#platform-hedefleri) [`lib/platform-targets.ts`](../lib/platform-targets.ts) kataloğundan gelir; katalog bir izin veya CSV şeması değildir.

[Çevrimdışı kaynak paketi](kaynak-paketi.md) dokuz hedef için ortak mağaza/pazar/hesap kimliği, kayıtlara göre tekilleştirme ve ayrı para birimi kontrollerini çalıştırır. Bu **normalize edilmiş veri** sınırıdır; satıcıya bağlanma veya dokuz ham dosya formatını okuma iddiası değildir. Kaynak paketindeki dar sağlayıcı eşlemesi yerel Trendyol TR `payment-order` sayfasıdır. Ayrı [T01 satış ekstresi](trendyol-satis-ekstresi.md), [T02 sipariş kalemi](trendyol-siparis-kalemi.md), [T03 iade talebi](trendyol-iade-talebi.md), [T04 stok gözlemi](trendyol-urun-stok.md), [T05 finansal iade ekstresi](trendyol-iade-ekstresi.md), [T06 platform hizmet bedeli](trendyol-platform-hizmet-bedeli.md), [T07 iki sayfalı satış ekstresi](trendyol-satis-ekstresi-sayfalari.md), [T08 aynı dönemi yeniden okuma](trendyol-satis-ekstresi-yeniden-okuma.md), [T09 kısmi iptal sonrası yeni paket](trendyol-kismi-iptal-paketi.md), [T10 iptalsiz paket bölünmesi](trendyol-iptalsiz-paket-bolunmesi.md), [T11 aynı varyantın yeni stok gözlemi](trendyol-stok-yeniden-okuma.md), [T12 aynı ürünün iki varyantı](trendyol-iki-varyant-stok.md), [T13 iki varyantın ikinci stok okuması](trendyol-iki-varyant-yeniden-okuma.md), [T14 iki üründe ortak stok kodu](trendyol-iki-urun-ortak-stok-kodu.md), [T15 iki stok sayfası](trendyol-iki-stok-sayfasi.md) ve [T16 iki stok sayfasını yeniden okuma](trendyol-iki-stok-sayfasi-yeniden-okuma.md) provaları dar sentetik örnekleri kontrol eder; deftere aktarım, gerçekleşen iade/ödeme, tüm katalog veya bağlantı kanıtı değil.

[Ticari ürün ve veri planı](ticari-urun-plani.md) kaynak dokümanlarını, doğruluk kurallarını, yayın sırasını ve mağaza yokken yapılacak çevrimdışı işleri ayrıntılandırır.

## Destek hedefleri

| Hedef | İlk doğrulama konusu |
| --- | --- |
| **Trendyol TR** | Bir mağaza, TRY. [İki banka gözlemi ve bir bekleyen hakediş](seller-acceptance.md); satıcının kaynak toplamıyla kuruşuna kadar karşılaştırma. Sonra izinli, salt okunur alım. |
| **Trendyol Global** | TR’den ayrı kaynak hesapları ve pazar kapsamı; özgün para birimleri, işlem/ödeme tarihleri, varsa kur ve farklı para birimindeki banka karşılığı. TR kabulü Global’i kapsamaz. |
| **Hepsiburada** | M01’de [sentetik normalleştirme ve hakediş bağı ön hazırlığı](hepsiburada-tr-hazirlik.md) var; ortak defter dağıtımı, platform ekstresi ve ayrı banka kanıtını modeller, ham dosya/API eşlemesi değildir. Sağlayıcıya özgü bağlayıcı M05’te ilk değerlendirilecek ek platform adayıdır; yalnız M02–M04, ilan edilecek Trendyol TR kapsamı, ikinci mağaza/çalışma alanı izolasyonu ve resmî yetkili salt okunur erişim koşulları sağlanırsa. İlk gerçek doğrulama: satış kalemi, kısmi iade, komisyon/kesinti ve ödeme dayanağını bağımsız kontrollerle karşılaştırma. [Geçiş kapısı](gelistirme-plani.md#hepsiburadaya-ne-zaman-geçiyoruz). |
| **Amazon** | Türkiye ve diğer pazarlar hedefte; her pazar için ayrı satıcı yetkisi, sipariş/ücret ve ödeme raporu kabulü. Bir pazardaki sonuç başka pazarı açmaz. |
| **n11** | Ayrı kaynak hesabı; sipariş, iade ve ödeme kanıtı. Pazarama ile ortak hesap veya anahtar varsayılmaz. |
| **Pazarama** | Ayrı kaynak hesabı; izin ve ödeme referansı doğrulaması, eksik kaydın açık tutulması. |
| **ikas** | Mağaza başına sipariş, varyant ve iade kapsamı; ödeme sağlayıcısını ve bankayı ayrı kaynak olarak ele alma. |
| **Shopify** | Mağaza yetkisi, sipariş/işlem para birimi ve kullanılan ödeme sağlayıcısının ayrı kabulü. |
| **WooCommerce** | Mağaza ve sürüm/eklenti bileşimine göre sipariş, iade, ürün ve ödeme kapsamı. Tek doğrulama bütün kurulumlar için garanti değildir. |

Bu liste hedef iş kapsamıdır, API/partner onayı veya sağlayıcıda belirli bir alanın mevcut olduğu iddiası değildir. Her sağlayıcı ve pazar için resmî API veya dışa aktarım yolu; ticari kullanım, veri saklama koşulları, izinler ve kotalar doğrulanır. Destek **pazar ve veri türü** düzeyinde duyurulur: sipariş/iade, ürün/stok, finans/ekstre ve banka kanıtı ayrı ayrı. Mağazadan sipariş okuyabilmek, hakediş veya banka mutabakatına erişildiği anlamına gelmez.

## Birlikte çalışmanın sözleşmesi

- **Mağaza ve pazar kimliği:** Gelecekteki kaynak kimliği `(çalışma alanı, mağaza, sağlayıcı, pazar, kaynak hesap)` kapsamında tutulur. Sipariş, kalem, olay ve hakediş referansları bu kapsamda metin kalır. İki mağazada aynı sipariş no veya SKU iki ayrı kayıt olabilir. Web mağazası etiketi Shopify, ikas veya WooCommerce için ortak hesap yerine kullanılmaz. Mevcut defter sürümleri ve kimlikleri bu kapsam değişikliğinden etkilenmez.
- **Para birimi:** Özgün para/tutar, işlem tarihi ve kayıt kaynağı korunur. Hassasiyet para birimine ve kaynak sözleşmesine göre ele alınır; farklı para birimleri doğrudan toplanmaz. Dönüşüm gerekiyorsa tarih, yön, oran, kaynak ve yuvarlama politikası görünür. E-ticaret siparişi, platform ekstresi ve fiili banka hareketi aynı olgu değildir. Eksik kanıt sıfır sayılmaz.
- **Ortak finans motoru, ayrı kaynak eşlemeleri:** İzinli dosya veya okuma bağlantısı, provider’a özgü normalleştiriciden geçer. Kaynak referansı ve sürümü sabitlenir; kısmi iade, ters hareket, bölünmüş hakediş, gecikmiş veri ve tekrar alım ayrı kontrol edilir. Eksik sayfa veya kesinti, önceki geçerli raporu yeni ve tam gibi göstermez. Ham kaynaktan deftere geçiş salt okunur ön inceleme ve doğrulanmış aktarım sınırına bağlıdır.

## Ticari yayına geçiş

1. **Önce Trendyol TR:** Onaylı ortamda [kapalı ön kontrol](pilot-devreye-alma.md), veri yetkisi ve bağımsız satıcı kabulü. Bağlayıcıdan önce teslim doğruluğunu, satıcının tekrar ödeme isteğini ve destek emeğini ölç. Bu, açık ürün değil kapalı doğrulamadır; [ücretli pilot taslağı](paid-pilot.md) ayrı onaya bağlıdır.
2. **Sonra ortak kaynak kimliği:** Çok mağaza desteği, yetki ayrımı ve tekrar alım testleri. Takip eden yerel pazar veya mağaza altyapısının sırası, satıcı talebi ve resmî erişimle belirlenir. Global ve Amazon’un çok pazar kapsamı için para birimi/dönüşüm sözleşmesi üretime çıkmadan sınanır.
3. **Her hedef için ayrı kabul:** Sentetik prova → yetkili kapalı doğrulama → V1 için yayına hazır kapsam. Mağaza/satıcı ve tenant ayrımı, sır rotasyonu/yetki iptali, yarım veya kesilen okumanın tekrar çalışması, bağımsız tutar eşitliği, veri silme ve yedekten geri dönüş gösterilmeden canlı destek diye satılmaz. Beta veya destek kapsamında hangi pazarın, veri türünün ve geriye dönük aralığın çalıştığı, son başarılı veri kesimi ve eksikler belirtilir.
4. **Açık ürün için 9/9:** [V1 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) tüm dokuz hedefin ilan edilen kapsamıyla kabulünü gerektirir. Tek hedef kabulü, ayrı açık ürün veya genel satış kararı değildir.

İlk entegrasyonlar **okuma ve doğrulama** içindir; fiyat/stok yazma, sipariş değiştirme veya iadeyi tetikleme ayrı ürün ve yetki kararıdır. Gerçek dosyalar, kişisel kayıtlar ve erişim sırları Arena, Git veya sohbete konmaz. Bu kapsam bir canlı entegrasyon, takvim taahhüdü, muhasebe/uyum onayı ya da tahsilat garantisi değildir.
