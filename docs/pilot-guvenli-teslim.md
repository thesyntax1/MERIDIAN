# MERIDIAN · Pilotun güvenli veri ve teslim kapısı

**Durum: gerçek veri alımı KAPALI.** Kılavuz bir kontrol listesi, güvenlik sertifikası veya tamamlanmış uyum kaydı değildir. Önizleme ve örnek indirmeler yalnız sentetik. İlk görüşmede hiçbir gerçek mağaza dosyası, banka hareketi, müşteri bilgisi veya anahtar istenmez.

## Kapı 1 · Gerçek veri gelmeden önce

Bu tabloyu yetkili, erişimi kısıtlı bir iş kaydında imzalatın. Boş kanıt **geçti** anlamına gelmez. Bir satır geçmezse yalnız sentetik görüşme yapılır; veri kabulü yok.

| Kontrol | Sahip | Geçiş için saklanacak kanıt | İlk durum |
| --- | --- | --- | --- |
| Fatura, teklif, veri yetkisi | Ticari sorumlu + satıcı yetkilisi | Geçerli şirket/fatura düzeni; tek mağaza/TRY, seçili hakediş, dosya alanları, kurulacak kanal ve süre yazılı. Satıcı asılları kontrol edebiliyor. | **Bekliyor** |
| Amaç, saklama, aktarım, silme | Hukuk / veri sorumlusu | Taraf rolleri, işleme dayanağı, alt işleyen ve altyapı/backup/log yerleri; yurtdışı aktarım kararı, saklama ve silme süreleri, ihlal bildirimi ve kişi erişimi. SMMM sınıflandırma notu gerekiyorsa dahil. | **Bekliyor** |
| Ayrı ortam ve sınırlı erişim | Teknik sorumlu | Arena dışında kapalı HTTPS + PostgreSQL. Yetkili davet, MFA/sınırlı yönetici, sırların güvenli saklanması ve loglarda ham veri/sır bulunmaması. Özel DB, ayrı yedek ve veri alanı. | **Bekliyor** |
| İzolasyon ve geri dönüş | Teknik sorumlu + ikinci kontrol eden | Sahte iki hesapla dosya/CSV erişim ayrımı ve erişim iptali; sentetik yedeğin ayrı ortama geri dönüşü, ölçülen süre ve defter kontrol toplamı; silme/iade provası. | **Bekliyor** |
| İlk kaynak sınırı | Satıcının finans yetkilisi + pilot operatörü | Yetkili satıcı bağımsız bankayı kendi arşivinde doğrular. Benzer üç hakedişte şema ve sınır kontrolü (paket başına 8.000 finans olayı / 1,4 MB; çalışma alanı toplam 30.000 olay). Atılan kayıt yok. | **Bekliyor** |

Ayrı ortamda teknik yoklamayı [kapalı devreye alma kontrolüyle](pilot-devreye-alma.md) çalıştırın. Geçse de elle imzalanacak kanıtlar zorunludur.

Ayrı ortam ve geri dönüş için [sentetik özel pilot provası](private-pilot-rehearsal.md) boş PostgreSQL’den başlar. İki kontrol hesabının sabit raporu askıdan önceki ve sonraki yedekte aynı kalır; üçüncü hesabın askı kararı gerekirse uygulama açılmadan yeniden uygulanır. [Saklama, iade ve silme provası](pilot-veri-yasam-dongusu.md) geçici kopyada kaldırılan kayıt ile eski arşiv ve verilmiş raporu ayırır. [Sabit finansal iade provası](pilot-veri-yasam-dongusu.md#sınırlı-finansal-iade) ayrıca üç hakedişin raporunu ayrı teslim özetiyle çevrimdışı doğrular. Bu fişler onaylı ortamın, erişim iptalinin, gerçek iade yetkisinin veya saklama/silme planının yerini tutmaz.

**Paylaşım yasağı:** Banka dökümü, müşteri adı/adres/TCKN, tam IBAN, şifre ve API anahtarı **Git, sohbet, e-posta, önizleme veya harici AI**'a girmez. İlk pilot banka giriş/para hareketi başlatmaz; API anahtarı zorunlu değil. Mümkün olduğunca asıllar müşteride, çalışma alanında yalnız gerekli, maskelenmiş işlem satırları. Takma anahtarlar geri bağlanabiliyorsa otomatik olarak anonim sayılmaz. Kişisel veri veya banka yetkisinin kapsamını avukat ve SMMM ile teyit edin; veri işlemeden önce onay şart.

## Kapı 2 · Bir pilotu “teslim edildi” saymak

1. **Ayrı kaynaklar ve bağımsız toplam:** Platform özetini bankadan ayrı tut. Beklenti = kapsama uygun satış/iade/gider ve dağıtım bilgisi; ekstre = platformun bildirdiği; banka = bağımsız ve yetkili asıl kayıt. Müşteri finans yetkilisi bağımsız kontrolü MERIDIAN sonucundan kopyalamadan hazırlar. `PAID` banka değildir, `null` sıfır değildir.
2. **Sentetik provayı temiz dizinde doğrula:** `npm run ledger:acceptance-sample -- DİZİN` ve `npm run ledger:acceptance -- DİZİN`. Beklenti `synthetic_pass`, 55 olay, 29 kontrol, 7 inceleme ve tekrar yüklemede 0 yeni / 55 tekrar. Sözleşme ve güvenli ortam onaylandığında gerçek kabul adımları için [satıcı kabul kılavuzunu](seller-acceptance.md) ayrı yetkili ortamda uygula. `synthetic_pass` gerçek kabul değildir.
3. **Kuruş eşitliği ve takip:** Bağımsız kontrol toplamları aynı kesimde birebir. Platform eksiği/banka farkı olabilir; bunlar otomatik “hata” ya da “kazanım” olmaz. Dayanaksız eşleşme, yanlış kapanış, kayıt kaybı veya tenant sınırı hatasında teslim durur. Açık kalan her vaka: `referans → kanıt/boşluk → satıcı sorumlusu → son tarih → takip belgesi`.
4. **İlk teslim ve son kesim:** Kapsam, sürüm/tarih, kaynak tamlığı, dosya/satır referansı, iki ayrı fark ve banka durumu; CSV + özet. Teslim edilecek özeti [bağımsız kabul paketiyle](seller-acceptance.md#indirilen-hakediş-özetini-karşılaştırın) aynı kesim ve sabit sürümde karşılaştır. Eşleşme, doğru alan, güvenli alıcı ve insan onayının yerine geçmez. Geç banka hareketi, ters iade ve yeni ekstreyi eski raporu bozmadan karşılaştır. İlk ve sonraki kesimi ayrı sakla. Yeni ödeme her zaman kurtarılan para değildir.
5. **Kapat, erişimi kaldır, tekrar ödeme sor:** Müşterinin doğrulama notu, güvenli devir/dışa alma ve süre bitiminde silme kanıtı. Tahsilat, süre ve doğrudan maliyet ayrı kaydedilir; ikinci kapanışa ödeme alınmadan tekrarlanan gelir yazılmaz.

**Durdurma düğmesi:** Veri yetkisi, alıcı veya ortam belirsizse yeni alım kapalı. Yanlış hesap/izolasyon şüphesinde erişim kısıtlanır, olay kaydı ve bildirim akışı işletilir; izinsiz “düzeltip devam etme” yok. Sertifikasyon veya SLA yok. Teknik dayanak: [ücretli pilot](paid-pilot.md) · [ürün mimarisi](product-architecture.md).
