# MERIDIAN · Hepsiburada TR sentetik ön hazırlık

**M01 · Çevrimdışı normalleştirme provası.** Müşteri arayışı şimdilik ertelendi; bu çalışma gerçek hesap, belge veya erişim istemeden devam eder. Profil `MERIDIAN-HEPSIBURADA-TR-PREFLIGHT-1`, ortak giriş sözleşmesi `MERIDIAN-SOURCE-INTAKE-1` üstüne kuruludur. Bu **Hepsiburada bağlayıcısı veya resmî veri eşlemesi değildir**.

## Yerel deneme

```sh
work_dir=$(mktemp -d)
npm run -s hepsiburada:sample -- "$work_dir"
npm run -s hepsiburada:verify -- "$work_dir"
```

Örnek yalnız boş dizine dört sentetik CSV yazar; mevcut dosyaların üzerine yazmaz. `sample` dosyaları `0600` izinle üretir. `verify` sınırlandırılmış, sembolik bağlantısız normal dosyaları okur; hiçbirini değiştirmez. Profil kontrol dosyasını sessizce atlayabilecek genel `sources:verify` bu dizinde çalıştırılırsa reddeder. Ağ, API, uygulama veya veritabanı yazımı yoktur.

| Dosya | Ne kontrol eder? |
| --- | --- |
| `sources.csv` | Tek sentetik çalışma alanı/mağaza/hesap, `hepsiburada`, `TR`. |
| `records.csv` | İki sipariş kalemi, bir örnek kısmi iade, iki genel kesinti kaydı ve bir ekstre kaydı. Tüm değerler sentetiktir. |
| `controls.csv` | Kaynak ve kayıt türü başına dört ayrı kayıt adedi/kuruş toplamı. Türler veya para birimleri birbirine eklenmez. |
| `record-controls.csv` | Altı kaydın her biri için kaynak/tür/kimlik, varsa sipariş-kalem bağı, işlem günü, para birimi ve tam kuruşu. Birebir aynı tekrar kabul edilir; çelişen tekrar, eksik/tekrar kontrol veya toplamı bozmayan satır takası engellenir. |

Başarılı örnekte altı kayıt okunur, dört grup kontrolü ve altı satır kontrolü eşleşir. Sentetik grup değerleri: sipariş kalemleri **30.000**, iadeler **2.500**, kesintiler **−1.200**, ekstre türündeki kayıt **28.100 kuruş**. Bunlar ayrı örnek toplamlarıdır; ekstre tutarı diğerlerinden türetilmez ve banka hareketi değildir.

### Normalleştirilmiş kayıttan hakedişe ayrı sentetik bağ

İkinci, ayrı paket ortak `TRY-LEDGER-1` defter biçiminde iç normalleştirilmiş satış/iade/kesinti kayıtlarını bir hakediş grubuna dağıtır. Örnek satıcı veya platform belgesi üretmez; sağlayıcı alan adı ya da resmî Hepsiburada eşlemesi içermez. İki paket arasında otomatik dönüştürücü yoktur.

```sh
ledger_dir=$(mktemp -d)
npm run -s hepsiburada:ledger-sample -- "$ledger_dir"
npm run -s hepsiburada:ledger-verify -- "$ledger_dir"
```

`ledger-sample` boş dizine sekiz dosya (`0600`) yazar. Altı standart defter CSV’si kaynak satış/iade/kesinti, **beklenen hakediş dağıtımı** (`allocations.csv`), **platform ekstresi** (`statement.csv`) ve **ayrı banka hareketlerini** (`transfers.csv`) taşır. `controls.json` 29 sabit sentetik toplam/durum kontrolü içerir; `record-controls.csv` 21 olayın her birinde kaynak takma adı, dosya, tür, kimlik, varsa sipariş/kalem bağı, tarih, TRY, tam kuruş, varsa hakediş/kaynak bağı ve tam normalize olay özeti pimi tutar. Bu kontrol dosyaları fixture’ın test dayanağıdır; satıcı/sağlayıcı belgesi, bağımsız gerçek kaynak veya imza değildir. `HB-PAYOUT-*` yalnız bu örneğin ortak `batch_id` değerleridir; resmî Hepsiburada alanı veya sağlayıcı ödeme kimliği değildir. Genel `ledger:verify`, bu profil dosyası varsa sessizce satır kontrollerini atlamaz; `hepsiburada:ledger-verify` gerekir.

| Sentetik hakediş | Beklenen dağıtım | Platform ekstresi | Banka kanıtı | Durum |
| --- | ---: | ---: | ---: | --- |
| `HB-PAYOUT-A` | 6.500 | 6.500 | 6.500 | `amounts_equal` |
| `HB-PAYOUT-B` | 46.000 | 46.000 | 46.000 | `amounts_equal` |
| `HB-PAYOUT-C` | 15.000 | 15.000 | `null` | `missing_bank` |

Fiş her hakedişte `sourceLines` ile kaynak türü/kimliği bazında beklenen dağıtımı ve ekstre kaydını, ayrı `bankMovements` listesiyle banka hareketlerini gösterir. Her kaynak satırı `sourceRecord` ile kaynak satış/iade/kesinti kaydının, `allocationRecords` ile beklenen dağıtım satırlarının ve `statementRecords` ile platform ekstresi satırlarının dosya adı ve CSV satır numarasını verir; hareket kimliği, tarih ve tam kuruş tutarı da ayrı gösterilir. `bankMovements` aynı yerel dosya/satır başvurusunu banka transferi için taşır. Bunlar yalnız bu sentetik ortak-defter paketindeki satır adresleridir (başlık satırı satır 1’dir), ham sağlayıcı raporu satırı veya altı kayıtlı ayrı normalleştirme paketine bir bağ değildir. Dönem bankaya giriş toplamı üç sentetik `transfer` satırından **52.500 kuruş** olur; A hakedişindeki **2.500 + 4.000 kuruş** iki ayrı banka hareketi olarak listelenir, B’de tek hareket **46.000 kuruş**tur. A’yı ikiye bölmek yalnız ortak defter provasıdır, sağlayıcının gerçek ödeme davranışına dair iddia değildir. C’de platform ekstresi mevcut olsa da transfer kaydı yoktur; banka tutarı ve `bankDelta` **`null`**, `bankMovements` listesi `[]` kalır; sıfır varsayılmaz. Ayrıca `2026-11-12` dahil erken kesim provasında 21 paketin tamamı pimlenmeye devam eder, ancak 13 ve 15 Kasım tarihli banka transferleri kesim dışında kaldığı için A ve B’nin banka tutarı o kesimde `null` olur; C’nin 14 Kasım ekstresi de henüz gözlenmez. Bu, o tarihe kadarki görünümü anlatır; sonradan banka girişi olmadığı iddiası değildir. Offsetli satış/dağıtım/ekstre değişikliği eski pimlerle bloke edilir. Daha sıkı karşı provada B’nin iki ekstre satırı **−1 / +1 kuruş** kaydırılır; satır pimleri yenilenir ve `line_review` toplu kontrolü de fixture’a işlenir. Buna rağmen kaynak bazındaki dağıtım–ekstre farkı `payout_line_review` üretir, toplamları `null` bırakır. Fiş `authorizesIntake: false`, `authorizesDelivery: false`, `authorizesBankAcceptance: false` taşır.

| Çıkış | Sonuç |
| --- | --- |
| `0` | `source_check_pass`: yalnız bu tek kaynaklı normalleştirilmiş paket ve sağlanan kontroller eşleşti. |
| `1` | `blocked`: grup veya satır/kapsam farkı. Toplamlar yayımlanmaz. |
| `2` | `invalid_package`: dosya, biçim, kapsam veya kullanım hatası. |

Fiş `authorizesIntake: false` taşır. `evidenceSha256` bu yerel sentetik okuma metnini bağlar; sağlayıcı imzası, bağımsız kontrolün kökeni, dosya tamlığı veya teslim onayı değildir.

## Sınırlar ve devamı

Bu profil **tek Hepsiburada TR/TRY kaynağı** için ortak kanonik biçimi doğrular; Hepsiburada’dan indirilen ham CSV/JSON’ı okumaz. Gerçek API alanı, satıcı raporundaki işlem türü, komisyon işareti, iadenin kesin anlamı, hakediş/ödeme bağı veya banka hareketi hakkında iddia taşımaz. `charge` ve `statement` burada ortak sınıflardır; `statement` banka veya gerçekleşmiş tahsilat değildir. Kontrol CSV’si ayrı bir satıcı belgesi yerine geçmez ve imzalı değildir. Satır kontrolleri sentetik farkları bulsa da kaynak kapsamını doğrulayamaz.

Sonraki sağlayıcı-özgü çalışma için resmî API/izinli dışa aktarım sözleşmesi, satıcı rol ve kapsamı, sayfalama/geç kayıt/tekrar davranışı, bağımsız sipariş/iade/kesinti/ödeme kontrolleri ve ödeme–banka ayrımı belgelenmelidir. Yazma işlemi yok. Müşteri verisi veya sırları bu depoya, sohbete ya da önizlemeye koymayın.

**Geçiş kararı değişmedi:** Bu M01 sentetik ön çalışma M02 Trendyol TR satıcı kabulünü, M03 tekrar kapanışını, M04 yetkili Trendyol okumasını veya M05’teki resmî Hepsiburada bağlayıcısı kararını geçirmez; ikinci mağaza/çalışma alanı izolasyonu ve **9/9 genel yayın koşulunu** da sağlamaz. İzinli gerçek doğrulama, yazılı kapsam ve onaylı ortam gelene kadar kapalıdır. [Kanal sırası ve kapılar](gelistirme-plani.md#hepsiburadaya-ne-zaman-geçiyoruz) · [Ortak kaynak paketi](kaynak-paketi.md).
