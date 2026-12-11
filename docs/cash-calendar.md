# Nakit takvimi · v0.5

**`CASH-CALENDAR-1`** — kayıtlı bakiye, ileri vadeler ve alım sepeti için gün sonu projeksiyonu. Kârlılık raporu, banka ekstresi, otomatik ödeme aracı veya kredi tavsiyesi değildir.

## Örneği dene

1. **Nakit takvimi**ni aç. Kesim **18 Kasım 2026**, banka kapanışı **₺11.000**, tampon **₺2.000**. Bu bakiye bağımsız, kullanıcı tarafından girilen bir varsayımdır; kesime kadarki banka hareketleri tekrar eklenmez.
2. **23 Kasım**’da **₺8.100** sepet çıkışı vardır. Normal bakiyenin o günkü değeri **₺5.554**, stres bakiyesi **₺1.400**. Stres, beklenen tahsilatları yedi gün öteler ve %75’ini alır. Tampon **₺600** eksik kalır; gün sonu bakiye yine pozitiftir. İlk stres vadesi **29 Kasım**; 23 Kasım için stres altında tek ödeme üst sınırı **₺7.500**. Borçlar ya da tahsilatlar değişirse bu tarihler değişir.
3. **İlk tampon altı günü aç** ile hareketleri ayır. **Satır dayanakları → Yalnız uyarılar** altında ekstresi olmayan `TY-1118-D`’nin iki bakiyeden de çıkarıldığını gör. `TY-1114-A`’da takvime giren **₺4**, kayıtlı ekstre ile banka arasındaki kalan; defterdeki ekstre farkı veya tüm hakediş yeniden eklenmez.
4. Sepet işaretini kaldırıp **Senaryoyu hesapla**. Örnek vade ve bakiyeleri tarayıcıda değiştirir; hiçbir özel kayıt oluşmaz.

## Özel çalışma alanı

- Bağımsız banka kapanışı ve kesim gününü gir. Dış borç ve alacakları CSV olarak ekle veya **Takvimi metin olarak düzenle** ile aynı şablonu doldur. CSV olmadan da bakiye ve bir sepet hesaplanabilir. Tarih veya tutar doğrulanmadıysa ödeme/gelir kaydı ekleme.
- Sentetik uçtan uca akış: **Finans defteri** örnek paketini kaydet. **Stok planlayıcı** örnek kesimini yükleyip ₺9.000 ayarındaki planı kaydet. Plan üstünden **Sepeti nakitte test et → Örnek takvim ve ayarları seç → Nakit planını hesapla → Senaryoyu kaydet**. Örnek düğmesi yalnız takvim verisini ve formu doldurur, deftere ya da stoğa veri eklemez.
- Ön izleme yazmaz. Yeni kayıt ayarları, defter sürümünü, stok planı/ödeme tarihini, vade dosyasının özeti ve normalleştirilmiş satırları bağlar. Ayarlar veya etkin kaynak değişirse yeniden hesapla. Aynı içerik farklı CSV sırası veya biçimiyle gönderilse de yeni kayıt oluşturmaz. Geçmiş CSV raporları sonradan yeniden hesaplanmaz.
- **Yeni taslak çıkar** ile kayıtlı satır ve ayarları değiştirilebilir forma al. Orijinal senaryo aynen durur; yeni hesap güncel defteri kullanır. Önceki stok kesiminden bir sepet varsa yenisini seç veya kaldır.
- **Operasyon takibine al** yalnız bu kaydı güncel nakit dayanağı yapar; sıradan kayıtlar kuyruğu etkilemez. Başka bir takvim seçilirse veya kaldırılırsa geçmiş korunur. Aktif defter sürümü, seçili sepetin stok kesimi değişirse veya kayıtlı kesimden sonra banka hareketi biliniyorsa güncel nakit bulgusu üretilmez. Geçmiş senaryolar ve kararlar açılabilir. Gecikme riski varsayım olarak, normal plandaki tampon açığından ayrı adla görünür.
- **Günler CSV** günlük giriş/çıkış ve iki gün sonu bakiyesi; **Dayanak CSV** her satırın kabul/dışlama gerekçesi, defter dayanağı ve stres vadesini içerir. Dosyalarda senaryo/defter/plan kimlikleri vardır. Pilot 60 nakit senaryosu saklar; son 20 listelenir. Takip seçimi son 20 dışında da açılabilir.

## Vade CSV’si

```csv
id,due_date,kind,amount,confidence,channel,batch_id,label
BILL-01,2026-11-22,payment,3500.00,committed,,,Açık lojistik faturası
AR-02,2026-11-22,receipt,4000.00,expected,,,Bayiden beklenen tahsilat
BANK-01,2026-11-23,payout,150.00,expected,Trendyol,TY-1117-C,Tarihi girilen hakediş
```

| Tür | Anlamı | İstenen alanlar |
| --- | --- | --- |
| `payment` | Kesim günü sonu itibarıyla **hâlâ açık** borç, her iki planda çıkış. Geçmiş vade, ilk projeksiyon günü kabul edilir ve işaretlenir. | `committed`; kanal/referans boş. |
| `receipt` | Kesimden sonra alınması planlanan pazaryeri dışı giriş. `committed` stres şokundan muaf, `expected` stres oranı ve gecikmesine tabi. Bunlar banka kanıtı değildir. | `committed` veya `expected`; kanal/referans boş. |
| `payout` | Bir hakedişte kesimde açık olduğu görülen ileri tarihli tahsilat taksiti. | `expected`; defterdeki tam `channel` ve `batch_id`. |

UTF‑8, tam sütun sırası, `YYYY-MM-DD`, tekil ASCII `id` (en fazla 80), 1–120 karakter açıklama. Tutar pozitif, TRY, nokta ve en çok iki ondalık; yönü `kind` belirler. Üst sınırlar 1.200 kayıt ve 320 KB; HTTP JSON 700 KB. Ödenmiş borç ve kapanmış alacak bu dosyaya yazılmaz. Alım sepetini formda açtıysan aynı ödemeyi tekrar CSV’ye yazma.

## Hesap kuralları

- Kesimdeki kullanılabilir açılış kaynaktır. Yalnız sonraki **14/30/60** gün için tahmin yapılır; tarihi olmayan bir hakedişe vade uydurulmaz. Bir hakedişin takvime üst sınırı = pozitif kayıtlı **ekstre − kesime kadar gözlenen banka neti**, alt sınır sıfır. Eksik banka (—) ile ölçülmüş sıfır ayrıdır; ikisi de henüz ödeme kanıtı sayılmaz. Banka neti negatif, ekstre eksik/pozitif değil veya tümü tahsil edilmişse taksit bakiyeye girmez.
- Aynı hakedişin ileri taksitleri **ufuk dışında olanlar dahil** bir arada doğrulanır. Açık tutarı aşarsa hiçbir taksiti sessizce seçmeyiz. Geçmiş tahsilat vadesini ileri taşımak için yeni tarih gerekir. Pozitif ama vadesiz kalan ekstre ayrı bilgi; nakit veya kayıp sayılmaz. Kesimden sonraki banka kayıtları izlenebilirlik için sayılır ama geçmiş bakiyeye aktarılmaz.
- Stres yalnız beklenen **pozitif** girişleri `0/3/7/14/21` gün öteler ve `%0/50/75/100` alır, aşağı kuruşa yuvarlar. Taahhütlü dış giriş ve tüm çıkışlar aynı kalır. Geciken tarih ufku aşarsa stres kapanışına eklenmez. Zarar, gün içi sıra veya olasılık modeli değildir.
- Sepet tutarı stok planının **fonlanan** maliyetidir; stok kesimi ve ödeme vadesi doğrulanır. Tedarik geliş günü ödeme günü varsayılmaz. Ödeme üst sınırı: sepet kaldırılıp seçilen ödeme günü ve sonrasındaki **en düşük** bakiye üzerinden tampon düşülür. Önceki günlerde sepet olmadan bile tampon sağlanmıyorsa üst sınır `—`. İlk uygun tarih, aynı koşulları karşılayan ilk varsayımsal vadedir; tedarikçinin kabulünü veya ertesi gün kasayı garanti etmez.

## Çevrimdışı kontrol

```sh
cash_dir=$(mktemp -d)
npm run cash:sample -- "$cash_dir"
npm run cash:verify -- "$cash_dir"
```

Doğrulama sentetik **11 dosyayı** (6 finans, 4 stok/plan, 1 takvim) okuyup [ayrı kontrol değerleriyle](../fixtures/cash/controls.json) karşılaştırır ve SHA‑256 özetlerini yazar. Çıkış kodu 0 = aynı, 1 = sapma, 2 = geçersiz girdi. Gerçek pilot için harici banka kapanışı, bağımsız ekstre, teyitli açık borç ve tahsilat vadeleri ile ayrı kontrol gerekir. Canlı finans erişimi, banka işlemi yazma ve otomatik sipariş yoktur.
