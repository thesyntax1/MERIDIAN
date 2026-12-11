# Trendyol TR · Kısmi iptal sonrası yeni paket (T09)

**Sözleşme: `MERIDIAN-TRENDYOL-ORDER-CANCEL-1`.** Tek bir sentetik TR/TRY siparişi için kısmi iptal öncesindeki sipariş paketini, sonraki okumada görünen `Cancelled` kaydını ve onun yerine oluşan tek paketi ayırır. Kapanışa bakan kişi ilk adedi, yeni pakette kalan adedi ve kalem bazında bağımsız kontrolle doğrulanan iptal adedini ayrı görür.

## Tek komutla prova

```sh
npm run -s trendyol:order-cancel-check
```

[Sentetik paket](../fixtures/finance/trendyol-order-cancel) için şu miktarlar doğrulanır. Satırlar ilk okumadaki kalem sırasındadır; yeni paket ve kontrol dosyasında sıra farklıdır.

| Özgün kalem | İlk adet | Yeni pakette kalan | İptal |
| --- | ---: | ---: | ---: |
| İlk kalem · kısmi iptal | 3 | 2 | 1 |
| İkinci kalem · tamamı iptal | 2 | 0 | 2 |
| Üçüncü kalem · değişmedi | 3 | 3 | 0 |
| **Toplam** | **8** | **5** | **3** |

İlk okuma **1 paket / 3 kalem**. İkinci okumada eski paketin bir `Cancelled` kaydı ve açık köken bağıyla **1 yeni paket / 2 kalem** var. Eski paketin `Cancelled` kaydı örnekte ilk 8 adedi taşımaya devam eder; **8 iptal değildir** ve yeni paketin 5 adedine eklenmez. Tamamen iptal edilen ikinci kalemin sıfırı, kaynağının kaybolduğu varsayımı değil, ayrı kontrolün açık beyanıdır.

## Kaynak ve kontrol

[Trendyol Sipariş Paketleri v2 belgesine](https://developers.trendyol.com/docs/sipari%C5%9F-paketlerini-%C3%A7ekme-getshipmentpackages) göre bir paket içi kısmi iptalde `orderNumber` aynı kalabilir ve yeni paket kimliği oluşur. [Resmî duyurularda](https://developers.trendyol.com/changelog/changelog) önceki paketin `Cancelled` olabildiği, kısmi iptalden oluşan yeni paketin `createdBy: "cancel"` taşıdığı ve `originPackageIds` alanının ilk paketi işaret ettiği açıklanır. `createdBy: "split"` ile [normal paket bölme](trendyol-iptalsiz-paket-bolunmesi.md) **ayrı** senaryo. Belgeler, paket değişiminden önce ve sonra her kalemin `lineId` eşitliğini veya bu örnekteki adet dağılımını garanti etmez.

Yerel kopya için `npm run -s trendyol:order-cancel-check -- YEREL_SENTETİK_DİZİN`.

| Belge | Dar yerel kural |
| --- | --- |
| `capture.json` | `rules`, `synthetic: true`, `apiVersion: "v2"`, TR/TRY, satıcı ve sipariş kimliği, özgün ve yeni paket kimlikleri ve `captureRef`. `beforeSha256` ve `afterSha256` ham iki sayfanın UTF-8 baytlarını ayrı bağlar. Bağlar doğrulayıcı tarafından yenilenmez. |
| `orders.v2.before.json` | Sayfa `0`, `totalPages: 1`, `totalElements: 1`. `Created` / `order-creation` durumundaki ilk paket; köken bağı yok. Bu paketin `Created` kalemleri ilk adet için dayanak. |
| `orders.v2.after.json` | Sayfa `0`, `totalPages: 1`, `totalElements: 2`. İlk paket aynı kimlikle `Cancelled`; yalnız durumu ve paket kimliği kullanılır, `lines` alanı iptal adedine dayanak değildir. Yeni paket farklı kimlikle `Created`, `createdBy: "cancel"`, `originPackageIds` içinde yalnızca ilk paket. Yeni paketin `Created` kalemleri kalan adet için dayanak. |
| `control.json` | Aynı kapsam ve `captureRef`; ayrı beyan edilen ilk/yeni kalem sayıları ve ilk/kalan/iptal toplamları. `expectedLines[]`: `originalLineId`, `originalQuantity`, `remainingQuantity`, `cancelledQuantity` ve `replacementLineId`. Bu örneğin kontrolü ham sayfaların veya doğrulayıcının çıktısından üretilmez. |

- **Kimlik:** Pozitif int64 değerler kayıpsız okunur. Paket `supplierId`, sipariş, `shipmentPackageId`, ülke TR ve para TRY ile doğrulanır; ilk/yeni kaynak kaleminin de `sellerId` ve TRY kanıtı olmalı. Varsa eski `id` ve `status` alanları, v2 kimliği veya paket durumuyla çakışamaz. Aynı `orderNumber` tek başına köken bağı değil.
- **Adet ve aidiyet:** Her özgün kalem bir defa kontrol edilir. `originalQuantity = remainingQuantity + cancelledQuantity`, kalan pozitifse kanıtlanan yeni kalem kimliği benzersiz olmalı; kalan `0` ise `replacementLineId: null` açıkça yazılmalı. İlk ve yeni dosyada tüm etkin kalemler birebir kontrol edilir. Aynı SKU, barkod, sıra, miktar veya aynı görünen `lineId`, kontrol çiftinin yerine geçemez. Toplamı bozmayan kalem-adet takası da bloke olur.
- **Sınır:** Bu prova bir özgün paketten tek doğrudan yeni pakete geçiş içindir. Tam iptal, normal paket bölme, transfer, çok sayfalı veya zincirli geçmiş buradan kabul edilmez. Her sayfa en çok 256.000 bayt, `capture` 4.096, `control` 64.000; ilk ve yeni paket başına en çok 256 kalem, kalem başına 1–10.000 tam adet. Node.js 22, normal UTF-8 dosya; sembolik bağlantı, URL, çift JSON anahtarı kabul edilmez.

## Fiş ve kanıt sınırı

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: `counts`, `lineage` ve `sourceRows`. Paket ve kalem konumları sıfır tabanlıdır; `controlIndex`, `expectedLines` içindeki ayrı kontrolü gösterir. `evidenceSha256` dört okunan dosyayı bağlar. |
| `1` | `blocked`: kapsam, sayfa, köken, durum, kimlik, kalem veya miktar uyuşmazlığı. `counts: null`; kısmi toplam veya varsayılan sıfır yok. |
| `2` | `invalid_package` veya yanlış komut: okunamayan/uygun türde olmayan dosya, bozuk UTF-8/JSON, yinelenen anahtar veya dosya sınırı. |

Fiş ham kimlikleri, kişisel veriyi ve yerel yolu yazmaz. Tekrar çalıştırmak aynı fişi verir; ilk dosya veya mevcut [T02 fişi](trendyol-siparis-kalemi.md) değişmez. Yerel hash sağlayıcı imzası, çekim zamanı veya tamlık kanıtı değildir. `authorizesIntake`, `providerCompletenessProven`, `fulfillmentProven` ve `refundProven` daima `false`.

**Gerçek kabul için** yetkili aynı siparişin önce/sonra örnekleri ve satıcıdan bağımsız kalem/adet dayanağı gerekir. Bu prova stok, kargo işlemi, müşteri iadesi, ücret, defter veya banka hareketi üretmez. Ağ, Supabase veya arayüz değişikliği yok. [Trendyol TR geçişi](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın kapısı](ticari-urun-plani.md#v1-yayın-kapısı) aynıdır.
