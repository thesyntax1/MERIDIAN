# MERIDIAN · M02’ye geçiş kararı

**M01 · Sentetik hazırlık sürüyor. M02 · Başlamaya hazır değil.** Kullanıcı, herkese açık ürün sitesinin ve özel müşteri uygulamasının üretimde olmadığını, MERIDIAN’ın kendi banka/tahsilat operasyonunun hazır bulunmadığını bildirdi. Yalnız Arena geliştirme önizlemesi çalışır; üretim dağıtımı veya tahsilat değildir. Yazılı veri yetkili Trendyol TR satıcısı ve onaylı özel HTTPS/PostgreSQL pilot ortamı da doğrulanmadı. Kullanıcı müşteri arayışını teknik hazırlıklar bitene kadar erteledi; şu an temas veya veri toplama yok. Gerçek veri alımı, canlı bağlantı ve açık kayıt kapalı kalır. MERIDIAN’ın tahsilat hazırlığı ile M02 için gereken satıcının bağımsız banka kanıtı ayrı konulardır; otomatik banka bağlantısı M02’nin ön koşulu değildir. Bu belge bir onay fişi veya veri toplama formu değildir.

## Bugün elimizde ne var?

| Kanıt | Doğrulanan | Henüz doğrulanmayan |
| --- | --- | --- |
| [T01–T16 kaynak provaları](gelistirme-plani.md#şimdi--sıradaki-tek-geliştirme) | Trendyol TR için 16 dar sentetik kontrol; sipariş, iade, ekstre ve stok örnekleri. | Gerçek mağaza verisi ve ilan edilecek Trendyol TR kapsamı. |
| [Yerel satıcı kabulü](seller-acceptance.md) | 55 sentetik hareket, 29 bağımsız kontrol, 7 inceleme maddesi. Banka kaydı bekleyen vaka sıfıra çevrilmiyor. | Satıcı finans yetkilisinin gerçek kayıtlarla kuruş bazında kabulü. |
| [Teslim özeti kontrolü](seller-acceptance.md#indirilen-hakediş-özetini-karşılaştırın) | Sabit kesimde uygulamanın üç hakedişlik CSV’sinde 36 alan eşleşti. Tutarlar aynı kalsa da yanlış defter sürümü reddedildi. | Yetkili alan, gerçek belge, teslim alıcısı ve bağımsız insan onayı. |
| [Hepsiburada TR sentetik ön hazırlığı](hepsiburada-tr-hazirlik.md) | Normalleştirme provasında 6 kayıt, 4 tür/kuruş kontrolü ve 6 satır pimi; ayrı ortak defter provasında 21 olay pimi, 29 bağımsız kontrol, A hakedişine bağlanan iki ayrı banka hareketi, iki eşleşen hakediş ve banka kaydı `null` olan bir hakediş. Offsetli ekstre satırları, pimler ve `line_review` kontrolü yenilense de toplamları bloke eder. Veri alımına yetki vermez. | Resmî dosya/API eşlemesi, satıcı yetkisi, bağımsız gerçek kontrol ve banka dayanağı. M02 kanıtı değildir. |
| [Kapalı pilot provası](private-pilot-rehearsal.md) | Şema 11’de **22 kontrol**. Askı öncesi ve sonrası arşivler ayrı kümelere döndü; eski kesimde [askı kararı](customer-access.md#askıdan-önceki-kesime-dönüş) uygulama başlatılmadan yeniden doğrulandı. Eski oturum ve davet erişim vermedi; izinli iki hesabın sabit kanıtı ve 64 hareketlik raporun CSV’si aynı. Geçici kopyada ayrıca [tek alan kaldırıldı](pilot-veri-yasam-dongusu.md); kontrol raporları ve arşiv değişmedi. Silmeden sonra eski arşivden geri dönüş ayrı kayıtla çevrimdışı uzlaştırıldı. [Sınırlı finansal iade](pilot-veri-yasam-dongusu.md#sınırlı-finansal-iade) dört CSV ile iki banka gözlemi ve bir bekleyeni doğruladı. | Onaylı ortamda erişim iptali, askı kayıtlarının güvenli saklanması, yetkili iade kapsamı ve alıcısı, veri saklama/silme ve geri dönüş kanıtı. |

Teslim özeti diliminde native PostgreSQL dahil **560/560 test** geçmişti. Hepsiburada normalleştirme ve payout ön hazırlığı eklendikten sonraki güncel tam pakette **572 testten 552’si geçti, 20 native PostgreSQL testi bu çalıştırmada veritabanı olmadığı için atlandı; hata yok**. Tip kontrolü ve üretim derlemesi de geçti. Bunlar [9/9 yayın koşulunda](ticari-urun-plani.md#v1-yayın-kapısı) veya M02’de gerçek platform kabulü sayılmaz.

## Şimdi hangi adımı atıyoruz?

| Durum | Tek sonraki adım |
| --- | --- |
| **Aday yok · müşteri arayışı ertelendi** | Kullanıcı teknik hazırlıklar tamamlanana kadar müşteri aramayı başlatmama kararı verdi. Şimdi tanıştırma/temas veya belge isteme yok; M01 sentetik/çevrimdışı çalışma devam ediyor. |
| **Aday var, yazılı kapsam yok** | [20 dakikalık keşifte](pilot-satis-baslangic.md#20-dakikalık-keşif-akışı) sentetik örneği göster. Bir mağaza/TRY, kapanış işinin tekrarı ve satıcının finans yetkilisinin iki banka dayanaklı ve bir bekleyen hakedişi ayırabilmesi teyit edilir. Belge isteme. |
| **Yazılı kapsam ve veri yetkisi var** | [Güvenli teslim kapısını](pilot-guvenli-teslim.md) ayrı, yetkili iş alanında tamamla. Onaylı HTTPS/PostgreSQL ortamında [kapalı ön kontrol](pilot-devreye-alma.md) ve erişim, geri dönüş ve saklama/silme provası yapılmadan dosya alınmaz. Teknik geçiş kendi başına veri alım izni değildir. |

**M02’nin kabul ölçüsü:** Tek mağaza ve sabit kesimde satıcının bağımsız kontrolü, ekstre ve banka dayanağı ayrı ayrı karşılaştırılır. İki banka gözlemi ve bir bekleyen hakediş; bekleyen `null`, farklar dayanakları ve sonraki kontrolüyle açık. Satıcının yetkili kabulü olmadan teslim veya canlı destek olarak işaretlenmez.

İlerlemek için burada yalnız `aday yok`, `aday var — görüşme aşaması` veya `yazılı kapsam hazır` bilgisi yeterli. İsim, mağaza kimliği, sözleşme, finans belgesi ve erişim bilgileri depoya, sohbete veya önizlemeye girmez.
