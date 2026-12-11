# MERIDIAN finans defteri · v0.3 pilotu

`/finans-defteri` mevcut satış/stok/ödeme CSV raporlarından **ayrı** bir olay defteridir. Yeni defter eski raporları, stok tahminini veya simülatörü beslemez; aynı dosyalar iki tarafa yüklenirse tutarlar birleştirilmez. **Örnek finans defteri** okunur ve indirilebilir; kendi çalışma alanına otomatik kayıt bırakmaz.

## Kullanım

1. **Finans defteri** ekranında sentetik senaryoyu inceleyin. `TY-1114-A` kaydına tıklayarak kuruş farklarının bileşenlerini ve kaynakları açın. `TY-1116-B` satırları, toplam farkın sıfır olmasının neden yeterli olmadığını gösterir.
2. Bir **test** çalışma alanı açın. Boş defterde **Örnek dosyaları seç**, **Paketi doğrula**, ardından **Deftere kaydet**. Kendi dosyalarınızdaki farklı türleri tek paketle veya bağımlılıkları gelecek şekilde ayrı ayrı ekleyebilirsiniz. Bir kayda bağlı satış veya kaynak hareket, önceden ya da aynı pakette mevcut olmalıdır.
3. Tarih ve kanal seçin. **Aktarımlar** bölümünde makbuzları ve geçmiş sürümü açın. Raporlar, açık bakiyeler ve tek bir hakedişin dayanak CSV’si, ekrandaki sürüm ve tarihlerden üretilir. Tarihler gün bazındadır ve iki sınır da dahildir.
4. **Bu kesimdeki siparişler** aynı olaylardan hesaplanan [sipariş açıklamalarını](order-intelligence.md) açar. Hakedişin bağlı satış kaydından siparişin sonucu görülebilir; banka hareketi sipariş kârına eklenmez.

### Altı dosya, birbirinden bağımsız kanıt

UTF-8, virgül ayraçlı; dosya başına 580.000 bayt ve 4.000 kayıt. Bir aktarımda veri türü başına bir dosya, en fazla 1.400.000 bayt / 8.000 kayıt. Çalışma alanı başına 30.000 hareket. Tarihler `YYYY-MM-DD`, 2000–2099; tutarlar TRY, nokta ve en çok iki ondalık basamak. Örneğin `-12.01` geçerli bir imzalı tutar, `67.4985` bu sözleşmeye **uygun değil**. Otomatik yuvarlama yapılmaz. CSV kimlikleri 1–80 karakterlik ASCII harf, rakam, `.`, `-`, `_` kullanır, ilk karakter harf veya rakamdır. Kanallar: `Trendyol`, `Hepsiburada`, `Web mağazası`. İlk pilot tek kanal / tek satıcı içindir. Birden çok kaynak bir arada kullanılırsa kimliklerin kaynağa göre çakışmayacak biçimde düzenlenmesi gerekir.

Her dosya `event_id,date,channel` ile başlar. Sonraki sütunlar sırasıyla:

| Dosya / olay | Sütunlar | Anlamı |
| --- | --- | --- |
| `sales.csv` / `sale` | `order_id,line_id,sku,product,units,gross,seller_discount` | Brüt − satıcı indirimi = kayıtlı satış alacağı. Aynı kanalda tek sipariş/kalem; adet pozitif. Brüt ve indirim negatif olamaz. İndirim tutarı yalnız satıcının finanse ettiği kısmı içerir. |
| `refunds.csv` / `refund` | `sale_id,units,amount,reverses` | Satışa bağlı iade, pozitif iade tutarı ve/veya adet. Kısmi fiyat iadesinde adet 0 olabilir. `reverses` orijinal iade kimliği ise ayrı bir ters harekettir; tutar/adet burada yine negatif değildir. Gün sonundaki kümülatif iade satışın iade öncesi net tutarını veya adedini aşamaz. |
| `charges.csv` / `charge` | `sale_id,category,amount,cash_source` | Pozitif gider/kesinti; negatif, kredi/iade. `sale_id` boşsa kanal düzeyinde kalır. `platform` pazaryerinden kesilir, `external` ayrı nakit kaynağıdır. Ürün maliyet (`cogs`) kaydı satışa bağlı ve `external` olmalıdır. Kayıtlı maliyet 0 olabilir; kaydın olmaması 0 değildir. |
| `allocations.csv` / `allocation` | `batch_id,source_kind,source_id,amount,reverses` | Kaynaktan hakedişe ayrılan tahsilat (+) veya kesinti (−). Aynı kaynak bölünebilir; gün sonundaki toplam kendi nakit etkisini aşamaz. Ters kaydın aynı kaynak ve hakedişe bağlanan `reverses` kimliği gerekir. |
| `statement.csv` / `statement` | `batch_id,source_kind,source_id,amount` | Pazaryerinin fiilen kaydettiği imzalı bileşen. Kaynak türü/kimliği kesin değilse ikisini boş bırakın; tutar kaybolmaz, bağlantı açık kalır. Sadece kaynak şablonundan kopyalanan satır bağımsız kanıt değildir. |
| `transfers.csv` / `transfer` | `batch_id,amount` | Bankada kaydedilmiş bağımsız hareket, tahsilatlar pozitif. Aynı hakedişe farklı banka hareketleri eklenebilir. Kanıtlanan referans gerekir; yalnız tutar veya tarih benzerliğinden eşleşme üretilmez. Satır yoksa bilinmiyor; 0 yalnız kaynağın doğruladığı bir sıfırdır. |

`source_kind`: `sale`, `refund` veya `charge`. `category`: `cogs`, `commission`, `shipping`, `advertising`, `tax`, `operating`, `reserve`, `withholding`. İlk altı kayıtlı gider kategorisidir. `reserve` ve `withholding` bu sözleşmede işletme gideri değil, `platform` nakit hareketidir. Bu ayrım vergi yorumu değildir; muhasebe eşlemesinden sorumlu kişi gerçek kesintinin türünü teyit eder. İade edilen ürünün yeniden stok maliyetine dönüşü otomatik hesaplanmaz; gerekiyorsa kaynakla kanıtlanmış negatif bir `cogs` hareketidir.

### Hesap ve veri kapsamı

- **Kâr**: işlem tarihinde brüt satış − satıcı indirimi − net iade − kayıtlı gider. Önceki dönemde satılan bir ürünün bugünkü iadesi satış SKU’sına bağlanır ama bugünkü döneme girer. Kanal gideri kanalda kalır. Maliyeti eksik bir kalem bulunduğunda marj gösterilmez. Kayıtlı sonuç, eksiksiz net kâr değildir; kayıtsız maliyet veya vergiyi çıkaramaz.
- **Hakediş**: dönem içinde dağıtım/ekstre/banka hareketi olan referanslar gösterilir. Karşılaştırma o hakedişin başından **kesim günü dahil** tüm bilinen hareketlerini kullanır. Beklenen tutar yalnız dağıtılmış kaynakları içerir; açık dağıtımlar ayrıca ve başlangıç gününden bağımsız gösterilir. Dönem içi banka toplamı ise yalnız o gün aralığındaki banka hareketleridir.
- **İki ayrı fark**: `ekstre − beklenen` ve `banka − ekstre`. Bir taraf yoksa fark bilinmez. Ekstre farkının kaynak farkları, yalnız iki aşama da yüklüyse hesaplanır ve toplam kuruşa eşittir. Bir bileşenin eksik tarafı aritmetik katkıda 0 olarak işlenir ama veri alanında boş kalır. Eşleşmeyen iki satır birbirini götürebilir; toplam 0 olsa da kaynak uyarısı silinmez. Önce tutar farkları, ardından eksik dağıtım/ekstre, satır uyarısı ve banka boşluğu durumları değerlendirilir. Eşit kayıtlı tutarlar dosyanın tam olduğunu ispatlamaz; eksik aktarımdaki bir fark da borç kanıtı değildir.
- **Sürüm ve tarih bağımsızdır**: sonraki bir sürüm, önceki güne ait geç kayıt içerebilir. Önceki sürümü tekrar seçmek geriye dönük raporu değiştirmez. Dayanak CSV’sindeki `normalized_event_kurus` JSON’u tam sayı kuruş, diğer `_try` alanları noktalı ondalık TRY’dir. Boş rakam bilinmeyen, `0.00` kayıtlı/hesaplanmış sıfırdır.

### Aktarım ve denetim

Kimlik `(çalışma alanı, olay türü, kanal, event_id)` ile örtüşür. Aynı normalleştirilmiş olay yeniden eklenmez. Aynı kimlik farklı tutar/tarih/içerik taşırsa paket reddedilir. İadeyi ve dağıtımı düzeltmek için ters hareket ve gerekiyorsa yeni olay ekleyin. Pilotta satış satırını yeniden yazma ya da otomatik düzeltme özelliği yok; bir yanlış veri senaryosunu önce boş test çalışma alanında deneyin. Eski bir ön izlemeyle yeni kayıt eklenemez; yeniden doğrulayın. Hiç yeni olay kalmadıysa sürüm oluşmaz.

Her yeni sürüm bir işlemde saklanır; dosya adı, kayıt numarası, ilk sürüm ve gönderilen UTF-8 metinlerin SHA-256 özetleri ayrı izlenir. Kayıt numarası başlıktan sonraki CSV kaydını ifade eder; boş satırlar sayılmaz. Makbuz özgün dosya baytlarının arşivi, veri sağlayıcısı imzası veya değiştirilemez harici kayıt değildir. Harici arşivi saklayın. Yetkiler uygulamada ve tenant kapsamlı SQL sorgularında denetlenir; bu sürümde PostgreSQL RLS/ayrı servis rolleri yoktur.

## Bağımsız kontrol kapısı

```sh
pilot_dir=$(mktemp -d)
npm run ledger:sample -- "$pilot_dir"
npm run ledger:verify -- "$pilot_dir"
# İsteğe bağlı ayrı, bağımsız kontrol dosyası:
npm run ledger:verify -- "$pilot_dir" /guvenli/yol/controls.json
```

Komut yerelde çalışır; veriyi ağa veya veritabanına göndermez. Girdiler yukarıdaki standart adlarla okunur. [`controls.json`](../fixtures/finance/trendyol-pilot/controls.json) örneği, bağımsız hesaplanan brüt/net sonuçları, banka netini, açık alacak/kesintileri ve her hakedişin üç tutarı ile iki farkını içerir. Tarih/kanal zorunludur; parasal kontrol değerleri **tam sayı kuruş** veya bilinmiyorsa `null`. Eksik veya fazladan hakediş de farktır. Çıkış `0`: bütün kontroller tuttu; `1`: kontrol farkı; `2`: girdi/biçim hatası. JSON çıktısı kaynak özetlerini ve fark yollarını gösterir. Kontrol dosyasını uygulamanın çıktısından üretmek bağımsız kabul testi değildir.

Sentetik senaryo 64 olay, 41 kontrol: `TY-1114-A` beklenen ₺813,25, ekstre ₺796,35, banka ₺792,35; ekstre farkı **−₺16,90** (iade −₺12,00, komisyon −₺0,01, bağlantısız satır −₺4,89), banka farkı **−₺4,00**. `TY-1116-B` sıfır toplam fark ama iki sapma; `TY-1117-C` ekstre var, banka yok; `TY-1118-Z` üç aşamada kayıtlı sıfır. Kayıtlı dönem sonucu ₺899,00, bir satış kaleminde maliyet eksik.

### Hepsiburada TR · ayrı sentetik payout provası

`npm run -s hepsiburada:ledger-sample -- DIR` / `npm run -s hepsiburada:ledger-verify -- DIR`, ortak `TRY-LEDGER-1` şemasını kullanır: `allocations.csv` beklenen kaynak-paylaşımını, `statement.csv` platform tutarını, `transfers.csv` ise ayrı banka hareketini taşır. Fişte `sourceLines` kaynak türü/kimliğine göre dağıtımla ekstreyi; `bankMovements` banka satırlarını gösterir. Kaynak satırları kaynak kaydı (`sourceRecord`), dağıtımlar (`allocationRecords`) ve ekstre hareketleri (`statementRecords`) için olay kimliği, tarih, tam kuruş, dosya adı ve yerel CSV satır numarası içerir; transferler de kendi dosya/satır başvurusunu taşır. Bu numaralar yalnız ortak-defter fixture satırlarıdır, ham sağlayıcı satırları değildir ve ayrı altı-faktalı intake paketine bağ oluşturmaz. Üç örnek grubun ikisinde üç tutar eşittir; üçüncüde **beklenen ₺150,00 ve ekstre ₺150,00 iken banka `null`** kalır. A hakedişinin sentetik banka tutarı iki ayrı hareket (**₺25 + ₺40**) olarak tutulur; B tek banka hareketi kullanır. 12 Kasım dahil erken kesim, 21 olayın tamamını pimler ama 13 ve 15 Kasım tarihli transferleri bankaya yansıtmaz; kesimdeki banka değeri `null` kalır. 21 olayın kayıt düzeyi pimleri ve 29 sabit sentetik kontrol eşleşmeden toplam çıkmaz. B’nin ekstre satırlarındaki **−₺0,01 / +₺0,01** kaydırma, satır pimleri ve `line_review` toplu durumu yenilense bile kaynak düzeyindeki dağıtım–ekstre farkı nedeniyle toplamları bloke eder. Genel `ledger:verify`, profil satır kontrollerini atlamamak için bu paketi reddeder.

Bu, mevcut genel defterin sentetik Hepsiburada kanal verisiyle kullanılmasıdır; ham dışa aktarımı dönüştürmez, resmî provider alanlarını veya gerçek hakediş/banka eşlemesini tanımlamaz. [Hepsiburada M01 kapsamı ve çıktı sınırları](hepsiburada-tr-hazirlik.md).

## Gerçek Trendyol pilotu: henüz geçilmemiş kapı

[Satıcı kabul paketi](seller-acceptance.md) aynı kesimde iki banka kaydı bulunan ve bir bekleyen hakediş için defter, bağımsız kontrol, `payment-order` ve inceleme notlarını birlikte denetler. Aşağıdaki tekil `trendyol-check` komutu yerel ekstre kontrolü olarak kalır.

- [Resmî cari hesap entegrasyonu](https://developers.trendyol.com/docs/cari-hesap-ekstresi-entegrasyonu): `payment-order` içindeki `id` ile `settlements` ve `otherfinancials` kapsamı ayrı çekilir. `PAID`, bankaya geçtiğini göstermez. `PaymentOrder` mahsup kaydını satış/komisyon bileşenlerine tekrar eklemeyin. Geç gelen kayıtlar, boş sayfalar, değişen sayfa sayısı ve diğer finans türleri için kaynak kontrolleri tutun.
- [Sipariş paketi V2](https://developers.trendyol.com/v3.0/docs/2-get-shipment-packages): sipariş kalemi ve stok kodu anahtarlarını koruyun; tek başına sipariş no veya değişebilen paket kimliğiyle kesin finans satırı tahmin etmeyin. Kısmi iadeleri, komisyon/gelir düzeltmelerini ve stopajı satıcı örneğiyle sınıflandırın. Gerektiğinde eşleşme açık bırakılır.
- Kaynaktaki `commissionAmount`/`sellerRevenue` iki basamaktan daha hassas olabilir. Özgün basamakları ve toplamları yerelde koruyun; servis ve satıcı özetiyle teyit edilmeden yuvarlama veya kalan kuruş dağıtımı yapmayın. Bu pilot ham `settlements` ve `otherfinancials` satırlarını dönüştürmez, yalnız doğrulanmış kuruş kayıtlarını alır.
- **Yerel ekstre kontrolü:** `npm run ledger:trendyol-check -- "$pilot_dir" fixtures/finance/trendyol-pilot/payment-order.sample.json 123456 9007199254740993 TY-1114-A` komutu, örnek `payment-order` sayfasındaki seçili satıcının TR `PAID` tutarını defterin ekstre toplamıyla karşılaştırır. Özellikle int64 kimlikleri ve kuruş hassasiyetini korur; ödeme gününü İstanbul takviminden okur. Hakediş bağlantısı operatör tarafından açıkça verilir. İki tutarın eşitliği banka tahsilatını, tek tek satırları, sayfa kapsamını veya belgenin kaynağını kanıtlamaz. Veritabanına yazmaz ve ağa istek yapmaz.
- İlk kabul: tek satıcının kapanmış iki hakedişini ve bekleyen bir hakedişi; anonimleştirilmiş satış, gider/iade, ekstre ile **ayrı banka kayıtlarını**; bağımsız olarak hesaplanan kontrol rakamlarını toplayın. Kimlikleri birlikte anonimleştirin, müşteri adı/e-posta/adres/IBAN/kimlik ve gerçek dosyaları repoya veya Arena önizlemesine koymayın. Yerel kontrolde her farkı kanıt veya açık veri eksiğiyle açıklayın. Ardından kontrollü bir özel DB’de aynı sürümden raporu tekrar üretin.

Canlı istekler, API anahtarı depolama, banka entegrasyonu, otomatik eşleme ve saha verisiyle kabul bu sürümde yapılmadı. Testler küresel ölçek veya yasal muhasebe uygunluğu anlamına gelmez.

Aynı kesimde öncelikli negatif SKU, ekstre ve banka farklarını sıralamak ve sonraki banka kayıtlarını ayrı ölçmek için [Kâr denetimi](profit-audit.md).
