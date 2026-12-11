# Çalışma alanı arayüzü · v0.7

- **Genel bakış:** Kayıtlı kâr, brüt satış, marj ve siparişler; ardından kârlılık trendi, öncelikli aksiyonlar ve çalışma masaları. Satış içermeyen özel alanda örnek rakam yerine satış dosyası yükleme adımı gösterilir.
- **Grafik:** Günlük veya dönem başından itibaren yedi günlük toplamlar. Son grup kısaysa gün sayısı ayrıca belirtilir. Brüt satış ile kayıtlı kâr ayrı açılıp kapatılabilir; en az bir seri görünür kalır. Dokunma, fare, sol/sağ oklar ve Home/End ile değerler incelenir. **Veri tablosu** kuruş cinsinden hesaplanan sonuçları iki ondalıklı TRY olarak gösterir; çizginin ara noktaları yeni ölçüm değildir.
- **Gezinme:** Gruplu sol menü, telefonda alt kısayollar. **Ctrl/⌘ + K** ile açılan arama, Türkçe karakterlerin klavye karşılıklarını da tanır. Sonuçlar arasında ok tuşlarıyla ilerleyin, Enter ile açın, Esc ile çıkın. Ürün araması seçili tarih ve kanaldaki rapora bakar.
- **Çalışma masaları:** Örnek senaryolar belirgin bir renkle işaretlenir. Finans, stok, nakit, operasyon ve satın alma kayıtlarının mevcut dayanak, kesim ve sürüm sınırları korunur. Tedarik tablosu 660 px ve altında aynı verileri kart biçiminde gösterir.

## Açılış ölçümü

Aynı sandboxta v0.6 ile v0.7 üretim derlemeleri, 1440 × 900 Chromium’da anonim örnek veride karşılaştırıldı. Her sayfa için önbelleği boş yeni tarayıcı bağlamı ve üç dönüşümlü açılış kullanıldı; kullanıcı etkileşimi olmadan ağ durulana kadar ölçüldü. Boyutlar Resource Timing `encodedBodySize` toplamı, **KB = 1.000 bayt**. İlk açılışta yapılan rota önyüklemeleri de sayıldı.

| Rota | JavaScript | Font | Rota önyükleme isteği | LCP medyanı (ms) |
| --- | ---: | ---: | ---: | ---: |
| Genel bakış | 276,1 → 167,3 KB | 173,3 → 40,0 KB | 26 → 0 | 240 → 240 |
| Tedarik defteri | 278,6 → 185,1 KB | 173,3 → 40,0 KB | 28 → 0 | 528 → 328 |
| Finans defteri | 278,6 → 180,9 KB | 173,3 → 40,0 KB | 28 → 0 | 368 → 276 |

Arama ve ortak ayrıntı pencereleri açıldığında yüklenir; rota bağlantıları görünür oldukları için arka planda rota dosyası indirmez. Yazı tipi tek ailede Türkçe için gereken iki alt kümeye düşürülmüştür. Açılışın hafiflemesi, her bağlantının ilk tıklamasının da hızlandığı anlamına gelmez. LCP değerleri yerel laboratuvar gözlemidir, gerçek ağ veya cihaz performansı garantisi değildir.
