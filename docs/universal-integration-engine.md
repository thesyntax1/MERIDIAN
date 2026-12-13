# MERIDIAN · Universal Integration Engine ve Universal Data Model

**Durum:** Sağlayıcıdan bağımsız engine ve Sprint 2 kalıcı store dilimlerine ek olarak şema v14 credential envelope vault’ı, v15 lifecycle fencing’i ve v16 integration-table RLS/session-bound database wrapper’ı içerir. OAuth authorization/callback akışı, integration API/worker ve gerçek sağlayıcı adaptörü hâlâ yoktur. `meridian_schema_owner` / `meridian_migrator` / `meridian_runtime` ayrımını doğrulayan disposable PostgreSQL 17 role/RLS testi ile sentetik pilot recovery/removal/financial-return provası, [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) CI run’ında (SHA `5703fd03f2f1ff7895229f96f7bc6c9ca5b946ad`) geçti. Production DB role/ACL uygunluğu, KMS/recovery ve bağımsız inceleme beklemededir; katalogdaki hiçbir hedef `CONNECTED` ya da `FULLY SUPPORTED` sayılmaz.

## 1. Çok platform mimarisine uygunluk

Kod tabanı modüler monolit düzeninde: `lib/` saf iş kuralları ve normalleştiriciler; `server/` oturum, çalışma alanı kapsamlı SQL ve iş servisleri; `app/` Next.js arayüzü/API uçları. Bu mevcut sınır, sağlayıcı kodunu para hesabından ayırmak ve küçük dilimlerle ilerlemek için uygundur. Eski TRY ledger’ı büyük bir refactor’a sokmak gerekmez.

Engine arayüzünün yanında Sprint 2’de `PostgresIntegrationSyncStore` ve schema v12 eklendi; store connection metadata, run/retry state, checkpoint CAS, idempotent normalized rows ve record history’yi kalıcılaştırır. Şema v14 encrypted credential envelopes, v15 refresh lifecycle state, v16 ise yedi integration table için forced RLS ekler. Store ve credential service henüz auth/API/worker akışına bağlanmamıştır. Queue/outbox, OAuth authorization/callback flow, adapter HTTP katmanı, webhook receiver ve sync route yoktur. `AdapterRegistry` açıkça oluşturulur; platform kataloğu connector registry’si değildir.

**Karar:** Mimari çok platforma *uyarlanabilir*; mevcut uygulama henüz çok platform entegrasyon ürünü *değildir*. Her hedef için ayrı pazar, kaynak türü, izin ve alan kapsamı doğrulanmalıdır.

## 2. Mevcut veri modelindeki boşluklar

- `lib/commerce.ts` eski performans ekranında sabit `Trendyol`, `Hepsiburada`, `Web mağazası` etiketleri ve TRY kuruşlu toplamlar kullanır.
- `lib/ledger/model.ts` olay temelli ama v11 şeması `sale/refund/charge/allocation/statement/transfer`, üç sabit kanal ve TRY kuruş odaklı defterdir. Bu sözleşmeyi doğrudan çoklu para/sağlayıcıya genişletmek geçmiş raporları ve migration riskini artırır.
- `lib/source-intake/model.ts` workspace/store/target/market/account kapsamı, kaynak satırı ve para birimi taşıyabilir; fakat bu çevrimdışı CSV paketidir, API senkronizasyonu değildir.
- `lib/source-intake/hepsiburada-tr.ts` sentetik ortak-normalize Hepsiburada verisini sınar; ham Hepsiburada alan eşleyicisi değildir.
- `lib/ledger/trendyol.ts` dar Trendyol `payment-order` JSON örneğini yerelde okuyup karşılaştırır; kimlik bilgisi kullanmaz ve ağa bağlanmaz.
- Legacy TRY ledger v11 olarak korunur. Additive schema v12; workspace-scoped connection metadata, sync run/retry history, checkpoint ve idempotent universal-record/current+history tablolarını ekler. v13 yalnız integration history için tam-scope FK ve UPDATE/DELETE trigger’ı ekler; v14 şifreli credential envelope tablosunu, v15 lifecycle/refresh lease state’ini, v16 yedi integration table için forced workspace RLS’yi ekler. Bu migration’lar eski ledger tablolarını/verilerini değiştirmez. Connection metadata secret içermez.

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
- v12–v15 store sorguları workspace, store, channel, target, provider, market, account ve ilgili resource/run kimliğiyle filtrelenir. Connection/run/checkpoint/record/history ilişkileri bileşik FK ve unique constraint’lerle bağlanır; history satırının record scope’u da DB’de doğrulanır.
- v16, yedi integration tablosunda `ENABLE` + `FORCE ROW LEVEL SECURITY` ve tam workspace policy uygular. `integrationDatabaseForSession` her sorgu/transaction için server-side `SessionIdentity`’den alınan workspace bağlamını transaction-local `set_config` ile kurar; `PostgresIntegrationSyncStore.forSession` ve `WorkspaceIntegrationCredentialService` bu sınırı kullanır. Raw body/header’dan workspace kimliği yetki kabul edilmemelidir. `meridian.workspace_id` bir custom GUC olduğundan SQL çalıştırabilen DB rolü bu değeri kendisi de set edebilir: bu yaklaşım eksik scope filtresine karşı savunma katmanıdır, keyfî SQL injection veya ele geçirilmiş uygulama rolüne karşı tenant-authentication sınırı değildir. Eski ledger tablolarına RLS eklemez.
- PGlite v16 migration/policy metadata testi yerelde geçti. Kısıtlı native PostgreSQL 17 rol davranışı eski CI run’ları [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) ve [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) içinde de geçti. Yeni owner/migrator/runtime role split testi ile tüm workflow, sentetik pilot rehearsal dahil, [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) run’ında başarılı oldu. Daha önceki rehearsal başarısızlıkları ve düzeltmeler güvenlik defterinde korunur. Integration migration/store testleri kendi geçici veritabanlarını oluşturur; diğer native testler workflow’un geçici PG17 veritabanını kullanır.
- Parolalar Scrypt hash; session token yerine digest saklanır; login/signup deneme limitleri ve account suspension kontrolü var. State-changing isteklerde same-origin kontrolü; özel yanıtlarda `private, no-store` ve `nosniff` uygulanıyor.
- Yeni engine testleri tenant-scope anahtarını, hedef/provider eşleşmesini, retry sınırını, credential/raw payload sızıntısını ve bilinmeyen kayıt alanlarını kontrol ediyor.

### Üretim öncesi riskler / yapılmamışlar

- **RLS tenant izolasyonu üretim ortamında henüz doğrulanmadı.** v16 policy migration/PGlite metadata testi geçti; disposable CI PostgreSQL 17 non-owner/non-`BYPASSRLS` role testi eski run’larda (`49103733704`, `49104569195`) ve güncel owner/migrator/runtime role-split CI run’ı [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) içinde başarılı oldu. Üretim DB rolü/ACL’si veya migration role’u oluşturulmamıştır; app rolünün `SUPERUSER`/`BYPASSRLS` olmaması ve migration/runtime role uygunluğu gerçek hedefte ayrıca kanıtlanmalıdır. RLS yalnız yedi integration tablosunu kapsar; custom workspace GUC arbitrary SQL ile spoof edilebilir ve SQL injection savunması değildir. Diğer workspace verileri mevcut SQL scope/session kontrollerine dayanır. Ayrı RBAC/ekip rolleri ve MFA yok.
- Üretim KMS/secret-manager entegrasyonu, provider erişim policy’si, fiyat ve gerçek key recovery/rotation kanıtı yok. Kullanıcı yalnız değerlendirme adayı olarak AWS KMS + AWS Secrets Manager’ı (primary `eu-central-1`; `eu-west-1` yalnız gereksinim/maliyet doğrulanırsa) belirtti; hesap erişimi, fiyat, bölgesel kurtarma ve workload identity **NOT VERIFIED**. Var olan env keyring’i bu hedefi karşılamaz; üretim credential yolu hâlâ yok. [Değerlendirme planı](sprint-3.3-key-management-evaluation-plan.md) onay bekliyor.
- Kalıcı store v12’de eklenmiştir: page rows + cursor CAS tek transaction; stale cursor/revision, identity clash veya persistence hatası tüm sayfa değişikliklerini rollback eder. DB uniqueness ve content hash replay’i idempotent yapar; v13 history UPDATE/DELETE’i trigger ile reddeder ve record-history scope’unu bileşik FK ile bağlar. Bu bir tamper-proof audit sınırı değildir: tablo sahibi/superuser trigger’ı kaldırabilir/devre dışı bırakabilir veya table-level operasyon kullanabilir; ayrı migration role/immutable backup yok. Engine retry öncesi sınıflandırılmış retry sayısı/kodu/zamanını store’a yazar; store hatası varsa provider çağrısını durdurur. Queue/outbox, worker, DLQ, provider scheduler ve webhook imza/doğrulama/dedup hâlâ yok.
- v16 RLS rollback yalnız yedi integration tablosunun tamamı boşken çalışır: transaction advisory lock + korunan tablolarda `ACCESS EXCLUSIVE` kilitleri; aynı işlem içinde RLS geçici olarak devre dışı bırakılır, boşluk doğrulanır ve ardından şema rollback edilir. Hata olursa RLS değişikliği de rollback olur; data varsa forward-fix gerekir. v13/v12 empty-only down checks de korunur; v1–v11 down migration eklenmedi. Production rollback öncesi app/worker durdurma ve onaylı backup gerekir. Operator script yalnızca migration kimliğinin `MERIDIAN_MIGRATION_DATABASE_URL` ayarını okur ve forward migration uygulamaz; production çalıştırması yetkilendirilmemiştir.
- Kimlik doğrulama rate limit’i var; tüm authenticated API’ler için genel quota/abuse/rate-limit katmanı görülmedi.
- Bu dalda `getDatabase()` yalnızca `DATABASE_URL` üzerinden runtime pool açar; rol/ownership/ACL ve tam schema-history readiness kontrollerini yapar, migration uygulamaz. `npm run db:migrate` ise ayrı `MERIDIAN_MIGRATION_DATABASE_URL` ile çalışır ve DDL’i `meridian_schema_owner` olarak uygular. `meridian_runtime`, `meridian_migrator` ve `meridian_schema_owner` için disposable PostgreSQL 17 role testi eklendi; gerçek app pool’u, A/B session-bound RLS, pooled context reset ve minimum grant’ler bu testin kapsamındadır. Güncel role test ve tam workflow, sentetik rehearsal dahil, [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) run’ında SHA `5703fd03f2f1ff7895229f96f7bc6c9ca5b946ad` için geçti. Bu yalnız disposable CI kanıtıdır; production rol/ACL, AWS, OAuth/session binding ve bağımsız inceleme **NOT VERIFIED** durumundadır. Önceki rehearsal başarısızlıkları [güvenlik defterinde](sprint-3.3-security-gate.md) korunur.
- Özel pilot recovery rehearsal sentetik/operasyon provasıdır; production RPO/RTO, sürekli health/alerting, entegrasyon monitoring ve gerçek ortam backup/restore kanıtı değildir.
- Engine’de auth route veya yeni sync endpoint yoktur; source inventory’de `app/api` içinde `PostgresIntegrationSyncStore`, vault veya credential service oluşturan bir production caller bulunmadı. Session-bound wrappers şu an sınıf/test düzeyindedir; OAuth callback/state/session binding ve gerçek API caller coverage NOT VERIFIED. Yeni uygulama çağrısında identity `authorized`/`readSession` sonucundan gelmeli; scope, doğrulanmış session/workspace bilgisinden kurulmalı ve payload’dan gelen workspace ID yetki kabul edilmemelidir.

## 7. Öncelikli dosyalar ve değişiklik sırası

### Bu dilimde eklenenler

- `lib/integrations/model.ts` — typed kayıtlar, scoped identity key, exact runtime schema, field gaps, source evidence ve validation.
- `lib/integrations/contracts.ts` — read-only adapter, auth/credential callback, page, checkpoint/CAS store, run history ve güvenli hata sözleşmesi.
- `lib/integrations/registry.ts` — açık allowlisted adapter registry; katalog kendiliğinden bağlayıcı kaydetmez.
- `server/integrations/engine.ts` — scope/target/market kontrolü, sayfalama, bounded payload, retry/backoff, validation, conflict ve store commit orchestration.
- `server/integrations.test.ts` — fake adapter/store ile provider-neutral orchestration sınırlarını sınar.
- `server/schema-integrations.ts`, `server/schema-integration-history.ts`, `server/schema-integration-rls.ts` / `server/schema.ts` — v12 persistence, v13 history guard ve additive v16 RLS; legacy financial ledger schema/data değişmez.
- `server/integrations/store.ts`, `server/integrations/workspace-database.ts` — PostgreSQL transaction/CAS, full-scope filters ve session-bound transaction-local workspace context; SQL filters tek başına authorization değildir.
- `server/integrations/migrations.ts`, `server/integrations-migrations.test.ts`, `server/integrations-rls.test.ts` — empty-schema rollback guards, PGlite policy metadata coverage ve disposable native PostgreSQL 17 non-owner/non-BYPASSRLS behavior test.
- `lib/platform-targets.ts` / `lib/platform-targets.test.ts` — yeni global hedefler eklendi, mevcut ek hedefler korundu.

### Sonraki teknik sıralama

1. Disposable CI PostgreSQL 17 role-split acceptance ve tüm workflow (sentetik pilot rehearsal dahil), run [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) üzerinde geçti; run/SHA ve önceki düzeltme tarihçesi güvenlik defterinde kayıtlıdır. Bunu yalnız CI kapsamındaki doğrulama olarak tut; production role/ACL için gerçek hedef kanıtı ayrıca gerekir.
2. Independent human reviewer atanmadan RLS/credential-leak/refresh-revoke kod incelemesini tamamlanmış sayma. Production DB role/ACL ve migration pipeline gerçek hedefte ayrıca doğrulanacak.
3. AWS KMS + Secrets Manager planını, `eu-central-1` primary ve koşullu `eu-west-1` recovery kapsamıyla insan gözden geçirmesine sun. Hesap, workload identity, IAM policy, fiyat ve recovery kanıtı gelmeden adapter/keys/provisioning yapma; gerçek drill ancak ayrı plan onayı ve disposable environment ile.
4. Güvenlik gate ayrı kararla kapandıktan sonra Trendyol’un resmi authorization ve read-only data-type dokümanlarını doğrula; bir owner-authorized account ve tek read-only flow seç. OAuth/PKCE veya adapter varsayma/uygulama.
5. Queue/DLQ, provider scheduler, webhook, monitoring, backup/restore ve diğer ürün kapsamları bu bounded gate’in dışında kalır; production sync için ayrı karar ve kanıt gereklidir.

Bu belge mevcut mimari değerlendirme ve kod kapsamını kaydeder; provider erişimi, canlı veri, güvenlik onayı veya ürün yayını beyanı değildir.