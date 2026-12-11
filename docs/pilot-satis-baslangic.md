# MERIDIAN · İlk ücretli pilot başlangıç paketi

**18 Kasım 2026 · Satış hazırlığı.** Teklif, örnek ve görüşme taslağı hazır. Gerçek satış, randevu, veri kabulü, fatura veya müşteri doğrulaması yapılmadı. Bu paket, [ticarileşme raporundaki](ticarilesme-raporu-2026-11-18.md) ilk dar denemeyi başlatmak içindir.

## İlk görüşmeye ne götüreceğiz?

| Parça | Kullanım |
| --- | --- |
| **`/pilot` · Satıcı sayfası** | Tek mağaza, üç hakediş, bir ilk teslim ve bir takip; sayfada üç sentetik örnek var. Giriş, hesap açma veya belge yükleme gerekmiyor. |
| **[A4 teklif PDF’si](pilot-teklif-taslagi.pdf) · `/pilot/teklif`** | **₺10.000 + KDV**, tek sefer. PDF hazır; sayfadan **Yazdır / PDF kaydet** ile de alınabilir. Standart, imzasız taslak; gönderilecek bağlayıcı teklif için aşağıdaki alanları ayrı iş ortamında tamamlayın. |
| **[Dayanaklı örnek teslim](pilot-ornek-kapanis.md) · `/pilot/ornek`** | Kesim 6–17 Kasım 2026. Üç hakediş, iki fark ve sonraki kontrol. CSV tutar kolonları **tam sayı kuruş**, boş banka alanı “bilinmiyor”, sıfır değil. Gerçek müşteri sonucu değildir. |
| **`/pilot#pilot-gorusme` · Görüşme taslağı** | Üç isteğe bağlı hazır seçim (hacim, öncelik, saat aralığı). Taslağı kopyalar; yetkili kurumsal adres tanımlanırsa e-posta uygulamasını açar. Göndermez, saklamaz ve takvime yazmaz. Önizlemede alıcı yok, gönderim kapalı. |
| **[İlk 20 aday](pilot-adaylar.md) · İç çalışma** | 12 marka ve 8 tanıştırma kanalı ([düzenlenebilir CSV](pilot-aday-takip-sablonu.csv)). İşletme ile uyum/izin henüz doğrulanmış değil; otomatik listeye veya toplu gönderime dönüşmez. |
| **[Güvenli teslim kapısı](pilot-guvenli-teslim.md) · İç çalışma** | Gerçek veri almadan önce sahip ve kanıt atanan “geç / bekle” listesi. Önizleme bir teslim ortamı değil. |

## Teklifin net hâli

> **Üç Hakediş Kapanış Pilotu — ₺10.000 + KDV.** Tek Trendyol mağazası ve TRY; iki bağımsız banka dayanağı bulunan ve bir banka kaydı bekleyen hakediş. Veri ve kapsam kabulünden sonra **14 takvim günü içinde ilk teslim hedefi**. Kesimi sabit kapanış özeti, beklenen/ekstre/banka tutarları ve farkları, dayanaklı CSV ve her açık iş için sonraki adım; **bir takip kesimi ve görüşmesi**. Canlı entegrasyon, resmî muhasebe/denetim, ek mağaza veya geri kazanım garantisi yok. Faturalama ve ödeme uygulama dışında, otomatik abonelik yok.

₺10.000 KDV hariç **ilk standart fiyat denemesi**; piyasa veya tahsil edilmiş fiyat değil. 8 saat × ₺600 + ₺1.200 doğrudan gider örneğinde maliyet ₺6.000, brüt marj %40. Süre 8 saati aşıyorsa kapsamı daralt veya teklif bedelini yeniden hesapla; “nasıl olsa kurucu yapıyor” diye maliyeti sıfırlama. İlk iki benzer kapsam aynı fiyattan denenebilir. Yeni müşteriyle veya gerçek kayıtla ilerlemek için fiyat kabulü tek başına yeterli değildir.

**Müşteriye özel teklif (örnek alanlar, bu depoda doldurulmaz):** `[Teklif ref / tarih / geçerlilik] · [Sağlayıcı ve alıcı resmî unvanı, yetkili taraflar] · [Mağaza ve seçili hakediş kapsamı] · [Uygun veri ve kabul zamanı] · [Teslim ve takip tarihi] · [Bedel, KDV, fatura ve ödeme vadesi] · [İptal/eksik veri, kapsam dışı işler ve sorumluluk] · [Veri yetkisi ve güvenli kanal]`. İlk örnek PDF bir inceleme belgesi, tek başına sipariş/sözleşme değildir. Hukuk/mali işler teyidi ve yazılı mutabakat gerektirir.

## 90 saniyede sentetik örnek

1. **0–25 sn — İki fark:** `/pilot#ornek-kapanis` → `TY-1114-A`. ₺813,25 beklenti → ₺796,35 ekstre → ₺792,35 banka. **−₺16,90** ekstre farkı ve ayrıca **−₺4,00** banka farkı. “Sebep kesin” veya “bu para geri alınır” deme; bir satırın kaynağı açık kalıyor.
2. **25–45 sn — Eşit toplam:** `TY-1116-B`. Üç toplam ₺460,00, ama `ST-07` ve `ST-08` satırlarında −₺2/+₺2 ayrı. Sıfır net fark, iki satırın kapanması değil.
3. **45–65 sn — Banka yok:** `TY-1117-C`. `PAID` ekstreden gelir, bağımsız banka alanı **kayıt yok**. İstenen iş sonraki kesimde belgeyle kontrol; sıfır yazılmaz.
4. **65–90 sn — Teslimi göster:** Örnek CSV ve tek sayfalık teklif. “Sizde son kapanış hangi adımda bekledi?” diye sor. Ana uygulamadaki daha geniş denetim ayrı sentetik örnek olarak bağlantıda.

## İlk beş iş günü

| Gün | İş | Çıkış ölçütü |
| --- | --- | --- |
| 1 | Tek sayfa teklifi ve 90 sn yürüyüşü birlikte prova et. İletişim, faturalama ve veri sorumlusunu belirle. | Taslak açık; gerçek veri yolu kapalı. Tanışma dışında iletişim başlamaz. |
| 2 | [20 aday](pilot-adaylar.md) arasından ilk 8 satıcıyı doğrula ve kendi ağında 5 izinli tanıştırma yolu ara. | Neden uygun, kim onaylar ve temas zemini ayrı. Kimseye seri mesaj yok. |
| 3–4 | İzin verilmişse 20 dakikalık keşif: son gerçek problem, eski süre, mevcut araç, veri sahibinin rolü, kapsam ve bütçe. | Belge istemeden ön eleme: tekrarlı iş + bağımsız banka erişimi + sığan kapsam + karar sahibi. |
| 5 | Yalnız uygun alıcıya yazılı kapsam ve sabit bedel teklifi; gerçek veri işleme açılmadan güvenlik kapısını planla. | Sonraki adım/tarih ve teklif durumu kaydedilir. Sözlü onay “gelir” sayılmaz. |

**İzinli satıcıya ilk mesaj:** “Merhaba, son Trendyol kapanışınızda paneldeki ödeme ile banka arasını Excel’de mi kontrol ettiniz? Tek mağazada üç hakedişin farkını kaynak ve sonraki adımla teslim eden ücretli bir pilot hazırladık. Uygunsa 20 dakikada örneği göstereyim. İlk görüşmede dosya gerekmiyor.”

**İzinli iş ortağına:** “Bir müşterinizin hakediş kapanışında mevcut araçtan sonra hâlâ iş kalıyorsa, tek mağazada üç hakediş için kaynaklı inceleme sunuyoruz. Önce 15 dakika sentetik örneği paylaşalım. Uygun müşteriyi yalnız kendisi kabul ederse tanıştırın; belge veya müşteri listesi istemiyoruz.”

### 20 dakikalık keşif akışı

| Süre | Sor / yap | Not alınacak cevap |
| --- | --- | --- |
| 0–2 dk | “Belge veya ekran paylaşmadan son kapanışınızı konuşalım; uygun değilse burada dururuz.” | Rol ve görüşme izni. |
| 2–8 dk | “Son kez fark hangi adımda kaldı? Hangi araçları kullandınız, kim ne kadar uğraştı? Bu tekrar ediyor mu?” | Son olay, sıklık, aynı işin toplam süresi. Mağaza adı dışında müşteri/işlem kimliği isteme. |
| 8–12 dk | “Kaynak ekstreyi kim alabiliyor? İki bağımsız banka dayanağı ve bir bekleyen hakedişi belirleyebilir misiniz? Tek satış hesabı ve TRY mi?” | Kapsama sığma, yetkili rol ve mevcut çözümün yapamadığı iş. Belge isteme. |
| 12–16 dk | 90 saniyelik sentetik örneği aç. “Bunun hangi adımı işinizi azaltır, hangisini zaten yapıyorsunuz?” | Teslimin değerini ve eşikleri test et; açık C vakasını özellikle göster. |
| 16–20 dk | “Bu kapsam ₺10.000 + KDV. Bunu kim ve ne zaman değerlendirir? Yazılı taslağı istiyor musunuz?” | Uygun / inceleme / uygun değil; neden, karar sahibi ve kararlaştırılan tarih. |

**Görüşme sonunda karar:** Tekrarlanan kapanış işi, sığan kapsam, yetkili kaynak ve fiyatı değerlendiren karar sahibi birlikte varsa yazılı teklif. Uygun olmayanı zorlamadan not al; “güzel fikir” gelir değildir. **İlk ay hedefi:** 12 keşif, 4–6 yazılı teklif, 2 tahsil edilmiş pilot. Teknik iş açmadan bakılacak ikinci eşik: **iki işletme bir sonraki kapanışa da ödeme yapıyor mu?**

## Yayın ve randevu ön koşulu

Yetkili işletmenin kendi HTTPS kurulumunda `.env`/ortam değişkeni `MERIDIAN_PILOT_CONTACT_EMAIL` ile **yayınlanmasına izinli bir rol adresi** kullan ve sunucuyu yeniden başlat. Gerçek kişisel adres, parola veya API anahtarı yazma; değişken sır değil, sayfada görünecektir. Kendi test adresinle masaüstü ve telefon mailto açılışını prova et, PDF ve CSV indir. Kullanıcı iletiyi kendisi gönderir; görüşme saati ayrıca yanıtla teyit edilir. Adres yoksa açıkça “Gönderim kapalı” kalır. Demo bağlantısını üretim veya güvenli yükleme bağlantısı gibi dağıtma. Gerçek teslim için [kapıyı](pilot-guvenli-teslim.md) ayrıca tamamla.
