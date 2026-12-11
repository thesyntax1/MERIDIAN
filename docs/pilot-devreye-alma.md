# MERIDIAN · İlk özel pilotu devreye alma kontrolü

**Gerçek veri alımı kapalı.** Bu kontrol, ayrı ve yetkili HTTPS/PostgreSQL dağıtımının teknik durumunu ölçer. `technical_pass` erişim izni, güvenlik sertifikası, yedek doğrulaması veya gerçek satıcı kabulü değildir. Sertifika, parola, bağlantı adresi, ham cevap ve iş kaydı rapora yazılmaz. Bu komut Arena önizlemesini açmaz ve hiçbir ayarı değiştirmez.

## Önce kapalı ortamı hazırlayın

1. [Güvenli teslim kapısına](pilot-guvenli-teslim.md) göre teknik sorumlu ve veri sorumlusunu belirleyin. Tek Trendyol mağazası/TRY, geçerli veri yetkisi, işlenecek alanlar, kapsam, saklama ve silme kararı yazılı olmalı. Arena, Git ve sohbet gerçek dosya veya sır teslim yeri değil.
2. Ayrı, erişimi kısıtlı dağıtımda onaylı sürümü derleyin. Reverse proxy yalnız onaylı adı kabul etsin, TLS sertifikasını doğrulasın ve HTTPS hata yanıtları da dahil `Strict-Transport-Security: max-age=...` başlığını versin. Özel API yanıtlarında `Cache-Control: private, no-store` ve `X-Content-Type-Options: nosniff` korunmalı; edge bu yolları cache etmemeli. Başlangıçta `NODE_ENV=production`, `MERIDIAN_ALLOW_SIGNUP=0`, `MERIDIAN_CUSTOMER_UPLOADS=0`; `MERIDIAN_PREVIEW_SITE` ayarlanmaz (veya `0`). `MERIDIAN_ORIGIN` tam HTTPS origin, son `/`, yol ve kimlik bilgisi yok. Özel uygulama Arena alanında açılmaz.
3. Operatörün onayladığı PostgreSQL **16+ birincil** veritabanı ve yalnız bu veritabanına ayrılmış uygulama rolü kullanın. Yönetici rolünü (`SUPERUSER`, `CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS` veya sunucu genel okuma/yazma yetkisi) uygulamaya vermeyin. Mevcut uygulama sürümünün şeması kontrollü bir geçiş olarak, veri kabulü kapalıyken hazırlanmalı; uygulama [ilk veritabanı bağlantısında](../server/database.ts) şema geçişi uygulayabilir. Mevcut DB’de göçten önce onay ve yedek zorunlu. **Ön kontrol şema oluşturmaz, onarmaz veya taşımayı başlatmaz.** Yerel `compose.yml` üretim kurulumu değildir.

### Komut

Dağıtımın kendi onaylı yönetim terminalinde, uygulamaya verilen ayarları güvenli olarak ortamdan alın. Komut argümanlarına URL, parola veya token koymayın. `.env` dosyası kendiliğinden okunmaz. `DATABASE_URL` tek TCP Postgres bağlantısı olmalı: rol/parola/veritabanı açıkça URI’de (gizli ortam ayarı), uzakta `sslmode=verify-full`, gerektiğinde `sslrootcert` ile güvenilen CA dosyasının mutlak yolu (yoksa Node’un güvenilen CA’ları). `sslmode=disable` **yalnız** aynı makinede `127.0.0.1` veya `[::1]` için kabul edilir. URI’de `host`/`port` sorgu seçenekleri, yinelenen parametreler, alternatif yönlendirme ve `PGOPTIONS`/`PGREPLICATION` gibi başka bağlantı ayarları kabul edilmez. `NODE_TLS_REJECT_UNAUTHORIZED=0` ile işlem durur.

```sh
# Yalnız dışa aktarılmış ayarları kontrol eder. Hiç bağlantı kurmaz.
npm run -s pilot:preflight -- --expect closed

# Onaylı host ve DB'ye teknik yoklama. İlk devreye alma kapalıyken.
npm run -s pilot:preflight -- --expect closed --verify-deployment
```

`--verify-deployment` açıkça verilirse ve ayarlar geçerse iki bağımsız yoklama yapılır:

- **HTTPS:** Beş sabit yola oturumsuz `GET`, gerçek TLS doğrulaması, kısa süre ve sınırlı cevap boyutu. Çerez, oturum, POST veya yönlendirme takibi yok. `/api/customer/session` beklenen modu ve boş çalışma alanını, `/api/workspace` kapalı açık kaydı ve boş snapshot’ı göstermeli. Defter, karar masası ve kasa API’si oturumsuzken uygulamanın standart ret yanıtını vermeli: kapalı modda `503`, davetli modda `401`. HSTS, JSON, `private, no-store`, `nosniff` ve çerez yokluğu kontrol edilir.
- **PostgreSQL:** Aynı `DATABASE_URL` için `READ ONLY` işlemde sunucu/rol metadatası ve `meridian.schema_versions` kontrol edilir. İş kaydı, müşteri veya oturum satırı okunmaz. Birincil sunucu, gerekli TLS, bilinen yüksek rol üyeliklerinin yokluğu ve beklenen **tam** şema geçmişi aranır. Bu, bütün ACL’lerin, RLS’nin, uygulamanın aynı DB’ye yönlendiğinin veya sertifika rotasyonunun doğrulaması değildir; iki yoklamanın hedef eşlemesini operatör teyit eder.

| Sonuç / çıkış | Anlamı |
| --- | --- |
| `technical_pass` / `0` | Yoklamalar geçti. Onay hâlâ yok (`authorizesIntake: false`). |
| `loopback_pass` / `0` | Yerel teknik test geçti. Gerçek dağıtım kanıtı değil. |
| `configuration_only` / `2` | Ayarlar uygun görünüyor; HTTPS ve PostgreSQL denenmedi. |
| `blocked` / `1` | Hatalı veya doğrulanamayan kontrol. Dosya kabulü açılmaz. |

Hatalı kullanım `2`. Rapor `stdout`’a tek JSON satırı yazar. `checks` alanındaki sabit kodlardan düzeltilecek alanı bulun; URI, parola, çerez, ham cevap ve iş kaydı rapora konmaz; bağlantılar ortamın kendi erişim kayıtlarında görünebilir. Başarılı sonuç sadece o çalıştırmanın ölçümüdür; yeniden dağıtım, proxy veya DB değişince yeniden çalıştırın. Yoklama çalışan uygulamanın sürümünü doğrulamaz; dağıtımdaki aynı sürümden çalıştırın.

## Açma, durdurma ve kabul ayrı kararlardır

- **Açmadan önce:** Aynı onaylı ortam için ikinci kişinin doğruladığı erişim ayrımı, yetki iptali ve saklama/silme provası, ayrı yedeğin geri dönmesi ve kontrol toplamı gerekir. [Sentetik kapalı prova](private-pilot-rehearsal.md) ve [veri yaşam döngüsü kontrolü](pilot-veri-yasam-dongusu.md) bu adımların yerini tutmaz; önce temiz koşullarda geliştirme kontrolüdür. Protokolden bağımsız TLS/DB kontrolleri yetkili insanın veri ve ortam onayını vermez.
- **Yazılı onay sonrası:** Yalnız ayrılmış pilotta `MERIDIAN_CUSTOMER_UPLOADS=1` ve `MERIDIAN_ALLOW_SIGNUP=0` ile yeniden başlatın. `npm run -s pilot:preflight -- --expect invite-only --verify-deployment` ile davetli modu doğrulayın; aynı dağıtımda sadece sentetik iki yetkili hesapla erişim sınırını deneyin. Operatör onay vermeden gerçek daveti üretmeyin. `customer:invite revoke` yalnız kullanılmamış daveti iptal eder, mevcut hesabı ya da oturumu kaldırmaz.
- **Durdurma:** Kuyrukta dosya almayın; `MERIDIAN_CUSTOMER_UPLOADS=0` ile yeniden başlatıp `closed` kontrolüne dönün. Bu bayrak İngilizce müşteri uçları içindir; oturumu iptal etmez ve miras `/api/workspace` yollarındaki mevcut oturumları topluca kapatmaz. [Sentetik durdurma provası](private-pilot-rehearsal.md#neyi-doğruluyor) kapalı modda geçerli oturumla doğrulanmış bir dosyanın bile uygulanmadığını sınar; gerçek ortamda erişim iptalinin yerini tutmaz. Erişim şüphesinde yetkili operatör proxy’de bütün özel giriş ve API yollarını kısıtlar, erişim ve olay kayıtlarını yetkili kişiye taşır. Toplu silme veya geri yüklemeyi açık oturumlar varken yapmayın.
- **Tek hesabın erişimini kapatma:** [Askıya alma kılavuzu](customer-access.md) iki kesin kimlikle salt okunur inceleme ve ardından sınırlı operatör işlemini ayırır. Şema 11’de eski çerezler ve yeni giriş durur; finansal kayıt saklanır. Bu, veri silme, devam eden istekleri iptal etme veya toplu erişim yönetimi değildir. Sentetik kanıt, onaylı ortam ve ikinci kişi kontrolünün yerini tutmaz.
- **Yedekten dönüş:** Uygulamayı durdurun ve bütün özel yolları proxy’de kapalı tutun; yalnız veri alım bayrağına güvenmeyin. Eski tam arşivlerde oturum ve davet satırları bulunabilir. [Arşivden bağımsız askı kayıtlarını geri dönüş kesimiyle karşılaştırın](customer-access.md#askıdan-önceki-kesime-dönüş); eksik askı için yeni hedefi teyit edip yeniden uygulayın. Karar yoksa veya hedef uyuşmuyorsa kapalı kalır. Kesimden sonraki [silme kararlarını da ayrı kayıttan uzlaştırın](pilot-veri-yasam-dongusu.md#silmeden-sonra-arşivden-geri-dönüş); askı işareti veya girişin reddedilmesi, önceki silmenin korunduğu anlamına gelmez. Sentetik silme kodu gerçek geri dönüşte kullanılmaz. Dış erişimden önce eski çerez/davet reddini, izinli hesabın yeni girişini, askıdaki hesabın iki giriş yolunda da reddini ve sabit raporu sınayın. [Sentetik dönüş provası](private-pilot-rehearsal.md#neyi-doğruluyor) iki arşivde erişim kararlarını ve silmeden sonraki ayrı geri dönüşü sınar; gerçek ortam kontrolü yerine geçmez.
- **Satıcı kabulü:** İlk gerçek teslimde, satıcının kendi bağımsız kaydıyla **iki banka gözlemi ve bir bekleyen hakediş** aynı sabit kesimde kuruşa kadar karşılaştırılır. Kanıt eksikliği `0` olmaz. [Yerel satıcı kabulü](seller-acceptance.md) ve insan kontrolü geçmeden canlı okuma bağlayıcısı veya başka kanal açılmaz.
