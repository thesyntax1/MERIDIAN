# MERIDIAN · Ticarileşme ve müşteri kazanımı raporu

**18 Kasım 2026 · Karar notu**

İncelenen kapsam: MERIDIAN v0.22.0, bağımsız Yönetici Özeti, ücretli pilot akışı, yerel ve uluslararası alternatifler. Rekabet ve ödeme bilgileri erişilen kamuya açık sayfalara dayanır. Fiyat denemeleri, gelir tablosu ve hedefler **varsayımdır**; gerçekleşmiş satış veya gelir vaadi değildir.

## 1. Yönetici kararı

**MERIDIAN bugün genel kullanıma açılacak ücretli bir SaaS değil. Ama sıfırdan başlanacak bir ekran demosu da değil.** Finans defteri, bir tutarı dayanağına kadar izleme ve eski kesimi yeniden üretme kabiliyeti veriyor. İlk para kazanma ihtimali, bu parçaları kullanarak **tek Trendyol mağazası için ücretli, kurucu destekli hakediş kapanışı** teslim etmekte. Gerçek veri alınmadan önce güvenli pilot ortamı ve veriyi işleme yetkisi kurulmalı.

| Karar | Öneri |
| --- | --- |
| **Neyi sat?** | “Beklediğiniz hakediş, Trendyol'un bildirdiği tutar ve bankaya geçen tutar ayrı. Fark hangi kayıttan geliyor, kim takip edecek ve nasıl kapandığını hangi belge gösteriyor?” Tek mağaza, TRY, üç hakediş, bir takip kesimi. |
| **Kime sat?** | İade ve kesintisi düzenli, Excel'de mutabakat yapan, banka ve platform kayıtlarına yetkili erişimi olan orta hacimli satıcının sahibi veya finans yöneticisi. İlk alt segment: kendi markasını satan giyim/ayakkabı satıcıları. |
| **Neden hemen abonelik değil?** | Sentetik doğrulama var; gerçek satıcı kabulü, tahsil edilmiş pilot, ödemeli yenileme ve güvenilir canlı veri akışı bu incelemede doğrulanmadı. Rakipler hakediş kontrolünü ve banka eşleştirmeyi zaten pazarlıyor. |
| **Önce neyi test et?** | 12 nitelikli keşif görüşmesi, 4–6 yazılı fiyat teklifi; hedef 2 ücretli pilot. Sonra en az iki işletmenin **ikinci kapanışa da para ödeyip ödemediğini** ölç. |
| **Neyi beklet?** | Yeni dashboard, mobil uygulama, AI danışmanı, otomatik fiyat/stok işlemleri, yeni pazaryerleri ve genel Shopify kâr paneli. İlk pilot için gerekli olmayan mühendisliği ertele. |

**En büyük risk kodun eksik olması değil, gösterdiğimiz değerin müşterinin elindeki Excel, mevcut entegratör veya rakip yazılımdan daha fazla ödeme yapacağı kadar önemli olmaması.** Bunu yeni ekran sayısıyla değil, aynı işin önceki süresi, bağımsız doğruluğu ve tekrar tahsilatıyla test et.

## 2. Bugün gerçekten ne var, ne yok?

| Alan | Depoda ve örnekte çalışan | Satış veya üretim açığı |
| --- | --- | --- |
| [Bağımsız Yönetici Özeti](../public/yonetici-ozeti/index.html) | Örnek satış/stok; tarih ve kanal filtresi, grafik, SKU arama, hedef, stok önerisi, inceleme notu, CSV. Tercihler tarayıcıya yerel. | Özel çalışma alanına veya canlı veriye bağlı değil. Stok önerisi girilen varsayımların hesabı; satın alma emri, gerçek talep tahmini, ekip onayı veya uyarı servisi değil. Satış demosunda **örnek veri** etiketiyle göster. |
| [Finans defteri](finance-ledger.md) ve [Kâr Denetimi](profit-audit.md) | TRY tam sayı kuruş; satış, iade, gider, dağıtım, ekstre ve banka hareketi ayrı; dosya/satır izi, tekrar ve sürüm kontrolleri. Ödeme emri örneği ve sabit kesimde rapor var. | Müşterinin özgün dosyalarını alıp güvenle normalleştiren standart akış, bağımsız gerçek satıcı doğrulaması ve sürekli kaynak tamlığı henüz kanıtlanmadı. Kayıtlı dönem sonucu, şirketin tüm gider/vergi sonrası net kârı değil. |
| [İncelemeler](close-reviews.md), [paket](packet-workshop.md), [oturum](review-meetings.md) | Vaka ve kanıtın kesime bağlandığı inceleme, karşılaştırma, dosya teslimi ve takip altyapısı. | İlk müşterinin bu kavramların tamamını öğrenmesi gerekmemeli. Pilot: **Yükle → Kontrol et → Farkı incele → Kapat/dışa aktar.** Gerçek ekip üyeliği, mağaza rolleri ve bildirim operasyonu ayrıca gerekiyor. |
| [Çalışma alanı](../server/workspaces.ts) ve [veritabanı](../server/database.ts) | Sunucu oturumu, özel API, çalışma alanı kapsamlı SQL, PostgreSQL desteği ve yerel geliştirme için PGlite. | Üretim işletimi, kurtarma, MFA, ayrıştırılmış DB rolleri ve satır düzeyi erişim savunması, gözlemlenen yedek dönüşü, destek ve bağımsız güvenlik değerlendirmesi eksik veya kanıtlanmış değil. Önizleme üretim ortamı değil. |
| [Pilot sayfası](../app/pilot/page.tsx) ve [satış akışı](paid-pilot.md) | Kapsam metni ve sentetik demo hazır. İncelenen önizlemede başvuru kapalı. İş adresi tanımlansa bile akış yalnızca e-posta taslağı açıyor. | Şirket/adres ve satış sorumlusu, güvenli randevu/başvuru akışı, teklif, sözleşme ve fatura süreci gerekiyor. Abonelik, kart tahsilatı ve fatura durumu ürünün içinde yok. |

**Bu rapor için kontrol:** 62 odak testi geçti; bunlar finans, kanıt ve özel HTTP sınırlarını kapsıyor. Önizlemede `/pilot` açılıyor, özel defter uç noktası oturumsuz isteğe `401` dönüyor. `TRY-SELLER-1` çevrimdışı sentetik kabulü yeniden çalıştırıldı: **55 hareket, 29 bağımsız örnek kontrolü, 7 inceleme maddesi**, tekrar yüklemede **0 yeni hareket / 55 tekrar**. Örnekte `TY-1114-A` için ekstre beklenenden **₺16,90**, banka ekstreden ayrıca **₺4,00** düşük; `TY-1117-C` platformda `PAID` iken bağımsız banka tutarı **bilinmiyor**. `TY-1116-B` ise toplam eşit olsa da birbirini götüren iki sapma içeriyor. Bunlar özellik kanıtı, gerçek satıcı sonucu veya geri kazanım referansı değil. Üretim bağımlılıklarını kapsayan `npm audit --omit=dev` kayıtlı açık bildirmedi; bu da uygulama güvenliği denetimi yerine geçmez.

**Önemli ölçek kısıtı:** Eski performans CSV'si dosya başına 4.000 kayıt / 580 KB ve tüm dosyayı sürüm olarak değiştirir. Finans defteri farklıdır: paket başına 8.000 olay / 1,4 MB, çalışma alanı başına toplam 30.000 finans olayı; bir sipariş birden fazla olay üretir. Olay sınırı, sipariş kotası değildir. Bazı okumalar sürümün defterini bütün olarak belleğe alıyor. Örneği hızlı açmak, yüksek hacimli müşterinin aylarca sorunsuz çalışacağını göstermez. Pilot hacmini veri kabulünde kontrol et; hiçbir kalemi limit nedeniyle sessizce düşürme. Eski satış CSV'siyle finans defterini toplayarak yönetici ekranı yapma: aynı satış iki kez sayılabilir. Bkz. [veri ve metrik mimarisi](product-architecture.md) ve [defter sınırları](../lib/ledger/model.ts).

## 3. Pazar: Büyük bir işlem hacmi var, boş bir kategori yok

Ticaret Bakanlığının **12 Mayıs 2026** tarihli 2025 raporu duyurusunda Türkiye'nin e-ticaret hacmi **4,57 trilyon TL'nin üzerinde**, perakende e-ticaret hacmi **2,46 trilyon TL** ve e-ticaret yapan işletme sayısı **634.611**. İşletmelerin **%75'i şahıs işletmesi**; giyim, ayakkabı ve aksesuar hacimce ilk sırada. Yıllık TL artışı **%52,2 nominal**; aynı kaynak toplam hacmi **115,43 milyar ABD doları** olarak veriyor. Bunlar **2025** verileri, 2026 tam yıl sonucu değil. [2](https://ticaret.gov.tr/duyurular/turkiyede-e-ticaretin-gorunumu-raporu-yayinlandi-12-05-2026)

Bu hacim MERIDIAN'ın gelir pazarı değildir. İşletmelerin kaçının hedef hacimde Trendyol mağazası işlettiği, bağımsız banka kaydı verebildiği, mevcut araçla sorunu çözemediği ve önerilen fiyata razı olduğu bilinmiyor. Bugün güvenilir bir TAM/SAM/SOM rakamı çıkarmak yerine, **erişilebilen uygun işletme → görüşme → ücretli pilot → yenileme** say. Yerel pazarın büyüklüğü araştırmayı haklı çıkarır; müşteriyi ispatlamaz.

### Müşterinin elindeki alternatifler

Aşağıdakiler satıcıların kamuya açık sayfalarındaki özellikler ve görünen fiyatlar. Demo hesapları ve satın alma akışları test edilmedi; kapsam, KDV, yıllık taahhüt, limit ve kampanya bitişi teklif öncesi yeniden kontrol edilmeli. Rakibin sayfasında bir adımın açıklanmaması, o özelliğin bulunmadığını göstermez.

| Alternatif | Bugün müşteriye ne sunuyor? | MERIDIAN açısından sonucu |
| --- | --- | --- |
| **Excel / Google Sheets + satıcı paneli + banka + muhasebe** | Mevcut iş akışı, alışılmış formüller ve insan kararı; yeni uygulama satın alma şartı yok. Bedeli zaman, kontrol ve devir yükü. | Asıl rakip bu. Müşteri kendi tablosunda hızlı ve güvenle kapanıyorsa yeni panelin değeri zayıf. Tabloyu tamamen kaldırmasını isteme; kapanış paketini dışa ver. |
| **Melontik** | Trendyol ve Hepsiburada API bağlantısı, sipariş/ürün/kampanya kârlılığı, hakediş ve desi kontrolü. Açık **aylık** Starter/Business/Enterprise fiyatları **₺799 / ₺1.499 / ₺2.899**; yıllık ödemede aylık eşdeğer **₺599 / ₺999 / ₺1.999**, KDV dahil. [Ana sayfa](https://melontik.com/) · [Paket kapsamı](https://melontik.com/pricing) | Doğrudan fiyat baskısı. “Sipariş kârı ve hakediş” tek başına farklılaştırıcı değil. Örn. ₺4.500 aylık teklif Business aylık liste fiyatının KDV farkı hesaba katılmadan bile yaklaşık üç katı. Fazla bedeli kapanış hizmeti ve ölçülen sonuç karşılamalı. |
| **MetriCase** | Banka/hakediş ve fatura eşleştirme, komisyon/desi ve çok kanallı finans kontrolü sunuyor. Sayfada başlangıç **₺1.699/ay**, profesyonel **₺3.999/ay** olarak öne çıkarılıyor; faturalama seçimi ve koşullar teyit edilmeli. [Ürün ve paketler](https://metricase.com/) | **“Bankayı da eşleştiriyoruz” tek başına benzersiz değil.** Aynı istisna vakasında süre, kanıt, kullanıcı müdahalesi ve dışa aktarma kalitesini karşılaştır. Sağlayıcının performans/güvenlik tezleri bağımsız olarak doğrulanmadı. |
| **PazaryeriPanel / Dopigo** | Sipariş, stok ve fatura işini daha geniş bir paket içinde çözüyorlar. PazaryeriPanel'de Pro kampanyası **₺299/ay**, ücretli paket gerektiren Trendyol mutabakat otomasyonu ayrıca **₺3.990/yıl** olarak listeleniyor. [1](https://www.pazaryeripanel.com/) Dopigo'nun pazaryeri paketi **₺24.999/yıl** olarak görünüyor. [Paket](https://www.dopigo.com/pazaryeri-entegrasyonu/) | Müşteri zaten bir pakete para ödüyor olabilir. MERIDIAN “hepsini bizde yapın” değil, mevcut entegratör ve muhasebecinin yanında **bitirilemeyen finans incelemesini** çözmeli. |
| **Shopify yerleşik raporları / TrueProfit / BeProfit** | Shopify'da maliyet girilmiş ürünlerde yerleşik brüt kâr raporları var. [1](https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports/report-types/default-reports/profit-reports) Shopify App Store'da [TrueProfit](https://apps.shopify.com/trueprofit) **\$35/ay / 300 siparişten** başlıyor; [BeProfit](https://apps.shopify.com/beprofit-profit-tracker) **150 siparişe kadar ücretsiz**, aylık Basic **\$29 / 450 sipariş** gösteriyor; kullanım ve plan farkları var. | İngilizceye çevrilmiş bir kâr paneli için hazır, daha ucuz seçenekler var. Gerçek dolar geliri istiyorsan yabancı müşteride ayrı bir ödeme kapanışı ihtiyacını doğrula; fiyatı yalnızca para birimi değiştirerek yükseltemezsin. |

**Farklılaşma hipotezi:** “İlk kesimdeki tutarı ve dayanağını kaybetmeden, geç gelen iade/virman/banka kaydı eklendiğinde farkı açıklıyor ve vakayı sorumlu ile belgeye bağlıyoruz.” Bu, kodda dayanağı olan bir iddia; piyasada üstünlük iddiası değil. İki pilotta **aynı gerçek senaryoyu** müşterinin mevcut çözümüyle karşılaştır: bir geç iade, bir banka eksiği veya bölünmüş ödeme, birbirini dengeleyen iki kesinti. Aynı dönem ve hacimde başlangıç/bitiriş süresini, kontrol hatasını, açık kalanı ve devredilebilirliği kaydet. Rakip veya Excel aynı işi aynı kalitede daha ucuza yapıyorsa segmenti ya da teklifi değiştir.

## 4. İlk müşteri profili ve satılabilir teklif

### Kim satın alır?

- **Birincil profil:** Tek Trendyol mağazasında yaklaşık **500–3.000 aylık sipariş** ilk arama filtresi; bu ürün kapasitesi veya pazar verisi değil. Bir finans/operasyon sorumlusu olan, düzenli iade/kesinti/mahsup gören kendi markalı giyim veya ayakkabı işletmesi. Hacmi görüşmede öğren; asıl sinyal en az birkaç saat süren tekrarlanan kapanış veya belgeli bir takip sorunu. Üç hakediş pencere ve olay sınırına sığmalı.
- **Roller:** İşi yapan e-ticaret operasyonu/finans sorumlusu, bütçeyi onaylayan şirket sahibi veya finans yöneticisi, banka kanıtına yetkili kişi ve gerektiğinde mali müşavir (SMMM). Satın alma ve dosya erişim yetkilerini ayrı doğrula. Ajans veya mali müşavir başlangıçta **tanıştıran kanal**; gerçek parayı kimin ödeyeceği belli olmadan çok kiracılı ajans paneli yapma.
- **Alım anı:** Ay sonu veya yoğun kampanya sonrası “panelde ödendi ama banka farklı”, iade/kargo kesintisi açıklanamıyor ya da kapanışı tek kişi biliyor. Bunların yakın geçmişte yaşandığına dair bir örnek iste; ilk görüşmede dosya isteme.
- **Ele:** Düşük hacimli ve mutabakatı dakikalar süren satıcı; sonuçtan çok ücretsiz rapor isteyen; bankayı bağımsız doğrulayamayan; ilk günden ERP, tüm mağazalar, canlı banka veya resmî muhasebe bekleyen. Bunlar ya düşük ödeme isteği ya da ilk ürünün taşıyamayacağı kapsam demek.

### Ürünleştirilmiş ilk hizmet: “Üç Hakediş Kapanış Pilotu”

**Bir Trendyol mağazası, TRY, iki banka kaydı bulunan kapanmış hakediş ve bir banka kanıtı bekleyen hakediş.** Seçili kısa dönem, tek yetkili muhatap, bir ilk teslim, bir takip kesimi. Veri kabulünden sonra hedef ilk teslim **14 takvim günü içinde**; kaynak eksiği varsa saat işlemeye başlamaz ve eksik kalem açıkça yazılır. Son kapanış sonucu, yeni banka kaydının gerçekten gelmesine bağlı. Sözleşme ve kapsam kontrolü olmadan otomatik veri alımı veya mağaza erişimi yok.

1. **Ön görüşme ve temel ölçüm:** Son kapanışın işi, süresi, kullanılan kaynaklar ve sorun sahibi. Davet, kapsam, bedel ve veri alanları yazılı. İlk görüşme yalnız sentetik örnekle.
2. **Ayrı kaynak kabulü:** Satış/iade, kesinti/dağıtım, platform ekstresi ve müşterinin bağımsız banka dayanağı. Yetkili müşteri asıl kayıtları kendi güvenli arşivinde tutar; kabul için gerektiği kadar satır ve takma kimlik. Trendyol'dan kopyalanmış ödeme tutarı banka kanıtı değildir. Bağımsız kontrol tablosunu MERIDIAN sonucundan doldurma.
3. **Teslim:** Kesimi sabitlenmiş dönem ve kapsam, üç tutar, iki fark, satıra kadar dayanak, belgesiz kalemler, son veri tarihi, sorumlu ve eylem tarihi. Müşterinin kullanabileceği CSV ve tek sayfalık kapanış özeti. Fark “doğrulandı / açıklama bekliyor / veri yok” diye ayrılır, otomatik “hatalı kesinti” olmaz.
4. **Takip ve tekrar teklif:** İlk ve ikinci kesimi kıyasla. Süreyi ve açık vakaları kaydet; gerçekten düzeltilen tutarı belgeyle ayır. Zaten yatması beklenen para “geri kazandırılan para” değil. Müşteri ikinci döneme aynı iş için ücret öderse tekrarlanan ihtiyaca dair daha güçlü kanıt elde edilir.

Ürün maliyeti (COGS), tarihli komisyon kuralı veya vergi kapsamı yoksa “tam net kâr” satma. İlk teklif **hakediş ve tahsilat kontrolü**; kayıtlı katkı analizi yalnız veri izin verdiğinde ayrı. Ürün muhasebe defteri, vergi beyanı, banka servisi veya geri ödeme garantisi değildir. Ayrıntılı teslim şablonu: [ücretli pilot](paid-pilot.md) ve [bağımsız kabul](seller-acceptance.md).

## 5. Müşteri nasıl bulunur? İlk dört haftanın satış planı

**Reklamla başlamazdım.** İlk temasları kurucu yapsın; hangi cümlenin karşılık bulduğunu ve hangi dosyanın eksik kaldığını bizzat görsün. Önerilen ilk liste: **60 incelenmiş işletme adayı** (henüz görüşmesi yapılmış satış fırsatı değildir), **8 tanıştırabilecek iş ortağı**. İlk hedef kümeyi tutarlı seç:

| Kaynak | İlk yapılacak iş | Kanıt / sayı |
| --- | --- | --- |
| **Sıcak tanıştırmalar** | Aksaray'dan başlanabiliyorsa mevcut ticari çevre, yerel oda veya işletme ağına etkinlik/tanışma sor; Konya, İstanbul ve çevrim içi görüşmelerle genişlet. Beş e-ticaret ajansı, üç e-ticaret portföylü SMMM/finans danışmanı ile “bir müşterinin kapanışını birlikte inceleme” görüşmesi iste. Ajans sayfalarındaki açık vaka örnekleri doğru uzmanı bulmak için kullanılabilir. | İlk hafta 8 ortak adayı, 5 tanıştırma isteği. İzinli tanıştırma tercih et; müşteri listesini veya belgelerini isteme. İlk ortaklık komisyonu ancak meslek/mevzuat kuralları ve gerçek marj netleşirse. |
| **El ile hazırlanmış işletme listesi** | Trendyol'da iki komşu kategoride satıcı profillerini ve markanın kamusal işletme sitesini incele. Kendi marka, birden çok varyant, aktif kampanya, rol/işletme temas sinyali. Bu bilgilerden sipariş sayısı veya satış tutarı tahmin edip gerçek diye yazma. Satış takip tablosunda şirket, kaynak bağlantısı, uygunluk nedeni, izin/ret durumu, karar yetkilisinin rolü ve sonraki adım. | 20 sıcak/ortak yönlendirme adayı + 40 araştırılmış marka hedefi. Karar rolü ve temas zemini doğrulanmadan ticari mesaj yok; müşteri adı/telefonu veri tabanı derleme ya da toplu DM yok. |
| **İzinli topluluk ve içerik** | Moderatör izinli bir satıcı topluluğunda 20 dakikalık “`PAID` ≠ banka / üç tablonun kapanışı” oturumu. Kontrol listesi ve 90 saniyelik sentetik demo. Arama içerikleri: “Trendyol hakediş banka farkı”, “iade sonrası ekstre kontrolü”, “desi kesintisi nasıl incelenir?”. | İlk ay 1 oturum, 1 anlaşılır örnek ve tek çağrı: “20 dakika uygunluk görüşmesi”. Gösterim değil, uygun randevu say. Sıcak kanal dönüşümü ölçülmeden reklam bütçesi ayırma. |

**Huni denemesi, tahmin değil:** 60 araştırılmış aday → yaklaşık 30 meşru temas veya görüşme talebi → 12 yapılmış keşif görüşmesi → 6 uygun işletme → 4–6 yazılı teklif → **2 ücretli pilot hedefi**. Kaba oranlar ilk ayın öğrenme hedefi, gerçekleşmiş oran değil. Teklif sözlü “olur” değil; pilot “ödemesi alındı” diye sayılır. Her hafta temas/yanıt/keşif/teklif/tahsilat/ikinci ödeme adımlarını kaynak bazında tut. Bir sonraki adım için önceden izin alınmışsa bir kez takip et; ret gelirse dur.

**Satıcı için örnek giriş** — tanıştırma ardından veya hukuken uygun temasta:

> Merhaba [isim], Trendyol kapanışında panelde ödenmiş görünen tutarı banka hareketine bağlamak sizde de Excel işi mi? Tek mağazada üç hakedişi inceleyip her farkın dayanağını ve açık kalan işi teslim eden ücretli bir pilot hazırladık. Uygunsa 20 dakikada sentetik örneği gösterip sizin son kapanışla karşılaştıralım. İlk görüşme için dosya veya anahtar gerekmiyor.

**Ajans/danışman için örnek giriş:**

> Bir müşterinizde iade ve kesintiler yüzünden hakediş kapanışı uzuyorsa, mevcut entegratörünü değiştirmeden tek dönemlik bir kontrol yapabiliriz. Uygun görürseniz önce 15 dakika örnek akışı gösterelim; müşteri izin verirse tanıştırın. Müşteri listesi veya banka belgesi istemiyoruz.

**20 dakikalık keşif:** “En son ne zaman oldu? Kim ne kadar süre harcadı? Mevcut araç nerede durdu? Banka satırını kim bağımsız doğrular? Aynı dosyalar gelecek dönem hazır olur mu? Sonucu kim satın alır ve hangi tarihte karar verir?” Önce geçmiş davranışı öğren, sonra kapsam ve fiyat ver. “Güzel fikir” yerine yazılı karar tarihi, ödeme ve tekrar iş ölç. “Zaten Melontik/Excel var” itirazına yeni özellik listesi değil, onlarda tamamlanamamış **tek vakayı** sor; yoksa satışa zorlama.

**Temas uyarısı:** Tacir/esnaf için önceden onay istisnası sınırsız soğuk gönderim izni değildir. İYS'nin SSS'si ilgili adresin gönderimden önce kaydını ve ret kontrolünü açıklar. Kanal, alıcı statüsü, kimlik bildirimi, ret ve kişisel veri işleme sürecini hukukçu ile belirle. Kamusal bir adres bulmak kendi başına izin kanıtı değildir. [1](https://iys.org.tr/iys/sss) · [2](https://iys.org.tr/iys/yonetmelik-degisiklik)

## 6. Fiyat, birim ekonomi ve “ayda çok dolar” hesabı

### İlk fiyat testi

| Teklif | Fiyat hipotezi, KDV hariç | Gerekçe ve sınır |
| --- | ---: | --- |
| Üç hakediş pilotu | **₺10.000–₺12.000 tek sefer** | Sabit kapsam, kurucu emeği, ilk teslim + takip. İlk iki benzer teklifte örn. ₺10.000; gerçek süre ve marjı kontrol etmeden indirim yapma. Bu bir liste fiyatı değil. |
| Tek mağaza aylık kapanış | **₺4.500/ay** | Pilot sonunda teklif et. Aynı dosya sözleşmesi, limitli vaka incelemesi ve aylık kapanış; sınırsız özel konsültasyon yok. Kullanıcı en az iki dönem sonunda faydayı doğrulamazsa abonelik varsayımı geçersiz. |
| Hacimli / insan destekli | **₺7.500/ay senaryo** | Yalnız iş yükü ve ek değer ölçülürse; daha fazla hacim veya ayrı kapanış görüşmesi açık kapsam/bütçeyle. Bugün hazır paket değil. |
| Düşük fiyatlı self-servis | **₺2.000/ay senaryo** | Ancak aktarım, destek ve hata çözümü ölçülüp ucuzlarsa. Rakiplerle fiyat yarışı için şimdi yapılmasın. |

**Pilot tabanı:** `(saat × tam saat maliyeti + doğrudan gider) / (1 − brüt marj hedefi)`. Örnek **8 saat × ₺600 + ₺1.200 = ₺6.000** doğrudan maliyet; **%40** brüt marj için **₺10.000**. Aynı iş 12 saatse taban **₺14.000**. Ücretli pilot iyi bir talep testi ama her müşteri için yeni dönüştürücü yazmak ölçeklenebilir gelir değildir. Kurucu saati “ücretsiz” sayılmamalı. Müşterinin gördüğü değeri de hesapla: ayda 8 saat kazanım × ₺500 saat maliyeti = ₺4.000; tek fayda buysa ₺4.500 paket rasyonel olmayabilir. Belgelenmemiş “kaçak para” ile bu açığı kapatma.

### Dolar karşılığı aylık tekrar eden ciro

**MRR**, aktif tekrar eden sözleşmelerin aylığa normalleştirilmiş geliri. KDV, tek seferlik kurulum, pilot ve salt teklif hariç. Yıllık aboneliğin peşin tahsilatı 12 aylık gelirin tamamını o ayın MRR'ına yazdırmaz. **MRR ≠ o ayın nakit tahsilatı ≠ kâr.** Aşağıda `1 USD = ₺50` yalnız hesap varsayımıdır; bugünün kuru, öngörü veya sözleşme fiyatı değildir. Tek fiyatlı modelde gereken **aktif ödeyen mağaza sayısı** yukarı yuvarlandı.

| Aylık ciro hedefi, USD eşdeğeri | Aylık TL karşılığı (örnek kur) | ₺2.000/ay | ₺4.500/ay | ₺7.500/ay |
| ---: | ---: | ---: | ---: | ---: |
| \$1.000 | ₺50.000 | 25 | 12 | 7 |
| \$5.000 | ₺250.000 | 125 | 56 | 34 |
| \$10.000 | ₺500.000 | 250 | 112 | 67 |
| \$25.000 | ₺1.250.000 | 625 | 278 | 167 |

**Kur duyarlılığı:** ₺4.500 fiyat değişmez ve örnek kur ₺60 olursa \$10.000 eşdeğeri **134 mağaza** gerektirir. 112 mağaza aynı TL geliriyle **\$8.400 eşdeğeri** üretir, döviz tahsil etmez. İç raporda dönem kuru, fatura para birimi ve gerçek banka tahsilatı ayrı kolonlar olsun. **İlk anlamlı kilometre taşı \$10.000 değil, sürdürülebilir biçimde para ödeyen 5–10 mağazadır.** Örneğin aynı varsayımla 10 mağaza ₺45.000 MRR, yani \$900 karşılığı; tek seferlik pilot geliri buna dahil değil.

### Marj, müşteri edinme ve kapasite

**Tamamen örnek ay:** ₺4.500 abonelikten ₺450 altyapı/depolama payı, ₺600 bir saat müşteri işi, ₺150 operasyon payı ve ₺135 varsayımsal işlem maliyeti düşüldüğünde doğrudan maliyet **₺1.335**, müşteri başı brüt katkı **₺3.165 (%70,3)**. Müşteri işi iki saate çıkarsa **%57**; 112 mağazada tek saat bile **ayda 112 saat**, satış ve geliştirme hariç. Bu nedenle başarılı pilot hizmeti, süreç sadeleşmeden kendiliğinden SaaS olmaz.

- Sabit gider örneği **₺150.000/ay** ise aynı birim katkıyla başabaş **48** mağaza. **112** mağazada ciro **₺504.000**, brüt katkı **₺354.480**, örnek sabit giderden sonra **₺204.480** kalır; vergi, finansman, tahsilat kaybı ve modele alınmamış giderler öncesi. Bu kurucunun cebine kalan maaş/kâr değildir. Aynı varsayımlarla **\$10.000 eşdeğeri vergi öncesi işletme fazlası** için yaklaşık **206** mağaza gerekir. Kurucu saatini doğrudan ve sabit giderde iki kez yazma.
- **CAC** (bir tekrar eden müşteri edinme maliyeti) satış emeği, etkinlik, reklam, komisyon ve satışı getiren görüşmeleri içerir. Örnek CAC **₺9.000** → **2,8 ay** brüt katkı geri ödeme; gerçek CAC henüz bilinmiyor. Ayrı kârlı pilotun gelir/maliyetini ayrı satırda tut, CAC'i sıfırlamak için kullanma. Erken aşamada uydurma bir LTV yerine ödeme, ikinci/üçüncü dönem ve geri ödeme süresini izle.
- **Kayıp ve hız:** Varsayımsal aylık **%3 müşteri kaybı**, 112 aktif hesapta ayda ortalama **3,4** kayıp; yerinde kalmak için yaklaşık 4 yeni hesap gerekir. Ayda düzenli 5 yeni tekrar eden hesap ve %3 kayıp sıfırdan başlarsa matematik 12 ayda ~51, 24 ayda ~86, 37 ayda ~113 aktif hesap verir. Bu, sabit satış ritmi başladığındaki senaryo; 90 günlük planın tahmini değil. İlk hunide 2 pilottan 1'i yenilerse, ayda 5 yeni abone için kabaca **10 pilot** gerekir. Dönüşüm aynı kalırsa yalnız kurucu emeğiyle bu tempo zor; veri hazırlığı otomasyonu ve tanıştırma kanalı bu yüzden önemli.

### Gerçek USD tahsil etmek ayrı karar

1. **Türkiye'de önce TL B2B:** Uygun şirket, sözleşme ve fatura ile pilot için banka havalesi yeterli olabilir; ürün içi ödeme entegrasyonu ilk gelir için şart değil. Yerleşik taraflar arasındaki hizmet ve yazılım sözleşmelerinde 2008-32/34 ve istisnalar işin/tarafların niteliğine bağlı. Varsayılan öneri TL fiyat/fatura ve USD karşılığını yalnız iç raporda tutmak; döviz veya dövize endeksli tekliften önce SMMM/hukukçu görüşü al. [1](https://ms.hmb.gov.tr/uploads/2025/11/Sikca-Sorulan-Sorular-ba3feb0209aa5f1a.pdf)
2. **Tekrarlı ödeme gerekirse:** iyzico'nun abonelik dokümanı kredi kartı, hesapta özellik aktivasyonu ve webhook sürecini anlatıyor. [3](https://docs.iyzico.com/urunler/abonelik/abonelik-entegrasyonu) Ödeme planı dokümanı `TRY`, `USD`, `EUR` listeliyor; yabancı para için yabancı kart notu var. Bu, hesabının uygunluğu veya bankaya USD yatacağı anlamına gelmez. Üye işyeri onayı, para birimi/hesaba geçiş, ücret, iade, başarısız ödeme ve iptal koşullarını yazılı teyit et. [1](https://docs.iyzico.com/urunler/abonelik/abonelik-entegrasyonu/odeme-plani) [Stripe'ın destek listesinde](https://stripe.com/global) Türkiye yerleşik işletmeler için standart Payments ülkesi olarak görünmüyor; doğrudan açılabilir varsayımıyla ürün tasarlama.
3. **Yabancı müşteriye ayrı iş tezi:** İlk yerel yenilemelerden sonra İngilizce, tek ödeme sağlayıcısı ve tek kapanış türü ile B2B keşif yap. Örn. e-ticaret finans danışmanının birkaç mağazada ödeme sağlayıcısı → banka farkını hâlâ tabloda kapattığı iş. **10 görüşme ve 2 ücretli yabancı pilot** olmadan genel Shopify uygulaması veya yabancı şirket kurulumuna yatırım yapma. Bunlar hedef, talep kanıtı değil. \$99/ay kabul edilirse \$10.000 brüt MRR için **102**; \$199/ay ise **51** hesap gerekir. Fiyatın yabancı olması, USD tahsilat kanalı veya marj kanıtı değildir.
4. **Dağıtım kanalı seçimi:** Doğrudan yabancı B2B fatura, banka/uygun ödeme sağlayıcı ve varsa Merchant of Record seçeneğini satıcı kabulü, ücret/kur farkı, ödeme para birimi, iade, KDV/hizmet ihracı ve veri aktarımıyla karşılaştır. Shopify App Store seçilirse uygulama incelemesi, Shopify'ın ücretlendirme kuralı ve zorunlu gizlilik webhook'ları ayrı iştir; mağazanın App Store'da USD fiyat görmesi, bankana USD yatacağı garantisi değil. [1](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements) · [1](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance.md) · [3](https://shopify.dev/docs/apps/launch/distribution/revenue-share)

## 7. Ciddi ürün için yapılacaklar ve yayına çıkış kapıları

### P0 — İlk gerçek kayıt gelmeden önce

Bu kontrolleri önce sentetik veriyle prova et; doğruluk kabulünü, yetkili veri güvenli ortama geldikten sonra her gerçek teslimde tekrarla.

| Açık | Yapılacak | Geçiş ölçütü |
| --- | --- | --- |
| **Satış ve şirket güveni** | HTTPS alan adı, gerçek şirket/iletişim adresi, `/pilot` için çalışan başvuru/randevu ve kişisel veri almayan sentetik demo; örnek tek sayfa teslim ve yazılı teklif. Sözleşmede kapsam, ücret, veri kabulü, teslim/iptal, sorumluluk ve destek. | Satıcı demo → görüşme → imzalı kapsam → fatura ve tahsilat adımlarını yürüyebiliyor. Başvuruya dosya ekleme veya e-posta ile anahtar toplama yok. |
| **Özel ortam ve veri yaşam döngüsü** | Arena önizlemesinden ayrı, erişimi kısıtlı HTTPS ve PostgreSQL, önce tek yetkili işletme ve davetli hesaplar. Rol/erişim sınırı, yönetici erişiminde MFA, sır kasası, taşıma/depolama şifrelemesi, hassas alan içermeyen log, silme/dışa aktarma prosedürü. | Farklı test hesaplarıyla dosya/rapor/dışa aktarma sınırı doğrulandı. Sentetik yedek ayrı ortama döndü ve kontrol toplamları tuttu. Erişim iptali ile silme/teslim akışı provada çalıştı. Gerçek veri Git, sohbet, e-posta eki veya bu önizlemeye girmez. |
| **Hakediş doğruluğu** | Banka/ekstre köprüsü için kaynak türü, para ve zaman; her belge için satır sayısı ve kapsam. Eksik tanım veya desteklenmeyen işlem için açık hata/karantina. SMMM/finans uzmanıyla vergi, stopaj, blokaj ve komisyon sınıflandırması. | Aynı kapsamda bağımsız kontrol toplamlarıyla **0 kuruş kontrol farkı**; bu, platform/banka sapmasının sıfır olması demek değil. Sapmalar dayanağıyla listelenmiş veya **açık**. Tekrarda yeni olay sıfır; geç/ters kayıt eski sabit kesimi değiştirmiyor. Müşteri kontrol listesini onaylamadan “kapanmış” yok. |
| **Hak ve mahremiyet** | Amaç, gerekli alanlar, taraf rolleri, alt işleyenler, saklama/iadede silme ve olay müdahalesi net. Örneğin ham belge mümkünse müşteride; geçici aktarım için yazılı kısa pencere, pilot biterken silme/teslim ve yedeklerin sona erme süresi. | Hukuk/SMMM ve veri yetkilisi kapsamı onayladı. İsim, adres, TCKN, tam IBAN ve alakasız banka satırı toplanmıyor. Sipariş/takma kimlik geri bağlanabiliyorsa kişisel veri riski devam eder; ona göre korunur. |

KVKK açısından roller gerçek işleme amacına göre belirlenmeli; bir sözleşme metni veya yerli sunucu tek başına uyum sağlamaz. Barındırma, destek erişimi, log, yedek ve e-posta/AI sağlayıcılarının yurtdışı aktarımını haritala. KVKK m.9 değerlendirmesi gerekiyorsa uygun mekanizma kurulmadan aktarma; standart sözleşme kullanılıyorsa imzalar tamamlandıktan itibaren **beş iş günü** içinde Kuruma bildirim kuralını kontrol et. [2](https://www.kvkk.gov.tr/Icerik/8143/Kisisel-Verilerin-Yurt-Disina-Aktarilmasi-Rehberi) · [1](https://www.kvkk.gov.tr/Icerik/8170/Yurt-Disina-Kisisel-Veri-Aktariminda-Kullanilacak-Standart-Sozlesmelerde-Dikkat-Edilmesi-Gereken-Hususlara-Iliskin-Kamuoyu-Duyurusu) İlk sürümde banka giriş bilgisi alma, ödeme başlatma ya da ham finansı harici AI'a gönderme. Sonradan canlı banka gerekirse izinli sağlayıcı, sözleşme ve düzenleyici kapsam ayrı değerlendirilir.

### P1 — İki işletme tekrar ödeme yaptıktan sonra

- **İlk otomasyon nerede?** Pilotlarda zamanın en çok gittiği tek tekrarlı işi otomatikleştir: çoğunlukla özgün Trendyol dosyasını standart şemaya çevirmek veya hakediş satırını doğru kaynağa bağlamak. Kolon eşleme, önizleme, yüklenemeyen satırlar ve tazelik görünümü. Banka tarafı önce müşteri kaynaklı güvenli, sınırlı dosya/onay; her iki tarafı birden canlı bağlamak zorunlu değil.
- **Trendyol izinli okuma bağlantısı:** Resmî belge `settlements`, `otherfinancials`, `payment-order` beslemelerini ayırıyor. Tarih aralığıyla sorguda **15 gün** sınırı, sayfalama ve `paymentOrderId` ile bağlama var; belgeler ödeme emri sonrası bazı kayıtların gecikebileceğini ve ertesi gün kontrolünü söylüyor. [Cari hesap belgesi](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu) · [2](https://developers.trendyol.com/v2.0/docs/current-account-statement-integration) Doküman, MERIDIAN'da bağlantı veya yetki olduğu anlamına gelmez. Satıcı yetkisi ve entegratör şartlarını teyit et; sunucu tarafında yalnız izinli okuma, anahtar rotasyonu ve uygun çağrı limitleri. [1](https://developers.trendyol.com/docs/2-authorization) **Kabul:** iki yetkili gerçek mağazada kaynak sayısı/tutarı karşılaştırılır; 429/gecikme veya yarım sayfa raporu “tam/güncel” göstermez. Kayıt kimliği ve sürümle idempotent yeniden alım; uyuşmazlık ve geç kayıt tekrar ele alınabilir. Kısmi iade, bölünmüş/toplu tahsilat, ters kayıt, rezerv ve eşit toplam içindeki dengeleyici sapmalar için ayrı test.
- **Tekrarlanabilir teslim:** Mağaza/satıcı/kanal ve kaynak satır kimliği birbiriyle karışmasın; kapanış kuralı sürümlü olsun. `null` ≠ `0`; tahmin ≠ kaydedilen ≠ banka onaylı. Basit açık vaka listesi, sorumlu/son tarih, önceki kesim ve dışa aktarma. Yönetici Özeti gerçek veriye bağlanacaksa yalnız aynı yayınlanmış metrikten beslensin, kapsam ve güncellik ekranda görünsün.
- **Yük ve işletim:** İlk 2–3 gerçek hacmi say; birden çok müşterinin gerçekçi sentetik hacmiyle yük testi, arka plan aktarımının hata/tekrar yönetimi, tanımlı son başarılı kesim ve alarm. Limit dolarsa açıkça dur; tam defteri her istekte yüklemek yerine ölçülen dar boğazı düzelt. Şimdilik modüler monolit + PostgreSQL; mikroservis, ayrı analitik depo ve otomatik banka bağlantısı gerekçesiz yatırım.

### P2 — Self-servis açmadan önce

Ekip daveti ve mağaza kapsamlı roller (işletme sahibi, finans, salt-okur), doğrulanmış e-posta, MFA ve güvenli kurtarma; DB'de en az yetkili uygulama rolü ve satır düzeyi izolasyon; iş kuyruğu/önbellek/ihracat dahil tenant testleri. Sürümleme ve migrasyon geri dönüşü, bağımsız güvenlik incelemesi ve giderilmiş kritik bulgular. Canlı izleme, nöbet/sorumlu, olay bildirimi, müşteri devri/silme ve düzenli geri yükleme tatbikatı. Örneğin iç hedef **en fazla 24 saat veri kaybı / 4 saatte geri dönüş** olabilir; ölçülmeden SLA satma. Otomatik ücretlendirmede fatura, yenileme/iptal, başarısız ödeme, iade ve yinelenen ödeme bildirimi testleri. Bağımlılık ve üçüncü taraf lisans envanteri, yayınlanmış kullanım şartları, demo/üretim/veri ayrımı ve geri dönülebilir yayın. Google pazarlama ölçüm aracında da Meridian adını kullanıyor. [1](https://developers.google.com/meridian) Bu bir marka ihlali tespiti değil; arama sonuçlarında karışma riski. Alan adı, ilgili pazarlar ve marka uygunluğu incelenmeden yeniden markalamaya veya reklama para bağlama.

**Ne zaman durulur?** Yasal veri yetkisi yoksa, tenant sınırı geçmiyorsa, bankada olmayan bir tutarı “yatmış” gösteriyorsa veya bağımsız toplam yeniden üretilemiyorsa müşteri verisinde yayın durur. İyi görünen ekran bunu telafi etmez.

## 8. 30 / 60 / 90 gün: hangi sonuçta ilerlemeli?

Aşağıdaki eşikler piyasa normu değil, ilk yatırım kararını vermek için öneri. Ödeme gelmeden önce yalnız satış hazırlığı ve zorunlu güvenli veri yolu; yeni modül yok. Bir kişi yürütüyorsa eşzamanlı **en fazla iki** ilk pilot; destek sözü kapasiteye göre. Asgari sorumluluklar: satış/teslim sahibi, finans kabulünü bağımsız kontrol eden kişi, ortam ve olaylardan sorumlu teknik kişi. Aynı kişi birden çok rolü taşıyabilir ama satıcının bağımsız belge kontrolünü yazılımı yazan kişi tek başına yapmamalı.

| Dönem | İş | Devam / değiştirme eşiği |
| --- | --- | --- |
| **0–30 gün · Ödeme isteği** | İlk hafta sentetik demo ve tek sayfa teklif; 60 hesap araştırması, 12 keşif, 4–6 yazılı teklif. Güvenli ortam ve sözleşme hazırlığı. | Hedef **2 tahsil edilmiş pilot**. Bir tahsilat varsa kapsamı bitirip öğren; altı gerçekten uygun tekliften sonra hiç ücret yoksa yeni entegrasyon yapma. “Fiyat mı, veri yetkisi mi, acı mı, güven mi?” itirazlarını ayırıp bir kez segment/teklif testini değiştir. |
| **31–60 gün · Doğruluk ve tekrar** | Aynı kapsamda yaklaşık 3 ücretli teslim hedefi. Her teslimde bağımsız banka/ekstre kontrolü; eski iş süresi, yeni iş süresi, kurucu zamanı ve ölçülen maliyet. Son görüşmede ikinci kapanış teklifi. | Teknik: bütün teslimlerde kontrol toplamları tutuyor, belgesiz kalemler açık, **0 ciddi yanlış kapanış**. Ticari: **en az 2 işletme ikinci döneme ödeme yapıyor**, pilot doğrudan marjı **≥%40**, aynı kapsam eski işe göre ortanca **≥%40 ve ≥2 saat** zaman kazancı hedefi. İlk anlamlı fark listesi, veri kabulünden sonra hedef ≤2 iş günü. Ters sonuçta önce hangi adımın ret yarattığını çöz. |
| **61–90 gün · Tekrarlanabilir dağıtım** | Yenileme varsa en çok zaman alan adımı otomatikleştir: tek bağlantı veya yükleme şablonu. Kısıtlı üretim, satıştan teslimata kontrol listesi. İzinli anonim vaka çalışması; en az bir tanıştıran kanal tekrar müşteri getirebiliyor mu? | Hedef **5–8 aktif tekrar eden mağaza**, zamanı gelen ikinci/üçüncü dönemlerin gerçek ödeme kaydı, müşteri başına rutin emek **≤1 saat/ay**, tekrar eden işte **≥%65** doğrudan brüt marj; en az 1 kanalın iki ayrı uygun görüşme getirip birini ücretliye çevirmesi. Örnek küçükse kayıp oranına kesinlik atfetme. Eşikler geçilmeden self-servis/reklam/ikinci pazar yok. |

**İlk ay için zaman bütçesi (örnek):** 60 aday × 15 dakika = **15 saat** araştırma; 12 × 20 dakika = **4 saat** görüşme; hazırlık/takip ve 4–6 teklif dâhil satış için yaklaşık **30–35 saat** ayır. İki 8 saatlik pilot teslimi **16 saat** daha; güvenli ortam, teknik düzeltmeler ve profesyonel hukuk/mali danışmanlık bu saate dahil değil. Bunların nakit bütçesini gerçek tekliflerden çıkar. İlk ay reklam, mobil uygulama veya yeni kanal için harcama yapma.

**Karar ağacı:**

- **Ücret + yenileme + azalan teslim emeği** → Tek mağazalı ürünü derinleştir. Bir sonraki bütçe: normalleştirme/okuma bağlantısı, izin ve işletim. Sonra aynı satış kanalını büyüt.
- **Ücret var, yenileme yok** → Dönemsel inceleme hizmeti olabilir. Abonelik diye sayma. Yenileme nedenlerini ölç: dönemsel sorun, mevcut araç, iş değeri, fiyat veya veri yükü. Hızla otomasyon eklemek yanlış olabilir.
- **Yenileme var, emek/marj kötü** → Kapsam/bedeli düzelt, en pahalı adımı standartlaştır. Her özel talebi kabul etmek yerine ortak özellik yoksa butik hizmet modelini kârlı fiyatla sürdür veya dur.
- **Acı var, veri alınamıyor** → Önce satıcı kontrollü, yerel/anonim örnekle izinli veri yolu test et. Banka kanıtı yoksa kapsamı açıkça ekstre kontrolüne indir ve bu iş için ayrı ödeme isteğini ölç; “tam mutabakat” deme.
- **İki net segment/teklif denemesinden sonra nitelikli ilgi var ama ödeme yok** → Altı ay daha dashboard yapma. Projeyi durdur veya gözlemlenen başka bir probleme dön. Bu da yararlı bir sonuç.

## 9. Şimdi onaylanması gereken tek iş

**Ben olsam ilk yatırım olarak yeni özellik değil, “Üç Hakediş Kapanış Pilotu”nun satış ve güvenli teslim hazırlığını onaylardım.** İlk haftanın çıktıları: (1) fiyatlı bir sayfalık teklif ve örnek kapanış, (2) gerçek veriden tamamen ayrı sentetik demo ve çalışan randevu yolu, (3) ilk 20 uygun işletme/ortak için izinli tanışma planı, (4) gerçek veri gelmeden tamamlanacak güvenlik ve sözleşme kontrol listesi. İlk ayı değerlendirirken **kaç görüntülenme** değil, **kaç uygun teklif, kaç tahsilat, kaç doğrulanmış kapanış ve kaç ikinci ödeme** sorusunu sor.

Bu rapor için müşteriyle temasa geçilmedi, gerçek mağaza/banka verisi alınmadı, uygulama değiştirilmedi. Teknik dayanaklar: [depo ve çalışma sınırları](../README.md), [ürün mimarisi](product-architecture.md), [pilot teklifi](paid-pilot.md), [satıcı kabulü](seller-acceptance.md) ve [CI akışı](../.github/workflows/verify.yml). Fiyatlar ve sağlayıcı koşulları değişebilir; hukuki/mali başlıklar profesyonel teyit gerektiren karar noktalarıdır.
