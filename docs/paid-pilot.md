# MERIDIAN · İlk ücretli satıcı pilotu

**Satılacak iş — Üç Hakediş Kapanış Pilotu:** tek bir Trendyol mağazasında, seçili üç hakediş için **beklenen tutar, platform ekstresi ve bağımsız banka kaydının dayanaklı karşılaştırması**. Hangi farkı kimin hangi satırla araştıracağını ve nasıl kapatacağını teslim edin. Bu bir inceleme hizmetidir; net kâr hesabı, self-servis abonelik, otomatik veri bağlantısı veya geri kazanım garantisi değildir.

Bu teklif **Trendyol TR / TRY** ile sınırlı. [Çok kanallı ticari ürün hedefleri](kanal-entegrasyonlari.md) bu teklifin teslimine, fiyatına veya erişimine dahil değildir.

## Görüşmeye çıkmadan önce

1. **Hedef müşteri:** hakedişi düzenli kontrol eden, iade/kesinti yüzünden Excel’de zaman harcayan ve banka hareketini bağımsız belgeleyebilen mağaza sahibi veya finans sorumlusu. Örnek üç hakediş için veriyi sağlayamıyorsa, eksikliği yazın; tam mutabakat vaat etmeyin.
2. **Teklif sayfası:** kendi HTTPS kurulumunuzda `/pilot` sayfasını paylaşın; `/pilot/teklif` bir A4 teklif taslağı. `MERIDIAN_PILOT_CONTACT_EMAIL` değerine yayınlamaya yetkili olduğunuz iş adresini verip sunucuyu yeniden başlatın. Ayar yoksa gönderim kapalı, taslak kopyalanabilir. Ayar varsa ziyaretçinin e-posta uygulaması açılır; kendi başına mesaj göndermez, randevu ayarlamaz veya başvuru depolamaz. Test adresini canlıya koymayın.
3. **Demo (gerçek veri olmadan):** `/pilot#ornek-kapanis` → üç sentetik vaka → örnek CSV. Ayrı ana uygulama yürüyüşü: `/kar-denetimi?demo=1` → ilk ekstre dayanağı → **Ürün** filtresi → `SKU-T05` kaynak hareketleri → **Örnek takibi aç** → CSV. Görüşmede kâra, ekstreye ve bankaya ait üç tutarı toplamayın. Örnek tutarlar bir satış referansı veya gerçek kazanım değildir.
4. **Ücret:** üç hakediş, tek para birimi, bir ilk teslim ve bir takip kesimi için **sabit yazılı teklif**. Alt sınırı `[(normalleştirme + inceleme + görüşme + destek saatleri) × kendi saat maliyetiniz + pilot başına sabit gider] / (1 − hedef brüt marj)` ile hesaplayın. Örneğin tamamen varsayımsal **8 saat × ₺600 + ₺1.200** maliyet ve **%40** hedef marj → vergi hariç **₺10.000** fiyat tabanı. Satış hazırlığında ilk standart teklif denemesi bu tutardır; piyasa fiyatı veya gerçekleşmiş satış değildir. Gerçek saat/maliyet, tekrar iş ve müşteri istekliliğine göre yeniden hesaplanır. Kapsam büyürse ayrı ücret teklif edin. Ödeme ve faturalama kendi yetkili işletme akışınızda yapılır. [Mesaj, yürüyüş ve ilk hafta hazırlığı](pilot-satis-baslangic.md).

### İlk mesaj şablonu

> Merhaba, Trendyol ekstre ve banka kayıtlarını siparişlere bağlayan üç hakedişlik bir inceleme sunuyorum. Farkın iade, kesinti, zamanlama veya eksik belge kaynaklı olup olmadığını satıra kadar birlikte kontrol ediyoruz. Çıktı: sürümü sabit denetim, kaynaklı inceleme listesi ve bir takip kesimi. Örneği [pilot sayfasında] görebilirsiniz. Uygunsa 20 dakikada kapsamı ve sabit ücreti netleştirelim. İlk görüşme öncesi belge, banka kaydı veya erişim bilgisi göndermeniz gerekmiyor.

Bunu ürünle gerçekten ilgili ve iletişimine izinli kişiler için kişiselleştirin; otomatik toplu gönderim yok. **İlk ay deneme hedefi:** 60 araştırılmış aday → 12 keşif → 4–6 yazılı teklif → 2 tahsil edilmiş pilot; otomasyondan önce iki işletmede ikinci kapanış ödemesi. Bunlar plan hedefi, elde edilen sonuç değildir. Her görüşmede şimdiki manuel süreyi, veri hazırlama yükünü, karar yetkilisini ve ödeme isteğini not edin.

## Yazılı teklif ve teslim sırası

| Adım | İş ve kabul noktası |
| --- | --- |
| **Teklif** | Satıcı, TRY, 2 banka kaydı bulunan + 1 bankada bekleyen hakediş, işlem aralığı/kesim, kapsamdaki dosyalar, iş sahibi ve ücret. Öneri: veri kabulünden sonra 14 gün içinde ilk teslim ve bir takip görüşmesi. Ek mağaza ve ham API entegrasyonu kapsam dışı. |
| **Yetki ve kaynak** | Tarafların veri kullanım yetkisi, aktarım/erişim ve saklama süresi yazılı. Gerçek veri Arena önizlemesine, ilk e-postaya, Git’e veya sohbete girmez. Ayrı, erişim kısıtlı HTTPS/Pg pilot ortamı, yedek/geri yükleme denemesi ve silme planı olmadan gerçek veri almayın. Yalnız gerekli alanları saklayın; banka/kimlik bilgilerini maskeleyin. |
| **Bağımsız kabul** | [TRY-SELLER-1 kılavuzu](seller-acceptance.md): orijinal ekstreden ve bağımsız bankadan kontrol toplamları; PAID → yalnız ekstre. Normalleştirilmiş CSV ve gerçek belge eşleşmesi kontrol edilir. Çevrimdışı doğrulayıcı çıktısı hazır olsa bile asıl kayıtları insan onaylar. Geçmeyen kontrolü başarılı teslim gibi göstermeyin. |
| **İlk teslim** | Özel Finans defteri → paketi **doğrula ve kaydet** → **Bu kesimde kâr denetimi** → Trendyol + dönem + vN → **Kesimi sabitle** (bağlantıda kapsam zaten varsa tekrar gerekmez). **Tümü** CSV’sinden seçili üç hakedişin özeti, dayanakları ve veri boşluklarını çıkarın; kapsam dışı ürün/kâr görünümünü teslim diye göndermeyin. Hakediş kaydında satır + dosya ve sonraki adım. [Sentetik teslim örneği](pilot-ornek-kapanis.md). 3 hakediş sınırı için yalnız teklif kapsamındaki normalleştirilmiş hareketleri kabul edin; denetim ekranı seçili dönemdeki tüm hakedişleri okur, 3’e kesmez. |
| **Takip teslimi** | Yeni kayıt ayrı sürüme eklenir. İlk sürüm ve ilk günle **Tahsilatı kıyasla**; ekstre değiştiyse ya da eski tarihli banka satırı sonradan eklendiyse ayrı manuel inceleme. Her vaka için sorumlu, karar, son tarih ve kapanış belgesi. İlki ve sonuncusu ayrı URL/CSV olarak kalır. Operasyon merkeziyle eşleşen finans bulgularında durum/not saklanabilir; diğer vakalar teslim listesindedir. |
| **Yenileme veya dur** | Satıcıyla son görüşmede teslim doğruluğu, zaman, maliyet ve yeniden ödeme isteğini doğrulayın. Kanıtlanmış tekrar ihtiyaç yoksa abonelik/entegrasyon yapmayın. Varsa haftalık/aylık aynı kapsama ayrı fiyat verin. |

## Sonuç kaydı (müşteri verisini koruyan ayrı bir dosyada)

| Vaka / tür | İlk kesim ve dayanak | Sorumlu / işlem / son tarih | Son kesim ve belge | Durum ve ölçüm |
| --- | --- | --- | --- | --- |
| İç referans / SKU, ekstre, banka, boşluk | vN, tarih, ilgili dosya/satır | Karar ve kim takip edecek | vM, tarih, satır veya belge referansı | açık / veri bekliyor / belgeli kapanış |

Pilot sonunda ayrı ayrı kaydedin:

- **Satış:** teklif, tahsil edilmiş ücret, harcanan saat, doğrudan maliyet, tekrar teklif kararı. Teklif ≠ gelir; gelir ≠ kâr.
- **Teslim performansı:** bağımsız kontrol adedi, sebebi belgelenen / açık kalan vaka sayısı ve süre. Aynı iş için eski ve yeni inceleme sürelerini gerçekten ölçmeden “zaman tasarrufu” yazmayın.
- **Finans etkisi:** ilk ve son banka neti, yeni tarihli hareketler ve belge/karar. Bankaya gelen para, satıcının zaten alacağı ödeme olabilir. Doğrulanmış düzeltmeyi ancak bağımsız karşı kayıtla not edin; bu bile otomatik olarak ürünün sebep olduğu kazanım değildir. SKU geçmiş dönem sonucu kâr artışı tahmini değildir.

Teknik çalışma, sabit kesim ve CSV ayrıntıları: [Kâr denetimi](profit-audit.md).
