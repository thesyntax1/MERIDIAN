# Paket atölyesi · v0.21

**[Atölyeyi aç](/paket-atolyesi)** veya sabit İnceleme Paketi’nden **Atölyede aç**’ı seçin. Her bölüm bir arşivi `INCELEME-PAKETI-TRY-1` sözleşmesiyle açar. Tek arşiv için ikinci dosya gerekmez.

## 1 · ZIP’i cihazda doğrulayın

**A için ZIP seç** veya **B için ZIP seç**, dosyayı tarayıcıda okur; ZIP, hesap özeti, dosya adı ve sağlama toplamı sunucuya gönderilmez. Dosyalar bu sayfanın belleğinde kalır. **Kaldır** veya **İki bölümü temizle** ile bırakın; gezinip sayfayı kapatınca/yenileyince seçim korunmaz. Sayfa ve kod yüklendikten sonra yerel arşiv okuma, kıyas ve fişler için bağlantı gerekmez. Güvenli bağlantıda SHA-256 ve standart deflate akışını destekleyen güncel tarayıcı gerekir.

Yerel okuma, altı bilinen üyeyi, ZIP CRC ve boyutlarını, `manifest.json`’daki beş içerik SHA-256’sını, sütunları ve dosya–dayanak grafiğini kontrol eder. Bir bağın dosyası, olay kimliği/sürümü, yeni aktarım/eski bağlam rolü, fark sayfası ve ortak/karma sayaçları tutarlı olmalıdır. `OKU.md` yalnız bayt olarak doğrulanır; içindeki işaretleme veya bağlantılar çalıştırılmaz. Şifreli, çok parçalı, ZIP64, dosya sistemi yolları, sembolik bağlantılar ve beklenmeyen ek üyeler kabul edilmez. Arşiv sınırı 16 MiB, toplam açılmış içerik sınırı 48 MiB; dosya, kayıt ve bağ sayısı ayrıca sözleşme ile sınırlıdır. Bozuk veya tanınmayan paketten kısmi sonuç üretilmez.

**Yerel bütünlük, gönderenin kimliğini veya sağlama toplamını kimin hazırladığını kanıtlamaz.** Tutarlı biçimde yeniden hazırlanmış dosya yerel denetimden geçebilir. Dosyanın alındığı defterle aynı olduğunu kontrol etmek için kaynak eşleştirmesini kullanın.

## 2 · İsteğe bağlı kaynak eşleştirmesi

- **Kaynakla eşleştir**, sağlam arşivin manifestinden çıkarılan yetkili alanı, defter sürümünü ve dosya pinlerini kullanır. Özel paket için güncel oturum aynı çalışma alanına ait olmalıdır. İstemci, yalnız düğmeye basınca var olan `GET /api/workspace/close-review-packet?...&format=zip` adresinden yeni bir kopya okur; yüklenen ZIP’i, özetini veya içindeki linkleri bir sunucuya yollamaz. Adres paketten doğrudan çağrılmaz; doğrulanmış pinlerden yeniden kurulur. Gönderim, hesap/defter yazımı veya üçüncü taraf servisi yoktur.
- **ZIP baytları birebir eşleşti**: indirilen ve yeniden üretilen ZIP’in SHA-256’sı aynı. **Üye içerikleri eşleşti**: sıkıştırma baytları farklı olsa da aynı sabit bağlantı, paket kimliği ve beş üyenin SHA-256/uzunlukları aynı. **Eşleşmedi**: arşiv kendi içinde tutarlı olabilir, fakat kaynak kopyasıyla aynı değildir. Sentetik örnek yeniden üretimi de tarayıcıdadır.
- **Atölyede aç** sabit bağlantıyı taşır. **Paketi A’ya getir** veya **Paketi B’ye getir** deyince arşiv okunur; sayfa açılır açılmaz dosya isteği yapılmaz. Oturum alanı değişirse bu yolla getirilen özel kopya kaldırılır. Cihazdan elle açtığınız ZIP kendi belleğinizde kalabilir; onun özel kaynağına erişim yine yeni oturuma göre kontrol edilir.
- **Doğrulama fişi** her üyenin SHA-256’sını, yerel arşiv özetini ve varsa kaynak eşleştirmesi sonucunu verir. Fiş elektronik imza, ödeme teyidi veya muhasebe kapanışı değildir.
- Kaynakla eşleşen bölümden **Kaynaktan gündem oluştur**, [İnceleme oturumuna](review-meetings.md) geçer. Gündem için aynı yetkili paket açılır; ZIP veya yerel doğrulama sonucu sunucuya yüklenmez.

## 3 · A/B kıyası ve toplantı çıktısı

A önceki, B aynı veya sonraki defter sürümü/revizyon olmalıdır. Her iki arşiv aynı çalışma alanı (veya aynı sentetik örnek), **aynı dosya kimlikleri, dönemleri ve kanal kapsamı** ile gelir. Ayrı alanlar ve farklı seçimler birbirine karıştırılmaz. A ve B’yi değiştir düğmesi okuma yönünü tersine alır. Karşılaştırılamayan iki arşivde tekil doğrulama fişleri açık kalır.

- **Yalnız B’nin farkında**: B paketinin farkında olup A paketinin farkında olmayan kayıt. Bu, mutlaka yeni defter hareketi değildir; eski bağlam da olabilir.
- **Yalnız A’nın farkında**: A paketinin farkında olup B paketinin farkında olmayan kayıt. Defterden silindi anlamına gelmez; yeni dosya revizyonu o kaydı başlangıç dayanağına almış olabilir.
- **Dosya bağı değişti**: tür–kanal–olay kimliği aynı; ilişkili dosya seti, yeni/eski rolü veya kapsama girme nedeni değişmiş. Salt sayfa/ sıra değişikliği fark değildir. Fark satırındaki bağ, yetkili oturumda sabit kaydı açar.
- Dosya kartı **iki hedef kesimin** kayıtlı sonucu ve banka kaydını, revizyonu, başlangıç sürümünü, takibi ve yedi kontrolünü yan yana gösterir. Kayıt yok, belgeli sıfırdan farklıdır. Tutarlar dosyalar arasında toplanmaz. Hedef sürümü aynı olan bir kıyasta, başlangıç dayanağı ilerlese de hedef tutarı aynı kalabilir.

**Kıyas CSV**, ekrandaki filtreyi ve sayfayı yok sayarak tüm değişen kayıtları ve A/B bağlarını içerir; aynı kalan kayıtlar sayılır ama CSV’ye tekrar yazılmaz. `relations_a`/`relations_b` değerleri `dosya_no:değişim:dayanak_nedeni` biçimindedir. **Toplantı fişi** tam paket kimlikleri, doğrulama sonuçları ve dosya bazında hedef değerleri içerir. Özel çıktıları yalnız yetkililerle paylaşın.

### İki örnek

| Düğme | Kıyas | Sonuç |
| --- | --- | --- |
| **Sürüm ilerlemesi örneği** | Aynı üç dosya ve revizyon; v1 → v2 | B’nin farkında 7 kayıt. Örnek Web bankasında kayıt yok → belgeli ₺0. |
| **Dayanak alma örneği** | Defter v2 iki tarafta da aynı; Web banka dosyası r1 → r2 | A’nın farkında kalan 2 kayıt, bağı değişen 1, aynı kalan 4. Bir dosyanın başlangıç sürümü ilerler. |

Şema 7, mevcut salt okunur paket API’si, v0.20 ZIP üye içerikleri ve sabit bağlantılar korunur. `lib/review-workbench.test.ts` arşiv ayrıştırma, bütünlük, kıyas yönü, kapsam sınırı, yerel/yeniden üretilen ayrımı ve çıktı sözleşmesini sınar.
