# Trendyol TR · İptalsiz paket bölünmesi (T10)

**Sözleşme: `MERIDIAN-TRENDYOL-ORDER-SPLIT-1`.** Tek bir sentetik TR/TRY siparişinde, ilk paketin kalemleri ile iki yeni pakete dağılan kalemleri karşılaştırır. İlk paket, sonraki `UnPacked` kaydı ve iki yeni paket ayrı gösterilir. Bu, [T09 kısmi iptal provası](trendyol-kismi-iptal-paketi.md) ile aynı işlem değildir.

## Tek komutla prova

```sh
npm run -s trendyol:order-split-check
```

[Sentetik paket](../fixtures/finance/trendyol-order-split) **3 özgün kalem, 9 adet** ile başlar. İki yeni pakette toplam **4 kalem satırı, yine 9 adet** vardır. Paket A ve B, `capture.json` içindeki ilk ve ikinci kimliğe karşılık gelir; ham yanıt sırası farklı olabilir.

| Özgün kalem | İlk adet | Paket A | Paket B |
| --- | ---: | ---: | ---: |
| İlk · ikiye dağıtılan | 4 | 1 | 3 |
| İkinci | 3 | 3 | — |
| Üçüncü | 2 | — | 2 |
| **Toplam** | **9** | **4** | **5** |

`—` o pakete atanan miktar olmadığını gösterir; kayıp kaynağa sıfır yazılmaz. `UnPacked` kaydı örnekte ilk 9 adedi taşımaya devam eder, fakat sadece devreden çıkan paketin durumuna kanıttır. Yeni paketlerin toplamına eklenmez. Aynı `lineId` iki yeni pakette görülebilir; örnekteki 1 ve 3 adet, ayrı paket/kalem çiftleri için ayrı kontrolle doğrulanır. Bu, seri numarasıyla tekil fiziksel ürün takibi değildir.

## Hangi kanıt gerekir?

[Resmî paket bölme akışı](https://developers.trendyol.com/docs/sipari%C5%9F-paketlerini-b%C3%B6lme-splitshipmentpackage) eski paketin `UnPacked` olduğunu, aynı siparişin yeni paket kimliklerinin asenkron oluşabildiğini anlatır. [OMS duyurusu](https://developers.trendyol.com/changelog/changelog) `createdBy: "split"` ile köken `originPackageIds` alanını açıklar. Yalnız `orderNumber`, SKU veya aynı `lineId` ile aidiyet kurulmaz. Bölme belgesinde `UnPacked` ifadesi de geçtiğinden, yeni paketlerin her okumada `Created` olacağı varsayılmaz. Bu dar prova **ikisinin de `Created` olarak görüldüğü tamamlanmış bir sentetik kesimi** kabul eder. Yeni paketlerden biri eksikse veya bu kapsama girmeyen bir durum varsa sonuç incelemeye kalır.

Kendi **sentetik** kopyanız için `npm run -s trendyol:order-split-check -- YEREL_SENTETİK_DİZİN`.

| Belge | Dar yerel kural |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `apiVersion: "v2"`, TR/TRY, `sellerId`, `orderNumber`, `originalPackageId`, ayrı iki `splitPackageIds` ve `captureRef`. Üç paket kimliği farklıdır. `beforeSha256` ve `afterSha256`, iki ham sayfayı ayrı ayrı bağlar. |
| `orders.v2.before.json` | Sayfa `0`, `totalPages: 1`, `totalElements: 1`. Kökeni olmayan ilk `Created` / `order-creation` paketi ve `Created` kalemleri. |
| `orders.v2.after.json` | Sayfa `0`, `totalPages: 1`, `totalElements: 3`. Aynı ilk paket `UnPacked`; iki ayrı yeni paket `Created` / `split`. Her yeni paketin tek `originPackageIds` girdisi tam olarak ilk paket kimliği. Eski paketin kalemleri yeni adet olarak okunmaz. |
| `control.json` | Aynı kapsam ve `captureRef`. `expectedOriginalLineCount` / `expectedOriginalUnitCount`, `expectedPackages[]` içinde paket başına ayrı beklenen kalem/adet ve `expectedLines[]` içinde özgün kalem ile `allocations[]` olarak `(shipmentPackageId, lineId, quantity)` dağılımı. Bu değerler ham yanıttan veya doğrulayıcıdan çıkarılmaz. |

- **Kimlik ve miktar:** Pozitif int64 kimlikler kayıpsız okunur. Her paket aynı satıcı, sipariş ve TR/TRY kapsamını, etkin kalemler de doğru satıcı ve TRY’yi göstermeli. Aynı ilk kalem iki pakete bölünebilir; bu provada paket başına o kalemin en çok bir karşılığı var. Her yeni `(paket, kalem)` çifti tam bir kez bir özgün kaleme bağlanır. Her özgün kalemin dağılımı ilk miktarına, her paketin kalem/adetleri kendi bağımsız kontrolüne uyar. Toplamı değiştirmeyen adet takası, iki kez atama, aykırı paket veya eksik kalem geçmez.
- **Dosya sınırı:** Node.js 22, normal yerel UTF-8. `capture` en çok 4.096 bayt, `control` 64.000, her sayfa 256.000. Her sayfa `size` değeri en az görünen paket sayısı, en çok 200. İlk ve yeni paketlerin her birinde en çok 256 kalem; kalem adedi 1–10.000 tam sayı. Sembolik bağlantı, yeniden yazılmış ham sayfa, URL ve yinelenen JSON anahtarı kabul edilmez. Bağlar otomatik yenilenmez.

## Fiş ve sınırlar

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `counts`, eski/yeni kaynak konumlarıyla `lineage`, `sourceRows` içinde ilk kalem, kontrol ve yeni dağılım konumları. İndeksler sıfır tabanlı. `evidenceSha256` dört dosyayı bağlar. |
| `1` | `blocked`: eksik paket, köken/statü/kapsam uyuşmazlığı veya kalem/adet farkı. `counts: null`; kısmi toplam, iptal çıkarımı veya varsayılan sıfır yok. |
| `2` | `invalid_package` veya yanlış komut: okunamayan/uygunsuz dosya, geçersiz UTF-8/JSON, fazla boyut veya yinelenen anahtar. |

Çıktıda ham kimlik, kişisel veri veya yerel yol yok. Tekrar aynı fişi verir; eski kesime yazılmaz. Hash çekim saati, imza veya sağlayıcı tamlığı kanıtı değildir. `authorizesIntake`, `providerCompletenessProven`, `fulfillmentProven` ve `refundProven` daima `false`. Çok sayfa, zincirli bölme, kısmi iptal ve başka satış modeli bu provanın dışında.

Gerçek doğrulama yetkili önce/sonra dosyaları ile bağımsız paket/kalem/adet kanıtı ister. Prova bölme isteği göndermez; stok, teslimat, iptal, finans veya banka hareketi üretmez. Canlı bağlantı, Supabase, defter ve arayüz değişikliği yok. [Trendyol TR geçişi](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) değişmez.
