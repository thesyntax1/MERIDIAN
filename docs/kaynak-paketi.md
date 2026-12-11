# MERIDIAN · Çok mağazalı kaynak paketi

**Çalışan sözleşme: `MERIDIAN-SOURCE-INTAKE-1`.** Bu, yetkili operatörün kendi ortamında kullanacağı **çevrimdışı ön doğrulama** aracıdır. Paketteki kaynak kimliklerini, kesin tutarları ve ayrı hazırlanmış kontrol rakamlarını karşılaştırır. Bu adım hiçbir mağaza hesabına bağlanmaz, uygulamaya/deftere kayıt atmaz ve gerçek veriyi önizlemeye açmaz. Sonuçta `authorizesIntake` daima `false`.

## Sentetik prova

```sh
source_dir=$(mktemp -d)
npm run -s sources:sample -- "$source_dir"
npm run -s sources:verify -- "$source_dir"
```

Örnek yalnız boş dizine dosya yazar. Doğrulama dosyaları değiştirmez. Prova **dokuz hedefi ve 11 kaynak kapsamını** içerir: Trendyol TR’de iki mağaza, Trendyol Global, Hepsiburada, Amazon’da iki pazar, n11, Pazarama, ikas, Shopify ve WooCommerce. **17 okunan, 16 tekil kayıt, 1 aynı tekrar, 12 ayrı sipariş ve 15/15 kontrol** beklenir. Aynı dış sipariş numarası farklı mağaza ve pazarlarda karışmaz; iki bitişik int64 numara aynı sayıya yuvarlanmaz. Örnek toplamlar ayrı: sipariş kalemi **₺1.170,60**, **129,90 EUR**, **72,25 USD**, **3.400 JPY**, **12,345 KWD**. Bunlar birbiriyle, iade, kesinti veya ekstreyle toplanıp “ciro” ya da “kâr” diye yayımlanmaz.

## Paket dosyaları

Boş alanlar başlık ve ayraç korunarak bırakılır. UTF‑8, virgül ayraçlı, başlıklar ve sıraları tam eşleşmeli. Mevcut TRY defterinin CSV şablonlarıyla aynı format değildir. Tek çalışma alanı, en fazla 48 kaynak, seçili ödeme emirleri dahil 8.000 kayıt ve 1.000 kontrol. Her CSV en fazla 1,6 MB. CLI’a yerel dizin yolu verilir; bağlantı adresi, dosya URL’si ve API anahtarı kabul edilmez. Dosyalar açıkça belirtilen dizinden okunur; belge olarak sembolik bağlantı kullanılmaz.

| Dosya | Başlık / işlev |
| --- | --- |
| `sources.csv` | `source_ref,workspace_id,store_id,target,market,account_id`. `source_ref` paket içi takma anahtar. Çalışma alanı, mağaza, hedef, pazar ve hesap birlikte kaynağı belirler. `target` [katalog kimliğidir](../lib/platform-targets.ts), ör. `trendyol-tr` veya `trendyol-global`. `market` iki büyük harfli satış pazarı kodudur; bu denetim, sağlayıcının orada satışa izin verdiğini doğrulamaz. TR hedefleri `TR`, Trendyol Global TR dışı. Aynı sağlayıcı/pazar/hesap aynı çalışma alanında ikinci mağazaya bağlanamaz. |
| `records.csv` | `source_ref,kind,record_id,order_id,line_id,effective_on,currency,amount`. `order_line`: sipariş ve kalem gerekli, `record_id` boş, tutar negatif olamaz. `refund`: ayrı kayıt kimliği, aynı kaynakta ve para biriminde sipariş kalemi, negatif olmayan iade tutarı. `charge`: ayrı kayıt kimliği, varsa iki sipariş alanı da dolu ve aynı kaynak/para birimine bağlı. `statement`: ayrı ekstre satırı kimliği, sipariş alanları boş. Ekstre ve kesinti, kayda uygun işareti korur; bu araç kâr denklemi uygulamaz. Tarih `YYYY-MM-DD`. |
| `controls.csv` | `source_ref,kind,currency,record_count,total_minor,control_ref`. Her kaynak + veri türü + para birimi için **tam bir** bağımsız kontrol. Satıcı kontrolünü veya ayrı kaynak özetini kullanın; doğrulayıcının hesapladığı rakamdan üretmeyin. `record_count` tekrarları hariç tutar; `total_minor` tam sayı metni (ör. `TRY,1,12990` bir kayıt ve 129,90 TRY). `control_ref` yerel arşivdeki belgeye takma referans. Araç belgenin kendisini imzalamaz veya kaynağın eksiksizliğini ispatlamaz. |
| `payment-orders.csv` *(isteğe bağlı)* | `source_ref,payment_id,page_file`. **Sadece Trendyol TR**; en fazla 32 seçim. Önceden yetkili ortamda alınmış, asgariye indirilmiş yerel `payment-order.json` veya `payment-order-<etiket>.json` sayfası (128 KB) kullanılır. Seçilen satıcının ve ödeme kimliğinin birebir eşleşmesi, TR/TRY ve `PAID` şartı aranır. Kimlik sayı dönüştürmesine uğramaz; yinelenen JSON alanları belgeyi geçersiz kılar. Bu kayıt yalnız `payment_order` kovasına girer, `statement` veya banka hareketi oluşturmaz. Sayfa kapsamı ve bağımsız banka tahsilatı doğrulanmaz. |

`records.csv` yalnız normalize edilmiş kayıt alır; Shopify, Amazon veya başka sağlayıcının ham dışa aktarım formatı değildir. Bu paketin ham kaynak eşlemesi yalnız yukarıdaki **Trendyol TR ödeme emri** dosyasıdır. [Sentetik Trendyol TR satış ekstresi provası](trendyol-satis-ekstresi.md) ayrı komut; bu pakete ekstre satırı yazmaz. İkisi de canlı Trendyol bağlayıcısı değildir. Banka satırı kabul edilmez; `PAID`, tahsilat yerine geçmez.

Hepsiburada TR’nin ayrı [M01 sentetik ön hazırlığı](hepsiburada-tr-hazirlik.md) aynı üç temel tabloya ek olarak her normalleştirilmiş kayda satır kontrolü ister. İkinci, ayrı ortak defter provası da kaynak dağıtımı, platform ekstresi ve banka transferini farklı kanıt türleri olarak sınar; bu iki örnek ham Hepsiburada formatını veya resmî ödeme/banka bağını doğrulamaz.

### Para, tekrar ve gizlilik

- Tutar hücresinde `150.25` gibi düz ondalık metin; para simgesi, binlik ayırıcı ve üstel gösterim yok. Hesap `BigInt` ile küçük birime tam çevrilir. [Sözleşmedeki izinli para birimleri](../lib/source-intake/money.ts) dışında kod kabul edilmez; bilinmeyen koda iki basamak varsayılmaz. JPY **0**, TRY/EUR/USD **2**, KWD **3** basamak. Kaynaktaki ondalık metin okunur; sıfırla uzatılmış hassasiyet eşdeğer, gerçek küçük-birim-altı tutar ise `sub_minor_precision` ile durur. Otomatik kur veya yuvarlama yok.
- Aynı kapsamda aynı kimlik ve aynı değer tek kayıt; farklı tarih, referans, para birimi veya tutar `conflicting_fact` ile durur. Çalışma alanı, mağaza, hedef, pazar ve hesap kimlikleri anahtarın parçası. İade bağlamak için o hesaba ait asıl sipariş kalemi pakette bulunmalı. Farklı mağazadan eşleşme aranmaz. Bu yalnız **paket içi** tekilleştirme, kalıcı eşitleme veya provider silme/düzeltme protokolü değildir.
- Bilinen sıfır ile kayıtsızlık farklıdır. Her okunan kaynak için kayıt ve kontrol beklenir; bir türün hiç gelmemesi, o türde gerçekte sıfır işlem olduğunu göstermez. Tek bir hata varsa hesaplanan tutarlar yayımlanmaz (`totals: null`).
- JSON fişinde kapsam sıra numarası, hedef/pazar, ölçüler ve hata varsa dosya türü + kayıt no + sütun bulunur. Ham satır, dosya yolu, mağaza/satıcı/sipariş kimliği ve sır yazılmaz. Başarılı rapordaki **tutarlar da ticari veridir**; yasal yetkisi olmayan kişilere göndermeyin. `evidenceSha256` o okumadaki belgeleri bağlar, bir sağlayıcı imzası değildir. Başlık kayıt 1, boş satırlar sayılmaz. Müşteri detayları, gerçek banka belgesi veya erişim bilgileri Arena, Git, önizleme ve sohbete konmaz.

| Çıkış | Sonuç |
| --- | --- |
| `0` | `source_check_pass`: girilen kayıtlar ve kontroller eşleşti. Canlı erişim, kaynak tamlığı veya gerçek satıcı onayı değil. |
| `1` | `blocked`: tekrar çatışması, eksik kayıt/kontrol, kapsam ya da tutar farkı. |
| `2` | `invalid_package`: bozuk dosya/şema ya da geçersiz kaynak seçimi. Hatalı CLI kullanımı da `2`. |

**Sıradaki adım:** [Onaylı kapalı ortam](pilot-devreye-alma.md) ve [bağımsız satıcı kabulünden](seller-acceptance.md) sonra bir sağlayıcının bir veri yeteneği için resmî salt okunur bağlayıcı. Her yeni bağlayıcı gerçek yetkili mağaza kapsamı, sayfalama/geç kayıt/tekrar, izin iptali ve bağımsız finans kanıtıyla ayrı kabul edilir. [Dokuz hedefin tamamı](kanal-entegrasyonlari.md) kapsamda kalır.
