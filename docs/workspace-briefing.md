# Çalışma brifingi ve görünüm · v0.8

## Brifingi kullanın

Sol menüde **Çalışma brifingi**, genel bakışta **Brifingi aç** ya da **Ctrl/⌘ + K → brifing**. Brifing satış raporunun tarih ve kanal filtrelerinden bağımsızdır; bir vardiyayı veya son 24 saati temsil etmez. **Brifingi yenile** son kayıtları tekrar okur.

| Alan | Özet hangi dayanağa bakar? |
| --- | --- |
| Finans | Son defter sürümü ve son kayıt tarihi. Eksik banka kaydı tahsilat veya kayıp varsayılmaz. |
| Stok | Son kaydedilmiş planın kesimi. Etkin stok sürümü ve varsa tedarik beslemesiyle eşleşmezse eski plan gösterilir ama yeni stok bulgusu üretmez. |
| Nakit | Açıkça takibe alınmış senaryonun kesimi. Kaynaklar değiştiğinde senaryo arşiv olarak açılır; eski takipten güncel nakit bulgusu çıkarılmaz. |
| Tedarik | Teyitli açık ve gecikmiş sipariş sayısı. Yaşlandırma, brifingin **İstanbul gününe** göre yapılır. |

**Etkin bulgu** açık, incelenen ve beklemedeki kayıtların toplamıdır. Çözülenler ve artık üretilmeyenler bu toplama girmez. **Etkin kritik** bu grubun kritik önem seviyesindeki kısmıdır. İlk beş öncelik Operasyon merkeziyle aynı sıradadır; kalanları **Tüm kuyruk** veya alan sayaçlarından açın. **Son kararlar**, mevcut bulgu durumu değil, kaydedildiği andaki durumdur. Geçmişi olan bir bulgu artık üretilmiyorsa geçmişi yine açılır. Eksik ya da eski bir kaynakta sıfır bulgu, o masanın temiz olduğu anlamına gelmez.

Örnek brifing, mevcut sentetik finans ve stok kuyruğunu gösterir; örnek nakit ve tedarik senaryoları kendi masalarında çalışır. Özel brifingde örnek sayılar kullanılmaz. Yeni bir özel alanda önce kayıt yükleyin, stok planını kaydedin veya nakit senaryosunu takibe alın.

## Bulgu bağlantısı

- Önceliği veya karar satırını açın; kayıt, seçili filtrede veya sayfada bulunmasa da çekmecede açılır. Kuyruk filtreleri ve sayfa numarası URL’de tutulur; geri ve ileri gezinmeyle geri yüklenir.
- **Bulgu bağlantısını kopyala** güncel kaydı açar. Tarayıcı panoya izin vermezse seçilebilir bağlantı gösterilir. Özel link, alana bağlı kayıt kimlikleri içerebildiği için yalnızca uygun kişilerle paylaşılmalıdır; alana erişim vermez. Yanlış alanda veya anonimken benzer örnek bulgu gösterilmez.
- Geçmişi belgelemek için **Karar anındaki dayanak** veya **Karar geçmişi CSV**’yi kullanın. Bunların sabit kaynak bağlantıları güncel bulgu linkinden ayrıdır. Notlar ve aktör bilgileri brifingde taşınmaz; yalnız yetkili bulgu ayrıntısında okunur.

`GET /api/workspace/briefing` geçerli oturum ve eşleşen `X-Meridian-Workspace` ister. Yanıt `private, no-store` ve yalnız okuma amaçlıdır. Kaynaklar, etkin kuyruk ve son kararlar tek tekrar-okunabilir DB fotoğrafından üretilir. Bayraklar ve sayaçlar mevcut kurallardan türetilir; migrasyon, ek toplu iş veya hesap kuralı yoktur.

## Görünüm ve dar ekran

Masaüstünde üst çubuktaki, telefonda menünün üstündeki **Görünüm ayarları** düğmesini kullanın. Açık ve Koyu sabittir; Sistem cihaz ayarını izler. Kompakt masaüstü ve tablet listeleri sıklaştırır, küçük telefon yerleşimini daraltmaz. Masaüstü kenar çubuğu ayrı düğmeden daraltılır. Bu tercihler yalnız bu tarayıcının yerel deposunda tutulur; özel kayıtları içermez, aynı kökendeki açık sekmelere yansır.

Kârlılık, stok, mutabakat, stok planı, nakit ve seçili finans/tedarik tablolarında dar ekranda ilk sütun yatay kaydırma sırasında görünür kalır. Siparişlerin mobil kart görünümü değişmedi.

## Doğrulama

- `npm test` + ayrılmış PostgreSQL ile: **85 test**, atlama yok. Boş/güncel/eski brifing, kapsam ayrımı, karar özetleri, URL ve tema başlangıcı, önceki kaynak kontrolleri dâhil.
- Üretim derlemesiyle Chromium’da 15 rota, 320–1440 px; tema, sistem değişikliği, yeniden yükleme, sekmeler, mobil tablo, bağlantı, filtre, karar, kaynak sürümü ve iki ayrı test hesabı. Ayrıca yedi önceki tarayıcı akışı tekrar çalıştırıldı. Canlı satıcı kabulü ve gerçek veriyle dış doğrulama bu testlerin parçası değildir.
- Önceki sürümle aynı yerel soğuk açılış yönteminde genel bakışın aktarılan JS’i **167,3 → 169,4 KB**, CSS’i **16,0 → 16,7 KB**, fontu **40,0 KB** olarak ölçüldü. Önceden rota yükleme isteği **0** kaldı. Brifing hesaplaması genel bakışın istemci paketine girmez. Bunlar yerel paket boyutu ölçümleridir, gerçek kullanıcı gecikmesi ölçümü değildir.
