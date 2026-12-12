# MERIDIAN · Universal Integration Engine ve Universal Data Model

**Durum:** Sağlayıcıdan bağımsız engine’in ardından Sprint 2 kalıcı store dilimi eklendi: additive PostgreSQL schema v12 ve transactional `PostgresIntegrationSyncStore`. Credential vault, authorization workflow, sync API/worker ve gerçek adaptör hâlâ yoktur. Katalogdaki hiçbir hedef `CONNECTED` ya da `FULLY SUPPORTED` sayılmaz.

## 1. Çok platform mimarisine uygunluk

Kod tabanı modüler monolit düzeninde: `lib/` saf iş kuralları ve normalleştiriciler; `server/` oturum, çalışma alanı kapsamlı SQL ve iş servisleri; `app/` Next.js arayüzü/API uçları. Bu mevcut sınır, sağlayıcı kodunu para hesabından ayırmak ve küçük dilimlerle ilerlemek için uygundur. Eski TRY ledger’ı büyük bir refactor’a sokmak gerekmez.

Engine arayüzünün yanında Sprint 2’de `PostgresIntegrationSyncStore` ve schema v12 eklendi; store connection metadata, run/retry state, checkpoint CAS, idempotent normalized rows ve record history’yi kalıcılaştırır. Store henüz auth/API/worker akışına bağlanmamıştır. Queue/outbox, credential vault, adapter HTTP katmanı, webhook receiver ve sync route yoktur. `AdapterRegistry` açıkça oluşturulur; platform kataloğu connector registry’si değildir.

**Karar:** Mimari çok platforma *uyarlanabilir*; mevcut uygulama henüz çok platform entegrasyon ürünü *değildir*. Her hedef için ayrı pazar, kaynak türü, izin ve alan kapsamı doğrulanmalıdır.

## 2. Mevcut veri modelindeki boşluklar

- `lib/commerce.ts` eski performans ekranında sabit `Trendyol`, `Hepsiburada`, `Web mağazası` etiketleri ve TRY kuruşlu toplamlar kullanır.
- `lib/ledger/model.ts` olay temelli ama v11 şeması `sale/refund/charge/allocation/statement/transfer`, üç sabit kanal ve TRY kuruş odaklı defterdir. Bu sözleşmeyi doğrudan çoklu para/sağlayıcıya genişletmek geçmiş raporları ve migration riskini artırır.
- `lib/source-intake/model.ts` workspace/store/target/market/account kapsamı, kaynak satırı ve para birimi taşıyabilir; fakat bu çevrimdışı CSV paketidir, API senkronizasyonu değildir.
- `lib/source-intake/hepsiburada-tr.ts` sentetik ortak-normalize Hepsiburada verisini sınar; ham Hepsiburada alan eşleyicisi değildir.
- `lib/ledger/trendyol.ts` dar Trendyol `payment-order` JSON örneğini yerelde okuyup karşılaştırır; kimlik bilgisi kullanmaz ve ağa bağlanmaz.
- Legacy TRY ledger v11 olarak korunur. Additive schema v12; workspace-scoped connection metadata, sync run/retry history, checkpoint ve idempotent universal-record/current+history tablolarını ekler. v13 yalnız integration history için tam-scope FK ve UPDATE/DELETE trigger’ı ekler; iki migration da eski ledger tablolarını/verilerini değiştirmez. Connection metadata secret içermez.

## 3. Gerçek adaptör durumu

**Gerçek API’ye bağlanan platform adaptörü: 0.** Bu patch ile de canlı adaptör eklenmedi.

- Trendyol: T01–T16 sentetik doğrulamaları ve kaynak paketindeki dar yerel `payment-order` okuyucusu var; API adapter’ı değil.
- Hepsiburada: sentetik normalleştirme, payout ve kontrol fikstürleri var; ham sağlayıcı yanıtını okuyup eşleyen adapter değil.
- Amazon, Shopify, WooCommerce, eBay, Etsy, Walmart Marketplace ve TikTok Shop: hedef/kapsam dokümanı ve katalog planı dışında çalışan sağlayıcı adaptörü kanıtı yok.
- Trendyol Global, n11, Pazarama ve ikas: katalogda planlı hedefler; canlı veya sağlayıcı adaptörü desteği yok.

Sentetik fixture, resmî API dokümanı, yerel JSON okuyucu veya katalog rozeti erişim izni ve canlı kabul anlamına gelmez.

## 4. Platformlar: plan/doküman düzeyi ve kapsam farkı

Kullanıcının güncel uzun-vade listesi: **Trendyol, Hepsiburada, Amazon, Shopify, WooCommerce, eBay, Etsy, Walmart Marketplace, TikTok Shop**. Repo kataloğu ise **13 ayrı hedef kimliği** içeriyor: Trendyol TR, Trendyol Global, Hepsiburada, Amazon, n11, Pazarama, eBay, Etsy, Walmart Marketplace, TikTok Shop, ikas, Shopify ve WooCommerce. Bu fark bu işte sessizce çözülmedi; Trendyol Global/n11/Pazarama/ikas planlı kalır, ancak canonical ürün/V1 listesi ayrıca karara bağlanmalıdır.

| Hedef | Depoda kanıt | Gerçek sağlayıcı desteği |
| --- | --- | --- |
| Trendyol TR | Dar sentetik satış/sipariş/iade/stok testleri; yerel `payment-order` örnek okuyucusu | Yok |
| Hepsiburada TR | Sentetik normalizasyon ve payout kontrol fikstürü | Yok |
| Amazon | Pazar/API adayları için plan notları | Yok |
| Shopify | API kaynakları için plan notları | Yok |
| WooCommerce | REST kaynakları/sürüm kapsamı için plan notları | Yok |
| eBay, Etsy, Walmart Marketplace, TikTok Shop | Hedef katalog girdileri/araştırma planı | Yok |
| Trendyol Global, n11, Pazarama, ikas | Önceki katalog ve ürün planı hedefleri; kapsam farkı korunuyor | Yok |

Yetki, pazar ve veri kapsamı ayrıca doğrulanmadan hiçbir kanal için `CONNECTED` / `FULLY SUPPORTED` durumu verilmemelidir. İlk gerçek sıranın çerçevesi **ortak engine/model → yetkili Trendyol + Hepsiburada → Amazon + Shopify**; bu rapor gerçek erişim talep etmez veya pilot başlatmaz.

## 5. Universal Data Model: mevcut kapsam ve kalan alanlar

İlk model 13 kaynağı ortak kayıt türlerine bağlar: orders/items, products, inventory, refunds, fees, shipping costs, settlements, payouts, advertising, product costs, taxes, financial transactions ve exchange rates. Her kayıtta tam tenant/store/channel/target/provider/market/external-account scope; decimal-string para/miktar; provider/source/schema kimliği; observed/effective zaman; SHA-256 ve opak raw-reference bulunur. Order toplamları, satır tutarları ve seller/platform indirimleri ayrı alanlardır. `fx_rate` yönü açıkça “bir base birimi başına quote” olarak tanımlanır.

İsteğe bağlı alanlar sessizce sıfıra dönüşmez: `null` olan her kanonik alan `fieldGaps` içinde `not_reported`, `unsupported`, `permission_missing`, `invalid_source` veya `not_applicable` nedenlerinden biriyle açıklanır. Provider extension alanı yalnız adapter’ın açık allowlist’inde olabilir. Runtime doğrulama bilinmeyen ek alanları (dolayısıyla yanlışlıkla ham payload kopyasını) reddeder.

**Hâlâ model/ürün kararı gerekenler:**

- Workspace/store/account kayıtları Universal Model’de tam master-data entity değil; v12 connection metadata scope anahtarlarını kaydeder, fakat store/account ownership ve gerçek authorization lifecycle henüz yok. Yalnız `pending_authorization` metadata kaydı üretilir; senkronizasyon için store `authorized` durumunu şart koşar.
- `financial_transaction` genel türdür; banka ekstresi satırı, payment-provider hareketi, platform defteri ve gerçek banka bakiyesi arasında ayrı bir reconciliation modeli henüz yok. `PAID` bir banka kanıtı sayılmaz.
- Kur oranı tipi/evidence kaydı eklendi; dönüşüm, raporlama para birimi, çevrim zamanı, hassasiyet, yuvarlama ve kur farkı hesaplama motoru eklenmedi.
- Para kodu şu an yalnız üç büyük harf biçimiyle doğrulanıyor; desteklenen ISO kod listesi ve minor-unit hassasiyet tablosu Universal Model’e taşınmadı.
- Shipment/fulfillment/paket, cancellation/return lifecycle, depo birimleri, reklam atfı, vergi matrahı/ülke rejimi, ücret bileşenleri, ürün eşleme ve sağlayıcıya göre permission/field-capability matrisi kapsamı tamamlanmadı.
- `fieldGaps` kayıt başına eksik nedenini taşır; provider API’sinin yetkiyle açtığı alanları gösteren kalıcı capability snapshot henüz yok.
- Ham kaynak saklama, belge retention, imza/kanıt zinciri ve erişim denetimi bu modelin dışında; `rawPayloadRef` yalnız opak referanstır.

## 6. Güvenlik ve tenant izolasyonu değerlendirmesi

### Gözlenen güçlü kontroller

- API oturumu `server/http.ts` içindeki `authorized` / `scopedWorkspace` üzerinden sunucu tarafında okunur; workspace kimliği body/query’den alınmaz. Route envanterinde ortak ledger session wrapper’ı da bu doğrulamaya bağlanıyor.
- v12/v13 store sorguları workspace, store, channel, target, provider, market, account ve ilgili resource/run kimliğiyle filtrelenir. Connection/run/checkpoint/record/history ilişkileri bileşik FK ve unique constraint’lerle bağlanır; history satırının record scope’u da DB’de doğrulanır. PGlite store/migration testleri çalışır; `MERIDIAN_TEST_DATABASE_URL` verildiğinde native testler PostgreSQL 17’de çalışır. Bu sprintin integration migration/store testleri kendi geçici veritabanlarını oluşturur; diğer mevcut native testler workflow’un test DB’sini kullanır.
- Bu SQL scope kontrolleri authorization değildir: store çağrısı güvenilir principal/session taşımaz; caller’ın workspace yetkisi daha üst katmanda doğrulanmalıdır. RLS veya tenant-bound DB role yoktur.
- Parolalar Scrypt hash; session token yerine digest saklanır; login/signup deneme limitleri ve account suspension kontrolü var. State-changing isteklerde same-origin kontrolü; özel yanıtlarda `private, no-store` ve `nosniff` uygulanıyor.
- Yeni engine testleri tenant-scope anahtarını, hedef/provider eşleşmesini, retry sınırını, credential/raw payload sızıntısını ve bilinmeyen kayıt alanlarını kontrol ediyor.

### Üretim öncesi riskler / yapılmamışlar

- **RLS uygulanmıyor ve RLS ile tenant izolasyonu doğrulanmadı.** v12/v13 tablolarında `ENABLE ROW LEVEL SECURITY`/policy yok; test `relrowsecurity=false` durumunu teyit eder. SQL scope filtresi/FK/unique constraint’leri kullanıcı yetkilendirmesinin yerini tutmaz; ayrı tenant-bound DB role, caller-principal bağlamı, RBAC/ekip rolleri ve MFA yok.
- Provider anahtarları/OAuth refresh token için KMS/şifreli credential vault, secret rotasyonu/iptali ve bağlantı audit trail yok; şu anda zaten credential tutan entegrasyon yolu yok.
- Kalıcı store v12’de eklenmiştir: page rows + cursor CAS tek transaction; stale cursor/revision, identity clash veya persistence hatası tüm sayfa değişikliklerini rollback eder. DB uniqueness ve content hash replay’i idempotent yapar; v13 history UPDATE/DELETE’i trigger ile reddeder ve record-history scope’unu bileşik FK ile bağlar. Bu bir tamper-proof audit sınırı değildir: tablo sahibi/superuser trigger’ı kaldırabilir/devre dışı bırakabilir veya table-level operasyon kullanabilir; ayrı migration role/immutable backup yok. Engine retry öncesi sınıflandırılmış retry sayısı/kodu/zamanını store’a yazar; store hatası varsa provider çağrısını durdurur. Queue/outbox, worker, DLQ, provider scheduler ve webhook imza/doğrulama/dedup hâlâ yok.
- v13/v12 için down migration bir transaction’da, exclusive table lock altında ve beş integration tablosunun tamamı boşken çalışır; tek bir integration satırı varsa fail-closed. Trigger migration’ı mevcut history’yi değiştirmez; nonempty durumda rollback de korumayı kaldırmaz. v1–v11 down migration eklenmedi. Production rollback öncesi app/worker durdurma ve backup gerekir; data içeren migration sonrası forward-fix tercih edilir. Açık operator adımı: `MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK=1 npx tsx scripts/rollback-integration-persistence.ts` (script ayrıca `DATABASE_URL` ister).
- Kimlik doğrulama rate limit’i var; tüm authenticated API’ler için genel quota/abuse/rate-limit katmanı görülmedi.
- Şema ilk DB bağlantısında uygulama tarafından otomatik geçiriliyor; ayrı migration role/deployment pipeline henüz yok. `.github/workflows/verify.yml` dependency allowlist/install, lint, `MERIDIAN_TEST_DATABASE_URL` PostgreSQL 17 preflight + tam test, typecheck, production build, patch `git diff --check` ve sentetik rehearsal adımlarını tanımlar. CI sonucu bu branch için henüz ayrıca doğrulanmalıdır.
- Özel pilot recovery rehearsal sentetik/operasyon provasıdır; production RPO/RTO, sürekli health/alerting, entegrasyon monitoring ve gerçek ortam backup/restore kanıtı değildir.
- Engine’de auth route veya yeni sync endpoint yoktur. Uygulama katmanı çağrısında scope, doğrulanmış session/workspace bilgisinden kurulmalı; payload’dan gelen workspace ID yetki kabul edilmemelidir.

## 7. Öncelikli dosyalar ve değişiklik sırası

### Bu dilimde eklenenler

- `lib/integrations/model.ts` — typed kayıtlar, scoped identity key, exact runtime schema, field gaps, source evidence ve validation.
- `lib/integrations/contracts.ts` — read-only adapter, auth/credential callback, page, checkpoint/CAS store, run history ve güvenli hata sözleşmesi.
- `lib/integrations/registry.ts` — açık allowlisted adapter registry; katalog kendiliğinden bağlayıcı kaydetmez.
- `server/integrations/engine.ts` — scope/target/market kontrolü, sayfalama, bounded payload, retry/backoff, validation, conflict ve store commit orchestration.
- `server/integrations.test.ts` — fake adapter/store ile provider-neutral orchestration sınırlarını sınar.
- `server/schema-integrations.ts`, `server/schema-integration-history.ts` / `server/schema.ts` — v12 integration persistence ve additive v13 history scope FK + UPDATE/DELETE trigger; legacy financial ledger schema/data değişmez.
- `server/integrations/store.ts` — PostgreSQL transaction/CAS, full-scope query filters (not caller authorization), unique identity, idempotent upsert ve durable run/retry/history store.
- `server/integrations/migrations.ts` / `server/integrations-migrations.test.ts` — yalnız boş v13+v12 integration şemasında çalışan atomik down guard; populated v11 ledger ve v12 history korunması, PGlite testleri ve URL varsa isolated-database native PostgreSQL 17 migration/store testleri.
- `lib/platform-targets.ts` / `lib/platform-targets.test.ts` — yeni global hedefler eklendi, mevcut ek hedefler korundu.

### Sonraki teknik sıralama

1. Native PostgreSQL 17 doğrulamasını güncel CI run’ında tamamla; yerelde native PG URL/tool olmadığı için yalnız PGlite sonuçları elde edilebilir.
2. Vault/credential yaşam döngüsü, RBAC, revoke, audit ve API auth sınırını tasarla; gerçek authorization akışını kurmadan store’daki pending metadata’yı `authorized` sayma. RLS ve non-owner DB-role testlerini ayrı deployment kapısı yap.
3. Sadece yazılı provider izni ve güvenli test ortamı ile salt-okunur Trendyol + Hepsiburada adapter’ları; sonra Amazon + Shopify. Her resource/market için bağımsız kanıt, pagination, incremental reread ve idempotency testleri.
4. Açık eksik alan/izin coverage’ı, para minor-unit tablosu, FX/reconciliation ve bağımsız banka kanıtını tamamla. WooCommerce ile Trendyol Global/n11/Pazarama/ikas ve eBay/Etsy/Walmart/TikTok sırası gerçek izin/veri kapsamına göre genişler.
5. Queue/DLQ, provider rate-limit scheduler, webhook imza doğrulama, monitoring/health, backup/restore, prod build ve security CI gates olmadan production sync açma.
6. Ürün paylaşımı/global beta/müşteri kazanımı yalnız tam ürün, güvenlik ve işletim kanıtı sonrası ayrı karar; ilk engine/model işi müşteri kabulüne bağlı değildir.

Bu belge mevcut mimari değerlendirme ve kod kapsamını kaydeder; provider erişimi, canlı veri, güvenlik onayı veya ürün yayını beyanı değildir.