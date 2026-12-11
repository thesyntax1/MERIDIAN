# Kontrol masaları · v0.16

**KONTROL-TRY-1** raporu, finans defterinin doğrulanmış bir sürümünü yeniden okur. Girdi aynı kanonik `TRY-LEDGER-1` dosyalarıdır. Satır, dosya ve kaynak sürümü gösterilir; yerleşik satış CSV’si veya diğer örnek masalar bu defterle birleşmez. Dört masa salt okunur: dönem kapatma, onay, banka bağlantısı veya yeni defter satırı yaratmaz.

## İlk inceleme: 12–18 Kasım 2026

Örnek saati 18 Kasım’dır. Dört masanın **aynı iki sürümlü sentetik defteri** vardır (`lib/control/sample.ts`). Özel alandan örneğe geçiş açıkça etiketlenir; örnekte özel defter/sipariş bağlantıları çıkmaz.

| Masa | İlk yürüyüş | Kontrol tutarı (v2, tüm kanallar) |
| --- | --- | --- |
| [Kapanış kontrolü](/kapanis-kontrolu?demo=1) | **Hepsiburada `K-1113`** satırını açın. İki fark eşitliği bozmaz ama inceleme gerektirir. | Dağıtım, ekstre, banka ayrı ayrı ₺860; ekstre kalemleri −₺10 ve +₺10. Trendyol’da aynı kimlik başka hakediş: ekstre −₺30, banka farkı ₺0. |
| [Gider atlası](/gider-atlasi?demo=1) | **Reklam** türüne inin, `AD-CREDIT` dosyasını açın. Sonra **Nakit kesintilerini aç**. | ₺5.889 pozitif gider − ₺75 alacak = **₺5.814**. Rezerv ve mahsup ₺115, sonuçtan ayrı. Atanmamış net gider ₺375. |
| [Satış köprüsü](/satis-koprusu?demo=1) | Şelalede **Ürün karması** satırına, sonra **Katlanır Sehpa · Trendyol** satış dayanağına bakın. | ₺7.000 → ₺8.940 (**+₺1.940**), 40 → 37 adet. Adet −₺1.086,49; karma +₺2.206,49; fiyat +₺540; yalnız bu dönemde +₺580; yalnız önceki dönemde −₺300. |
| [Maliyet nabzı](/maliyet-nabzi?demo=1) | Aynı SKU’ya satış köprüsünden geçin. **Masa Üstü Raf · Hepsiburada** geç kaydını ve **Bambu Tepsi** açık penceresini karşılaştırın. | Satış +2 gün kuralında Katlanır Sehpa birim **₺200 → ₺225**. 4 ortak kapsamın 2’si kıyaslanır; bu dönemde 8 kalemin 6’sı hazır, 1’i geç, 1’i bekliyor. |

V1’de Web `K-1116` banka kaydı yoktur. V2’de dosyada **₺0** vardır; banka − ekstre bu kez **−₺480** olarak hesaplanabilir. Trendyol `K-1109` dağıtım ve ekstre 9 Kasım’dadır fakat 12 Kasım’da banka hareketi vardır: hakediş döneme girer, önceki bağlamı kesilmez. 9 ve 12 Kasım kayıtlarının kökeni dayanakta görünür. Kapanışta kayıtlı sonuç **₺2.961**, dönem içi banka **₺3.330**; ikisi toplanmaz.

## Ölçü kuralları

### Kapanış kontrolü

- Dönem, işlem günüyle ve iki ucu dahil okunur. Kayıtlı sonuç `calculateProfit` ile aynıdır: net satış (iade sonrası) eksi kayıtlı giderler. Pozitif sonuç bir kârlılık garantisi değildir; eksik maliyet ayrı görünür. Maliyet kapsamına dönem içindeki iade/gidere bağlı daha eski satış kalemleri de girebilir.
- 7 kontrol: satış kaydı görülen kanal–günler, maliyet kapsamı, atanmamış P&L gideri, dağıtımı açık kaynak, dağıtım→ekstre, satır eşleşmeleri ve ekstre→banka. Satış günü gözlenmemesi sıfır veya eksik aktarım kanıtı değildir. Sorun görünmemesi de dosyaların tamlığını/onayını göstermez.
- Hakediş kimliği kanalla birlikte değerlendirilir. Dönemde bir hareketi olan hakedişe aynı kanaldaki kesim öncesi dağıtım, ekstre ve transfer geçmişi dahildir. `reconcileLedger` iki farkı bağımsız üretir; iki taraf görülmüyorsa `null`, belgeli sıfır varsa `0`. Satır farkları toplamda mahsup olsa da inceleme sürer. `batchEvidence` kaynak olayları ve ters kayıt bağlarını kesim gününe kadar getirir.
- Dağıtımı açık kaynaklar yalnız dönem içinde oluşmuş, platforma ait imzalı kaynak tutarından kesime dek yapılan dağıtım çıkarılarak gösterilir. Artı ve eksi ayrı sayılır, bu bir alacak veya tahsilat iddiası değildir. **Kontrol fişini indir** seçili kesim ve 7 kontrolün yerel Markdown özetini verir; onay ya da durum değişikliği değildir. Özel fiş ve CSV’yi yetkili kişilerle paylaşın. v0.17’de **Kesimi dosyaya al**, aynı dönemi ve sürümü ayrı [Kontrol Dosyası](close-reviews.md) akışında açar. **Takip radarı**, mevcut dosyaların değişen dayanak ve açık takip sırasına geçer. Radardaki seçimden **İnceleme paketi** ile ortak fark kayıtları ve dosya bazında yedi kontrol, tek sabit defter sürümünde okunur. Kapanış masası defterde yine salt okunurdur.

### Gider atlası

- Tarih giderin kendi işlem tarihidir. Satışa bağlıysa özgün satışın tarihi, SKU’su, dosyası ve kaydı ayrıca görünür. Pozitif yük, negatif ters gider/alacak ve bunların neti ayrı tutulur. İşaretli tutar ile sonuca etkisi ters işaretlidir. Pozitif gider payında alacaklar veya nakit kesintileri bulunmaz.
- `reserve` ve `withholding` sonuca girmez; banka ve ekstre olayları gider listesine girmez. Atanmamış gider filtresi yalnız P&L’yi kapsar. Üstteki tutarlar tarih/kanal/sürüm kapsamının tamamı, alttaki kayıt listesi ve ilgili CSV satırları arama ve tür filtresine tabidir.

### Satış köprüsü

- Bitişik eşit uzunluktaki iki **satış günü** dönemi; satış tutarı `brüt − satıcı indirimi`, iade ve gider yok. Kapsam kanalda SKU; aynı SKU başka kanalda ayrı kalır. Bir dönem hiç gözlenmemişse köprü ve fark yok; belgeli bedelsiz satış hariç tutulmaz. Bir kanalda veya SKU’da kayıt yokluğu ürünün gerçekten çıkış/başlangıç yaptığı anlamına gelmez.
- Ortak SKU’lar: önceki toplam `B`, önceki adet `Q0`, yeni adet `Q1`. `V = round(B × Q1 / Q0)`. `M = Σ round(önceki SKU satışı × yeni SKU adedi / önceki SKU adedi)`. Sıra `V − B` (adet), `M − V` (karma), `ortak yeni satış − M` (fiyat), yeni gözlenen satış, eksi tek önceki gözlem. Ortak SKU yoksa ilk üç etki sıfırdır. Kuruşa yarım yukarı yuvarlama, `BigInt` ara oran, taşma halinde yalnız gözlenen tutarlar. SKU ayrımı önceki ağırlıklı fiyatla **adet + karma** ve fiyat etkisidir; köprü bir nedensellik modeli değildir.

### Maliyet nabzı

- Eşit satış dönemleri. Yalnız aynı kanaldaki satış kalemine bağlı `cogs`; iade, stok değerleme ve harici listeler yok. Satış günü + 0/2/7/14 takvim günü (varsayılan 2), son gün dahil. Gözlem kesimi dönem sonu ile sonraki 90 gün içinde, İstanbul’da bugün veya öncesi. Açık dönemi izlemek için kesimi ileri alın, satış dönemini sabit tutun.
- Pencere sonu gözlem kesiminden ileriyse **açık** (maliyet yazılmış olsa da). Bittiyse pencere içinde bağlı kayıt → **hazır**; yalnız dışında ama gözlem kesiminde → **geç**; bağlı kayıt gözlenmediyse → **yok**. Pencere dışı düzeltmeler modelde toplanmaz, dayanakta etiketiyle görünür. Sıfır kayıt geçerli. Pencere içinde görülen tutar eksik olabilir ve birim maliyet yerine geçmez.
- Kanal–SKU’nun iki dönemindeki bütün satış kalemleri hazır ise her dönemde `round(pencere içi net COGS / satılan adet)` ve farkı. Tek dönem kapsamı kıyaslanmaz. Birim satış eksi birim COGS, yalnız bu iki tutarın ayrımıdır; marj veya net kâr sayılmaz.

## Bağlantılar, API ve sınırlar

- **Kapsamı sabitle** sürüm, başlangıç, dönem sonu ve kanalı URL’ye yazar. Aynı Kontrol örneği/özel alanı içinde geçişler bu dört pini korur; pencere ayarı Maliyet Nabzı’na özgüdür. Standart son kapsam en son ilgili kayıt gününe dek 7 gündür (kapanış: defter hareketi, gider: gider, köprü/nabız: satış). Gelecek işlemler varsayılanı ileri sürüklemez. Sabitlenmemiş nabız, satış dönemini korur ve bugüne kadar (dönem sonundan en fazla 90 gün) gözler. Sabit linkte kesim belirtilmezse dönem sonu kullanılır; oluşturulan nabız bağlantıları kesimi açıkça taşır. İşlem dönemi en çok 90 gün.
- Özel alan: `GET /api/workspace/ledger/control?view=close|expenses|bridge|pulse` ve oturumla eşleşen `X-Meridian-Workspace`. Yanıt `private, no-store`; salt okunur tekrar-edilebilir görüntü. `format=csv` için `version/from/to/channel` birlikte zorunlu; tekrarlı ve başka masaya ait alanlar reddedilir. İsteğe bağlı `q/page`; kapanış `state/batch/batchChannel/proofPage/openPage`, gider `category/link/sort`, köprü `state/sku/skuChannel/proofPage`, nabız bunlara ek `through/age`. Kimlik odağı için kanal zorunlu. Özel URL’deki `workspace` sadece bağlamdır, API yetkisini belirlemez. Örneğin özel API’ye erişmesi gerekmez.
- JSON listesi 12, dayanak 10 kayıt/sayfa; kapanış satır eşleşmesi ilk 12 grup. CSV tüm filtreli listeyi ve seçili dayanağın tamamını içerir, sayfa numaraları dışa aktarımı etkilemez. Kapanış CSV’sinde dağıtımı açık kaynaklar ve seçili hakediş satır grupları tamdır. Boş tutar bilinmiyor, `0.00` belgeli sıfır. Metin hücreleri güvenli kaçışlı; işaretli TRY sayıları sabit iki hane. Bağlantılar sürüm/kanal/kesim ve örnek/özel ayrımını korur.
- Finans defterinden Kapanış’a, Kanal radarı’ndan gider/satış ayrımına, özel Ürün portföyü’nden tam `kanal–SKU` maliyetine geçilir. Desteklenmeyen (90 günü aşan veya ileri tarihli) kapsamlar zorla taşınmaz. Dış defter örnekleri farklı olduğu için bir örnek kaydı başka bir örnekteki sayıya bağlanmaz.

Doğrulama: `npm run check`, `npm test`, `npm run build`. `lib/control.test.ts` ve `server/control.test.ts`; `MERIDIAN_TEST_DATABASE_URL` ile aynı okuma/yetki senaryosu native PostgreSQL’de de çalışır. [Finans defteri](finance-ledger.md) / [Planlama masaları](planning-desks.md).
