# Trendyol TR · Sipariş kalemi provası (T02)

**Sözleşme: `MERIDIAN-TRENDYOL-ORDER-LINES-1`.** [Sipariş Paketlerini Çekme v2 yanıt biçiminin](https://developers.trendyol.com/docs/sipari%C5%9F-paketlerini-%C3%A7ekme-getshipmentpackages) dar bir denemesi: seçili sentetik TR/TRY hesabının tek özgün ve teslim edilmiş paketi. Amaç sipariş, paket ve kalem kimliğini karıştırmadan **her kalemin adetini** kontrol etmek. Bu, canlı mağaza bağlantısı, sipariş senkronizasyonu veya finans hesabı değil.

## Tek komutla prova

```sh
npm run -s trendyol:order-check
```

[Sentetik paket](../fixtures/finance/trendyol-order-lines) sonucu: `synthetic_pass`, `authorizesIntake: false`, **1 paket, 2 sipariş kalemi, toplam 5 adet**. Ayrı kontrol dosyası iki kalem için **2** ve **3** adedi kendi `lineId`’leriyle, ters sırada belirtir. Kontrol çıktıdan üretilmez. Adetler yer değiştirip toplam yine 5 olsa da sonuç bloke olur. Bu sayı **kaynak paketin adedi**; iptal/iade sonrası net satış veya güncel stok değildir.

Kopyaladığınız sentetik paketi değiştirmeden okumak için `npm run -s trendyol:order-check -- YEREL_SENTETİK_DİZİN`. Komut URL, API anahtarı ya da gerçek müşteri dosyasıyla kullanılmaz.

## Girdi ve kapsam

| Belge | Yerel kabul kuralı |
| --- | --- |
| `capture.json` | Beklenen `rules`, `synthetic: true`, `apiVersion: "v2"`, `market: "TR"`, `currency: "TRY"` ve açık `sellerId`, `orderNumber`, `shipmentPackageId`. Gerçek istek, satıcı sahipliği veya izin kanıtı değil. |
| `orders.v2.json` | Sayfa 0, `totalPages: 1`, `totalElements: 1`, `size` 1–200, tek `content` paketi. Paket `supplierId` ile seçili hesaba, `orderNumber` ve `shipmentPackageId` ile seçili sipariş/pakete bağlanır. Bir `id` alanı da varsa paket kimliğiyle çatışamaz; `shipmentPackageId` yerine kullanılamaz. |
| `control.json` | Aynı kapsam, `expectedLineCount`, `expectedUnitCount` ve her kalem için `expectedLines: [{lineId, quantity}]`. Eksik, bilinmeyen, yinelenen veya adet farkı olan kalem kabul edilmez. Toplam, kontrolün kendi kalem adetleriyle de tutmalı. |

- **Hesap, pazar ve para:** Paket ve satır TRY, paketin satış ülkesi TR olmalı. `supplierId` ve satır `sellerId` ayrı kaynak alanlarıdır. Bu tek hesaplı modelde ikisi de seçili satıcıyla aynı olmalı; biri yoksa diğerinden çıkarılmaz. Bu kural farklı Trendyol satış modellerinin aynı hesap yapısına sahip olduğu anlamına gelmez.
- **Sınırlı yaşam döngüsü:** `createdBy: "order-creation"`, köken paket bağlantısı yok, paket ve kalem `Delivered`. Bekleyen, bölünen, kısmi iptalden oluşan, başka satıcıya yönlendirilen ve ihracat paketleri bu denemeye girmez. Çok sayfa veya birden çok paket geçmez; kaynak geçmişinin tam olduğu iddia edilmez.
- **Ayrı kimlikler ve adetler:** Pozitif int64 kimlikler Node.js 22 ile kayıpsız metin kalır. Birbirine bitişik iki büyük `lineId` ayrı. `discountDetails[].lineItemId`, SKU, barkod ya da satır konumu `lineId` yerine geçmez. En çok 256 kalem; adet kalem başına 1–10.000 tam sayı. Fiyat, indirim, vergi, müşteri ve kargo alanları doğrulanmaz veya fişe yazılmaz.
- **Dosya sınırı:** UTF-8 ve normal yerel dosya. Sırasıyla 4.096, 256.000 ve 32.000 bayt. Bozuk JSON ve yinelenen alan adları (kaçışla yazılmış eşdeğer adlar dahil) kabul edilmez. Sembolik bağlantı okunmaz.

### Ekstre ile sınır

[T01 satış ekstresi](trendyol-satis-ekstresi.md) örneğindeki bir satır aynı **satıcı + sipariş + paket** referansına sahip. T02 o sentetik paketin iki kalemini dosyadan doğrular; T01 satırının hangisine ait olduğunu göstermez. Bir ekstre tutarını kalemlere bölmez, bankada para olduğunu veya sipariş kârlılığını söylemez. Paket bölünmesi, iade ve kesinti için ayrı kaynak kanıtı gerekir. [T09](trendyol-kismi-iptal-paketi.md) kısmi iptal sonrası yeni paketi ayrı bir sentetik provada kontrol eder; T02 fişi değişmez.

## Fiş

| Çıkış | Sonuç |
| --- | --- |
| `0` | `synthetic_pass`: bağımsız kalem/adet kontrolü tutar. `sourceRows` sıfır tabanlı `contentIndex` ve `lineIndex` ile belgede kalemi gösterir. `evidenceSha256` üç okunan dosyayı bağlar, sağlayıcı imzası değil. |
| `1` | `blocked`: hesap, kapsam, sayfa, kalem veya adet uyuşmazlığı. `counts: null`, ham satır yok. |
| `2` | `invalid_package` veya geçersiz komut: okunamayan, uygunsuz veya hatalı belge. |

Fişte kimlik, müşteri bilgisi, ham satır veya yerel dosya yolu yazılmaz. Ağ, Trendyol kimlik bilgisi, Supabase/PostgreSQL, defter veya önizleme yazımı yok. [Trendyol TR geçiş koşulu](gelistirme-plani.md#trendyol-tr-ne-zaman-tamam) ve [9/9 yayın koşulu](ticari-urun-plani.md#v1-yayın-kapısı) bu provayla karşılanmaz; gerçek destek ilan edilmez.
