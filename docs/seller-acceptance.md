# Trendyol satıcı kabulü · yerel kontrol paketi

**Amaç:** Tek satıcı ve TRY için aynı tarihe sabitlenmiş iki banka kaydı bulunan ve bir banka kaydı bekleyen hakedişi karşılaştırmak. Siparişin beklenen tutarı, Trendyol ekstresi, `payment-order` ve bağımsız banka hareketi ayrı kalır. Komut veri yüklemez, canlı API çağırmaz ve veritabanına bağlanmaz. Bir kontrolün geçmesi, gerçek satıcı kabulü veya eksiksiz muhasebe anlamına gelmez.

## Sentetik yürüyüş

Node.js 22 ve kurulmuş proje bağımlılıklarıyla:

```sh
pilot_dir=$(mktemp -d)
npm run ledger:acceptance-sample -- "$pilot_dir"
npm run -s ledger:acceptance -- "$pilot_dir"
```

Örnek boş bir dizine yazılır; mevcut dosyalar değiştirilmez. Kesim **6–17 Kasım 2026** (dahil), kanalı `Trendyol`. **55 hareket, 29 bağımsız tutar/durum kontrolü, 7 inceleme maddesi**. Tekrar oynatmada 0 yeni hareket, 55 tekrar. Siparişlere bağlı **₺943,10 − ₺34,10 atanmamış gider = ₺909,00 kayıtlı dönem sonucu**; bir satış kaleminin maliyeti eksik.

| Hakediş | Beklenen | Ekstre / `PAID` | Banka | Ekstre − beklenen | Banka − ekstre |
| --- | ---: | ---: | ---: | ---: | ---: |
| `TY-1114-A` | ₺813,25 | ₺796,35 | ₺792,35 | −₺16,90 | −₺4,00 |
| `TY-1116-B` | ₺460,00 | ₺460,00 | ₺460,00 | ₺0,00 | ₺0,00 |
| `TY-1117-C` | ₺150,00 | ₺150,00 | — | ₺0,00 | — |

`TY-1116-B`'de **−₺2 ve +₺2** ayrı maddelerdir; toplamın eşitliği bunları gizlemez. `TY-1117-C`'de `PAID` ekstreyi karşılar, fakat **banka tutarı `null`** kalır. `TY-1114-A`'da bağlantısız ekstre satırı açıklanmış veri boşluğu olarak kalır; bankaya ilişkin −₺4,00 otomatik masraf ya da yanlış kesinti sayılmaz. Bu örnek 18 Kasım'ı içermez; v0.9 ana defter örneğinin ₺899,00 sonucu farklı kesimdir.

## Kendi cihazınızda hazırlayın

1. **İzinli kaynakları ayrı tutun.** Satış/iade/gider ve açık dağıtım, pazaryeri ekstresi ve bağımsız banka kaydı farklı belgelerden gelmeli. Belge kimliklerini ve join anahtarlarını tutarlı biçimde takma kimliğe dönüştürün; `sellerId`/ödeme kimliği alanında pozitif int64 biçimini koruyun. Müşteri adı, adres, kimlik numarası, IBAN, banka ekstresi ve API anahtarını sohbet, repo veya Arena önizlemesine koymayın. Ham belgeleri ve takma kimlik eşlemesini güvenli yerel arşivde tutun.
2. **Sabit bir dönem seçin.** Çıktıda hareket gören tam üç hakediş seçili olmalı; kontrol dosyası aynı üçünü kapsamalı. Daha eski, kendilerine bağlı olan satış gibi kaynak kayıtlarını taşıyabilirsiniz; kesimden sonraki kayıt ya da başka kanal pakette olamaz. `recorded`, bağımsız banka kanıtı olan ve kapanış durumu operatörce incelenen vakadır; aracın tek bir hareketten kapanış çıkardığı anlamına gelmez. `waiting` bir banka hareketi olmadığını ifade eder; kayıtlı `0` aynı şey değildir.
3. **Kontrol tutarını ayrı hesaplayın.** `controls.json`'ı araç çıktısından doldurmayın. Önce kaynaklardan veya ayrı çalışma tablonuzdan kuruş değerlerini çıkarın. `bankRef` ve inceleme `ref` alanlarında, yerel arşivde operatörün gerçekten açabileceği takma referanslar kullanın. Komut bu referansların arkasındaki belgeyi imzalamaz veya doğrulamaz.

| Dosya | Sözleşme |
| --- | --- |
| Finans CSV’leri | Standart adlar `sales.csv`, `refunds.csv`, `charges.csv`, `allocations.csv`, `statement.csv`, `transfers.csv`. [Finans defteri şeması](finance-ledger.md). Kayıt olmayan dosya türünü göndermeyin; tüm bağlantıların bağımlılıkları pakette bulunmalı. En fazla 8.000 hareket ve 1,4 MB CSV. |
| `controls.json` | [Bağımsız örnek şema](../fixtures/finance/seller-acceptance/controls.json). `from`, `to`, `channel`, dönem kâr alanları, dönem banka neti, açık tutarlar ve üç hakedişin beklenti/ekstre/banka/fark/durum değerleri. Tutar tam sayı kuruş veya şemanın izin verdiği yerde `null`. |
| `payment-order.json` veya `payment-order-*.json` | Yerel, seçilmiş API yanıt sayfaları (128 KB/sayfa). Üç vaka da TR/TRY `PAID` ödeme emri ve `PAYMENT` türü ister. Satıcı ve ödeme kimliği, İstanbul takvim günü ve tutar denetlenir. Aynı dosyadan birden fazla **farklı** ödeme emri seçilebilir. Bu kontrol seçilen satırla sınırlı; API sayfa kapsamı veya başka sağlayıcı doğrulanmaz. |
| `acceptance.json` | [Örnek tanım](../fixtures/finance/seller-acceptance/acceptance.json): `rules: "TRY-SELLER-1"`, `dataset: "anonymized"`, metin `sellerId`. `cases`: benzersiz `batch`, metin `paymentId`, `pageFile`, `bankState` (`recorded` ×2, `waiting` ×1) ve `bankRef`. `reviewedEvidence` ve `reviews` alanları ilk çalıştırmada `null` ve `[]`. |

`ledger:acceptance`, `acceptance.json` ve `controls.json` içinde aynı nesnede yinelenen alanları reddeder. Kaçışla yazılan adlar da çözülerek karşılaştırılır (`bank` ve `ba\u006ek` aynı alan). Kontrol sayıları tırnaksız, ondalıksız ve üssüz güvenli tam sayılar olmalı; `79235` geçerli, `79235.00000000000000000001` yuvarlanıp kabul edilmez. Yalnız şemanın izin verdiği alanlarda `null` geçer. Bu hatalarda yeni özeti sabitlemek sonucu değiştirmez: çıkış `2`, kabul fişi yok.

CSV tutarı iki ondalığa indirgenirken kural doğrulanmamışsa yuvarlamayın. Ödeme emrindeki 64 bit kimlikler ve kuruş kesirleri korunur; ham sayfayı sayı hassasiyeti kaybettiren araçla açıp yeniden kaydetmeyin. Bu paket, henüz pazaryeri ham finans satırlarını otomatik biçimde `statement.csv`'ye dönüştürmez.

### İncele, sabitle, tekrar üret

- `npm run -s ledger:acceptance -- /guvenli/yerel/dizin` çalıştırın. Önce `controlCheck.differences` ve vaka `problems` alanlarını karşılaştırın. `payment-order` yalnız **ekstreye** kıyaslanır; banka kıyası defter ve bağımsız kontrol arasında ayrıdır.
- Kontroller eşleşince `reviews` altında her maddede kaynak olaylarının kimliği, dosyası ve kayıt numarası görünür. `acceptance.json` içinde her `key` için tek bir `{ "key": "…", "state": "documented", "ref": "KAYNAK-1", "note": "Satır farkını veya veri eksiğini açıklayın." }` ekleyin. Kaynağı bilinmeyen, bağlantısı eksik veya bankası gelmemiş maddede `state: "data_gap"` zorunludur. `documented` yalnız kaynak açıklaması, olası nedenin otomatik onayı değil. Notlar yerel `acceptance.json` içinde kalır, rapor yalnız referansı gösterir.
- Bütün maddeler incelendikten sonra çıktının `evidenceSha256` değerini `reviewedEvidence` alanına alın ve yeniden çalıştırın. **CSV, bağımsız kontrol, ödeme sayfası, veri türü veya vaka eşlemesi değişirse** eski inceleme geçersiz olur. SHA-256 özetleri paketi tekrar tanımaya yarar; sağlayıcı imzası veya banka belgesi yerine geçmez.
- Son adım insanda: kaynağın gerçekliğini ve tamlığını kontrol edin. Kontrollü **yerel** MERIDIAN defterine yalnız doğrulanmış, kimliksiz CSV paketi ayrı aktarılır. [İndirilen hakediş özetini aynı kesime karşı denetleyin](#indirilen-hakediş-özetini-karşılaştırın); finans köprüsü ve Sipariş zekâsı da aynı kapsamla açılarak karşılaştırılır. Sonradan gelen banka hareketi ayrı kayıt ve yeni kapsam/sürüm oluşturur; önceki kesimin raporu ve notu üzerine yazılmaz.

| Çıkış | Ne anlama gelir? |
| --- | --- |
| `0` | `synthetic_pass` veya `ready_for_manual_review`: hesaplar ve inceleme alanları eşleşti. İkincisi gerçek satıcı onayı değildir. |
| `1` | `control_failed` veya `review_required`: veri/tutar farkı, tamamlanmamış veya eski inceleme. JSON raporunda neden vardır. |
| `2` | Dosya, şema, kanal veya kesim hatası. Komut hata yazar ve paketi değerlendirmez. |

### İndirilen hakediş özetini karşılaştırın

Kabul paketinin kontrolleri ile inceleme notları güncel olduğunda, aşağıdaki adım **teslim edilecek CSV’yi** denetler. Bu, yerel paketin kendi içinde tutmasını denetleyen `ledger:acceptance` adımından farklıdır.

1. Yalnız izinli **özel çalışma alanında** çalışın. İlk aktarımı ve alanı operatör teyit etsin; hedef defter sürümünü indirilen CSV’den değil **onaylanan aktarım makbuzundan** alın. Gerçek paket için [güvenli teslim kapısı](pilot-guvenli-teslim.md) hâlâ zorunludur.
2. **Finans defteri → Hakediş karşılaştırması** bölümünde `controls.json` ile aynı başlangıç/kesim tarihlerini, `Trendyol` kanalını ve teyit edilen sürümü seçin. **Tüm durumlar** seçiliyken özet CSV’yi indirin. Örnek ekranını, bir hakedişin dayanak dosyasını veya tablo programında düzenlenmiş bir kopyayı kullanmayın.
3. Onaylı yerel terminalde komutu çalıştırın. Örnekteki `1` değerini önceden teyit edilen sürümle değiştirin:

```sh
npm run -s ledger:delivery-check -- /guvenli/yerel/kabul-paketi /guvenli/yerel/hakedis-ozeti.csv --version 1
```

Komut kabul paketini yeniden denetler; kontrol farkı veya eksik/eski inceleme varsa CSV’yi okumadan durur. Sonra her CSV satırının kural, sürüm, tarih ve kanalını kontrol eder. Tam üç hakedişin **beklenen/ekstre/banka tutarları, iki fark ve durumu** bağımsız `controls.json` ile kuruşa kadar eşleşmeli. İlk/son hareket tarihi ve dayanak sayıları doğrulanmış giriş paketiyle ayrıca karşılaştırılır: toplam **36 alan**. Bekleyen banka boş kalır, `0.00` kabul edilmez. Eksik, yinelenen veya fazladan hakediş ile toplamı değiştirmeyen satır farkı da engeldir.

| Çıkış | Teslim özeti sonucu |
| --- | --- |
| `0` | `synthetic_match` veya `ready_for_manual_delivery_review`. İkinci durum da yalnız teknik eşleşmedir. |
| `1` | `acceptance_blocked` (paket veya inceleme) ya da `summary_mismatch` (kesim, hakediş veya alan farkı). Teslim etmeyin. |
| `2` | Eksik sürüm, girdi/biçim ya da dosya hatası. Sonuç fişi yok. |

Çıktı kapsam, sayılar, uyuşmayan sütun ve CSV kayıt numarasını verir; tutarı, hakediş kimliğini, dosya yolunu ve notu yazmaz. Eksik hakediş, kabul paketinde hakediş kimliğine göre sıralı **vaka numarasıyla** belirtilir. Eşleşmede kabul paketi ve özetin SHA-256 değerleri sonraki yerel kontrol için kaydedilebilir. Komut en fazla 16.384 bayt / 32 veri kaydı olan normal UTF-8 özet dosyasını okur; ağ, veritabanı ve yazma işlemi yoktur. Dosyaları ve sonucu yetkili ortamda tutun.

**Sınır:** Özet CSV’si çalışma alanı kimliğini veya kaynakların gerçekliğini taşımaz; doğru alan, dayanaklar ve güvenli alıcıyı insan doğrular. Bu komut kabul paketindeki kaynak incelemesini veya tek tek teslim dayanaklarını doğrulamanın yerini almaz. Fiş hiçbir durumda veri alımına veya teslime yetki vermez. Bu adım yalnız sentetik paket ve ayrı test veritabanlarıyla doğrulandı; gerçek satıcı kabulü ve canlı bağlantı hâlâ kapalıdır.
