# Sprint 3.3 — Bağımsız PostgreSQL ve Uygulama Güvenliği İnceleme Paketi

**Amaç:** MERIDIAN'ın tenant izolasyonu, PostgreSQL rol ayrımı, credential vault tasarımı ve güvenlik operasyonları için bağımsız, kanıta dayalı bir kod incelemesi hazırlamak.

**İnceleyici profili:** Üretimde PostgreSQL RLS ve multi-tenant SaaS güvenliğini değerlendirmiş bağımsız bir PostgreSQL / uygulama güvenliği mühendisi tercih edilir. Bu profil kabul edilmiştir; **kişi henüz seçilmedi veya atanmadı**. İnceleme başlamış ya da onaylanmış değildir.

**İnceleme başlangıç noktası:** branch `arena/fd493f8d-meridian`, kaynak/kod baz çizgisi commit `2fb1acd288f9f921054ae576d4afeaab98db1c15`; bu SHA'daki tam CI run'ı [50667650485](https://github.com/thesyntax1/MERIDIAN/actions/runs/50667650485) disposable PostgreSQL 17 rol/RLS kontrolleri dahil başarıyla tamamlandı. Sonraki review-ledger değişiklikleri dokümantasyon-only'dir. CI kanıtı sentetik/disposable kapsamındadır; production kanıtı değildir.

**Güvenlik kararı:** **BLOCKED — no production GO.** İnceleme paketi üretim erişimi, anahtar, müşteri verisi veya canlı pazaryeri hesabı yetkisi vermez.

## 1. Atama ve bağımsızlık koşulları

İnceleyici MERIDIAN'ın bu güvenlik kontrollerini yazan, uygulayan, test eden veya production'a taşıyan kişi olmamalıdır. Aday, atanma öncesinde aşağıdakileri yazılı olarak beyan etmelidir:

- PostgreSQL güvenliği konusunda gerçek inceleme/operasyon deneyimi: RLS ve `FORCE ROW LEVEL SECURITY`, `BYPASSRLS`, nesne sahipliği, rol üyeliği/inheritance, ACL, `SET ROLE`, varsayılan ayrıcalıklar ve connection pooling.
- Multi-tenant SaaS'ta workspace/tenant izolasyonu, oturumdan kapsam türetme ve cross-tenant saldırı analizi.
- Uygulama güvenliği ve credential koruması; AES-256-GCM gibi AEAD kullanımı, nonce/AAD, anahtar yaşam döngüsü, rotasyon ve kurtarma. AWS KMS / Secrets Manager deneyimi özellikle istenir; ancak bu depoda production AWS entegrasyonu bulunduğu varsayılmaz.
- OAuth callback, CSRF/state replay ve session/workspace bağlama konularını inceleyebilecek yeterlilik. Henüz callback kodu yoksa bunu “uygulanmış kontrol” olarak onaylamamalıdır.
- Production migration, backup/restore, yetki ayrımı ve olay müdahalesi deneyimi.
- Bağımsızlık / çıkar çatışması beyanı. Aday mevcut uygulamanın yazarı veya geliştiricisi olmamalı; daha önce bu kodu veya ilgili kontrolü üretmişse kapsamı ve rolü açıklanmalıdır.

Tek kişi PostgreSQL ve uygulama güvenliği kapsamını karşılamıyorsa, PostgreSQL/RLS uzmanı ile uygulama güvenliği/KMS-OAuth uzmanından oluşan iki kişilik inceleme tercih edilebilir. Uzmanlık dışındaki bir alan **PASS** sayılamaz; o alan **NOT VERIFIED** kalır veya ek uzman atanır. Herhangi bir isim bu paketle seçilmiş sayılmaz.

## 2. Güvenli inceleme sınırları

- İlk inceleme kaynak kodu, dokümantasyon ve mevcut sentetik CI kanıtlarıyla **salt okunur** yürütülür. Kod değişikliği veya deployment ayrı yetkilendirme gerektirir.
- Production veritabanı, production anahtarları, AWS hesap/kimlik bilgileri, gerçek müşteri verisi ve canlı pazaryeri hesabı kullanılmaz veya paylaşılmaz. Gerçek sırlar bu depoya, issue'ya, sohbet/komut satırı argümanlarına ya da loglara konmaz.
- Gerekirse yalnız sentetik fixture ve açıkça onaylanmış disposable test ortamı kullanılır. İnceleyiciye production erişimi vermek bu incelemenin parçası değildir.
- Test veya kanıt erişimi eksikse kontrolü tahminle onaylamak yerine **NOT VERIFIED** yazılır. Gerçek ortam incelemesi daha sonra ayrıca yetkilendirilip güvenli bir kanalda yapılmalıdır.
- İnceleme, production GO kararı değildir. Production'a geçiş için ortam-özel role/ACL, KMS/Secrets Manager, callback/session ve operasyon kanıtları ayrıca gerekir.

## 3. İncelenecek sorular ve kabul ölçütleri

Her alan için iki ayrı sonuç yazılsın: **(a) kod / disposable CI incelemesi**, **(b) production ortamı kanıtı**. Birindeki PASS diğerine taşınamaz.

### 3.1 RLS ve tenant izolasyonu

İnceleyici şu soruları test/kod referanslarıyla yanıtlasın:

- Korunan yedi integration tablosunun her birinde doğru `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` ve workspace policy var mı? Migration/rollback bu kapsamı koruyor mu?
- `meridian_runtime` sahibi olmadığı, superuser veya `BYPASSRLS` olmadığı, owner/migrator rolüne geçemediği ve policy'leri atlayamadığı kanıtlanıyor mu?
- Workspace A/B için no-context okuma, çapraz tenant `SELECT`, `INSERT`, `UPDATE`, `DELETE`, boş/yanlış oturum ve transaction sonrası context temizliği doğru fail-closed davranıyor mu?
- Workspace kimliği yalnızca doğrulanmış sunucu oturumundan mı geliyor; body, query, header veya client-controlled GUC yetki kaynağı yapılmış mı?
- `meridian.workspace_id` custom GUC'un keyfi SQL çalıştırabilen rolce değiştirilebileceği tehdit sınırı doğru belgelenmiş mi? Bu mekanizma SQL injection savunması gibi sunulmamalı.

**PASS (CI/kod):** Her yedi tablo için policy ve role koşulları kaynakta doğrulanır; testler tenant sınırını uygulamanın gerçek DB yolunda ve izin verilen/engellenen işlemlerde gösterir; çözülmemiş Critical/High bulgu yoktur. **Production PASS** için gerçek hedefte yetkili, güvenli ve redakte edilmiş role/ACL kanıtı gerekir; şu an mevcut değildir.

### 3.2 PostgreSQL rol ayrımı ve ACL

- Runtime `DATABASE_URL` ile migrator `MERIDIAN_MIGRATION_DATABASE_URL` kesin ayrılmış mı? Web süreci migrator URL'sini alıyor mu?
- `meridian_runtime` schema/database/object `CREATE`, DDL, sahiplik, `TRUNCATE`, uygunsuz function `EXECUTE` veya `SET ROLE` yapabiliyor mu? Dolaylı üyelik/default grants/`PUBLIC` izinleri de incelensin.
- `meridian_migrator` yalnız açık migration yoluyla `meridian_schema_owner` rolüne geçiyor mu? Migration/rollback işlemleri transaction ve lock sınırlarını, schema history kontrolünü ve empty-only koşullarını uyguluyor mu?
- Restore veya recovery yolu yalnız hedef uygulama şemasını mı etkiliyor; başka veritabanı/şema sahipliği genel olarak değiştirilmeden kalıyor mu?

**PASS (CI/kod):** Disposable fixture'da rol bayrakları, üyelik, sahiplik ve minimum ACL doğrulanır; runtime DDL/rol geçişi olumsuz testlerle reddedilir; migration URL'si web uygulamasına taşınmaz. **Production PASS** ayrı, yetkili canlı-hedef dışı/gerçek hedef kanıtına bağlıdır; burada doğrulanmış değildir.

### 3.3 Connection pooling ve oturum bağlamı

- Workspace context her query/transaction için oturum kimliğinden transaction-local mı kuruluyor (`SET LOCAL` / `set_config(..., true)`)? İşlem hata, rollback, iptal veya timeout ile bittiğinde bağlantı havuza döndüğünde bağlam temizleniyor mu?
- Aynı backend bağlantısının A/B workspace isteklerinde yeniden kullanımı, eşzamanlı istekler ve başarısız transaction'lar test edilmiş mi? Kalıcı session-level state'e sızıntı var mı?
- Pool açılışındaki readiness kontrolü tenant başına karışmıyor ve runtime pool migration yapmıyor mu?

**PASS (CI/kod):** Bağlantı tekrar kullanımı ve context reset'i test edilir; hata/rollback ve eşzamanlılık yollarında tenant context sızıntısı bulunmaz. **Production PASS** gerçek pool/proxy/deployment topolojisi ve konfigürasyon kanıtı gerektirir; mevcut CI bunu kanıtlamaz.

### 3.4 Credential vault, AES-GCM ve anahtar yaşam döngüsü

- AES-256-GCM nonce'un her yazımda güvenli ve benzersiz üretilmesi, auth tag doğrulaması, ciphertext'in açığa çıkmaması ve AAD'nin workspace/connection/provider/revision kapsamını bağlaması doğru mu?
- Key ID, revision ve credential generation ilişkisi; reauthorization, refresh, revoke, stale worker ve eşzamanlı rotasyon yarışları tutarlı mı? Şifre çözme/persistence hataları fail-closed mı?
- Rotation esnasında eski/yeni envelope, eski anahtarın saklanması, backup/WAL içindeki eski ciphertext'lerin çözülmesi, kurtarma ve anahtar emeklilik koşulları yeterince tanımlı mı?
- Environment-backed bootstrap provider production için yanlışlıkla uygun gösteriliyor mu? AWS KMS/Secrets Manager adapter'ı, IAM/workload identity, gerçek rotation ve recovery bu depoda varmış gibi varsayılmamalı.

**PASS (kod):** Yerel şifreleme ve lifecycle implementasyonu bağımsız olarak doğrulanır; concurrency/failure testleri incelenir; kapsam ve artık riskler açıkça belirtilir. **Production KMS/rotation/recovery PASS** için yetkili disposable AWS ortamında, sentetik sırlarla, IAM deny/allow ve yedekten kurtarma kanıtı gerekir. Bu ortam/entegrasyon şu an doğrulanmış değildir; ilgili kapı **NOT VERIFIED** kalır.

### 3.5 OAuth callback, CSRF ve session/workspace bağlama

Mevcut kaynak envanterinde integration OAuth authorization/callback route'u ve bu servisleri çağıran production integration API caller'ı bulunmadığı kaydedilmiştir. Bu nedenle bu alan için bugün **uygulanmış kod PASS** verilmemelidir.

İnceleyici, gelecekteki callback tasarımının en azından şunları şart koşup koşmadığını değerlendirsin: kriptografik olarak rastgele, süreli ve tek kullanımlık state; CSRF ve replay engeli; tam redirect URI/provider/account bağlamı; callback anında doğrulanmış oturumun aynı server-side workspace ile eşleşmesi; workspace/identity'nin request body'den yetki olarak alınmaması; güvenli hata/iptal/tekrar davranışı. PKCE yalnızca seçilen provider'ın resmi akışı destekliyorsa ve belgeleniyorsa değerlendirilmelidir; destek varsayılmamalıdır.

**Mevcut kabul:** **NOT VERIFIED — callback akışı uygulanmış değil.** Gelecekte kod eklendiğinde bağımsız test/inceleme ve provider uyumluluğu kanıtı gerekir.

### 3.6 Backup, restore, migration ve olay müdahalesi

- Sentetik recovery provası yalnız `meridian` hedef şemasını düşürüp owner rolüyle yeniden kuruyor mu? Schema-filtered restore, grants'in yeniden uygulanması, app'in güvenli şekilde açılması ve yan veri korunumu kontrol ediliyor mu?
- Recovery sonrası runtime readiness, rol/ACL, RLS policy, schema history ve secret/key erişimi tekrar doğrulanıyor mu?
- Production backup sahipliği/şifreleme/retention, WAL/snapshot kapsamı, RPO/RTO, key availability/rotation, restore yetkisi, audit log ve başarısız kurtarmada fail-closed adımları tanımlı mı?
- Migration/rollback, ayrıcalıkların geri alınması, credential sızıntısı/tenant ihlali olayında izolasyon, revoke, rotasyon ve kanıt saklama runbook'u var mı?

**PASS (sentetik CI):** Restore/remove/financial-return provası ilgili Actions adımında geçer; bu sonuç production backup, gerçek AWS key recovery veya production RPO/RTO anlamına gelmez. **Production recovery PASS** için ayrıca onaylı, sentetik verili ve gerçek hedef topolojisine uygun bir non-production operasyon provası ve operatör kanıtı gerekir. Bugünkü durum **NOT VERIFIED**.

### 3.7 CI ve değişiklik yönetişimi

CI run'ı ve SHA birlikte kaydedilsin; hangi kontrollerin gerçekten zorunlu çalıştığı ve hangi servis sürümünü kullandığı raporlansın. 2026-12-21 tarihli salt-okunur GitHub API kontrolünde `main` ve aktif `arena/fd493f8d-meridian` branch'leri `protected:false` döndü; repository/parent rulesets listesi boştu. Bu nedenle görünür bir branch protection veya zorunlu status-check/PR-review kuralı doğrulanmadı. Hiçbir GitHub ayarı değiştirilmedi. Repo sahibi, en azından `main` için `Verify Meridian` başarılı status check'i ve bağımsız PR review gerektiren bir ruleset eklemeyi değerlendirsin; ayar değişikliği bu incelemenin kapsamı dışında ve ayrı onay gerektirir.

## 4. İnceleme dosya listesi

Aşağıdaki liste başlangıç kapsamıdır; inceleyici ek dosyaları ve `app/api/` route envanterini gözden geçirebilir. İnceleme sonuçları satır/commit referanslarıyla verilmelidir.

| Konu | Dosyalar |
|---|---|
| PostgreSQL runtime ve migration rolleri | `server/database.ts`; `scripts/migrate-database.ts`; `scripts/rollback-integration-persistence.ts`; `scripts/prepare-postgres-role-test.ts`; `server/postgres-test-database.ts`; `server/native-postgres-required.test.ts` |
| Şema, grants ve RLS | `server/schema.ts`; `server/schema-integrations.ts`; `server/schema-integration-history.ts`; `server/schema-integration-credentials.ts`; `server/schema-integration-lifecycle.ts`; `server/schema-integration-rls.ts`; `server/integrations/migrations.ts` |
| Tenant context, store, role/RLS testleri | `server/integrations/workspace-database.ts`; `server/integrations/store.ts`; `server/integrations-rls.test.ts`; `server/integrations-migrations.test.ts`; `server/integrations.test.ts` |
| Credential vault ve lifecycle | `server/integrations/credential-keyring.ts`; `server/integrations/credentials.ts`; `server/integration-credentials.test.ts`; `lib/integrations/contracts.ts`; `lib/integrations/model.ts` |
| Oturum ve API sınırı / callback envanteri | `server/auth.ts`; `server/http.ts`; `server/customer-access.ts`; `server/customer-http.ts`; `app/api/` (OAuth/integration callback ve mevcut caller varlığı/yokluğu) |
| Recovery ve operasyon provası | `scripts/private-pilot.ts`; `scripts/private-pilot-runtime.ts`; `scripts/private-pilot-guard.ts`; `scripts/private-pilot-lifecycle.ts`; `scripts/private-pilot-return.ts`; `scripts/private-pilot-checks.ts`; `server/private-pilot-diagnostics.test.ts`; `docs/private-pilot-rehearsal.md` |
| CI, komutlar ve güvenlik tasarımı | `.github/workflows/verify.yml`; `package.json`; `docs/sprint-3.3-database-role-design.md`; `docs/sprint-3.3-security-gate.md`; `docs/sprint-3.3-key-management-evaluation-plan.md`; `docs/integration-credential-vault.md`; `docs/universal-integration-engine.md` |

## 5. PASS / FAIL / NOT VERIFIED raporlama standardı

Her bulguya kapsam etiketi ekleyin: `SOURCE`, `DISPOSABLE CI`, `NON-PRODUCTION OPERATION` veya `PRODUCTION`. Aynı kontrol bu kapsamlar arasında otomatik olarak PASS taşınamaz.

- **PASS:** İnceleyici ilgili kontrolü belirtilen commit ve kapsamda bağımsız olarak doğrulamış; test/kanıt tekrarlanabilir; varsayımlar ve sınırlamalar yazılmış; açık Critical/High bulgu yok. PASS yalnız belirtilen kapsama aittir.
- **FAIL:** Kontrol yoktur, bypass edilebilir, ilgili test başarısızdır veya kanıtlanan bir zafiyet/sınır ihlali vardır. Bulguda önkoşul, etki, yeniden üretim/kanıt, ilgili dosya-satır/commit ve kapatma koşulu yazılır.
- **NOT VERIFIED:** Özellik yoktur, erişim/kanıt yoktur, test güvenli biçimde çalıştırılamamıştır, ortam yapılandırması görülmemiştir veya sonuç uzmanlık/kanıt sınırını aşar. “Muhtemelen güvenli” N/V'yi PASS'e çeviremez.

Açık Critical/High bulgu kapanıp yeniden test edilmeden ilgili alan PASS olamaz. OAuth callback'in yokluğu ve production KMS/DB/restore ortamına erişim olmaması N/V olarak raporlanır; mock veya CI bunları production PASS yapmaz. Production GO için gereken herhangi bir alan FAIL ya da NOT VERIFIED kaldığı sürece karar **BLOCKED** olmalıdır. Orta/düşük bulgular, risk sahibi, plan ve kabul/onay notuyla raporlanır; gizlenmez.

### Başlangıç kanıt tablosu — inceleyici bağımsız doğrulayana kadar kesin onay değildir

| Alan | Mevcut kanıtın sınırı | İnceleme başlangıç etiketi | Production etiketi |
|---|---|---|---|
| RLS / rol ayrımı / pooled context | PostgreSQL 17 disposable CI testleri geçmiş; son full workflow `49122457481` success | **NOT VERIFIED — bağımsız review bekliyor** (CI kanıtı: PASS, CI kapsamı) | **NOT VERIFIED** |
| Credential vault kodu | AES-GCM ve lifecycle kodu/testleri depoda; production AWS adapter/operasyon kanıtı yok | **NOT VERIFIED — bağımsız review bekliyor** | **NOT VERIFIED** |
| OAuth callback/session bağlama | Callback ve integration production caller'ı yok | **NOT VERIFIED — uygulanmış değil** | **NOT VERIFIED** |
| Recovery | Sentetik CI recovery/removal/financial-return adımı geçmiş | **NOT VERIFIED — bağımsız review bekliyor** (sentetik prova: PASS) | **NOT VERIFIED** |
| GitHub merge enforcement / branch protection | 2026-12-21 salt-okunur API kontrolünde `main` ve aktif branch `protected:false`; repository/parent rulesets listesi boş. Ayarlar değiştirilmedi. | **NOT CONFIGURED — owner decision/enablement required** (`main` için PR review + `Verify Meridian` tavsiye edilir) | Uygulanamaz; merge yönetişimi production runtime kanıtından ayrı raporlanır |

## 6. İnceleme raporunun zorunlu teslimi

Rapor, secretsiz ve yazılı olarak şu bilgileri içermelidir:

1. İnceleyicinin adı/rolü, ilgili deneyimi ve bağımsızlık/çıkar çatışması beyanı. Atama öncesinde **NOT ASSIGNED** olarak kalır.
2. İncelenen tam commit SHA, tarih, kapsam, hariç tutulan alanlar, kullanılan test ve ortamlar; CI run ID/linkleri.
3. Her kapsam alanı için ayrı `PASS`, `FAIL` veya `NOT VERIFIED` kararı ve bu kararın `SOURCE` / `DISPOSABLE CI` / `NON-PRODUCTION OPERATION` / `PRODUCTION` sınırı.
4. Her bulgu için benzersiz ID, önem derecesi, etki/önkoşul, dosya-satır/commit, kanıt/tekrar adımları, düzeltme önerisi ve kapanış testi.
5. Kabul edilen riskler, test edilemeyen iddialar, kalan sınırlamalar ve reviewer'ın production GO hakkındaki tavsiyesi. Tavsiye, gerekli gerçek ortam kanıtının veya yetkili ürün kararının yerine geçmez.
6. Bulgu kapatma tablosu: düzeltme commit'i, regresyon testi, yeniden inceleme sonucu ve kapanış tarihi.

## 7. Atama öncesi boş kayıt

- Reviewer: **NOT ASSIGNED**
- Uygunluk kanıtı / ilgili PostgreSQL ve multi-tenant inceleme deneyimi: **BEKLENİYOR**
- Bağımsızlık / çıkar çatışması beyanı: **BEKLENİYOR**
- Başlangıç commit'i: `6e1e2a2b323201edb2150364cba17212accb4bb3`
- İnceleme durumu: **NOT STARTED**
- Rapor bağlantısı / dosyası: **YOK**
- Production GO: **BLOCKED**
