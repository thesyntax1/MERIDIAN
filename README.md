# MERIDIAN

**BI & Commerce Intelligence** — finans, ürün, sipariş ve stok kararlarını kaynak kayıtlarına bağlayan çalışma alanı. Bu sürüm bir **pilot**, üretim SaaS’ı değildir.

**Plan:** [Ticari ürün ve veri planı](docs/ticari-urun-plani.md) dokuz hedefi, veri ölçütlerini ve [9/9 açık ürün koşulunu](docs/ticari-urun-plani.md#v1-yayın-kapısı) tanımlar. [Çalışma planı](docs/gelistirme-plani.md) çevrimdışı provaların durumunu ve pilotun kabul koşullarını gösterir.

[Ürün ve sistem mimarisi](docs/product-architecture.md) 12 modülün iş sorusunu, ortak veri sözleşmesini, pilot–hedef ayrımını ve yayın kapılarını tanımlar.

**Çok kanallı ürün hedefi:** Trendyol TR, Trendyol Global, Hepsiburada, Amazon, n11, Pazarama, ikas, Shopify ve WooCommerce. Tek mağazalı Trendyol TR pilotu ilk doğrulama adımıdır. [Kanal kapsamı ve ticari yayın koşulları](docs/kanal-entegrasyonlari.md) · [Entegrasyonlar → Platform hedefleri](/entegrasyonlar#platform-hedefleri). Canlı bağlantılar henüz açık değil.

## Çalıştırma

Node.js 22 ve npm gerekir.

```sh
npm ci
npm run dev
```

`http://localhost:3000` İngilizce ürün, fiyatlandırma ve SSS sayfasını açar. [İngilizce demo](/demo) sentetik defteri ve tarayıcıda çalışan CSV denemesini içerir. Türkçe genel bakış artık [/genel-bakis](/genel-bakis) adresindedir. Oradaki **Entegrasyonlar → Özel alanı aç** ile yerel test alanı oluşturulabilir. Yerel geliştirmede PGlite (gömülü PostgreSQL) tek sunucu sürecinde çalışır ve kayıtlar `.local/meridian-db` altında saklanır. Önizlemeye gerçek müşteri veya banka verisi yüklemeyin.

### Çok kanallı kaynak paketi

`npm run -s sources:sample -- DİZİN` ile boş dizine örnek üretin, `npm run -s sources:verify -- DİZİN` ile çevrimdışı doğrulayın. Mağaza/pazar/hesap kimliği, tekrarlar ve ayrı para birimlerinde bağımsız kontroller sınanır. Yerel Trendyol TR ödeme emri yalnız platform kanıtı olarak okunur; canlı bağlantı veya deftere aktarım yok. [Dosya sözleşmesi ve örnek sonuç](docs/kaynak-paketi.md).

Hepsiburada TR için `npm run -s hepsiburada:sample -- DİZİN` ve `npm run -s hepsiburada:verify -- DİZİN`, sentetik tek mağaza/TRY paketindeki sipariş, iade, kesinti ve ekstre sınıflarını hem grup hem satır bazında kontrol eder. Ayrı `hepsiburada:ledger-sample` / `hepsiburada:ledger-verify` provası, normalleştirilmiş kayıtları hakediş dağıtımı ve platform ekstresine bağlar; başarılı fiş kaynak, dağıtım, ekstre ve banka satırlarının yerel dosya/satır başvurularını gösterir. Örnek bir hakediş iki ayrı banka hareketine bölünür; bu, yalnız sentetik ortak-defter durumudur. Banka hareketleri ayrı kalır, bulunmayan banka tutarı `null` olur. İki prova da **ham Hepsiburada biçimini veya API’yi eşlemez**, gerçek banka kanıtı sağlamaz ve veri alımına yetki vermez. [Kapsam ve sınırlar](docs/hepsiburada-tr-hazirlik.md).

### Trendyol TR çevrimdışı kaynak provaları

`npm run -s trendyol:sale-check` depodaki tek sayfalık sentetik `Sale` örneğini bağımsız adet ve kuruş toplamıyla kontrol eder. Komisyon/hakediş kaynak hassasiyeti korunur, net ödeme türetilmez. Ağ isteği veya defter yazımı yok. [T01 sözleşmesi ve tekrar provası](docs/trendyol-satis-ekstresi.md).

`npm run -s trendyol:order-check` sentetik Sipariş Paketleri v2 örneğini doğrular: **1 paket, 2 kalem, 5 adet**. Kontrol kalem bazındadır; ödemeyi veya stoku hesaplamaz. [T02 sözleşmesi ve fiş](docs/trendyol-siparis-kalemi.md).

`npm run -s trendyol:claim-check` bir sentetik kısmi `getClaims` talebinin iki birimini, tarih ve durumlarıyla karşılaştırır. **Talebin kabulü para iadesi kanıtı değildir.** [T03 sözleşmesi ve fiş](docs/trendyol-iade-talebi.md).

`npm run -s trendyol:inventory-check` seçili bir sentetik onaylı varyantın adet ve kesimini doğrular. Açık `0` geçebilir; eksik değer sıfıra çevrilmez. [T04 sözleşmesi ve fiş](docs/trendyol-urun-stok.md).

`npm run -s trendyol:return-check` tek bir sentetik `settlements` iade hareketinin **18.749 kuruş borcunu** tarih, kimlik ve yönüyle bağımsız kontrol eder. İade talebi, müşteriye para iadesi veya banka hareketi olarak işlenmez. [T05 sözleşmesi ve fiş](docs/trendyol-iade-ekstresi.md).

`npm run -s trendyol:service-fee-check` filtreli bir sentetik `otherfinancials` örneğini ayrı panel kontrolüyle eşleştirir: **8.347 kuruş borç, açık sıfır alacak**. Sorgudan gerçek satır türü, fatura brüt/KDV/net veya hakediş türetilmez. [T06 sözleşmesi ve doğrulama sınırı](docs/trendyol-platform-hizmet-bedeli.md).

`npm run -s trendyol:sale-pages-check` tek kesimde iki sentetik `Sale` sayfasını doğrular: **501 tekil hareket, 628.437 kuruş alacak**. Eksik/tekrar sayfa, kimlik çakışması ve toplamı değiştirmeyen satır tutarı farkı da sonucu durdurur. [T07 sözleşmesi ve fiş](docs/trendyol-satis-ekstresi-sayfalari.md).

`npm run -s trendyol:sale-reread-check` aynı işlem penceresinin iki sentetik okumasını karşılaştırır: **ikinci okumada 1 yeni gözlem, +3.742 kuruş**. İlk fiş değişmez; tekrar veya sayfa sırası fark yaratmaz, kayıp veya değişen satır incelemeye kalır. [T08 sözleşmesi ve fiş](docs/trendyol-satis-ekstresi-yeniden-okuma.md).

`npm run -s trendyol:order-cancel-check` kısmi iptal sonrası eski `Cancelled` paket ile yeni paketi açık köken bağıyla ayırır. **8 başlangıç adedi = 5 kalan + 3 iptal**; eski paketin adedi yeniden sayılmaz. [T09 sözleşmesi ve fiş](docs/trendyol-kismi-iptal-paketi.md).

`npm run -s trendyol:order-split-check` iptal olmadan bölünen bir sentetik paketi kontrol eder: **9 adet → 4 + 5**. İki yeni paketin kökeni ve kalem dağılımı ayrı doğrulanır; eski `UnPacked` paket tekrar sayılmaz. [T10 sözleşmesi ve fiş](docs/trendyol-iptalsiz-paket-bolunmesi.md).

`npm run -s trendyol:inventory-reread-check` aynı varyantın iki ayrı stok gözlemini karşılaştırır: **0 → 7 adet**. İlk fiş korunur; okuma ve kaynak değişiklik zamanları ayrı, eksik adet sıfır değil. [T11 sözleşmesi ve fiş](docs/trendyol-stok-yeniden-okuma.md).

`npm run -s trendyol:inventory-variants-check` tek üründeki **0 ve 12 adet** stok bildirimini iki ayrı varyantın kontrolüne bağlar. Toplamı değiştirmeyen adet takası da bloke olur. [T12 sözleşmesi ve fiş](docs/trendyol-iki-varyant-stok.md).

`npm run -s trendyol:inventory-variants-reread-check` sırası ters iki stok okumasında aynı ürünün varyantlarını ayrı karşılaştırır: **0 → 0** ve **12 → 7 adet**. İlk fiş korunur; eksik ikinci okumada yeni adet yayımlanmaz. [T13 sözleşmesi ve fiş](docs/trendyol-iki-varyant-yeniden-okuma.md).

`npm run -s trendyol:inventory-products-check` aynı stok kodunu taşıyan iki ürünü **0 ve 9 adet** olarak ayrı doğrular. Adet takası veya varyantın yanlış ürünün altına taşınması sonucu kapatır. [T14 sözleşmesi ve fiş](docs/trendyol-iki-urun-ortak-stok-kodu.md).

`npm run -s trendyol:inventory-pages-check` aynı stok kodlu iki ürünü tek kesime bağlı iki sayfada **0 ve 9 adet** olarak ayrı doğrular. Eksik ya da yinelenen sayfa ve iki sayfada tekrarlanan ürün kısmi fiş üretmez. [T15 sözleşmesi ve fiş](docs/trendyol-iki-stok-sayfasi.md).

`npm run -s trendyol:inventory-pages-reread-check` iki bağımsız kontrollü T15 kesiminde sayfa değiştiren ürünleri kendi kimlikleriyle eşleştirir: **0 → 0** ve **9 → 4 adet**. Sayfa değişimi stok hareketi değildir; eksik veya çelişkili kesimde kısmi sonuç yayımlanmaz, ilk fiş korunur. [T16 sözleşmesi ve fiş](docs/trendyol-iki-stok-sayfasi-yeniden-okuma.md).

### PostgreSQL ile pilot kurulum

- **Devreye alma ön kontrolü:** `npm run -s pilot:preflight -- --expect closed` yalnız ayarları okur. Yetkili ayrı dağıtımda `--verify-deployment` ile HTTPS, davet/kayıt kapıları ve salt okunur PostgreSQL şema/rol yoklaması. Onay yerine geçmez. [Devreye alma ve durdurma kılavuzu](docs/pilot-devreye-alma.md).
- **Sentetik özel pilot provası:** `npm ci` ardından `npm run pilot:rehearse`. Davet, hakediş CSV’si, hesap ayrımı, veri alımını durdurma ve tek hesap askısını sınar. Askı öncesi ve sonrası arşivler ayrı PostgreSQL kümelerine döner. Eski kesimde askı, uygulama açılmadan önce arşiv dışında tutulan karardan yeniden uygulanır. [Saklama, iade ve silme provası](docs/pilot-veri-yasam-dongusu.md) bir seçili alanı yalnız geçici kopyada kaldırır; kontrol raporlarını ve eski arşivde kalan kaydı ayrı doğrular. Sonraki geri dönüşte arşivden gelen kayıtlar ayrı sentetik silme kararıyla uzlaştırılmadan uygulama açılmaz. [Üç hakedişlik finansal iade](docs/pilot-veri-yasam-dongusu.md#sınırlı-finansal-iade) dört CSV’yi, kaynak kapalıyken ve ayrı teslim özetiyle doğrular. [Gereksinimler ve sınırlar](docs/private-pilot-rehearsal.md).
- **Tek hesap askısı:** `npm run -s customer:access -- inspect` salt okunur; `suspend` tam kapsam ve fiş teyidi ister. Oturum ve yeni giriş kapatılır, defter silinmez. [Yetkili kullanım ve geri dönüş sınırları](docs/customer-access.md).
- Bir PostgreSQL veritabanı için `DATABASE_URL` tanımlayın. Uygulama bağlantı havuzu ve sürümlü SQL geçişi kullanır. Başlangıçta veritabanında `meridian` şemasını ve tabloları oluşturmaya yetkili bir rol gerekir. Uzak bağlantıda TLS ve sertifika doğrulamasını veritabanı sağlayıcınıza göre ayarlayın.
- Yerelde bir PostgreSQL örneği için `.env.example` dosyasını `.env` olarak kopyalayın, **kendinize ait test parolasını** hem `MERIDIAN_DB_PASSWORD` hem `DATABASE_URL` değerinde kullanın ve `docker compose up -d postgres` çalıştırın. Bağlantı noktası yalnızca yerel makineye açılır. URL’de özel karakterler kodlanmalıdır.
- `MERIDIAN_ORIGIN` gerçek HTTPS uygulama adresi olmalı. Ayrı özel pilotta `MERIDIAN_ALLOW_SIGNUP=0` zorunludur; `1` yalnız yerel sentetik denemelerde açık kayıt içindir. Ters proxy doğru host bilgisi iletmeli; kullanıcıların DB’ye doğrudan erişimi olmamalıdır.
- `npm run build && npm start` üretim derlemesini başlatır. DB yapılandırılmadığında örnek ve yerel CSV modu çalışır; özel veri alanı çalışmaz. `MERIDIAN_DB_MODE=embedded` tek süreçli bir **test** derlemesi içindir; gerekirse `MERIDIAN_DATA_DIR` bir kalıcı klasöre ayarlanabilir. `MERIDIAN_PREVIEW_SITE=1` yalnızca Arena’nın HTTPS önizlemesinde bölümlenmiş oturum çerezi kullanır.

## İngilizce vitrin ve müşteri çalışma alanı

[Ürün](/) · [Fiyatlandırma](/#pricing) · [SSS](/#faq) · [CSV rehberi ve şablonlar](/data-guide). Demo ücretsiz ve sentetik; tek seferlik TL 10.000 + KDV pilot teklifi abonelik değildir. Online ödeme ve canlı entegrasyon yoktur.

[Müşteri alanı](/workspace) onaylı HTTPS + PostgreSQL kurulumunda davetle etkinleştirilir. Boş bir defterle başlayın, dosyayı doğrulayın ve açık onayla kaydedin. Net satış, kayıtlı sonuç, maliyet kapsamı ve hakediş farkları yüklenen kayıtlarla hesaplanır; sürüm ve aktarım fişi saklanır. [Kurulum, davet ve veri kabulü kılavuzu](docs/customer-workspace.md). Önizlemede gerçek veri girişi kapalıdır.

**[Kapanış Asistanı provası](/close-assistant):** Hatalı sentetik ekstreyi seç, işaretlenen tutar alanını düzelt, doğrula ve açık onayla ilgili hakediş kanıtına geç. Prova tarayıcıda kalır. Özel alanda Meridian şablonları başlıktan eşleştirilir; onaylanan yüklemeden açılan hakediş incelemesi o defter sürümüne ve tarihe sabittir. Önceki sabit incelemeyi aynı tarih kesiminde yeni sürümle kıyaslayıp eksik kanıtı ve sıradaki kontrolü tek sayfada yazdırabilirsiniz. [Dosya akışı ve sınırlar](docs/customer-workspace.md) · [Sabit kıyas ve kapanış özeti](docs/payout-recheck.md).

## Karar masası · Money Recovery, Profit Guard ve Daily Command

[Sentetik örneği dene](/command-center) · [Davetli müşteri masası](/workspace/command) · [İş akışı ve hesap kuralları](docs/decision-desk.md).

- **Money Recovery Center** beklenen hakedişi, platform ekstresini ve bankayı ayrı karşılaştırır. Ekstre farkını eşleşen kaynak türlerine ve eşleşmeyen satırlara ayırır. [Ekstre satır köprüsü](docs/statement-line-bridge.md), net fark sıfır olsa da birbirini götüren artı ve eksi satırları sabit kesimde gösterir. Sipariş ve dosya dayanağıyla sürümlü inceleme taslağı indirilebilir; olası farklar doğrulanmış kayıp veya tahsilat değildir. [Payout recheck](docs/payout-recheck.md) aynı hakedişi iki sürümde aynı tarihe kesip yeni banka/ekstre kayıtlarını ve eklenen dayanakları ayrı gösterir.
- **Profit Guard** bilinen ürün maliyeti ve açık senaryo girdileriyle kampanya katkısını, başa baş fiyatı ve hedef marj eşiğini hesaplar. Eksik maliyet sıfır kabul edilmez. [Volume hurdle](docs/campaign-volume.md) tek seferlik kampanya gideri ve birim başına ilave stres maliyetiyle, mevcut toplam katkıyı yakalamak için gereken adedi girilen adet sınırıyla karşılaştırır. **Find minimum campaign price** seçilen adet ve fiyat tavanında toplam katkıyı koruyan fiyatı, birim marj hedefini de karşılayan fiyattan ayırır. Bu denemeler talep tahmini değildir ve takip listesine yazmaz. Riskli fiyat senaryoları ayrıca sabitlenebilir; fiyat ve stok değiştirilmez.
- **Daily Command** defter, güncel stok planı, belgeli açık tedarik ve sabitlenen senaryolardan kaynak bağlantılı görevler çıkarır. Notla tamamla, ertele veya kapat; dayanak değişirse önceki karar kaybolmadan görev yeniden açılır. [Karar geçmişi](docs/task-history.md) notları, durumları, erteleme tarihlerini ve karar anındaki dayanağı seçilen görev revizyonuna kadar gösterir. Geçmiş ve CSV güncel görev durumundan ayrıdır. [Takip ajandası](docs/follow-up-agenda.md) erteleme dönüşlerini kayıtlı tedarik ve modellenen risk tarihlerinden ayırır. `.ics` yalnız seçilmiş erteleme dönüşlerini içerir; eşzamanlama veya gönderim yapmaz.

Müşteri erişimi aynı HTTPS/PostgreSQL davet kapısında kalır. Şema 10 karar günlüğünü, şema 11 [tek hesap askısını](docs/customer-access.md) ekler. Önizleme sentetiktir; gerçek veri kabulü veya canlı entegrasyon yoktur.

## Cash Runway · nakit tamponu ve stres senaryosu

[Karar masası → Cash Runway](/command-center). Açılış kapanış bakiyesi, vadeli açık tahsilat/ödemeler ve minimum tamponla normal ve gecikmeli gün sonu projeksiyonu oluştur. İlk tampon altı günü ve ilgili kayıtları aç. **Payment timing** ile bir açık ödemeyi aynı dönem içinde ileri almanın etkisini dene; tutar ve diğer kalemler değişmez. **Test a missing receipt** ile tek bir beklenen tahsilat gelmezse tamponun hangi gün etkileneceğini ve mümkünse aynı tarih için gereken en düşük tutarı gör. **Compare saved plans** ile iki kayıtlı projeksiyonun farklarını incele: dönem, defter sürümü ve hesap kuralları eşleşirse günlük bakiye farkı açılış, tahsilat ve ödeme kalemlerine ayrılır. Karşılaştırma ve deneme ödemeyi, kaydı ya da takibi değiştirmez. Bir ekstre için desteklenmeyen tahsilat bakiyeye eklenmez; tarihsiz tutar ayrı görünür. Senaryo kaydı ve günlük takibe alma ayrıdır; eski dayanak yenileme görevi üretir, güncel riskmiş gibi görünmez. [Kılavuz ve sentetik kontrol](docs/cash-runway.md). Mevcut nakit motoru kullanılır; yeni şema, gerçek ödeme veya banka bağlantısı yoktur.

## Pazar açılımı ve lansman hazırlığı · v0.24

[Pazar açılımını aç](/pazar-acilimi) → **Bağlı örneği dene**. Ürün portföyü ve Ürün kararları, seçili SKU, kanal, defter sürümü ve tarih aralığını **maliyet köprüsüne** taşır. Tam kayıt varsa birim maliyet açık onayla alınır; eksik maliyet sıfır sayılmaz. Rapor parası TRY değilse yönü, tarihi ve notu belli ayrı bir maliyet kuru gerekir.

Pazar kıyası, birim ekonomisi ve bütçe/adet sınırına göre önerilen **deneme sepeti** birbirini izler. **Lansman hazırlığı**, seçili denemenin açık kontrollerini, dayanaklarını, sorumlu ekibini ve takip gününü TXT özete alır. Yalnız maliyet dayanağı defterden okunur; sonuçlar tahmindir. v0.23 dosyaları açılır. Özel plan ortak tarayıcı yuvasına yazılmaz; yetkili alanda JSON olarak açılır ve kaynak ayrıca doğrulanır. Canlı kur, otomatik satış, ödeme ve dil seçimi yok. [Bağlı yürüyüş ve hesap sözleşmesi](docs/pazar-acilimi.md).

## İnceleme oturumu · v0.22

[İnceleme oturumunu aç](/inceleme-oturumu). Bir sabit pakette **Gündem oluştur**’u seçip dosyaları veya belirli dayanak bağlarını gündeme alın. Her madde için takip günü, kaynak bekleme ve karar notu ayrı; oturum listesi gecikenleri ve yaklaşanları gösterir. Bütün maddelere karar kaydedilince oturum arşivlenebilir.

[Sabit örnek oturum](/inceleme-oturumu?id=fd220001-0000-4000-8000-000000000001&demo=1) · [Kullanım, çıktılar, API ve şema 8](docs/review-meetings.md). Her revizyonun tutanağı, tam gündem CSV’si ve açık takip takvimi (`.ics`) vardır. Yeni aktarım eski tutanağı değiştirmez. Kararlar deftere, banka kaydına veya kontrol dosyasına yazılmaz.

## Paket atölyesi · v0.21

[Paket atölyesini aç](/paket-atolyesi). **ZIP doğrulama** cihazda, sunucuya yüklemeden çalışır: manifest SHA-256’larını, sütunları ve dayanak bağlarını denetler. **A/B kıyası** aynı dosyaların iki sabit arşivinde yalnız A’da/B’de kalan farkları ve değişen bağları gösterir. **Kaynakla eşleştir**, isteğe bağlı olarak aynı yetkili kesimi yeniden üretir. Doğrulama fişi, tüm farkların CSV’si ve toplantı fişi indirilebilir.

**Sürüm ilerlemesi örneği** ve **Dayanak alma örneği** girişsiz çalışır. Yerel doğrulama imza değildir; özel arşiv ve fişleri yalnız yetkililerle paylaşın. [Kullanım ve doğrulama sınırları](docs/packet-workshop.md).

## İnceleme paketi · v0.20

Takip radarından en çok sekiz dosya seçin. **Sabit paketi aç**, seçilen revizyonları aynı defter sürümünde okur. Birden fazla dosyadaki aynı fark kaydı tek kez sayılır; dosyaya göre yeni aktarım veya eski bağlam rolü değişebilir. Özet, yedi kontrol, kaynak indeksi ve dosya-kayıt ilişkileri SHA-256 manifestli ZIP olarak alınabilir. Paket, yeni aktarımla veya arama/sayfayla değişmez.

[Örnek paket](/kontrol-dosyasi?packet=1&version=2&pin=fd170001-0000-4000-8000-000000000001%3A2&pin=fd170002-0000-4000-8000-000000000002%3A1&pin=fd170003-0000-4000-8000-000000000003%3A2&pin=fd180004-0000-4000-8000-000000000004%3A1&pin=fd190005-0000-4000-8000-000000000005%3A2&demo=1) · [Kapsam, ZIP ve API](docs/close-reviews.md#inceleme-paketi). Salt okunur; günlük notu ve aktör pakete girmez. Tutarlar dosya bazındadır, toplanmaz.

## Takip radarı · v0.19

**Takip radarı**, Kontrol Dosyalarını açmadan hangi dayanağın değiştiğini ve hangi takibin geciktiğini gösterir. Bugün, geciken ve önümüzdeki yedi gün ayrı; ilgisiz aktarımlar yeni dayanak uyarısı oluşturmaz. Arama, durum ve kanal filtreleri URL’de kalır. Değişen dosyadan sabit revizyon/sürüm farkına geçilebilir.

[Örnek radarı aç](/kontrol-dosyasi?radar=1&demo=1) · [Geciken örnek](/kontrol-dosyasi?radar=1&attention=overdue&demo=1) · [Kuyruk, CSV ve takvim kuralları](docs/close-reviews.md#takip-radarı--v019). Filtredeki bütün dosyalar CSV’ye, yalnız tarihli açık takipler `.ics` dosyasına alınır. Bu salt okunur görünüm yeni şema, otomatik bildirim veya muhasebe işlemi eklemez.

## Dayanak farkı · v0.18

**Dayanak farkı**, bir Kontrol Dosyası revizyonunu seçili defter sürümüyle veya dosyanın sonraki revizyonuyla aynı dönem ve kanalda karşılaştırır. Yeni aktarılan kayıtlar, defterde zaten bulunup inceleme kapsamına sonradan giren eski kayıtlardan ayrılır. Yedi kontrolün önceki/sonraki hali, sayfalı kaynak satırları ve sabit bağlantılı tam filtreli CSV vardır.

[Örnek: banka kaydı yok → belgeli ₺0](/kontrol-dosyasi?id=fd180004-0000-4000-8000-000000000004&revision=1&compareRevision=2&demo=1) · [Okuma ve CSV kuralları](docs/close-reviews.md#dayanak-farkı--v018). Salt okunur; şema ve eski dosya CSV’leri değişmedi.

## Kontrol dosyası · v0.17

**Kontrol dosyası** (`/kontrol-dosyasi`) Kapanış Kontrolü’nde seçtiğiniz dönemi, kanalı ve defter sürümünü ilk not ve takip günüyle sabitler. Dosyada not ekleyin, takip gününü değiştirin, kaynak bekleyin veya incelemeyi tamamlayın. İlgisiz defter aktarımları eski dayanağı geçersiz kılmaz; ilgili bir kayıt değişirse yeni dayanağı açıkça ekleyin. Eski revizyonlar ve CSV’leri korunur.

[Salt okunur örnek](/kontrol-dosyasi?demo=1) ve [kullanım, API, şema 7 geçiş kılavuzu](docs/close-reviews.md). Bu akış muhasebe kapanışı, ödeme veya harici hatırlatma oluşturmaz.

## Kontrol masaları · v0.16

- **Kapanış kontrolü** (`/kapanis-kontrolu?demo=1`): dönemin yedi kontrolü, ayrı ekstre ve banka farkları, dosya/kayıt dayanağı ve indirilebilir kontrol fişi. Toplam eşit olsa bile satır farkları görünür.
- **Gider atlası** (`/gider-atlasi?demo=1`): net gider, pozitif kayıt ve alacaklar; satışa bağlı, atanmamış ve yalnız nakdi etkileyen hareketler ayrı.
- **Satış köprüsü** (`/satis-koprusu?demo=1`): iki eşit dönemin indirim sonrası satışındaki adet, karma ve fiyat etkileri; yalnız bir dönemde gözlenen kanal–SKU’lar ve kaynak satırları.
- **Maliyet nabzı** (`/maliyet-nabzi?demo=1`): satıştan sonraki eşit gözlem penceresinde ağırlıklı birim maliyet; geç, eksik, açık pencere ve belgeli sıfır ayrımı.

Dört masa aynı iki sürümlü sentetik örneği paylaşır. Özel alanda defteri salt okunur kullanır; tarih/kanal/sürüm, filtreli tam CSV ve taşınabilir dayanak bağlantıları vardır. Dönem kapatma, muhasebe onayı veya tahsilat yapmaz. [Örnek yürüyüş, hesap kuralları ve API](docs/control-desks.md).

## Planlama masaları · v0.15

- **Satış ritmi** (`/satis-ritmi?demo=1`): hafta günlerine yayılan satış takvimi; adet, sipariş veya indirim sonrası satış. Tek kanal ve SKU’ya, ardından seçilen günün kaynak satırlarına inin. Kayıtsız gün ile belgeli sıfır ayrıdır.
- **Paket planlayıcı** (`/paket-planlayici?demo=1`): aynı kanaldan iki ürünün birim dayanağını alın, aynı sepette ayrı satış ile paket fiyatını kıyaslayın. Birim zarar eşiği, azami indirim ve ikame hariç gereken yeni paket sayısı görünür.
- **Hedef pusulası** (`/hedef-pusulasi?demo=1`): gerçekleşen kesimine kadar kayıtlı net satış ve sonucu hedefle karşılaştırır. Geçen takvim gününe göre tempo, kalan fark ve günlük gereksinim; maliyeti eksik sonuçla tempo hükmü yok.

Üçünde de tarih, kanal, sürüm ve dayanak CSV’si var. Plan taslakları sekmede kalır ve ayrı CSV alınabilir. Hiçbir plan mağaza, stok, nakit veya defter kaydı yazmaz. [Kullanım, örnek rakamlar ve hesap sözleşmesi](docs/planning-desks.md).

## Büyüme masaları · v0.14

- **Ürün portföyü** (`/urun-portfoyu?demo=1`): kanal–SKU bazında ABC satış dağılımı, satış yoğunlaşması ve kayıtlı sonuç. Satış payı ile iade/gider hareketleri ayrı; ürünün kaynak satırına inilebilir.
- **Sepet laboratuvarı** (`/sepet-laboratuvari?demo=1`): birlikte alınan ürünleri aynı kanalın tekil siparişlerinden sayar. İki yönde koşullu oran, kanal tabanı, örnek kapsamı ve bağlı satış belgeleri görünür.
- **Maliyet tamamlama** (`/maliyet-tamamlama?demo=1`): eksik, ileri tarihli ve kaydedilmiş ürün maliyetlerini ayırır. Bir belgeye ait kalemleri taslağa alıp etkisini görün. Yalnız özel alanda ve açık onayla, güncel deftere yeni maliyet sürümü eklenir.

Girişsiz iki sürümlü örnek özel defterden ayrıdır ve kayıt yapmaz. Üç masada sabitlenebilir kapsam, tam filtreli rapor CSV’si ve dayanaklar var. [Büyüme masaları, örnek yürüyüş ve sınırlar](docs/growth-desks.md).

## Analiz masaları · v0.13

- **Kanal radarı** (`/kanal-radari?demo=1`): aynı defter sürümünde eşit uzunlukta iki dönem, üç kanalın kayıtlı sonucu, günlük satış/kâr grafiği ve bileşen köprüsü. Grafik gününden kaynak satırına inin.
- **İade merceği** (`/iade-mercegi?demo=1`): satış dönemi ve iade gözlem kesimini ayrı seçin. İade ve ters kayıtları satışa bağlayın; dönemde işlenen eski satış iadelerini ayrı filtreleyin.
- **Defter sürüm farkı** (`/defter-surumleri?demo=1`): aynı tarih ve kanalda iki aktarımı karşılaştırın. Eklenen kayıtları gün, tür ve dosyaya göre bulun; banka/ekstre ile kâr etkisini ayırın.

Özel alanda üç masa finans defterini **salt okunur** kullanır. İki sürümlü örnek diğer demolardan ve özel veriden ayrıdır. Sabit kapsam bağlantıları, filtreli CSV ve görünüme özel yazdırma desteği bulunur. [Kullanım ve hesap kuralları](docs/ledger-analysis.md).

## Karar defteri ve takip takvimi · v0.12

**Karar defteri** (`/karar-defteri`) Fiyat Stüdyosu’ndan A/B modelini, seçilen planı, hipotezi ve sabit SKU/kanal tabanını özel alana kaydeder. Kararı takibe alın; eşit uzunlukta iki dönemi, inceleme gününü ve not geçmişini görün. Takip Takvimi vadesi gelen ve yaklaşan kararları ayırır; `.ics` olarak indirilebilir.

Dönem kapanınca kanalın kaynak kesimi kontrol edilir. Açık onayla ölçümü ve defter sürümünü sabitleyin. Taban dayanağı değişmişse, maliyet eksikse veya hareket yoksa kâr farkı yazılmaz. Fiyat varsayımı gerçek sonuç değildir; mağazaya veya finans defterine yazılmaz. Salt okunur örnek, karar CSV’si ve [kullanım kılavuzu](docs/decision-journal.md).

## Ürün karar masası · v0.11

**Ürün kararları** (`/urun-kararlari`), aynı SKU ve kanalın bitişik iki eşit dönemini aynı defter sürümünde inceler. Kâr farkı satış, indirim, iade ve giderlere ayrılır; maliyet kaydı eksikse karşılaştırma yapılmaz. İki dönemin kaynak satırları ve ayrı dönem CSV’si vardır.

**Fiyat Stüdyosu** ayrı varsayımlarla A/B, üç satış hacmi, başabaş fiyat/adet ve hedef kâr eşikleri üretir. Sonucu CSV olarak, girdileri aynı kesimde yeniden açılan yerel JSON olarak alın. Hesaplama ve yerel dosya, deftere, mağazaya veya siparişlere yazmaz. [Hesap, örnek ve kullanım kılavuzu](docs/product-decisions.md).

## Kâr denetimi ve ücretli pilot · v0.10

**Kâr denetimi** (`/kar-denetimi`) negatif SKU sonuçları, ekstre/banka farkları ve eksik kaynakları ayrı gösterir. Her bulgu aynı defter sürümünün hareketlerine bağlıdır. İlk ve son kesimdeki **bağımsız banka hareketleri** karşılaştırılabilir; yeni hareket kâr veya geri kazanım olarak yazılmaz. Sabit kesim ve dayanaklı CSV ile [denetim kılavuzu](docs/profit-audit.md).

**Ücretli pilot** (`/pilot`) çalışma alanından ayrı, bir Trendyol mağazası ve üç hakediş için satış sayfasıdır. Etkileşimli sentetik kapanış ve CSV (`/pilot/ornek`), **₺10.000 + KDV** standart teklif taslağı ve A4 (`/pilot/teklif`), belge almayan görüşme taslağı var. Yetkili iş adresi `MERIDIAN_PILOT_CONTACT_EMAIL` ile ayarlanırsa `mailto` açılır; aksi halde sadece yerel kopyalama. Gönderim, rezervasyon ve ödeme uygulama dışında. [Satış başlangıç paketi](docs/pilot-satis-baslangic.md) · [Güvenli teslim kapısı](docs/pilot-guvenli-teslim.md). Gerçek veri alımı, satıcı kabulü ve satış bu hazırlıkla açılmaz.

## Trendyol satıcı kabulü · yerel paket

`npm run ledger:acceptance-sample -- DİZİN` sentetik bir paket hazırlar; `npm run ledger:acceptance -- DİZİN` aynı kesimde üç hakedişi, bağımsız kuruş kontrollerini ve sipariş–dönem köprüsünü doğrular. Banka ve `PAID` ayrı; toplamı sıfır yapan satır farkları bile inceleme ister. [`ledger:delivery-check`](docs/seller-acceptance.md#indirilen-hakediş-özetini-karşılaştırın) kabul paketini ayrıca uygulamadan indirilen sabit sürüm hakediş özetiyle karşılaştırır. Kontroller çevrimdışı çalışır; gerçek satıcı kabulü henüz yapılmadı. [Çalıştırma ve yerel veri hazırlama](docs/seller-acceptance.md).

## Sipariş zekâsı · v0.9

**Sipariş zekâsı** (`/siparis-zekasi`), finans defterindeki sipariş sonuçlarını işlem tarihi, kanal ve defter sürümüyle açar. Bir tutara tıklayın: indirim/iade/gider köprüsü, özgün dosya ve kayıt numarası, maliyet kapsamı ve bağlı hakedişler aynı kesimdedir. Bankaya gelen para ve sipariş kârı ayrı; atanmamış giderler sadece dönem toplamında kalır.

Örnekte `TY-61001` **₺598,85 kayıtlı sonuç** gösterir; siparişlere bağlı **₺933,10 − ₺34,10 atanmamış gider = ₺899,00** dönem sonucu. Bağımsız `CASE-320` CSV paketi **₺320 katkıyı** kontrol eder, tam net kârı değil. [Ekran yürüyüşü, API ve örnek dosyalar](docs/order-intelligence.md).

Genel bakış ve satış CSV raporu finans defteriyle birleştirilmez. Satış CSV raporunda ölçünün adı **Kayıtlı kâr** (dışa aktarma başlığı `Kayıtlı kâr (TRY)`); hesaplama ve içe aktarma biçimi değişmedi.

## Çalışma brifingi ve görünüm · v0.8

**Çalışma brifingi** (`/brifing`), finans, stok, nakit ve tedarik masalarının son kaynak kesimlerini, etkin/kritik bulgu sayılarını, ilk beş önceliği ve son beş kararı bir araya getirir. Her alanın bulgu sayısından filtrelenmiş kuyruğa, bulgu satırından doğrudan kayda geçilir. Kaynak eksikse ya da eskiyse durum açıkça gösterilir; salt okunur örnek, özel alanla karışmaz.

**Görünüm ayarları** ile Açık, Koyu veya Sistem temasını, Rahat veya Kompakt aralığı seçin. Tercihler ve masaüstü kenar çubuğu durumu bu tarayıcıda kalır. Dar ekranda geniş tablolar kaydırılırken ilk sütun görünür kalır. Hesaplama ve kayıt şeması değişmedi. [Brifing, bağlantılar ve doğrulama](docs/workspace-briefing.md).

## Çalışma alanı yenilemesi · v0.7

**Genel bakış** kayıtlı kârı, etkileşimli kârlılık trendini ve açık aksiyonları öne çıkarır. Finans, stok planı, tedarik ve nakit masaları tek ekrandan açılır. **Ctrl/⌘ + K** sayfa, ürün ve SKU arar; telefonda sık kullanılan ekranlar alt menüde, tedarik siparişleri yana kaydırmasız kartlardadır.

Yerel soğuk açılış ölçümünde genel bakışın aktarılan JavaScript’i **%39**, font baytları **%77** azaldı. Arayüz yenilemesi hesaplama kurallarını veya saklanan sürümleri değiştirmez. [Kullanım ve ölçüm ayrıntıları](docs/interface-refresh.md).

## Tedarik defteri · v0.6

**Tedarik defteri** (`/tedarik-defteri`) fonlanan stok planından sipariş taslağı açar. Belgeli teyidi, kısmi teslimi, yeni vadeyi ve iptali ayrı hareketlerle izler; Operasyon merkezi geciken açık kalemi sipariş sürümüne bağlar. Stok planlayıcı, açık geliş için **defter veya CSV** kullanır; teslim kaydı stok sayımı, borç veya ödeme yaratmaz.

26 Kasım örneğinde **36 plan / 12 teslim / 24 açık**. Revize kesimde **6 iptal** ile **18 açık** kalır. Örnek yürüyüş, tarih kuralları, CSV ve pilot sınırları: [tedarik defteri kılavuzu](docs/purchase-register.md).

## Nakit takvimi · v0.5

**Nakit takvimi** (`/nakit-takvimi`) gün sonu banka kapanışından başlayıp açık ödeme ve tahsilatları tarihine yerleştirir. Pozitif ve bankada kapanmamış ekstre üst sınırdır; vade veya dayanak yoksa takvime girmez. Normal ve stres bakiyesini, tampon açığını ve alım sepeti için varsayımsal uygun ödeme gününü aynı ekranda gösterir. Kaydetmek operasyon takibini değiştirmez; yalnız açıkça takibe alınan güncel senaryo inceleme bulgusu üretir.

Örnek, **23 Kasım’da ₺1.400 stres bakiyesi** ve **₺600 tampon açığı** gösterir; ilk uygun stres vadesi **29 Kasım**. Sürüm, kaynaklar, CSV şeması ve tekrarlanabilir 11 dosyalı kontrol için [nakit takvimi kılavuzu](docs/cash-calendar.md).

## Operasyon merkezi ve stok planlayıcı · v0.4

- **Operasyon merkezi** (`/operasyon-merkezi`) son finans defteri, etkin stok planı, takipteki nakit senaryosu ve geciken tedarikten inceleme kuyruğu üretir. Özel alanda durum ve not kaydedilir; karar geçmişi, kanıtlanan kaynak sürümleri ve CSV erişilebilir. İlgisiz yeni veri eski kararı bozmaz; ilgili dayanak değişirse bulgu yeniden açılır.
- **Stok planlayıcı** (`/stok-planlayici`) kesimde biten 98 gözlem günü, tarihli açık alım ve paket/asgari alımla tahmin ve bütçeli sepet hazırlar. Kısıtlı veya kayıtsız gün sipariş önerisini durdurur. Sürümlü plan, dayanak makbuzu ve aynı girdiden A/B kıyası vardır; otomatik sipariş vermez.

Örnekte **₺9.000** bütçeden **₺8.100**’lük sepet çıkar, yeni alım öncesi **9 adet** risk ayrı kalır. Özel örnek akışı, dosya şemaları, sınırlar ve çevrimdışı doğrulama: [operasyon ve stok kılavuzu](docs/operations-and-stock.md).

## Finans defteri · v0.3

**Finans defteri** (`/finans-defteri`) sipariş kalemini, kısmi iade/iptali, gider/kesintiyi, hakediş dağıtımını, pazaryeri ekstresini ve banka hareketini ayrı tutar. Ekstre farkı ile banka farkı birbirine veya kâra karışmaz. Her farkın kaynak olaylarını, dosya/satırını ve defter sürümünü açabilir, aynı kesimi CSV olarak indirebilirsiniz. Örnek ekran açıktır; özel deftere kendiliğinden veri girmez.

Test alanında **Örnek dosyaları seç → Paketi doğrula → Deftere kaydet**. `TY-1114-A` için **−₺16,90 ekstre farkı** ve bundan bağımsız **−₺4,00 banka farkı** görünür. Ham API dosyaları bu aşamada otomatik eşlenmez. Yerel bağımsız kontrol komutları, dosya şemaları, işlem kuralları ve gerçek satıcı pilotu için [finans defteri kılavuzu](docs/finance-ledger.md).

## Satış, stok ve ödeme CSV pilotu

Özel çalışma alanında **Entegrasyonlar** altında üç ayrı şablon vardır. Birbirine bağlı örnek senaryoyu denemek için sırasıyla **Satış**, **Stok** ve **Ödeme** sekmelerindeki Örnek CSV’leri yükleyin. Mutabakat ekranında `TY-1001` için **₺300,00 eksik ödeme** sinyali ve dayanak `SIP-101`; stok ekranında `SKU-101` için risk görünür.

| Dosya | Girdi ve hesaplama |
| --- | --- |
| Satış | Bir satır bir sipariş kalemidir. Kanal + sipariş + satır anahtarı tekrarlanamaz. Aynı sipariş genel toplamda bir kez, ürün bazında her ilgili üründe bir kez sayılır. Eski tarih–SKU–kanal toplam şablonu kâr hesabı için de kabul edilir; sipariş/ödeme eşleştirmez. |
| Stok | Bir dosyada tek kesim tarihi; her SKU için adet, birim maliyet ve tedarik süresi. Tahmin, kesimi kapsayan 28 günlük satış geçmişi ister. Sıfır satışlı günlere ilişkin ayrı bir kaynak teyidi bulunmaz. |
| Ödeme | Kanal + ödeme referansı satıştaki `payout_ref` ile eşleşir. Boş `received` bekleyen ödemedir; sıfır, kaydedilmiş sıfır ödemedir. Eşleşme veya geçerli tarih yoksa beklenen tutar ve fark gösterilmez. Beklenen tutar **brüt satış − kayıtlı iade − kayıtlı komisyon** ile karşılaştırılır; yalnızca bu sözleşmeye uyan kayıtlar için geçerlidir. |

CSV, UTF-8 ve virgül ayraçlı olmalıdır. Tarihler `YYYY-AA-GG`; tutarlar TRY ve nokta ondalık biçimindedir. Gider alanları pozitif kesinti olarak kaydedilir; ödeme tutarı negatif olabilir. Kanallar: `Trendyol`, `Hepsiburada`, `Web mağazası`. Dosya başına 4.000 kayıt ve 580 KB sınırı vardır. **Her dosya, veri türünün tamamının yeni sürümüdür; ek satır beslemesi değildir.** Aynı normalleştirilmiş içeriğin yeniden gönderilmesi yeni sürüm oluşturmaz veya eski sürümü etkinleştirmez. Pilot alan başına 100 sürüm saklanabilir.

Aktarım makbuzları tarih, kayıt sayısı, sürüm kimliği ve SHA‑256 özetlerini gösterir. DB gönderilen dosya baytlarını değil, doğrulanmış kayıtları ve UTF-8 metin özeti bilgisini saklar. Özel kâr raporu, ekranda seçili satış sürümünden sunucuda yeniden hesaplanır. Kâr, iadelerden ve kayıtlı maliyetlerden sonra bulunur; marj iade sonrası pozitif net satışa göre hesaplanır. Kaydedilmemiş gider, vergi veya iade tespit edilmez; sonuç genel muhasebe ya da vergi beyanı değildir.

## Ne sağlam, ne henüz değil?

| Modül | Pilotta çalışan | Üretim için eksik |
| --- | --- | --- |
| True Profit Engine | Tam sayı kuruş, olay bazlı satış/iade/gider, sipariş ve dönem köprüsü, dosya/satır ve sürüm | Gerçek satıcı kabulü, tam gider ve vergi kapsamı, kanonik mağaza/ürün eşlemesi |
| Order Intelligence | Kanal/sipariş anahtarı, kayıtlı sonuç, maliyet kapsamı ve açık hakediş dayanakları | Müşteri ve gönderim verisi, iade nedeni, sipariş kohortları ve birliktelikler |
| Inventory Intelligence | Ayrı planlayıcıda gözlem zorunluluğu, tarihli geliş, geriye test, güvenli A/B, bütçeli paket sepeti | Gerçek satıcıda ileri doğrulama, kampanya ve uzun sezon etkileri, tedarikçi maliyetleri |
| Financial Reconciliation | Ayrı finans defterinde çoklu hakediş, beklenen/ekstre/banka ayrımı ve kuruş dayanakları | Banka ve pazaryeri API’leri, gerçek platform kesinti eşlemesi, kaynak tamlık kontrolü |
| Anomali & Intelligence | Eski açıklanabilir sinyaller; Operasyon merkezinde dört masadan kaynaklı kuyruk, brifing ve kalıcı kararlar | Daha derin nedensellik, atama, ekip rolleri ve bildirimler |
| Tedarik defteri | Fonlanan kalem, sürümlü teyit/teslim/iptal, kesime bağlı açık geliş ve gecikme dayanağı | Bağımsız sayım ve irsaliye kabulü, çoklu vade/tedarikçi, iade ve satın alma entegrasyonu |
| Nakit takvimi | Vade bazlı normal/stres, banka-ekstre üst sınırları, sepet ödeme uygunluğu, değişmez kayıt ve operasyon takibi | Gerçek açık vadelerle bağımsız kabul, gün içi kasa ve canlı banka |
| Business Simulator | Fiyat, esneklik, reklam ve stok varsayımları; stok nakit çıkışı ayrı | Satıcı verisiyle kalibre edilmiş talep modeli, çoklu senaryo geçmişi ve belirsizlik aralıkları |
| Çalışma alanları | Tek sahip, sunucu oturumu ve çalışma alanı kısıtlı SQL okumaları; hesap askısı ve yedekten dönüş sentetik provada | Ekip davetleri, e-posta doğrulama/MFA, parola kurtarma, ayrı DB rolü/RLS sertleştirmesi, bağımsız güvenlik denetimi, onaylı ortamda yedek ve operasyon alarmları |
| Entegrasyon ve veri iletimi | Şablonlu TRY dosya aktarımı, sürümler, tekrar yükleme koruması | [Çok kanallı plan](docs/kanal-entegrasyonlari.md): pazar/mağaza bazında doğrulanmış bağlantılar, artımlı senkronizasyon ve zamanlanmış işler |

Özel veriler tarayıcının yerel deposuna yazılmaz; arayüz, kimliği doğrulanmış çalışma alanı verisini oturum sırasında bellekte işler. Kullanıcı tarafından ayrıca seçilen **Tarayıcıda satış CSV’si dene** özelliği bundan ayrıdır ve dosyayı bu cihazda tutar. Eski Aksiyonlar panelinin “incelendi” durumu oturum içindedir; Operasyon merkezi kararları sunucuda kalıcıdır. İzin kontrolleri uç noktalarda ve sorgu kapsamındadır; bu, üretim seviyesinde güvenlik onayı değildir.

### Doğrulama ve yapı

```sh
npm test        # Finansal kurallar, geçmiş sürümler, göç ve PostgreSQL tenant testleri
npm run check   # Next.js rota tipleri ve TypeScript
npm run build
```

`MERIDIAN_TEST_DATABASE_URL` yalnızca test için ayrılmış PostgreSQL veritabanına verilirse aynı izolasyon ve sürüm testleri gerçek sunucu bağlantısında da çalışır. Testler bu veritabanında sahte hesap ve sürümler oluşturur. `server/` katmanı oturum, depolama ve yetkiyi; `lib/` katmanı deterministik hesap ve doğrulamayı; `app/api/workspace/` sunucu uç noktalarını içerir. Bağımsız servisler, Redis, Kafka ve ClickHouse henüz eklenmemiştir.

İlk üretim kapısı: tek Trendyol satıcısının anonimleştirilmiş sipariş, iade, ekstre ve bağımsız banka hareketlerini kontrol toplamlarıyla karşılaştırmak; bu kabul testi geçmeden otomatik aktarımı veya canlı bağlantıyı açmamak.
