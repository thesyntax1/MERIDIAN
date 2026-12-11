# Kâr denetimi · TRY-AUDIT-1

`/kar-denetimi`, finans defterinden bir dönem ve kanal seçip **hangi tutarı önce inceleyeceğim?** sorusunu yanıtlar. `/pilot` bu masanın tek mağazalı, yazılı teklifli hizmet sayfasıdır. [İşletmeci teslim planı](paid-pilot.md).

## Okuma ve delil

- **Ürün:** SKU/kanal başına `calculateProfit` sonucu. Dönem, satış kohortu değil, işlem tarihleridir. Önceki satışa bu dönemde gelen iade/gider negatif olabilir; satışsız hareket uyarısı verilir. Etkilenen satış kalemlerinden birinin maliyeti kesime kadar kayıtsızsa SKU negatif sırasına girmez. Açıkça sıfır maliyet kaydı, eksik kayıttan farklıdır. Geçmiş bir maliyet kaydı kapsamı tamamlayabilir ama kendi işlem dönemi dışına gider olarak taşınmaz. Ürüne atanmamış gider sadece dönem netine dahildir. Defterde olmayan gider/vergiler doğrulanmış sayılmaz.
- **Ekstre:** `posted − expected`. **Banka:** `bank − posted`. Aynı hakedişte ayrı ayrı ölçülür, birbirine veya SKU’ya eklenmez. Kartlar yalnız eksi farkları toplar; bu, artı farkları netlemez veya yok sayılmış artı kayıtları onaylamaz. Bir hakedişin seçilen aralıkta hareketi varsa önceki ilgili satırları kesime kadar hesaba girer. Eksik aşama sıfır değildir; en erken eksik aşama listede, tüm aşamalar dayanakta. Toplamın eşitliği ayrı satırlardaki sorunları kapatmaz.
- **İlk inceleme:** önce bilinen negatif tutarlar, mutlak kuruş büyüklüğüne göre; sonra boşluklar ve satır incelemeleri, sabit sıra. Bu iş sırası, alacak, kesin hata veya önem puanı değildir. Tür filtreleri sadece listeyi daraltır, üstteki dönem toplamlarını değiştirmez.
- **Dayanağı aç:** hakedişin üç ölçümü, satır karşılaştırmaları ve özgün dosya/kayıt konumu; SKU sonucu ile etkileyen hareketler ve ilgili siparişin tamamı. SKU bağlantısı ilgili kanalı seçer, tarih ve sürümü değiştirmez. **Kesimi sabitle** ile aynı bağlantı daha sonra güncel deftere kaymaz. Eski sürüme yeni olay eklenmez.

## Tahsilat takibi

İlk ve son kesimlerde aynı dönem başlangıcı/kanal seçilir. İlk tarih son tarihten önce, ilk defter sürümü sonuncudan yeni olamaz. İlk kesimde **bilinen banka neti < bilinen ekstre** olan hakedişler adaydır. Ekstreye yeni satır eklenmişse (neti aynı olsa bile) veya son sürümden ilk kesimin gününe/eskiye banka kaydı eklendiyse aday kıyas dışıdır. Banka kaydı olmayan başlangıçlar ayrıca araştırılır, açığı sıfırdan başlatılmaz. Kalanlarda ilk kesim sonrası tarihli banka satırları toplama girer; negatif ters hareket düşer, yeni satır yoksa karşılaştırılabilir net 0’dır. Kıyaslanabilir aday yoksa tutar boştur. İlk 6 satır takipte, tümü hakediş dayanağında.

**Örnek:** `TY-1114-A`: ₺813,25 beklenen, ₺796,35 ekstre, ₺792,35 banka; **−₺16,90 ekstre**, **−₺4,00 banka**. 15 Kasım → 18 Kasım, v1 → v1 kıyasında `BK-02` **+₺292,35** sonradan tarihli banka kaydı; ilk fark **−₺296,35**, son fark **−₺4,00**. Bunlar sentetik, beklenen bölünmüş ödeme olabilir; düzeltilen zarar veya yazılım getirisi değildir. Tam örnekte bir maliyeti kayıtlı SKU **−₺10,00**; bir başka SKU’nun eksik maliyeti var. **₺899,00 kayıtlı dönem sonucu** bu üç bulgunun toplamı değildir. Üç hakedişli bağımsız kabul paketi 17 Kasım’da biter, tam denetim demosu 18 Kasım’a kadar beş hakedişi gösterir.

## API ve CSV

`GET /api/workspace/ledger/audit` yalnız oturum ile eşleşen `X-Meridian-Workspace` ile. Gerçek workspace kimliği oturumdan gelir; başlık sadece sekme önkoşuludur. Tek okuma anlık görüntüsünde sürüm ve kayıtlar seçilir. JSON: `scope`, `head`, kural sürümleri, kuruş toplamları, öncelik, 12 satırlık sayfalı bulgular ve varsa 8 satırlık takip. Örnek hesap tarayıcıdaki sentetik dosyalardan; özel API çağrılmaz. Başka/oturumsuz alana ait bağlantıda örnek veri gösterilmez.

- Varsayılan en son sürüm; pini `version`, `from`, `to`, `channel` (`all` veya desteklenen kanal) birlikte kurar. `lane=product|statement|bank|coverage|all`, `page`, `before`, `beforeVersion`, `followPage`. `before` ve `beforeVersion` birlikte ve pinle. Yanlış, tekrarlı veya tanınmayan filtre reddedilir. `format=csv` tam pin ister.
- **CSV** seçili türün tüm bulgularını, ayrıca kapsam özeti ve varsa tüm takip kıyasını verir (yalnız görünen sayfayı değil). TRY sayıları kuruştan nokta ile; boş alan bilinmeyen, `0.00` gözlenen sıfır. `count` türüne bağlıdır: ör. SKU’da maliyeti kayıtlı / eksik etkilenen kalem sayısı; `statement_below` ve `line_review` satır sorunu, `bank_below` banka satırı, `bank_follow_up` yeni banka satırı sayısı. `source_mode=synthetic|private`, `finding_filter`, sürüm ve kesim her satırdadır. `finding` ve `next_check` inceleme başlığını ve sonraki kontrolü verir. `evidence_path` uygulama köküne göre bağlantıdır; özel alana erişim vermez. Adlar tablo formüllerine dönüşmemesi için kaçışlıdır. Özel CSV’yi yalnız yetkili kişilere iletin.
- [Satıcı kabulü](seller-acceptance.md) ayrı kapıdır. Bu ekran finans defterine veya kaynağa yazmaz, banka kanıtı üretmez, gerçek satıcı kabulünü tamamlamaz ve kayıtsız gider/operasyon sürelerini kendiliğinden ölçmez.

Bir SKU bulgusundaki **Dönem ve fiyat kıyası**, aynı defter kesimini [Ürün karar masasında](product-decisions.md) açar. Eksik maliyet farkı bloke eder; Fiyat Stüdyosu açıkça girilen ayrı varsayımları kullanır.
