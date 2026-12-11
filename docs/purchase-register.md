# Tedarik defteri · v0.6 pilot

`PURCHASE-JOURNAL-1` · `/tedarik-defteri`

Tedarik defteri, etkin stok kesimindeki kayıtlı alım planından başlar. **Fonlanan adet ve kayıtlı birim maliyet**, plan kimliği, stok kesimi ve plan özetiyle birlikte sabitlenir. Planın bütçesi bir senaryo sınırıdır; çalışma alanı genelinde harcama yetkisi veya taslakların toplam nakit taahhüdü değildir. Taslak, tedarikçiye gönderilmiş sipariş ya da tahakkuk değildir. Her kayıt tek tedarikçiye aittir.

## Örnek ve özel alan yürüyüşü

- Örnek kesim **26 Kasım 2026**: `Kuzey Ambalaj` için `SKU-101`, **36 planlanan − 12 teslim − 0 iptal = 24 açık**; ilk ve son vade **22 Kasım**, gecikmiş açık maliyet **₺5.400**. **Yeni vade ve iptal** kesiminde son vade **1 Aralık** olur, ilk vade değişmez ve 6 iptal sonrası **18 açık / ₺4.050** kalır. **3 Aralık** kapanışında 30 teslimin 12’si ilk vadeyi karşılar; 6 iptal teslim sayılmaz. Örnek hareketler özel alana yazılmaz.
- Özel test alanında [Stok planlayıcı](operations-and-stock.md) yürüyüşüyle örnek stok kesimini yükleyip fonlanan planı kaydedin. Planda **Tedarik taslağı aç → Kalemleri seç**. `SKU-101` seçin, kod/tedarikçi/not yazın, **Taslağı oluştur**. Taslakta teyitli açık adet sıfırdır.
- Belge geldiğinde **Teyidi kaydet** ile işlem günü, ilk teyitli geliş günü ve teyit referansını girin. Kısmi irsaliye için **Teslim al**, farklı vade için **Teslim gününü değiştir**, vazgeçilen açık miktar için **Açık adet iptali** kullanın. Teyitsiz taslak **Taslağı geri çek** ile kapanır. Kapalı kayda hareket eklenmez. Aynı günü kullanan hareketler sürüm sırasıyla uygulanır.
- **Gösterilen sürüm** ile geçmişe, **Kalem CSV** ve **Hareket CSV** ile o sürüme bağlı kanıta dönün. Siparişin değişmesi önceki CSV’leri değiştirmez. **Tedarikçi karnesi** kod başına teyitli siparişleri, ilk vadeyi karşılayan / alınan adedi, iptal ve açık adetleri gösterir. Teslim edilmemiş miktar zamanında teslim oranını yapay olarak değiştirmez; geciken açık ayrı bir sayıdır.

## Stok kesimi ve Operasyon merkezi

**Stok planlayıcı → Açık geliş kaynağı** için **CSV (isteğe bağlı)** ya da **Tedarik defteri** seçin. Bu kaynaklar birleştirilmez. Kendi dışında da açık alımı olan satıcı, tek kaynağa eksiksiz konsolidasyon yapmadan defterin tam kapsam sağladığını varsaymamalı.

- Kesim gün sonudur: `hareket günü ≤ stok kesimi`. Kesime kadar teyidi, teslimi ve iptali işleyin; kesimden sonraki belgeler geçmiş kesimin açık adedini geriye doğru değiştirmez. Belge sonradan girilse bile etkin tarih kesimdeyse yeni ön izlemeyi etkiler. Teslim edilen miktarın eldeki stok olup olmadığı **ayrı stok sayımına** bağlıdır. Aynı gün içinde işlem sırasını/depoyu ayırmak bu pilotun kapsamı değildir.
- Sadece belgeli teyit + pozitif açık adet + kesimdeki SKU planlayıcıya gider. Kapsam dışı SKU kalemleri sayılır; sıfır kayıt geçerlidir. Kesim günü ve öncesinde vadeli açık geliş motorun gecikme uyarısında kalır, ileri stok projeksiyonuna eklenmez. Defterdeki canlı gecikme son teyitli vade bugünden **önceyse** oluşur; bugünkü vade için gün henüz bitmemiş olabilir.
- **Plan makbuzu** oluşturulan CSV özetini, defter kurallarını, kesim ve dayanak özetini, pozitif açık adet üreten (kapsam dışı kalanlar dahil) sipariş sürümlerini gösterir. **Açık geliş CSV**, etkin kesimde o anda yeniden hesaplanan aynı şablondur. Kayıtlı planın CSV’si sabittir; planlayıcıya yüklenen manuel CSV’nin biçimi değişmedi. Defter kaynaklı plan CSV’sinde `inbound_source,inbound_cut,inbound_csv_sha256,inbound_evidence_sha256,inbound_excluded_lines` ayrıca bulunur.
- Kaydetmeden önce aynı kesim ve sürümler yeniden kontrol edilir. Aynı normalleştirilmiş CSV girdisi ve defter girdisi A/B’de karşılaştırılabilir, ama farklı dayanaklar birbirinin kayıt makbuzu olmaz. Defter değişikliği geçmiş planı düzenlemez. Etkin kesimdeki kayıtlı defter dayanağı artık eşleşmiyorsa plan **arşiv** olur: yeniden hesaplamadan yeni taslak veya güncel stok bulgusu üretmez.
- **Operasyon merkezi → Tedarik** gecikmiş teyitli açık kalemleri gösterir. Satır kapanınca bulgu güncel kontrolden düşer; karar, not ve karar anındaki sipariş sürümü kalır. Aynı defter kaynaklı plan için eski stok gecikme uyarısı ikinci bir operasyon kaydı olarak üretilmez. Nakit takvimindeki plan sepeti hâlâ bir **varsayım**; tedarik hareketlerinden ödeme yaratılmaz veya nakit takibi değiştirilmez.

## Sınırlar ve doğrulama

İşlem günleri İstanbul iş gününe göre gelecekte olamaz; ilk hareket kaynak kesiminden önce, sonraki hareketler son etkin günden önce olamaz. İrsaliye eki saklanmaz: referans ve tek satır not (4–300 karakter) istenir. Aynı belge türü/SKU/referans bir siparişte tekrarlanamaz; ilk teyit referansı tedarikçi kodu başına tektir. Çalışma alanı kilidi ve beklenen sipariş sürümü eşzamanlı eklemeyi korur. UUID ile aynı komut tekrarlandığında ikinci kayıt yazılmaz; farklı komutla aynı UUID çakışır. Geçmiş hareket silme, iade ve belge düzeltme iş akışları yoktur.

Bir SKU için açık sipariş veya taslak varken ikinci taslak açılamaz. Geri çekilmemiş bir SKU aynı stok kesiminde ikinci kez fonlanan taslağa alınamaz. Teslim günü kadar eski bir sayım da yeni alım için yeterli değildir. Bu muhafazakâr kural, aynı SKU’yu çok tedarikçiye bölme veya tek siparişte birden çok kalan vade ihtiyacını desteklemez. Pilot sınırları **160 sipariş/alan**, **60 kalem/sipariş**, **999.999 adet/kalem**, **360 hareket/sipariş**, **12.000 hareket/alan**. Maliyetler plan günündeki kayıtlı TRY birim maliyetidir; fatura tutarı/ödenecek borç değildir.

```sh
npx tsx --test lib/purchases.test.ts server/purchases.test.ts
# Gerçek PostgreSQL bağlantısı da kullanılacaksa, yalnız test DB'sine işaret eden MERIDIAN_TEST_DATABASE_URL ile npm test.
```

Sentetik kontroller, açık adet ve vade korunumu, yinelenen belge/komut, yarış, tenant izolasyonu, sürüm sabitliği ve dolu v4 → v5 göçüne bakar. Üretimden önce tek satıcıda bağımsız stok sayımı, teyit/irsaliye/iptal belgeleri ve kesim başına açık adet toplamlarıyla karşılaştırın. Stok/finans sistemine otomatik yazma, faturalama, sipariş iletimi ve ödeme yoktur. Önizlemeye gerçek tedarikçi verisi yüklemeyin.
