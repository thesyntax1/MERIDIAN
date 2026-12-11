# MERIDIAN · Tek hesabın erişimini askıya alma

**Sentetik provada doğrulanan operatör aracı.** Şema 11, seçilen hesabın girişini durdurur ve oturumlarını kaldırır; hesabı, çalışma alanını ve finansal kayıtlarını silmez. Tarayıcıda yönetici düğmesi, toplu işlem veya yeniden açma komutu yoktur. Buradaki prova gerçek hesap üzerinde işlem veya M02 için veri alım izni değildir.

## Dört işlem, dört farklı sonuç

| İşlem | Neyi durdurur? | Neyi durdurmaz? |
| --- | --- | --- |
| `MERIDIAN_CUSTOMER_UPLOADS=0` ve yeniden başlatma | İngilizce özel müşteri uçlarını bu dağıtımda kapatır. | Oturumları iptal etmez; miras `/api/workspace` aynı bayrağa bağlı değildir. |
| `customer:invite revoke` | Kullanılmamış daveti iptal eder. | Kurulmuş bir hesabı veya oturumlarını kapatmaz. Çıkış yapmak da yalnız kullanılan oturumu kaldırır. |
| Yedekte oturum ve davet satırlarını hariç tutma | O arşivden geri dönerken eski çerez ve kullanılmamış davet yetkisini taşımaz. | Hesaplar silinmez; askıya alınmamış hesaplar yeniden giriş yapabilir. Kaynak sistem değişmez. |
| `customer:access suspend` | Tam eşleşen hesaba askı işareti koyar ve o hesabın bütün oturum satırlarını aynı işlemde siler. Hem müşteri girişi hem eski çalışma alanı girişi yeni oturum vermez. | Başka hesabı veya veri alım ayarını değiştirmez. Silme/iade, parola sıfırlama, dışarı aktarılmış dosyayı geri alma veya genel olay müdahalesi değildir. |

## Onaylı ortamda operatör kontrolü

Yalnız yazılı yetki ve ikinci kişinin teyidiyle, ayrı ve onaylı HTTPS/PostgreSQL ortamında kullanılır. Bu oturumda yalnız yerel sentetik prova yapılır. [Kapalı devreye alma ön kontrolü](pilot-devreye-alma.md#önce-kapalı-ortamı-hazırlayın) ve ortam eşlemesi ayrıdır: `customer:access` internet uçlarını yoklamaz ve dağıtımın aynı DB’ye baktığını kanıtlamaz. `NODE_ENV=production`, tam `MERIDIAN_ORIGIN`, `MERIDIAN_ALLOW_SIGNUP=0`, açıkça `MERIDIAN_CUSTOMER_UPLOADS=0` veya `1`; önizleme/embedded mod kapalı olmalı. PostgreSQL 16+ birincil, uzak bağlantıda `sslmode=verify-full`, kontrollü göç sonrası tam şema geçmişi 1–11 gerekir. Komut mevcut DB’de göç başlatmaz. Onaylı kullanım öncesinde eski uygulama süreçlerini tamamen devreden çıkarın; askı işaretini bilen sürüm bütün giriş ve özel yolları sunmalı.

1. Yetkili envanterden **tek hesap UUID’si ve ait olduğu çalışma alanı UUID’sini** karşılaştırın. İki değeri `MERIDIAN_ACCESS_ACCOUNT_ID` ve `MERIDIAN_ACCESS_WORKSPACE_ID` olarak, sınırlı rolün bağlantısını `DATABASE_URL` olarak yönetim terminaline güvenli biçimde aktarın. Komut `.env` yüklemez. Değerleri sohbete, Git’e, önizlemeye veya komut argümanına koymayın.
2. `npm run -s customer:access -- inspect` ile salt okunur doğrulayın. `inspected`, `suspended`, süresi dolmamış oturum satırı sayısı `activeSessions` ve `selectionSha256` döner. Fiş kimlik, e-posta, çerez, şifre özeti, URL veya defter kaydı içermez. Hesap ve çalışma alanı birlikte eşleşmezse `account_scope_mismatch` döner. Satır sayısı yetki kanıtı değildir; askı varsa eski bir satır kalsa bile kullanılamaz.
3. Aynı yetkili terminal, DB hedefi, rol ve hesap seçimiyle `npm run -s customer:access -- suspend --confirm "$SELECTION_SHA256"` çalıştırın. Değişken, o inceleme fişindeki 64 basamaklı değerdir. Fiş, seçimin değişmesini fark etmek içindir; gizli anahtar, tek kullanımlık onay, hesap durumu sürümü veya sunucu kimliği kanıtı değildir. Bağlantı hedefi taşındıysa ya da geri yükleme yapıldıysa eski fişi kullanmayın; ortamı yeniden teyit edip `inspect` çalıştırın.
4. Beklenen sonuç `suspended` ve `removedSessions`; ikinci çağrı `already_suspended` döner, yeni oturum satırı yoksa `removedSessions: 0`. Silme sayısı süresi geçmiş satırları da içerebilir. İlk işaretin zamanı tekrarda değişmez. `blocked` çıkış kodu `1`, yanlış kullanım `2`, doğrulanmış sonuç `0`’dır; fiş daima `authorizesIntake: false` taşır. `commit_unconfirmed` veya kesilen bağlantı kesin geri alma kanıtı değil: aynı yetkili hedefi yeniden incelemeden tekrar denemeyin, durumu kapalı varsaymayın.

Operatör rolü `meridian` şemasını kullanabilmeli; şema sürümlerini ve `accounts` tablosundan `id`, `workspace_id`, `access_suspended_at` alanlarını okuyabilmeli, yalnız `access_suspended_at` alanını güncelleyebilmeli. `sessions` tablosunda `account_id`, `expires_at` okuma ve satır silme gerekir. Parola özeti, hesap silme, finansal tablolara erişim veya yönetici üyeliği verilmez. Komut bilinen yüksek rol ve üyelikleri kontrol eder, bütün DB izinlerini doğrulamaz. Bu izinler tek satıra özgü değildir: komutun kapsam kontrolü DB’de satır düzeyi yetki politikası yerine geçmez. Ayrı rol, sır yönetimi ve kim/ne zaman/hangi yetkiyle işlem yaptı kaydı onaylı ortamda ayrıca sağlanır. Komutun redaksiyonu veritabanı ve işletim kayıtlarını kontrol etmez.

## Kalıcılık ve provanın sınırı

- Giriş ve askıya alma aynı hesap satırını kilitler. Önce giriş tamamlandıysa yeni oturum da silinir; önce askı tamamlandıysa daha önce parola doğrulamış giriş oturum açamaz. Askıdan **önce yetkilendirilmiş** bir isteği geriye dönük iptal etmez. Acil olayda operatör bütün özel yolları proxy’de kapalı tutar ve devam eden işleri ayrıca kontrol eder.
- Askı işareti **işlemden sonra** alınan yedekte kalır. Askıdan **önceki** arşiv işareti içermez; oturumları geri yüklememek de yeni girişi engellemez.

## Askıdan önceki kesime dönüş

1. **Erişimi tamamen kapalı tutun.** Geri yüklenen DB ayrı ve özel kalır. Uygulama ve dışarıya açık özel yollar kapalı olmalı. Tek başına `MERIDIAN_CUSTOMER_UPLOADS=0` eski giriş yolunu kapatmaz. Arşivin hangi ana ait olduğunu, kullandığınız uygulama ve şemanın uyumunu, oturum ve davet satırlarının bulunmadığını onaylı geri dönüş planıyla doğrulayın.
2. **Kararı yedekten ayrı doğrulayın.** Yetkili ve ikinci kişi tarafından teyit edilmiş güncel askı kayıtlarını geri dönüş kesimiyle karşılaştırın. Kayıtlar arşivden bağımsız, erişimi kısıtlı yerde tutulmalı; zaman ve yetki kaydıyla birlikte tam hesap ve çalışma alanı eşleşmesi aranmalı. Kayıt yoksa, eksikse, çelişkiliyse veya hesap eşleşmiyorsa erişimi açmayın; hangi hesabın kapatılacağını tahmin etmeyin.
3. **Geri yüklenen hedef için yeni teyit alın.** Tam eşleşen eksik askıda [yukarıdaki `inspect` ve `suspend` adımlarını](#onaylı-ortamda-operatör-kontrolü) ayrı, onaylı yönetim hattında izleyin. Kaynak fişi yeni DB için tekrar kullanılmaz. Yeniden `inspect` ile `suspended: true`, oturum sayısı `0` ve aynı kapsamı doğrulayın. Ancak sonra uygulamayı dış erişim olmadan özel test için başlatın. İki giriş yolu da askıdaki hesabı reddetmeli; izinli bir kontrol hesabının sabit raporu ile CSV’si değişmemeli. Bunlar ve bağımsız onay tamamlanmadan dış erişimi açmayın.

Sentetik prova bu kararı arşiv dışında, yalnız test belleğinde tutar. Bu **kalıcı karar günlüğü, gerçek ortama dönük otomatik geri yükleme komutu veya onay mekanizması değildir**. Her iki prova arşivi şema 11’de, oturum ve davet satırları dışarıda bırakılarak oluşturulur; eski şema veya doğrulanmamış gerçek arşiv desteği iddia edilmez.

## Son sentetik doğrulama

- [`npm run -s pilot:rehearse`](private-pilot-rehearsal.md): PostgreSQL 16.2 ve yerel HTTPS üzerinde iki dönüşün erişim kontrolleri. Askıdan sonra alınan arşiv işareti taşıdı. Askı öncesi arşiv için eksik/yanlış karar ve eski hedef teyidi reddedildi. Yeni hedefte uygulama ve HTTPS kapalıyken askı tekrar uygulandı. Her iki dönüşte iki eski çerez, doğru parolayla yeni giriş ve onaylanmış aktarım reddedildi; seçilen hesabın defteri ve izinli hesapların 64 hareketlik sabit raporu ile CSV’si değişmedi.
- **545/545 test**, tip kontrolü ve izole üretim derlemesi geçti. Native geçiş kontrolünde şema 10’da `inspect` göç başlatmadan durdu; şema 11’e geçiş mevcut hesabı, oturumu ve defteri korudu. Giriş ve askı eşzamanlı çalıştırıldı; hangi işlemin önce tamamlandığına göre iki sıra da sınandı.
- Karşı testlerde askıyı yeniden uygulama atlanınca ve eski davet satırları geri gelince eski kesim kapalı kaldı; başarı fişi üretilmedi. Daha önce giriş kilidinin ve askı sonrası arşivdeki işaretin gerekliliği de ayrı karşı testlerle doğrulandı. Bu kontroller yalnız geçici sentetik kopyadaydı; gerçek ortam provası, üretim göç onayı veya saklama/silme kabulü değildir. Kayıtların kaldırılması ve arşivde kalanlar [ayrı bir sentetik adımda](pilot-veri-yasam-dongusu.md) sınanır; `customer:access` silme yapmaz.
