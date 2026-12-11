# Operasyon merkezi ve stok planlama

**v0.4 pilot · `OPS-EVIDENCE-1` / `STOCK-PLAN-1`**

## İlk inceleme

1. **Operasyon merkezi** (`/operasyon-merkezi`) örneğini açın. `TY-1114-A` için **−₺16,90 ekstre** ve **−₺4,00 banka** bulguları ayrıdır; toplanıp borç sayılmaz. Belgesi olmayan `TY-1117-C` için banka farkı hesaplanmaz. Satır dayanağı için karta, sonra **Sürümüne bağlı dayanağı aç** bağlantısına tıklayın.
2. **Stok planlayıcı** (`/stok-planlayici`) örneğinde başlangıç bütçesi **₺9.000**, tampon yüzdeliği **90**, gözden geçirme süresi **14 gün**. `SKU-101` için yeni alım öncesinde tahmini açık **9**, alım geldikten sonraki ihtiyaç **58**, paketli öneri **60**, sepete girebilen **36 adet**. **₺8.100** sepete ayrılır, **₺900** kalır. `SKU-201` için **20** geciken adet eldeki stok sayılmaz. `SKU-301`, `SKU-501` ve `SKU-601` için öneri yok; `SKU-401`’de ise eksiksiz gözlenen talep açıkça **0**.
3. Özel test alanında önce **Örnek stok kesimi CSV**’sini indirin ve **Entegrasyonlar → Stok** ile yükleyin. Planlayıcıda **Örnek plan dosyalarını seç → Planı hesapla → Planı kaydet**. Hesaplama kayıtsız bir ön izlemedir; yalnız kaydedilen planlar kuyruğu besler. Aynı veriyle bütçeyi **4500** yapıp ikinci bir plan kaydedin. **A/B stok planı karşılaştırması** yalnız aynı stok ve normalleştirilmiş girdilerde açılır; bu örnekte sepet **18 adet / ₺4.050** olur, erken açık değişmez.
4. Özel finans defterine örnek finans paketini ayrı olarak kaydedin. Operasyon merkezinde bir bulguyu **İnceleniyor**, **Beklemede** veya **Çözüldü** yapın ve gerekçeyi yazın. Sayfayı yenileyip geçmişi, karar anındaki dayanak bağlantısını ve **Karar geçmişi CSV**’sini kontrol edin. Örnek kuyruk salt okunur; örnek veriler kendiliğinden özel alana geçmez.

## Dosya sözleşmesi

Stok kesimi, mevcut **Stok CSV** dosyasından gelir (`snapshot_date,sku,product,on_hand,unit_cost,lead_days`). `unit_cost` alımın kayıtlı birim maliyeti olarak kullanılır. Satış CSV’sindeki boş günleri gözlenmiş sıfır talep saymayın. Tek SKU için tüm dâhil kanalların **aynı kapsamda** günlük satış/adet gözlemlerini toplayın.

| CSV | Tam sütun sırası | Yorum |
| --- | --- | --- |
| `daily-demand.csv` | `date,sku,units,availability` | SKU ve gün tekil. `observed` günün gözlendiğini ve satışın stokla kısıtlı olmadığını bildirir; `0` açıktır. Bir bölümünde bile stok yokluğu nedeniyle talep gözlenemiyorsa `censored`. Satır yoksa kayıtsızdır. Kesim sonrası kayıt kabul edilmez. |
| `incoming.csv` (isteğe bağlı) | `purchase_id,line_id,sku,eta,open_units` | Sipariş/kalem çifti tekil. Yalnız teyitli, henüz teslim edilmemiş ve kesimdeki eldeki adede dâhil olmayan miktar. Alternatif olarak [Tedarik defteri](purchase-register.md) seçilebilir; iki kaynak toplanmaz. Teslimat bölünüyorsa her parça ayrı kalem olmalı. |
| `purchase-policy.csv` (isteğe bağlı) | `sku,pack_size,minimum_order` | SKU tekil; paket ve asgari adet pozitif tam sayı. Satır yoksa 1/1 varsayılır. |

UTF‑8, virgül, `YYYY-MM-DD` (2000–2099), kesimdeki tam SKU kimlikleri, adetler tam sayı. Bütçe TRY ve en çok iki ondalık; motor kuruşla çalışır. En çok **300 SKU**, **29.400 talep kaydı / 2,3 MB**; diğer dosyalarda en çok **4.000 kayıt / 580 KB**. Toplam CSV metni **3 MB**; HTTP JSON gövde sınırı **4,5 MB**. Mevcut satış, stok ve ödeme CSV sınırları değişmedi.

## Hesap ve yorum

- Son **98 ardışık gün**, kesim günü dahil ve gözlenmiş olmalı. Daha eski satırlar tahminde kullanılmaz. Eksik veya kısıtlı bir gün öneriyi durdurur; eksik miktar `—`/boş, gerçekten ölçülmüş sıfır `0`.
- 28 günlük hareketli ortalama ve haftanın günü modeli, daha erken 14 günlük bir-adım-geriye-testte ortalama mutlak hatayla (MAE) karşılaştırılır; eşitlikte ortalama seçilir. Daha sonraki yuvarlanan pencereler geçmiş 28 günden tahmin üretir; tahmin ile gerçekleşen **kümülatif** adet hatası ufuk başına ölçülür. 80/90/95 ampirik yüzdelik artışı negatif olmaz, tamponlu kümülatif talep azalmaz. Pencereler örtüşür; ölçülen hata bağımsız ileri test veya hizmet seviyesi garantisi değildir.
- Yeni alım en erken kesimden bir gün sonra, normalde kayıtlı tedarik süresinde gelir. Ufuk = `max(1, tedarik süresi) + gözden geçirme − 1`; üst sınır 42 gün. Kesim günü ve öncesinde beklenen açık adetler gecikmiş kabul edilir. Ufuk içindeki teyitli geliş kendi tarihinde eklenir. Yeni alımdan önceki **en büyük kümülatif açık** sonradan kapatılacak sipariş değildir. Sonraki ihtiyaç, erken açık dışarıda bırakılarak kalan en büyük açık üzerinden bulunur.
- Sepet, ilk tahmini açık günü, erken açık, geliş sonrası ihtiyaç, SKU sırasıyla kurulur. Paket katı ve asgari şartı geçemeyen SKU atlanır. Pozitif birim maliyet gerekir. Bu şeffaf bir öncelik kuralıdır; tüm ürünler için kâr optimizasyonu, tedarikçi bazlı taşıma maliyeti veya otomatik satın alma değildir. Yeni geliş varsayımsaldır, eldeki stoğu değiştirmez.
- Plan kaydı etkin stok sürümü, ham dosya metninin özetleri, ayarlar ve hesaplanan satırları bağlar. Aynı normalleştirilmiş veri, ayarlar ve geliş dayanağı tekrar kaydedilmez; yeniden etkinleşmez. Kayıtlı rapor ve CSV sonradan yeniden tahminlenmez. Karşılaştırmadaki A ekrandaki kayıt, B seçilen kayıt, işaretli değişim **B − A**. Ayarlar birlikte değiştiyse fark yalnız bütçeye atfedilmez. Son 20 kayıt listelenir; pilot sınırı 80 plan.

## Karar geçmişi ve dayanak

Kuyruk en yeni defter sürümünü ve etkin stok kesimiyle eşleşen **son yeni kaydedilmiş planı** okur. Stok kesimi ya da plana bağlanan [tedarik dayanağı](purchase-register.md) değiştiğinde eski plan görüntülenebilir ve indirilebilir, ama güncel stok bulgusu üretmez. Finans tarafında gerçek ekstre/banka aşamaları, sıfır toplamda açıklanamayan satırlar ve ürün maliyeti kapsamı değerlendirilir. Stok tarafında tahmini erken açık, sepet açığı, kapsam, geciken geliş ve gözlenen talep yokluğu ayrı bulgulardır.

Bulgu anahtarı tür/kanal/SKU veya hakedişten türetilir. İlgisiz kaynak eklemek kararı bozmaz. İlgili dayanak değişirse mevcut karar geçmişte kalır, güncel bulgu yeniden açık sayılır. Geçmişi olan ama artık kaynakta üretilmeyen bulgu **Güncel kontrolde yok** olur; otomatik çözülmüş demek değildir. [Nakit takvimi](cash-calendar.md) yalnız açıkça takibe alınan ve kaynakları güncel bir senaryodan nakit bulguları ekler. Karar 4–500 karakter not, aktör, UTC tarih, önceki/yeni durum ve o anki dayanağı saklar. Aynı işlem kimliğiyle güvenli tekrar mümkündür; eski sürüm/dayanakla yazma reddedilir. CSV dosyası karar anındaki sürümleri ve fark birimini içerir. Kayıtlar sertifikalı, kriptografik imzalı veya değiştirilemez harici denetim defteri değildir.

v0.8’de [Çalışma brifingi](workspace-briefing.md), aynı kuyruğun özetini sunar. **Bulgu bağlantısını kopyala** güncel kaydı açar; karar tarihindeki sabit kaynağı açmak için geçmişteki **Karar anındaki dayanak** bağlantısı kullanılır.

Özel dayanak bağlantıları başka çalışma alanında ya da anonimken örnek veriyle ikame edilmez. Sunucu oturum ve tenant denetimi yapar. Pilot, tek sahipli; e-posta bildirimi, atama, SLA takibi ve ekip yetkileri içermez. Sınırlar: 150 karar/bulgu ve 10.000 karar/çalışma alanı.

## Tekrarlanabilir kontrol

```sh
stock_dir=$(mktemp -d)
npm run stock:sample -- "$stock_dir"
npm run stock:verify -- "$stock_dir"
npm test
```

`stock:verify` sentetik dört dosyayı ayrı [beklenen değerlerle](../fixtures/stock/controls.json) karşılaştırır ve girdi özetlerini yazar (0 = aynı, 1 = sapma, 2 = geçersiz girdi). Gerçek satıcının talebi hakkında kabul testi değildir. Model için satışa açık/kapalı günleri ve kampanya dönemleri belgelenmiş bir satıcı veri setiyle ileri doğrulama; muhasebe için bağımsız banka ve ekstre kabulü gerekir.
