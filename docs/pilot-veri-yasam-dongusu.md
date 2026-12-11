# MERIDIAN · Pilot kapanışında saklama, iade ve silme

**Yalnız sentetik kanıt.** [`npm run -s pilot:rehearse`](private-pilot-rehearsal.md) kaynak ortama değil, kendi oluşturduğu geçici PostgreSQL kopyasına yazar. Gerçek müşteri verisini silen bir API, operatör komutu veya DB bağlantı seçeneği eklenmedi. Şema 11 değişmedi; [tek hesap askısı](customer-access.md) finansal kayıtları saklamaya devam eder.

## Şema 11’de kapsam nasıl seçiliyor?

| Kapsam | Tablolar | Seçim ve sınır |
| --- | --- | --- |
| Çalışma alanı | `workspaces`; `imports`, `ledger_imports`, `ledger_events`; `stock_plans`, `case_events`; `cash_calendars`, `cash_focus`; `purchase_orders`, `purchase_events`; `decision_trials`, `decision_trial_events`; `close_reviews`, `close_review_events`; `review_meetings`, `review_meeting_items`, `review_meeting_events`; `command_events` | Kök için tam `id`, diğerleri için tam `workspace_id`. Dosya adı, mağaza adı, hakediş veya ortak referans yeterli değil. |
| Hesap | `accounts`, `sessions` | Hesap için tam `id` **ve** `workspace_id`; oturum için `account_id`. Hesap satırında parola özeti ve askı işareti de bulunur. Prova yalnız tek hesabı olan seçili alanı kapsar; çok hesaplı alan veya başka bir kapsam bu provanın dışında. |
| E-posta | `customer_invites` | Davet satırında çalışma alanı kimliği yoktur. Sentetik kapsamda yalnız önceden eşleştirilmiş, normalleştirilmiş tam e-posta seçilir. Aynı alan adını taşıyan başka bir davet kalır. Üretimde e-posta eşleşmesi tek başına veri silme yetkisi değil. |
| E-posta ve ortak güvenlik sayaçları | `auth_limits` | Yalnız o e-postanın `login:<email>` özeti seçilir. `login-global`, `signup-global` ve başka hesapların sayaçları korunur. Süresi dolan sayaçların genel temizliği bu işlemin parçası değil. |
| Ortak şema | `schema_versions` | Sürüm geçmişi doğrulanır, silinmez. Kimlik sıraları sıfırlanmaz. |

Toplantı kararları gündem maddelerine; maddeler sabit inceleme revizyonlarına ve defter hareketlerine bağlıdır. Nakit ve tedarik kayıtları da stok planına, envanter aktarımına veya defter sürümüne bağlanır. Bu yüzden işlem alt kayıtlardan köke ilerler; `TRUNCATE`, kısıtları kapatma veya bütün tabloları otomatik silme yoktur.

## Provada ne oldu?

1. Önce [askı öncesi ve sonrası iki dönüş](private-pilot-rehearsal.md#neyi-doğruluyor) doğrulandı. Eski arşivden dönen kopyada askı uygulanıp kontroller bitince Next.js ve HTTPS durduruldu. Uygulama çalışırken veya farklı çalışma alanı/hesap seçildiğinde silme başlamadı.
2. Silme yalnız bu geçici kopyada çalıştı. Sabit tablo envanteri, sürüm geçmişi ve yabancı anahtar bağımlılıkları denetlendi; fark ya da başka DB istemcisi görülürse devam edilmez. SQL örnekleri, bağımlı tabloların boşken sınanmasını önlemek için seçilen alana ve iki kontrol alanına kayıt ekledi. Bunlar **ilişki/kısıt tanıklarıdır**, ürün akışlarından üretilmiş geçerli operasyon dosyaları değildir. Birkaç bileşik anahtarda aynı referans bilerek kullanıldı.
3. Silme işlemi önce geri alındı (`ROLLBACK`); satır sayıları ve içerik özetleri aynen kaldı. Sonra tek işlemde aynı kapsam kaldırıldı. 23 tablonun 22’sinde **25 seçili satır → 0**; diğer satırların sayıları ve içerik özetleri değişmedi. Ardından yalnız geçici uygulama açıldı: iki kontrol alanı **aynı oturumlarla** sabit finansal raporlarını ve baytı baytına aynı CSV’lerini okudu. Seçilen hesabın eski oturumu yeni CSV alamadı.
4. Orijinal askı öncesi arşivin baytları değişmedi. Aynı dosya **ayrı, HTTPS hiç açılmayan** bir kümeye geri yüklendi. Seçilen hesabın parola özeti ve **v1’deki bir defter hareketi** hâlâ oradaydı; daha sonra konan askı işareti yoktu. Oturum ve davet tabloları arşiv alınırken satırları dışlandığı için boştu. Arşiv, sonradan eklenen kısıt tanıklarını kapsamıyordu. Askıdan önce o hesaba verilen tek hakedişin sabit kanıt CSV’si de veritabanından bağımsız geçici dosyada aynı kaldı. Bu CSV, hesabın tüm verisinin iadesi değil.

Fiş, bu sonuçları `lifecycle` ve `lifecycle.retainedArchive` alanlarında toplar. Ayrı karşı testlerde, şema dışından eklenen bir yabancı anahtar ve ortak sayaçları da kapsayacak şekilde genişletilen silme reddedildi; başarı fişi yazılmadı. Kimlik, parola özeti, davet, çerez veya indirilen dosya yazdırılmaz. Prova sonunda geçici kümeler, arşivler ve örnek CSV temizlenir.

## Silmeden sonra arşivden geri dönüş

**Askı işareti, silmenin yapıldığını kanıtlamaz.** Bu ek adımda askı **sonrası**, silme **öncesi** alınan arşiv, silme provasından sonra yeni bir kümeye geri yüklenir. Hesap askıda olsa da hesap, çalışma alanı ve defter arşivden geri gelir; yalnız giriş denemek bu farkı göstermez. Bu yüzden `closed` modunda bile Next.js ve HTTPS başlatılmaz.

- **Kararı arşivden ayrı doğrula.** İlk silme işleminden sonra oluşturulan geçici kayıt, şema sürümü, tam çalışma alanı/hesap seçimi ve bu provada izin verilen arşivin SHA-256’sına bağlıdır. Kayıt yoksa, başka arşive/hesaba aitse veya eski askı teyidi kullanılırsa işlem başlamaz. Salt okunur incelemede bu geçici hedef için yeni teyit alınır; inceleme tek başına erişim açmaz.
- **Çevrimdışı yeniden uygula.** İlk silme provası için eklenen kısıt tanıkları bu yeni kopyaya yüklenmez. 23 tablo yeniden denetlenir. Bu arşivde seçili **5 satır** vardır: alan, hesap, defter aktarımı ve hareketi, bir e-posta sayacı. Aynı işlem ve geri alma sınanır; diğer satırların özetleri değişmez. Herhangi bir dinleyici açılmadan hemen önce **0 kapsam satırı** tekrar doğrulanır. Silme atlanıp durum bayrağı tamamlandı gösterse bile kopya kapalı kalır.
- **Erişim ve sabit kanıtı tekrar kontrol et.** İki izinli hesap yeni oturumla aynı sabit raporları ve baytı baytına aynı CSV’leri alır. Eski çerezler ve davet, daha önceki parola ile iki giriş yolu ve onaylanmış eski aktarım reddedilir. Yeni başarısız girişler tek bir yeni e-posta hız sınırı sayacı bırakır; son çevrimdışı kontrol bunun dışında seçili veri dönmediğini doğrular. Bu sayaç arşivden gelmez; askı ve silme, yeni güvenlik sayaçlarının tutulmasını engellemez.

Fişte ayrı `removalRecovery` özeti vardır. Eksik kayıt, diğer arşive bağlı kayıt ve silme işleminin atlanması karşı testlerinde web açılmadı ve başarı fişi yazılmadı. Kayıt ve teyit **yalnız tek sentetik koşuya ait**; imza, kalıcı denetim kaydı, gerçek silme yetkisi veya her arşive uygulanabilir bir prosedür değildir. Sağlayıcıdaki yedeği, daha önce verilmiş dosyayı veya başka kopyaları değiştirmez.

## Sınırlı finansal iade

Bu ayrı sentetik adım, daha sonra silinen hesabı değil, **ilk kontrol çalışma alanını** kullanır. Yetkili alıcı bu alanın kendi sentetik oturumudur. Prova seçimi açıkça **Trendyol / TRY / defter v1 / 6–17 Kasım 2024 / üç hakedişe** sabitler; defterin başı v2 olsa da v2’ye geçmez. Seçim yoksa, alan/sürüm yanlışsa dosya istenmez. Mevcut rapor yolu ayrıca oturumsuz isteği ve diğer çalışma alanının oturumuyla çapraz isteği reddeder. İnsan kimliği doğrulaması veya gerçek teslim yetkisi bu sentetik seçimle verilmez.

| Hakediş | Beklenen | Ekstre | Banka dayanağı |
| --- | ---: | ---: | ---: |
| `TY-1114-A` | ₺813,25 | ₺796,35 | ₺792,35 |
| `TY-1116-B` | ₺460,00 | ₺460,00 | ₺460,00 |
| `TY-1117-C` | ₺150,00 | ₺150,00 | **Bekliyor (`null`)** |

Geçici paket dört CSV taşır: `batches.csv` özeti ve her hakedişin ayrı dayanak CSV’si. Dosya/satır referansı ve normalleştirilmiş hareketi içerir; yüklenen orijinal dosyaları, kimlik doğrulama kayıtlarını veya bütün çalışma alanını dışa aktarmaz. Prova her dosyanın kapsamını ve 45 dayanak satırının dosyalara dağılımını kontrol eder. Aynı dayanak birden çok hakedişte görünebilir; bu sayı tekil defter hareketi sayısı değildir. Beklenen, ekstre ve banka tutarları dayanak satırlarından **ayrı ayrı kuruşla** toplanır, özetle ve sentetik bağımsız kontrollerle karşılaştırılır. Banka satırı yoksa tutar sıfıra dönüşmez.

Uygulama ve veritabanları durduktan sonra alıcı tarafı yalnız dosyayı okur: sabit kapsam, tam dosya listesi, dosya SHA-256’ları ve paketin dışında tutulan teslim SHA-256’sı eşleşmelidir. Eksik/yinelenen dosya, aynı hakediş numarasını taşıyan başka alanın dosyası, başka sürüm veya tarih ve bekleyeni sıfırlama reddedilir. Tutarları değiştirmeyen bir düzenlemede bile paket içindeki sağlamaları yeniden yazmak, ayrı tutulan teslim özetini değiştirmez. Sağlama toplamı **imza, şifreleme, alıcı onayı veya satıcı kabulü değildir**.

Sonuç fişinde yalnız `financialReturn` özeti görünür; paket, çalışma alanı kimliği, ham CSV ve teslim özeti yazdırılmaz. Örnek paket prova bitince temizlenir. Bu dar finansal iade, [inceleme paketi](close-reviews.md) veya tam veri iadesi yerine geçmez; gerçek teslim için veri sorumlusunun kapsam, alıcı ve güvenli kanal kararı gerekir.

## Onaylı gerçek pilotta ayrı kararlar

| İş | Gerçek kanıt için gereken |
| --- | --- |
| **Erişimi kesme** | Yeni veri alımı, mevcut oturumlar, yeni giriş ve davetler ayrı kontrol edilir. [Askı](customer-access.md) kaydı yok etmez. Hangi özel yolların kapandığı ve önceden yetkilendirilmiş isteklerin nasıl durdurulduğu yetkili ortamda doğrulanır. |
| **Yetkili iade** | Müşteri ve veri sorumlusu iade edilecek kaynakları, kapsamı, alıcıyı ve güvenli teslim kanalını onaylar. [Sınırlı finansal iade provası](#sınırlı-finansal-iade) yalnız belirlenen hakediş raporlarını kapsar; bundan tam iade sonucu çıkarılmaz. Başka tarafa teslim edilmiş kopyalar veritabanı işlemiyle geri alınamaz. |
| **Aktif kaydı kaldırma** | Saklama zorunluluğu ve istisnalar, çalışma alanı/hesap kapsamı, ikinci kontrol eden, yapılacak işlem ve kanıt önceden yazılı olur. Bu sentetik SQL gerçek DB’de çalıştırılacak bir prosedür değildir. |
| **Yedekleri sona erdirme ve geri dönüş** | Şifreli arşivler, replikalar, WAL ve sağlayıcı kopyaları için nerede, kimde, ne kadar süreyle saklandığı; sona erme ve silme kanıtı ayrı belirlenir. Eski kesim geri getirildiğinde sonraki erişim ve silme kararları ayrı, yetkili kayıttan değerlendirilmeden uygulama açılmaz. Sentetik prova gerçek silme kararını otomatik tekrar uygulamaz veya yedek sona erme politikası belirlemez. |

Bir satırın aktif sorguda bulunmaması diskte, WAL’da, yedekte, günlükte, tarayıcıda veya indirilmiş dosyada **fiziksel olarak silindiğini göstermez**. Günlükler, geçici dosyalar, dış sistemler ve paylaşılan kopyalar gerçek envanterde ayrıca ele alınır. [Güvenli teslim](pilot-guvenli-teslim.md) ve [M02 geçişi](pilot-m02-gecis.md) hâlâ yazılı yetki, ayrı onaylı ortam ve bağımsız kabul ister.
