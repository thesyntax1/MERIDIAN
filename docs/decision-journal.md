# Karar defteri ve takip takvimi · v0.12

**Bir fiyat varsayımı, bir sabit taban, bir inceleme günü.** [Karar Defteri](/karar-defteri) bu üç öğeyi birbirine bağlar. Fiyatı mağazada uygulamaz, sipariş oluşturmaz, finans defterine yeni hareket yazmaz ve bir kararın ne kadar kâr *yarattığını* hesaplamaz.

## Uygulama sırası

1. **Ürün kararları → Fiyat Stüdyosu.** Finans defterinde geçmiş veya bugünkü bir dönem, tek SKU ve kanal seçin. Karar tabanı ekranda **Bu dönem** olarak görünen kapsamdır. Kâr hareketi olmayan taban kabul edilmez; eksik ürün maliyeti varsa sonuç parçalı kalır. A’yı ve isterseniz B’yi hesaplayın.
2. **Karar taslağı kaydet.** Karar adı, hipotez, izlenecek A/B varsayımı ve takip başlangıcını girin. İki planın girdisi ve hesaplanmış çıktısı, seçili plan etiketi, taban sonucu ve sürümü sabitlenir. Takip tabandan sonra başlar, aynı sayıda takvim günü sürer (1–90, uçlar dahil). İnceleme, takip kesiminden sonraki İstanbul günüdür. İki dönem arasında boşluk bırakabilirsiniz. Sonradan fiyatın uygulandığına dair otomatik onay yoktur.
3. **Takibe al.** Bir notla ayrı olarak başlatın. Takip Takvimi en yakın sekiz açık incelemeyi tarih sırasıyla gösterir. *Vadesi geldi* bugün ve gecikenler; *7 gün içinde* yarından yedinci günün sonuna kadar. Sayılar tüm alana ait; durum filtresi kayıt listesini, takvimi değil, değiştirir. Devam eden karara not ekleyebilir, iptal edebilir veya incelemeyi bir günlük, yerel `.ics` olarak indirebilirsiniz. Takvim uygulaması otomatik güncellenmez, e-posta ve bildirim gönderilmez.
4. **Dayanağı gör, ölçümü sabitle.** İnceleme günü gelince kayıtlı dönemleri kontrol edin. Ön izlemenin defter sürümünü, takip tarihini ve kanalı okuyun; kapsam onayı ve notla sonucu kaydedin. Sonradan gelen finans kaydı ölçümü değiştirmez. Sonuç ve iptal terminaldir. Yeni bir varsayım ya da gözlem turu için yeni bir karar kaydedin.

**Örnek:** `/karar-defteri?demo=1` salt okunurdur. Özel alana otomatik örnek karar eklenmez. Ürün kararlarında hesaplamanın kendisi de kaydetmez. Örnek takvim kesimi **18 Kasım 2026**; özel takvim güncel İstanbul gününü kullanır. Yalnız test verisi yükleyin.

## Ne ölçülüyor?

- `SKU-TRIAL-TRY-1`: aynı SKU ve kanalın iki **işlem dönemi**. Kâra giren satış, iade, ürüne bağlı gider ve maliyet finans defterindeki `TRY-LEDGER-1` kurallarıyla okunur. Önceki satışın iadesi takipte olabilir. Banka, ekstre, rezerv/mahsup ve atanamayan giderler ürün sonucuna girmez. Ortalama fiyat indirim sonrası ve iadeler öncesidir; satış yoksa boş.
- Takip kapanana kadar sonuç ön izlemesi yok. Sonrasında, o kanala ait kârı etkileyen kaynak hareketinin tarihi **en az takip kesimine kadar** gelmiş, bugünü aşmamış olmalı. Bu sadece güncellik eşiğidir: tek kayıt tam dosya, tam gün veya eksiksiz gider garantisi değildir. İnceleyen kişi kapsamı notlar. Banka, ekstre, rezerv/mahsup ve başka kanal bu eşiği geçirmez.
- **Kayıtlı fark** = takip sonucu − orijinal taban sonucu. Değişen taban, eksik maliyet veya hareket yoksa alan **boş**. `0,00` ise kayıtlarda hesaplanan sıfırdır. Taban dayanağının özeti özgün satış bağını, işlem hareketlerini ve kesimden önce maliyet kapsamını belirleyen COGS kayıtlarını da içerir. Geç gelen ilgili satır farkı engeller; ilgisiz banka kaydı tabanı bozmaz. Kaynak kontrolü başarısızsa sonuç kaydedilemez; kaynak güncel fakat SKU kanıtı yetersizse, fark olmadan bu sınırlama kaydedilebilir.
- Fiyat modeli (`SKU-PRICE-TRY-1`) üç adet varsayımıyla hesaplanır. A/B model farkı, kayıtlı dönem farkından ayrı tutulur. Kaydedilen rakam ne gelir tahmini ne nedensel deney sonucudur.

### Sentetik kontrol

| Kayıt | Taban / takip | Beklenen |
| --- | --- | --- |
| Termos, Trendyol · `SKU-T01` | 6–11 Kasım / 12–17 Kasım, v1 | ₺498,25 → −₺25,65; **−₺523,90** kayıtlı fark. Takipte yeni satış yok, iade hareketi var. Plan B baz modeli **+₺168,00**; defter sonucuna eklenmez. |
| Kanvas çanta · `SKU-T04` | Aynı eşit dönemler, v1 | ₺120,00 parçalı → ₺69,25. Taban ürün maliyeti eksik; fark yok. Vadesi gelmiş, ölçümü sabitlenmemiş. |
| Atölye lambası · `SKU-T03` | 8–13 Kasım / 14–19 Kasım | 20 Kasım inceleme; takip dönemi henüz kapanmadı. |
| Kahve filtresi · `SKU-T05` | 18 Kasım / 20 Kasım | Taslak, aktif takvimde yok. |

## Rapor ve çalışma alanı sınırı

- **Karar raporu CSV** kayıt kimliği, revizyon, kural sürümleri, tarih ve kanal; `scenario_not_actual` altında A/B girdisi/eşik ve model çıktısı; `baseline_actual`, yalnız sabitlenmişse `frozen_actual`, fark/kapsam durumu ve `journal` satırları içerir. TRY nokta ondalıklı, oranlar baz puan; bilinmeyen boş. Ön izleme raporda gerçekleşmiş ölçüm sayılmaz. Dayanak yolları sabit sürüme ve aynı çalışma alanına bağlıdır. Özel rapor yerelde özel kalmaz: yalnız yetkili kişilerle paylaşın.
- **İnceleme .ics** yalnız açık takip için, bir günlük etkinlik. Başlık ve SKU/kanal içerir; not, oturum veya kişi adresi içermez. İndirilen dosyayı takviminize kendiniz aktarın.
- Özel uç: `GET /api/workspace/decision-trials` (`filter` / `page` veya tek `trial`) ve `POST` (`create`, `start`, `note`, `measure`, `cancel`). Her istek oturum + `X-Meridian-Workspace`; yazıda aynı kaynak ve JSON. Yanıtlar `private, no-store`. Taslakta istemci sonucu değil, sunucunun sabit sürümden hesapladığı kanıt alınır. Sunucu ölçümde son defter sürümünü ve beklenen karar revizyonunu kontrol eder. Yeni sürüm geldiyse kaydı yeniden okuyun. Tekrar gönderilen aynı işlem kimliği aynı kaydı iki kez oluşturmaz; farklı içerikle yeniden kullanım reddedilir.
- Şema **6**, sadece iki yeni tablo: değişmeyen plan ve eklenen karar hareketleri. İlgili finans aktarımı ile aynı çalışma alanı kilidi kullanılır; okuma tek salt-okunur anlık görüntüdür. Sınır: alan başına 200 karar, karar başına 40 hareket, sayfa başına 12, not başına 600 karakter. Son hareket sonuç veya iptale ayrılır. Bağlantı yanlış/oturumsuz alana açılırsa örnekle doldurulmaz. Tarayıcı depolamasında özel plan tutulmaz.

`npm test` tarih sınırı, kayıtlı sıfır/eksik ayrımı, kanal güncelliği, geç maliyet, sabit raporlar, eşzamanlı revizyonlar, tenant ayrımı ve v5 veritabanı geçişini kontrol eder. `MERIDIAN_TEST_DATABASE_URL` ile aynı yazma akışı native PostgreSQL’de de çalıştırılır. Bu akış sentetik kanıt doğrular; gerçek satış etkisi veya tahmin başarısı doğrulaması değildir.
