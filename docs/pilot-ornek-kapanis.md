# MERIDIAN · Üç hakediş örnek teslimi

**SENTETİK · İlk kesim: 17 Kasım 2026 sonu · Kapsam: 6–17 Kasım 2026, tek Trendyol mağazası, TRY.** Tutarlar uydurma kaynaklardan üretilmiştir; müşteri referansı, resmî denetim raporu, doğrulanmış hata veya geri kazanım değildir.

**Karar:** `TY-1114-A` iki ayrı farkla incelemede. `TY-1116-B` tutarda eşit ama iki satırı incelemede. `TY-1117-C` bağımsız banka kaydı gelene kadar açık. Bu üç durum birbirinin yerine kullanılamaz.

| Hakediş | Beklenen | Trendyol ekstresi | Bağımsız banka | Ekstre − beklenen | Banka − ekstre |
| --- | ---: | ---: | ---: | ---: | ---: |
| `TY-1114-A` | ₺813,25 | ₺796,35 | ₺792,35 | −₺16,90 | −₺4,00 |
| `TY-1116-B` | ₺460,00 | ₺460,00 | ₺460,00 | ₺0,00 | ₺0,00 |
| `TY-1117-C` | ₺150,00 | ₺150,00 | **Kayıt yok** | ₺0,00 | **Bilinmiyor** |

“Beklenen” kaynak satış/iade/kesinti dağıtımının netidir; “ekstre” pazaryerinin bildirdiği net; “banka” ayrı kayıtta görülen tutardır. Bu sütunları toplamayın. CSV’de tam sayı kuruş kullanılır; bekleyen bankanın hücreleri boştur, sıfır değildir.

## İnceleme ve takip devri

Aşağıdaki sorumlular **örnek roller**, takip kesimi ise **19 Kasım 2026 için sentetik plan**. Yeni belge veya başarılı takip teslimi varsayılmadı.

| Hakediş / bulgu | Kanıt | Sorumlu ve bir sonraki kontrol |
| --- | --- | --- |
| A · −₺12,00 iade farkı | `allocations.csv:4` `A-03` **−₺140,25**, `statement.csv:4` `ST-03` **−₺152,25**, `refunds.csv:2` `R-01`. | E-ticaret operasyonu, iade kaydı ile kesintiyi karşılaştırır; sebep doğrulanana kadar yalnız belgelenen fark. |
| A · −₺0,01 komisyon farkı | `allocations.csv:5` `A-04`, `statement.csv:5` `ST-04`, `charges.csv:8` `F-01`. | Finans, komisyon dayanağını teyit eder; eldeki kayıt “yuvarlama” demek için yeterli değil. |
| A · −₺4,89 bağlantısız ekstre | `statement.csv:7` `ST-06`; kaynak bağlantısı eksik. | Mağaza yetkilisi ek kalem belgesini arar; dayanak yoksa açık kalır. |
| A · −₺4,00 ayrı banka farkı | `transfers.csv:2–3` `BK-01` ₺500,00 + `BK-02` ₺292,35. Ekstre ₺796,35. | Banka yetkilisi ilgili satırları bağımsız asıl kayıtla kontrol eder. Banka masrafı olarak işaretlenmez. |
| B · −₺2,00 ve +₺2,00 | `statement.csv:8–9` `ST-07` ve `ST-08`, `allocations.csv:7–9`; banka `transfers.csv:4` `BK-03`. | Finans, iki satırı ayrı teyit eder. Eşit toplam satır bulgularını kapatmaz. |
| C · Banka kanıtı bekliyor | `statement.csv:13–15`, `payment-order.json` sayfa 0 `PAID` ₺150,00. `transfers.csv` kesiminde C için satır yok. | Banka yetkilisi bir sonraki kesimi kontrol eder. Yeni kayıt gelirse tarih ve referansla ayrı teslim edilir; gelmezse açık. |

## Örneği yeniden üretme

Tarayıcıda `/pilot#ornek-kapanis`, toplam dosyası `/pilot/ornek`. Yerel doğrulama için [satıcı kabul kılavuzundan](seller-acceptance.md) sentetik paketi yeni bir dizine çıkarın. `TRY-SELLER-1` sonucu: `synthetic_pass`; 55 olay, 29 bağımsız kontrol (kontrol farkı yok), 7 inceleme maddesi, yeniden alımda 0 yeni / 55 tekrar. **Kontrol toplamlarının tutması, bütün işlerin kapandığı anlamına gelmez.**

Sentetik kaynak parmak izi: `51ca776b53272f5d2e13b1cbb8421ca27fedf5b941408db4639f278f2c4f605b`. İlk kesim korunur; C için yeni kayıt örnekte yoktur. Dönemsel kâr veya “kurtarılan para” bu teslimin metriği değildir.
