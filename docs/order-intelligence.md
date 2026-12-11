# Sipariş zekâsı · v0.9 pilotu

**İş sorusu:** Bir siparişin bu dönemdeki kayıtlı sonucu nedir ve hangi satış, iade ve giderler o tutarı oluşturdu? Sipariş zekâsı ve **Finans defteri** aynı olay defterini ve `TRY-LEDGER-1` hesap kurallarını kullanır. Eski satış CSV raporu ayrı kalır; onun siparişleri otomatik olarak burada görünmez.

## Örnek yürüyüş

1. Önizlemede **Finans → Sipariş zekâsı** (`/siparis-zekasi`) veya **Ctrl/⌘ + K → Sipariş zekâsı**. Oturum yoksa salt okunur örnek açılır. Özel alanda örneğe geçmek için **Örnek siparişler** bağlantısı kullanılır; örnek veri deftere eklenmez.
2. Örnekte **Defter v1**, **6–18 Kasım 2026**, **Tüm kanallar**. `TY-61001` kimliğini aratın ve sonuç tutarını açın. Dönem için brüt **₺1.400,00**, satıcı indirimi **₺40,00**, net iade **₺165,90**, net satış **₺1.194,10** ve kayıtlı gider **₺595,25** → **₺598,85 kayıtlı sonuç**.
3. **Hesabı oluşturan kayıtlar** altında bir satırı açın: işaretli etki, olay kimliği, işlem tarihi, dosya adı, CSV kayıt numarası ve ilk defter sürümü. Gider/iade, bağlı satış kalemine ve onun kaynağına iner. Örneğin `R-03` iade iptali **+₺30,10** etkidir. Olaylar kesim dışındaki satışa bağlı olabilir; bu, eski satışı dönem satışına eklemez.
4. **Bağlı hakedişler → TY-1114-A**: siparişin açıkça bağlandığı hakedişin kaynağı, ekstre ve banka farkı ayrı görünür. Bir hakediş birden çok sipariş içerebilir. Hakedişin tamamı bu siparişin bankaya girişi değildir. Hakedişin bir satış kaynak kaydından **Sipariş sonucunu açıkla** ile dönebilirsiniz. Satış dönem başından eskiyse **Satış gününden siparişi incele** bağlantısı başlangıcı bilerek genişletir; kesim ve sürüm korunur.
5. Listeye dönüp aramayı temizleyin. **Defterle kontrol**: siparişlere bağlı **₺933,10**, atanmamış gider etkisi **−₺34,10** → defterde **₺899,00**. Bu köprü kimlik aramasından bağımsızdır. **Dönem kâr köprüsü** aynı sürüm, tarih ve kanal filtresiyle finans raporunu açar. Ters yönde **Bu kesimdeki siparişler** kullanılır.

## Hesap ve kapsam

- Tutarlar tam sayı kuruş. Dönem köprüsü `brüt − satıcı indirimi − net iade − kayıtlı gider`. İade iptali ve negatif gider, sonucu artırabilir. Kârı oluşturan tüm işaretli satırların toplamı gösterilen sonuca eşittir; sayfalama tutarı değiştirmez.
- Filtreler **işlem tarihine** uygulanır, iki gün sınırı da dahildir. Bu bir yaşam boyu sipariş özeti veya satış kohortu değildir. Bugünkü iade bugünün sonucunda görünür, önceki satışa bağlanır ama yeni sipariş sayılmaz. Daha yeni bir defter sürümünde eski güne ait kayıt olabilir.
- Bir sipariş `(kanal, sipariş kimliği)` ile tekildir. Pilot bir çalışma alanında kanal başına bir kaynak kimliği uzayı varsayar; henüz mağaza hesabı bazında ayrım yoktur. `sale_id` olmayan gider, dönemde kalır ve siparişe dağıtılmaz. Yalnızca atanmamış gider olan dönemin sonucu boş değildir.
- Maliyet kapsamı, etkilenen satış kalemlerinde kesime kadar `cogs` kaydı olup olmadığıdır. Kapsam için eski bir COGS kaydı sayılabilir; gider köprüsüne yalnız dönem içindeki hareketi girer. Kayıtlı sıfır ile eksik kayıt ayrıdır (`TY-61006` ve `TY-61005`). Maliyet eksikse ya da net satış pozitif değilse marj gösterilmez. Diğer gider kalemlerinde **₺0,00**, yalnızca kayıtlı net etkiyi ifade eder; tüm giderlerin aktarıldığını kanıtlamaz.
- Bloke/rezerv, mahsup, dağıtım, ekstre ve banka hareketi kâr değildir. Hakediş listesi dönem içinde geçerli ve açık bir kaynak bağlantısı olan dağıtım veya ekstre kayıtlarını kullanır. Kaynak tarihi linkten sonra olan ya da kaynaksız kayıtlar, benzer tutar/tarihten siparişe bağlanmaz. Gönderim durumu, müşteri, iade nedeni, reklam atıf modeli ve doğrulanmış tam net kâr bu dilimde yoktur.
- Dosya adı ve kayıt numarası, içe alınan doğrulanmış satıra referanstır; özgün dosya baytları veya sağlayıcı imzası değildir. Kaynak CSV ve aktarım makbuzu için [finans defteri sözleşmesine](finance-ledger.md) bakın.

## Özel kapsam ve tekrar üretim

Boş test alanında **Finans defteri → Örnek dosyaları seç → Paketi doğrula → Deftere kaydet**, ardından **Bu kesimdeki siparişler**. Yalnız eski satış CSV’si yüklendiyse sipariş defteri hâlâ boştur. Müşteri kimliği veya gerçek banka verisini önizlemeye yüklemeyin.

Özel bağlantı alanı, defter sürümünü, başlangıcı, kesimi, kanal filtresini ve ayrıntı için kanal/sipariş anahtarını taşır. Alan kimliği yetki değildir. Doğru oturum yoksa bağlantı sonuç veya örnek göstermez. Sonraki importtan sonra eski bağlantı aynı sonucu verir. Güncel kesime geçmek ayrı bir adımdır. Örnek bağlantılar `demo=1` taşır ve özel sipariş API’sini çağırmaz.

`GET /api/workspace/ledger/orders` oturum çerezi ve eşleşen `X-Meridian-Workspace` ister. Yanıtlar `private, no-store`; kimlik sunucudaki oturumdan gelir. Bu uç nokta salt okunur, defter başını ve satırlarını aynı veritabanı kesiminden okur. Şema ve aktarım protokolü değişmedi.

| Okuma | Parametreler |
| --- | --- |
| Liste | `version` (varsayılan güncel), `from`, `to` (`YYYY-MM-DD`, varsayılan seçili sürümün tarih sınırları), `channel` (`all` veya kanal adı), `q` (sipariş kimliği içinde arama), `page` (16 kayıt/sayfa). Kapsam toplamları `q` ve sayfadan bağımsızdır. |
| Ayrıntı | `version`, `from`, `to`, `channel` açıkça verilir; `order` ve `orderChannel` birlikte gerekir. `recordPage` (12 kayıt/sayfa) ve `batchPage` (8 hakediş/sayfa) bağımsızdır. Sahip olunan kapsamda hareket yoksa `404`; geçersiz filtre `400`; oturum/kapsam uyuşmazlığı `401`. |

## Bağımsız ₺320 kontrolü

[Sipariş](../fixtures/finance/order-profit/sales.csv) ve [gider](../fixtures/finance/order-profit/charges.csv) dosyaları ayrı, sentetik bir test paketidir. Boş bir **test** defterinde bu iki CSV’yi ilgili alanlara seçip doğruladıktan sonra yükleyin; ana örnekle karıştırmayın.

| `CASE-320` | Tutar |
| --- | ---: |
| Brüt, indirim ve iade yok | ₺1.000,00 |
| Ürün maliyeti | −₺350,00 |
| Komisyon | −₺120,00 |
| Kargo | −₺65,00 |
| Reklam | −₺100,00 |
| Paketleme ve diğer gider | −₺20,00 − ₺25,00 |
| **Siparişe bağlı katkı** | **₺320,00 · %32** |

`₺75,00` rezerv kâr hesabına girmez. Siparişe atanmayan `₺100,00` giderle **dönem sonucu ₺220,00**. Bu örnekte ₺320 katkıdır, tam net değildir. `npx tsx --test lib/order-intelligence.test.ts` bu tutar ve özgün satırı beklenen değer olarak doğrular. `npm test` ayrıca eski sürüm, geç hareket, tenant/kanal, kayıtlı sıfır ve dönem uzlaşma kontrollerini çalıştırır. Gerçek satıcı/sağlayıcı kabulü ve üretim güvenlik kapıları [ürün mimarisinde](product-architecture.md) ayrı durur.

### Pilot doğrulaması · 18 Kasım 2026

- **91 otomatik test geçti** (PGlite ve gerçek PostgreSQL bağlantısı dahil, atlanan test yok). TypeScript ve üretim derlemesi geçti; bağımsız defter, Trendyol `payment-order` örneği, stok ve nakit kontrolleri başarılı.
- Ayrı bir test veritabanıyla tarayıcıda iki alan, aynı sipariş kimliğinin iki kanalı, v1 bağlantısının v2 maliyet hareketinden etkilenmemesi, üç sayfalama türü, eski dönem köprüsü ve hakedişten dönüş doğrulandı. 320 px koyu görünüm ve daha geniş ekranlarda sayfa taşması görülmedi.
- Bu sonuçlar sentetik pilot için geçerlidir. Canlı API kapsamı, gerçek maliyet hesabı ve bağımsız banka verisiyle satıcı kabulü henüz yapılmadı.
