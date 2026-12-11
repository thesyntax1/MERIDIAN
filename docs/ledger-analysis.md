# Analiz masaları · MERIDIAN v0.13

**Kanal Radarı**, **İade Merceği** ve **Defter Sürüm Farkı**, doğrulanmış finans kayıtlarını üç farklı soruyla okur. Bunlar yeni bir defter, genel bakıştaki satış CSV’si veya mağazaya yazan bir entegrasyon değildir. Olaylar kuruş olarak hesaplanır ve kayıtlı sonuç, tam net kâr anlamına gelmez.

## Başlayın

1. Menüde **Analiz** bölümüne, genel bakışta **Analiz masaları** kısayoluna veya finans defterinde **Kanal radarı** bağlantısına gidin. `Ctrl/⌘+K` aramasında araç adını veya «iade», «aktarım», «kanal» yazabilirsiniz.
2. Taşıdığınız veri yoksa aşağıdaki iki sürümlü sentetik paket hazırdır. Giriş yaptıysanız araç, aksi belirtilmedikçe sizin defterinizi okur. Özel defter boşsa sentetik tutar göstermez; **Örnek analizi aç** ilgili paketi ayrı açar.
3. **Kapsamı ve kesimi düzenle** ile başlangıç, dahil son gün, kanal ve sürümü seçin. En çok 90 günlük aralık; 7/14/30 gün kısayolları seçili son günde biter. Masalar arasında geçiş, geçerli sürüm/tarih/kanalı taşır. İade gözlem günü ve ilk kıyas sürümü kendi aracına özgüdür.
4. **Kapsamı sabitle**, sürüm ve filtreleri URL’ye yazar. Filtreyi, kanalı veya bir kaynak gününü seçerek de sabit bağlantı oluşur. Özel bağlantı aynı çalışma alanının yetkili oturumunu gerektirir, paylaşım yetkisi vermez. Finans defterinin daha uzun kesimleri doğrudan taşınmaz; radarda 90 gün veya daha kısa bir aralık seçin.
5. **Analiz CSV**, sayfa boyutundan bağımsız tam filtreli tabloyu ve seçtiğiniz dayanağı UTF‑8 olarak indirir. Boş değer `0` değildir. **Bu görünümü yazdır** tarayıcının yazdırma/PDF penceresini açar; görünen sayfa ve açık dayanakları içerir, tüm sayfaların dışa aktarımı değildir.

## Kanal Radarı — Nerede değişti?

`/kanal-radari?demo=1`

- Trendyol, Hepsiburada ve web mağazasını aynı sürümde görün. Kartlar net satış, kayıtlı sonuç, yeterli maliyet varsa marj, kapsamdaki brüt satış payı ve ürüne atanmamış gideri gösterir. Tek kanala inebilir, aynı kapsamda iade veya sürüm farkına geçebilirsiniz.
- Günlük **Kayıtlı sonuç** ve **Net satış** arasında geçin. Artı/eksi çizgileri ve boş gün işareti farklıdır. Ok tuşlarıyla gün değiştirilebilir. **Günün dayanağı** dosya, satır, aktarım sürümü ve bağlı siparişi gösterir.
- Önceki dönem hemen bitişiktir ve aynı gün sayısına sahiptir. Köprü; brüt satış, satıcı indirimi, iade, COGS ve diğer giderlerin imzalı etkisini ayrı gösterir. Eksik maliyet veya iki dönemden birinde hareket yoksa karşılaştırma farkı verilmez. En büyük bileşen farkı bir neden iddiası değildir.
- **Örnek:** 12–18 Kasım 2026, v2, tüm kanallar: ₺1.230,40 → ₺575,60; fark −₺654,80. Web mağazasında 16 Kasım kaydı yalnız ₺25,00 reklam gideridir; net satış `₺0,00`, sonuç `−₺25,00`. 12 Kasım için web hareketi yoktur; tutar `—`.

## İade Merceği — Hangi satıştan, hangi günde?

`/iade-mercegi?demo=1`

- **Satış kohortu:** seçili tarihlerde satılan kalemler. Bu kalemlere bağlı iade hareketleri, satış döneminden sonra da olabilen **iade gözlem kesimine** kadar izlenir. Ters kayıt tutar ve adette düşülür, geçmişi silmez. Tutar oranı, net iade ÷ indirim sonrası satış; adet oranı net iade adedi ÷ satılan adet. Gözlenen iade hareketi yoksa oran boş; ters kayıtla net sıfır ise ölçülmüş sıfırdır. Bunlar müşteri/sipariş iade olasılığı değildir; kayıt tamlığı veya eşit gözlem süresi varsayılmaz.
- **Dönemde işlenen iadeler:** seçili günlerdeki iade/ters kayıtlar, satış daha önce olmuş olsa da girer. **Eski satışlara ait** filtresi bu kaynak satırlarını açar. Kalem listesindeki ürün/SKU/sipariş ve durum filtreleri bu toplamları değiştirmez. Bir kaynak satırında özgün satışa, dosyaya ve varsa ters çevrilen iade kimliğine inebilirsiniz.
- **Örnek:** ₺420,00 brüt iade − ₺240,00 ters kayıt = ₺180,00 net; 9 satılan adette 1 net iade. İşlem döneminde ayrı olarak ₺405,65 net iade işlenmiştir; bunun ₺225,65’i önceki satışlara aittir. Hepsiburada, 12 Kasım satış dönemi: `HB-NEW` için gözlemi 17 Kasım’da bitirirseniz ₺240,00 iade; 18 Kasım’a uzatırsanız iki hareket ve net ₺0,00.

## Defter Sürüm Farkı — Son aktarım ne ekledi?

`/defter-surumleri?demo=1`

- Aynı kanal ve tarihleri tutup **İlk sürüm** ve **Son sürüm** seçin. İlk sürüm `0`, aktarım öncesi boş tabandır. İlk ve son aktarım makbuzunu açın; aktarım zamanı, dosyalar ve satır sayılarını inceleyin. Makbuzlar aktarımın tamamını gösterir; tarih ve kanal filtreleri analiz toplamını ve kayıt listesini sınırlar.
- Son sürümde görünen, ilk sürümde olmayan olaylar **işlem tarihine** göre dönem içi/önce/sonra ayrılır. Olay türü, dosya, kimlik, ürün veya hakedişle arayın. Özetler arama ve liste filtresinden etkilenmez.
- Sonuç farkına yalnız dönem içi kâr hareketleri katılır. Dönem öncesi COGS, tutarı döneme taşımadan maliyet dayanağını etkileyebilir; kart bu tür eklenen satırları sayar, hepsinin kapsamı değiştirdiğini söylemez. Banka, ekstre, dağıtım, rezerv ve mahsup kâr değildir.
- **Örnek:** v1 → v2: 7 yeni kayıt (3 dönem içi, 3 önce, 1 sonra), ₺630,60 → ₺575,60. Kayıtlı etki −₺55,00; bir dönem içi banka satırı kâra girmez. Eksik maliyet kalemi 1 → 0. `gec-kayit-banka.csv` satırının kaynak tutarı ₺150,00, kâr etkisi boştur.

## Sözleşme ve doğrulama

- `ANALYSIS-TRY-1`, `lib/analysis/` hesapları, mevcut `lib/ledger/profit.ts` ve olay kuralları. Varsayılan özel pencere yedi gündür; yeni banka/ekstre yüklemesi kâr veya satış/iade penceresini ileri itmez. Son kaynağın tarihi tamlık onayı değildir. Örneğin kesimi 18 Kasım’da sabittir; sonraki tarihe ait örnek gider, sürüm farkında **dönem sonrası** kalır.
- `GET /api/workspace/ledger/analysis?view=channels|returns|versions`. Doğrulanmış oturum ve alan başlığı, tek tutarlı okuma anı, `private, no-store` JSON/CSV. Yazma API’si, şema değişikliği, bildirim veya dış entegrasyon yok. Arama, sayfalama ve CSV için sürüm/kanal/başlangıç/bitiş birlikte gereklidir; iade penceresi `through`, sürüm kıyası `base` gerektirir. Eksik yetki veya yanlış sabitleme başka veriyle doldurulmaz.
- CSV’de tarih aralığı, sürüm, kural, tutar işareti ve kaynak ayrı sütunlardır. İadede `source_amount_try` net iadeye imzalı katkı, `recorded_profit_impact` ise dönem sonucuna etkidir. `reversed_event_id` özgün iade kaydını işaret eder. `path`, ait olduğu özel alanı veya açıkça sentetik paketi sabitler.
- `npm test` ve `npm run check` ile dönem toplamları, ters kayıt, yok/sıfır ayrımı, ekstre/banka ayrımı, geçmiş sürüm, filtreli tam CSV ve oturum yalıtımı kontrol edilir. Native PostgreSQL doğrulaması için boş bir test DB’sine `MERIDIAN_TEST_DATABASE_URL` verin. Sentetik tutarlar gerçek mağaza başarısı veya tahmini tasarruf değildir.
