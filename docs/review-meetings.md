# İnceleme oturumu · v0.22

**[Oturum listesini aç](/inceleme-oturumu)** · **[Salt okunur örnek](/inceleme-oturumu?id=fd220001-0000-4000-8000-000000000001&demo=1)**. Bu masa, bir inceleme paketindeki dosya ve dayanakları özel alanda gündeme çevirir. Bir oturumun arşivlenmesi muhasebe kapanışı, ödeme teyidi, dosya revizyonu veya elektronik imza değildir.

## Sabit paketten gündem oluşturun

1. Takip Radarında bir inceleme paketi açın. Pakette **Gündem oluştur**’u seçin. Paket Atölyesi’nden **Kaynaktan gündem oluştur**, yalnız ZIP baytları veya üye içerikleri sabit kaynakla eşleşince çıkar. Bu bağlantı yerel ZIP’i göndermez; seçili sürüm ve revizyonlar yetkili kaynaktan yeniden okunur.
2. En çok 12 madde seçin. Bir **dosya** bütünüyle takip edilebilir; bunun için fark kaydı gerekmez. Bir **dayanak maddesi** belirli bir dosya–olay bağıdır. Aynı olay iki dosyada yer alıyorsa iki madde seçilebilir. Tür–kanal–olay kimliği ayrı ayrı korunur. Arama veya sayfa değişince seçimler aynı taslakta kalır; sayfa yenilenince veya çalışma alanı değişince kalmaz.
3. Oturum adını, ilk notu, tüm maddeler için başlangıç takip gününü ve açık onayı girin. Kaydetme sırasında sunucu aynı çalışma alanındaki **sabit paketi yeniden üretir**, paket kimliğini ve seçili bağları doğrular, kaydı tek işlemde oluşturur. Dosya adı, satır, rol veya URL istemciden yetki olarak alınmaz. Paket hedefi eski bir defter kesimi olabilir; yeni aktarımın yapılması sabit paketi değiştirmez.

## Takip ve karar

- Kuyruk açık gündem, gecikmiş, bugün ve sonraki 7 gün sayılarını madde başına verir. Bir oturum hem gecikmiş hem bugün vadeli maddeler içerebilir. Durum, takip günü ve başlık araması ayrı; filtreler URL’de kalır.
- Açık maddeye not ekleyin, tarih değiştirin veya **Kaynak bekle** deyin. Belge gelince **Takibe dön** ya da **Kararı kaydet** işlemini seçin. Karar açık takip gününü kaldırır. Arşivlenmeden önce bir madde yeni gün ve notla yeniden açılabilir. Her hareket kendi gerekçesini ve İstanbul gününe göre geçerli takibini gerektirir. Tarihli yeni hareketler bugün ile sonraki 90 gün arasındadır; günler ilerledikçe mevcut takipler gecikebilir.
- **Oturumu arşivle** yalnız açık madde kalmadığında çalışır; son not ve açık onay ister. Arşiv kalıcı ve salt okunurdur. Yeni takip gerekiyorsa yeni sabit oturum oluşturun. Burada ekip daveti, görev ataması, hatırlatma gönderimi veya dış takvim senkronu yoktur.
- Hareketler gördüğünüz revizyona bağlıdır. Başka sekme arada yazarsa önce günceli okuyun, sonra tekrar onaylayın. Aynı işlem kimliği ve aynı parametrelerin tekrarı ilk makbuzu döndürür; farklı içerik aynı işlem kimliğini kullanamaz. Başka çalışma alanının bağlantısı okuma, çıktı veya yazma yetkisi vermez.

## Revizyon ve dışa aktarma

**Tutanak rN** sabit gündemi, o revizyona kadar olan hareketleri ve tam kaynak bağlantılarını verir. Sonraki not, tarih, kontrol dosyası revizyonu veya defter sürümü bu görünümü değiştirmez. Her dayanak bağlantısı doğru dosya revizyonuna, hedef defter sürümüne, yeni/eski rolüne, sayfaya ve olaya gider.

| Çıktı | İçerik |
| --- | --- |
| TXT tutanak | Paket kimliği ve bağlantısı, sabit gündem/durum, tam hareket ve karar notları. Yalnız yetkililerle paylaşın. |
| Gündem CSV | Tüm maddeler, takip tarihi, dosya ve kaynak referansı. Ekran filtresinden etkilenmez, not içermez; metin hücreleri e-tablo için kaçışlıdır. |
| `.ics` | Sadece açık/tarihli maddeler, tüm gün ve aynı madde için sabit UID; not yok. Arşiv veya karara bağlanan maddeler yeni takvim çıktısına girmez. Dışarıya aktarılmış kopyalar otomatik güncellenmez/silinmez. |

Örnek listede bir takipte, bir arşivde oturum var. **Kasım · Banka ve gider incelemesi**: 4 madde; 1 gecikmiş, 1 bugün, 1 yaklaşan, 1 karara bağlanmış. **Tutanak r1** açıldığında dört maddenin ilk tarihini ve yalnız ilk notu görürsünüz. Örnek okuma ve örnek paket taslağı özel API’ye istek göndermez, kayıt oluşturamaz.

## API, saklama ve geçiş

- `GET /api/workspace/review-meetings`: liste `state,attention,q,page`; detay `id`, isteğe bağlı `revision`. `format=txt|csv|ics` için `id` ve `revision` şart. Özel yanıtlarda `private, no-store`.
- `POST /api/workspace/review-meetings`: aynı kaynak, oturum çerezi, eşleşen `X-Meridian-Workspace`, sınırlı JSON. `create` için `{requestId, action, source:{version,pins,seal}, refs:[{file,event?:{kind,channel,id}}], title, due, note, confirm:true}`. Madde hareketleri için `id,revision,item,action,note,requestId`, tarihlilerde `due`; `archive` için madde numarası olmadan `confirm:true`. Yeni işlem `201`, aynı işlemin tekrarı `200`, revizyon/içerik uyuşmazlığı `409`.
- Şema 8 yalnız `review_meetings`, `review_meeting_items`, `review_meeting_events` tablolarını ve indekslerini ekler. Paket veya ham finans satırı kopyalanmaz; hedef sürüm, dosya revizyonu, olay ve aktör referansları tenant kapsamlıdır. En çok 80 oturum/alan, 12 madde/oturum, 120 revizyon; açık maddelerin kararları ve arşivleme için son revizyonlar ayrılır. Oturumlar ve notlar özel veridir, tarayıcı deposuna yazılmaz. Defter, dosya, radar ve ZIP sözleşmeleri değişmedi.
- Geçiş öncesi yazıcıyı durdurup yedek alın. v0.21, şema 8’i açmaz. Eski uygulamaya dönüş yalnız ayrı bir v7 yedeğine yönlendirilerek yapılabilir; şema 8’e yazılan yeni hareketleri canlıdan silmeyin. `lib/review-meetings.test.ts`, `server/review-meetings.test.ts` ve `server/http.test.ts`: geçiş, iki alan, yinelenen/yarışan komut, arşiv, sabit çıktı ve önceki paket baytlarını kapsar.
