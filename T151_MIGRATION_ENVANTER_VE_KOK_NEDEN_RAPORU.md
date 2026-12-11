# T151 — Migration Envanteri ve Kök Neden Raporu

**Tarih:** 2026-12-11 · **Depo:** `zihinlabcom-debug/teknik-o-demo` · **Dal:** `codex/t112-native-mobile` · **HEAD:** `6ab6dc16a13043dc8827fd22d4d18453ead54269`
**İncelenen ortam:** Supabase TEST `ysbaycbflopdmzwfhhnc` (yalnızca salt okunur `SELECT`).
**Dokunulmayan ortamlar:** Production `dvrjwsbfircyngjggdxx` ve eski Staging `ygrvtndujbmeatexjdej` için sorgu dahi yapılmadı.

## 1. Özet

| Bulgu | Kanıt düzeyi |
|---|---|
| Depoda **104** migration var. TEST geçmişinde ise **14** kayıt var. | Kesin: dosya listesi ve `supabase_migrations.schema_migrations` |
| TEST şeması, bu 14 kaydın birebir sonucudur. Kayıt dışı DDL yoktur. | Kesin: 14 kayıt yerelde aynen uygulandı (replika). Katalog karşılaştırmasında yalnız platform ve deparse farkları kaldı (bkz. §5). |
| 104 dosyanın 10'u TEST geçmişinde aynı sürümle var (A). 11'i T104 içinde kaynak bölümü olarak uygulanmış (A). Kalan 83'ün şeması T104 hosted temel şemasıyla gelmiş (B), verisi ise değil (C). | Kesin: içerik karşılaştırması ve nesne kataloğu |
| **E sınıfı (eksik/belirsiz) dosya yok.** Hiçbir dosyanın son-hal nesnesi TEST'te eksik değil. | Kesin: her nesne için TEST'te varlık kontrolü |
| **D sınıfı: 3 T137 kaydı** TEST'te uygulanmış ama GitHub'da yok. Kayıtlar TEST geçmişinden birebir kurtarıldı. | Kesin: md5 her iki tarafta doğrulandı |
| **Kök neden:** TEST, CLI ile repo migration'larının itilmesiyle kurulmadı. 2026-10-28'de tek bir **T104 hosted bootstrap** kaydıyla kuruldu (18 kaynak, 2.729 ifade). Bu kayıt şema, ACL ve politikaları taşıdı ama kombi ve il/ilçe veri dosyalarını içermedi. Sonraki değişiklikler (T111, T137, T142–T149) tek tek uygulandı. T137 hiç commit edilmedi. | Kesin: T104 kaydının adı, kaynak başlıkları ve ifade sayıları |

## 2. Yöntem ve kanıt kaynakları

1. **TEST geçmişi:** 14 kaydın `statements[]` alanı salt okunur sorguyla alındı. Her kayıt için `md5(array_to_string(statements, E'\n;\n'))` sunucuda ve yerelde hesaplanıp karşılaştırıldı; değerler eşleşti. Kayıtlar artık depoda: `supabase/hosted-test/history/*.json`. Manifest: `supabase/hosted-test/history-manifest.json`.
2. **T104 ayrıştırması:** T104 kaydı `-- T104 source N: <dosya> SHA256 <hex>` başlıklarına göre 18 kaynağa bölündü.
   - Kaynak 7–17, depodaki T100–T103 dosyalarıyla karşılaştırıldı. `begin`/`commit` satırları hariç tutulduğunda içerik birebir aynı.
   - T100 ×7 dosyasının SHA256 değeri git blob'uyla da aynı.
   - T102/T103 ×4 dosyasında SHA farklı; fark yalnız işlem satırlarında.
3. **Replika:** 14 kayıt, izole bir PostgreSQL 17 konteynerinde (`--network none`, Supabase imajı) sırasıyla ve birebir uygulandı. Betik: `tests/t151-db-alignment/build-replica.sh`. Sonuç 14/14.
4. **Repo zinciri:** İkinci izole konteynerde 104 dosyanın tamamı sırayla uygulandı. Sonuç **104/104**. Betik: `tests/t151-db-alignment/build-repo-chain.sh`.
   - Önce orijinal projedeki 7 elle oluşturulmuş tablo kuruldu (`pre-baseline.sql`). Kaynak: `supabase/README.md` ve ilk migration'ın beklentileri.
   - Ardından 1.422 Vaillant ham satırı yüklendi.
   - Tek ortam uyarlaması (ENV-ADAPT): pg_cron zaten kuruluyken T142 dosyasındaki tekrar eden `create extension if not exists pg_cron` satırı atlandı. Supabase imajının supautils kancası bu satırda `postgres` rolüyle hata veriyor. Satır bu ortamda zaten etkisiz olduğu için atlanıyor ve bu durum loglanıyor.
5. **Katalog parmak izi:** `supabase/hosted-test/catalog-fingerprint.sql` sorgusu replika, repo zinciri ve canlı TEST üzerinde çalıştırıldı (2.148 öğe). Kapsam: tablolar, sütunlar, ACL, kısıtlar, indeksler, fonksiyon gövdesi md5 değerleri ve ACL'leri, politikalar, tetikleyiciler, varsayılan ACL ve eklentiler.
6. **Sınıflandırma:** Her dosyadaki nesne tanımları ve en üst düzey `INSERT` ifadeleri ayrıştırıldı. Bunlar repo zinciri ve canlı TEST ile karşılaştırıldı. **Dosya adı benzerliği hiçbir yerde kanıt olarak kullanılmadı.**

## 3. TEST migration geçmişi (14 kayıt)

| # | Sürüm | Ad | md5 (ifadeler) | Depoda karşılığı | İçerik karşılaştırması |
|---:|---|---|---|---|---|
| 1 | 20261028113719 | t104_hosted_bootstrap_t100_t103_v2 | b4b8c987… | Yok (tek kayıt, 18 kaynak) | Kaynak 7–17 = T100–T103 dosyaları |
| 2 | 20261031102054 | t111_central_admin_security | f65a2b9a… | Var | Ham birebir |
| 3 | 20261031111559 | t111_verified_multi_authorization_fees | b61e710c… | Var | Normalize edilince birebir |
| 4 | 20261114165951 | t137_mobile_support_preferences | 9e277233… | **Yok (D)** | Kurtarıldı |
| 5 | 20261114170206 | t137_mobile_support_preferences_minimal_acl | 1177fcc0… | **Yok (D)** | Kurtarıldı |
| 6 | 20261115150805 | t137_mobile_decline_service_offer | ef87d18c… | **Yok (D)** | Kurtarıldı |
| 7 | 20261209125344 | t142_staging_finance_and_cron_readiness | c99b398b… | Var | Ham birebir |
| 8 | 20261209125405 | t142_staging_cron_readiness | ce18b5e9… | Var | Ham birebir |
| 9 | 20261210113828 | t143_direct_additional_charge | 7801d5e3… | Var | Ham birebir |
| 10 | 20261210190000 | t144_direct_charge_outcome_and_settlement | f09ec24e… | Var | Ham birebir |
| 11 | 20261210230000 | t145_finance_reconciliation_and_capture_fence | e8863322… | Var | Ham birebir |
| 12 | 20261211090000 | t147_refund_context_volatility_regression | f2e6af03… | Var | Boşluk ve yorumlar çıkarılınca birebir (TEST'teki kopya yeniden biçimlendirilmiş) |
| 13 | 20261211120000 | t148_refund_context_direct_charge | e98c4209… | Var | Normalize edilince birebir |
| 14 | 20261211150000 | t149_full_refund_terminal_close | f9497195… | Var | Normalize edilince birebir |

Canlı TEST geçmişi bu rapor yazılırken yeniden okundu. 14 kaydın hepsi manifestle aynı, fazladan kayıt yok. Koruma betiği bu sonucu `allowed` olarak döndürdü.

## 4. T104 kapsam denetimi (Aşama B)

**T104'ün 18 kaynağı:**

| Kaynak | Dosya | İfade sayısı |
|---|---|---:|
| 1 | `10-application-baseline.hosted.sql` | 911 |
| 2 | `15-safe-static-settings.sql` | 4 |
| 3 | `20-application-triggers.hosted.sql` | 71 |
| 4 | `21-application-policies.hosted.sql` | 86 |
| 5 | `22-application-access.hosted.sql` | 1.374 |
| 6 | `candidate-warranty-trigger.sql` | 5 |
| 7–17 | T100 ×7, T102 ×1, T103 ×3 (repo migration'ları) | — |
| 18 | `23-storage-policies.hosted.sql` | 22 |

**İfade türleri:** yaklaşık 1.167 `grant`, 225 `revoke`, 475 `alter table`, 205 `do`, 104 `create policy` ve diğerleri.

**T104'teki yalnız 4 `INSERT`:**

| Tablo | TEST'teki satır |
|---|---:|
| `service_categories` (kombi, boya, temizlik, döşeme-halı) | 4 |
| `service_category_warranty_policies` | 4 |
| `finance_runtime_config` | 1: `disabled` / `fake` / `sandbox` / false |
| `storage.buckets` | 3 |

**T104'te bulunmayanlar:** kombi verisi (ham hata kodları, aileler, modeller, takma adlar, adaylar, sorular, etkiler) ve il/ilçe verisi. "Şema nesnesinin var olması, veri yüklemesinin gerçekleştiğini kanıtlamaz" ilkesi burada doğrulanıyor: tablolar mevcut, satırlar yok.

**Yalnız T104'te olan (repoda olmayan) iki öğe:**
- `candidate-warranty-trigger.sql`:
  - `stage10_require_category_warranty_policy` fonksiyonunun daha yeni bir gövdesi. Repo zinciriyle karşılaştırmada "son hali farklı" görünen tek fonksiyon budur.
  - `t104_warranty_policy_rekey_guard` kısıt tetikleyicisi.
- Hosted erişim modeli (kaynak 5). Repo zincirinden **daha sıkı** bir ACL modeli. Ayrıntı §5.3'te.

| Denetim alanı | Sonuç |
|---|---|
| Tablolar / sütunlar | Repo zinciriyle aynı, iki istisna var: T137 tabloları (yalnız TEST'te) ve FK adları (§5.4). |
| `t100_private` fonksiyonları | Gövde md5 değerleri repo zinciriyle aynı. |
| RLS | Politikaların hepsi var. 14 politikada fark var, ama fark yalnız `uid()` ile `auth.uid()` yazımında (deparse). |
| SECURITY DEFINER | Repo zinciriyle aynı. Fark yalnız EXECUTE yetkilerinde (§5.3). |
| Tetikleyiciler | T104 `rekey_guard` fazladan var. 11 storage tetikleyicisi platform kaynaklı. |
| GRANT/REVOKE, varsayılan yetkiler | TEST daha sıkı (§5.3). realtime varsayılan ACL'i platform kaynaklı. |
| Finans modeli | T142–T149 fonksiyonları TEST geçmişiyle birebir. Yerel regresyon takımları kombi verisi yüklü replikada geçti. |
| Kombi modeli | Şema tam, veri yok (bkz. Kombi raporu). |

## 5. Repo zinciri ile canlı TEST arasındaki gerçek farklar

1. **T137 mobil nesneleri yalnız TEST'te var.** Tablolar: `mobile_support_messages`, `mobile_notification_preferences`. Fonksiyonlar: `mobile_submit_support`, `mobile_save_notification_preferences`, `mobile_decline_service_offer`. Bunlara ait 4 indeks ve 11 kısıt da yalnız TEST'te.
2. **T104 garanti koruması:** yukarıdaki fonksiyon gövdesi ve tetikleyici.
3. **ACL modeli (TEST daha sıkı):**
   - 30 fonksiyonda `service_role` EXECUTE yetkisi yok.
   - Finans tablolarında `service_role` yalnız `rDxtm` yetkisine sahip; insert/update/delete yok.
   - Kombi ve katalog tablolarında `authenticated` için SELECT yok.
   - Sekanslarda anon, authenticated ve service_role için `rwU` yok.
   - `set_updated_at` fonksiyonunda PUBLIC EXECUTE var.
   - **Sertleştirme notu:** anon ve authenticated birçok tabloda `Dxtm` (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) yetkilerini koruyor. PostgREST TRUNCATE çalıştıramadığı için acil değil, ama ayrı bir sertleştirme kararı gerektiriyor.
4. **FK adları:** repo zincirinde `_fk`, TEST'te `_fkey`. Tanımlar aynı. Fark, yerel ön-temelin (`pre-baseline.sql`) kısıtları farklı adlandırmasından kaynaklanıyor; gerçek bir uyumsuzluk değil.
5. **5 CHECK kısıtı:** yalnız parantezleme farkı var, kozmetik.

## 6. Sınıf dağılımı ve sınıf tanımları

| Sınıf | Adet | Tanım | Kanıt |
|---|---:|---|---|
| A | 20 | Doğrulandı: TEST geçmişinde aynı sürümle var (9) veya T104 içinde kaynak bölümü olarak uygulanmış (11). | md5, içerik karşılaştırması |
| A+C | 1 | T142: şema doğrulandı, veri de var (tatil günleri 18/18). | md5 ve satır sayısı |
| B | 50 | Şeması T104 hosted temeliyle geldi, veri içermiyor. | Nesne başına TEST varlığı |
| B+C | 33 | Şeması T104 ile geldi, dosya veri de içeriyor (ayrıntı aşağıda). | Nesne ve satır sayıları |
| D | 3 | TEST'te var, GitHub'da yok: T137 ×3. | md5 |
| E | 0 | Eksik/belirsiz dosya yok. | — |

B+C sınıfındaki veri durumu:

| Durum | Dosyalar |
|---|---|
| Verisi TEST'te tam | `service_categories` 4/4, `storage.buckets` 3/3, garanti politikaları 4/4, `finance_runtime_config` 1/1 |
| Verisi TEST'te yok | 27 kombi dosyası (20260927000010–20260928000036) ve `turkey_locations` (il 81→1, ilçe 973→1; TEST'teki tek il/ilçe sentetik "T106") |

D sınıfı 104 dosyanın içinde değildir; bunlar depoda hiç olmayan 3 kayıttır. Toplam: 20 + 1 + 50 + 33 = **104**.

Sınıflandırmada "sonradan kaldırılan" olarak işaretlenen nesneler, repodaki sonraki bir migration tarafından düşürülmüş ya da yerine yenisi konmuş nesnelerdir. Bunlar repo zincirinde de yoktur, dolayısıyla eksiklik sayılmaz. Örnekler:
- `core_rls`: 4 politika
- `dispatch_atomic_accept`: kapasite tetikleyicisi
- `email_auth_registration`: 1 politika
- `t111`: `t111_immutable` tetikleyicisi

## 7. Kök neden (kanıta dayalı)

1. TEST, repo migration'larının CLI ile itilmesiyle kurulmadı. 2026-10-28'de **tek bir kayıtla** (`t104_hosted_bootstrap_t100_t103_v2`) kuruldu. Bu kayıt:
   - hosted için hazırlanmış temel şema dosyalarını (kaynak 1–5, 18),
   - T104'e özel garanti tetikleyicisini (kaynak 6),
   - T100–T103 repo migration'larını (kaynak 7–17)

   bir araya getirdi. Bu yüzden CLI geçmişinde 94 eski dosyanın hiçbiri tek tek görünmüyor.
2. Hosted temel şema yalnız şema, ACL ve politikaları taşıdı. **Kombi ve il/ilçe veri dosyaları bu birleşime alınmadı.** Kaynak listesinde yoklar, T104 ifadelerinde bu tablolara `INSERT` yok.
3. T137'nin 3 kaydı TEST'e uygulandı ama depoya commit edilmedi. Kayıtların başında hâlâ "REVIEW CANDIDATE ONLY. NOT APPLIED TO ANY DATABASE." yorumu duruyor. Yani aday dosya olarak hazırlanmış, sonra olduğu gibi uygulanmış.
4. `supabase db push` bugün çalıştırılsaydı ne olurdu?
   - CLI, TEST'teki T104 ve T137 sürümlerini yerelde bulamayacağı için durur.
   - `--include-all` veya `migration repair` ile zorlanırsa 94 eski dosyayı yeniden çalıştırmaya kalkar. Bu, T104'ün kurduğu nesneleri ve ACL'leri ikinci kez değiştirmeye çalışmak anlamına gelir.
   - Bu risk koruma betiğiyle kapatıldı (bkz. Hosted TEST Migration Planı).

## 8. Bu aşamada yapılan değişiklikler

Hiçbir mevcut migration dosyası yeniden adlandırılmadı, silinmedi veya değiştirilmedi. Gerçek ortamlarda yazma yapılmadı. Commit veya push yapılmadı.

Yeni dosyalar (hepsi takip edilmeyen, onay bekleyen):

**Hosted TEST hattı**
- `supabase/hosted-test/.gitattributes`
- `supabase/hosted-test/history-manifest.json`
- `supabase/hosted-test/history/` (14 JSON)
- `supabase/hosted-test/recovered-t137/` (3 SQL)
- `supabase/hosted-test/history-snapshot.sql`
- `supabase/hosted-test/catalog-fingerprint.sql`

**Referans veri paketi**
- `supabase/reference-data/t151-kombi/.gitattributes`
- `supabase/reference-data/t151-kombi/build-package.mjs`
- `supabase/reference-data/t151-kombi/manifest.json`
- `supabase/reference-data/t151-kombi/fingerprint.sql`
- `supabase/reference-data/t151-kombi/source/vaillant_v1_raw_1422.csv`

**Koruma betiği ve testler**
- `scripts/t151-migration-guard.mjs`
- `tests/t151-db-alignment.test.mjs`
- `tests/t151-db-alignment/`: `build-replica.sh`, `build-repo-chain.sh`, `scenario.sh`, `platform-stub.sql`, `pre-baseline.sql`, `nonkombi-snapshot.sql`, `finance-prereq.sql`, `catalog-diff.mjs`, `.gitignore`

**Raporlar**
- `T151_MIGRATION_ENVANTER_VE_KOK_NEDEN_RAPORU.md`
- `T151_KOMBI_VERI_DURUMU_VE_KURTARMA_RAPORU.md`
- `T151_HOSTED_TEST_MIGRATION_PLANI.md`

**Üretilen paketler** (`output/t151/`, git tarafından yok sayılır; `build-package.mjs` ile yeniden üretilir):
- `t151_kombi_reference_data.sql`
- `t151_kombi_reference_data_rollback.sql`
- `t151_turkey_locations.sql`
- ve bunların `.sha256` dosyaları

## Ek A — 104 migration'ın tam envanteri

Sütun açıklamaları:
- "Nesne repo/TEST": dosyanın tanımladığı nesne sayısı / TEST'te bulunan sayı.
- "Veri satırı repo/TEST": repo zincirindeki / canlı TEST'teki satır sayısı. Tüm kombi tohum dosyaları tablonun **toplam** satırını gösterir.
- Her dosyanın amacı adında yazılıdır; şema değişikliği ve tohum bilgisi "Nesne" ve "Veri" sütunlarında görülür.

**Bağımlılık zinciri:**

| Dosyalar | Bağımlılık |
|---|---|
| 1 | Elle oluşturulmuş 7 tabloya ve 1.422 ham satıra |
| 10–36 | 7–9'daki kombi şemasına |
| 11–13 | 10'daki ham veriye |
| 14–26 ve 30 | Ham satırın tam 5.879 olmasına |
| 32 | `fuel_type` sütununu koşullu ekler |
| T100–T103 | Stage 10/12 finans çekirdeğine |
| T142–T149 | T104 ve T111'e |

| # | Sürüm | Dosya | Sınıf | Nesne repo/TEST | Veri satırı repo/TEST | Kanıt | T104 ilişkisi | Yeniden çalıştırma riski |
|---:|---|---|---|---|---|---|---|---|
| 1 | 20260926000001 | `core_schema` | B+C | 36/36 | service_categories 4/4 | Nesneler TEST'te mevcut (T104 temel şeması) (36/36 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 2 | 20260926000002 | `core_rls` | B | 19/15 · sonradan kaldırılan: 4 | — | Nesneler TEST'te mevcut (T104 temel şeması) (15/19 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 3 | 20260926000003 | `turkey_locations` | B+C | 0/0 | cities 81/1; districts 973/1 | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 4 | 20260926000004 | `customer_address_location_links` | B | 3/3 | — | Nesneler TEST'te mevcut (T104 temel şeması) (3/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 5 | 20260926000005 | `public_location_read` | B | 2/2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (2/2 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 6 | 20260926000006 | `location_select_grants` | B | 0/0 | — | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 7 | 20260926000007 | `boiler_diagnostic_data_model` | B | 50/50 | — | Nesneler TEST'te mevcut (T104 temel şeması) (50/50 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 8 | 20260926000008 | `boiler_access_and_guard_checks` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 9 | 20260926000009 | `boiler_question_evidence_group` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 10 | 20260927000010 | `import_kombi_raw_data` | B+C | 0/0 | official_error_codes_raw 6064/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 11 | 20260927000011 | `seed_demirdokum_model_identity` | B+C | 0/0 | boiler_model_families 141/0; boiler_official_models 229/0; boiler_model_aliases 392/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 12 | 20260927000012 | `seed_vaillant_bosch_buderus_warmhaus_model_identity` | B+C | 0/0 | boiler_model_families 141/0; boiler_official_models 229/0; boiler_model_aliases 392/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 13 | 20260927000013 | `seed_remaining_boiler_model_identity_v2` | B+C | 0/0 | boiler_model_families 141/0; boiler_official_models 229/0; boiler_model_aliases 392/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 14 | 20260927000014 | `seed_vaillant_ecotec_intro_f28_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 15 | 20260927000015 | `seed_vaillant_ecotec_intro_remaining_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 16 | 20260927000016 | `seed_vaillant_remaining_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 17 | 20260927000017 | `seed_bosch_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 18 | 20260927000018 | `seed_buderus_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 19 | 20260927000019 | `seed_demirdokum_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 20 | 20260927000020 | `seed_ariston_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 21 | 20260927000021 | `seed_baymak_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 22 | 20260927000022 | `seed_eca_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 23 | 20260927000023 | `seed_immergas_alpha_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 24 | 20260927000024 | `seed_lambert_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 25 | 20260927000025 | `seed_viessmann_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 26 | 20260927000026 | `seed_warmhaus_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 27 | 20260927000027 | `link_vaillant_ecotec_intro_candidates` | B | 0/0 | — | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 28 | 20260927000028 | `seed_boiler_question_catalog` | B+C | 0/0 | boiler_diagnostic_questions 15/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 29 | 20260927000029 | `seed_boiler_question_effects` | B+C | 0/0 | boiler_question_effects 8445/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 30 | 20260927000030 | `backfill_boiler_candidate_coverage` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 31 | 20260927000031 | `backfill_boiler_questions_and_effects` | B+C | 0/0 | boiler_diagnostic_questions 15/0; boiler_question_effects 8445/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 32 | 20260928000032 | `import_copa_identity_and_fuel` | B+C | 1/1 | official_error_codes_raw 6064/0; boiler_model_families 141/0; boiler_official_models 229/0; boiler_model_aliases 392/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 33 | 20260928000033 | `seed_copa_fault_candidates` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 34 | 20260928000034 | `seed_copa_question_effects` | B+C | 0/0 | boiler_diagnostic_questions 15/0; boiler_question_effects 8445/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 35 | 20260928000035 | `enrich_boiler_action_control_points` | B+C | 0/0 | boiler_fault_candidates 10862/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 36 | 20260928000036 | `enrich_boiler_customer_observations` | B+C | 0/0 | boiler_diagnostic_questions 15/0; boiler_question_effects 8445/0 | Şema nesneleri T104 temelinde; veri TEST'te yok (0 satır) | T104 dışı (bilinçli: T104 yalnız şema/ACL taşıdı) | Yüksek: ham ön koşul (1.422/5.879) yoksa fail-closed; reference-data paketi ile yüklenir |
| 37 | 20261002000001 | `account_auth_stage1` | B | 3/3 | — | Nesneler TEST'te mevcut (T104 temel şeması) (3/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 38 | 20261004000001 | `service_category_integrity` | B | 0/0 | — | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 39 | 20261004000002 | `operation_core` | B | 18/18 | — | Nesneler TEST'te mevcut (T104 temel şeması) (18/18 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 40 | 20261004000003 | `dispatch_atomic_accept` | B | 3/1 · sonradan kaldırılan: 2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 41 | 20261004000004 | `operation_security_rls` | B | 11/11 | — | Nesneler TEST'te mevcut (T104 temel şeması) (11/11 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 42 | 20261004000005 | `accepted_price_snapshot` | B | 4/4 | — | Nesneler TEST'te mevcut (T104 temel şeması) (4/4 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 43 | 20261004000006 | `operational_event_history` | B | 10/10 | — | Nesneler TEST'te mevcut (T104 temel şeması) (10/10 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 44 | 20261004000007 | `operation_lifecycle_guard` | B | 6/6 | — | Nesneler TEST'te mevcut (T104 temel şeması) (6/6 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 45 | 20261004000008 | `operation_access_hardening` | B | 9/9 | — | Nesneler TEST'te mevcut (T104 temel şeması) (9/9 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 46 | 20261004231649 | `service_request_creation` | B | 3/3 | — | Nesneler TEST'te mevcut (T104 temel şeması) (3/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 47 | 20261005012645 | `stage2_service_role_reads` | B | 0/0 | — | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 48 | 20261005025943 | `service_request_assessment_snapshot` | B | 4/4 | — | Nesneler TEST'te mevcut (T104 temel şeması) (4/4 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 49 | 20261005122856 | `stage3_accepted_maximum_price` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 50 | 20261005145000 | `stage4_technician_management` | B | 12/12 | — | Nesneler TEST'te mevcut (T104 temel şeması) (12/12 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 51 | 20261005165245 | `technician_signup_onboarding` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 52 | 20261005193656 | `stage4_final_product_corrections` | B+C | 22/22 | storage.buckets 3/3 | Nesneler TEST'te mevcut (T104 temel şeması) (22/22 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 53 | 20261006184500 | `stage4_boiler_service_role_grants` | B | 0/0 | — | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 54 | 20261006221345 | `stage5_find_eligible_technicians` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 55 | 20261006225806 | `stage5_remove_fixed_active_job_capacity` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 56 | 20261006230127 | `stage5_require_approved_category_on_accept` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 57 | 20261007005802 | `service_request_scheduling_model` | B | 2/2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (2/2 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 58 | 20261007012744 | `add_scheduled_service_request_rpc` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 59 | 20261007012821 | `harden_unpriced_service_request_compatibility` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 60 | 20261007012845 | `add_scheduled_priced_service_request_rpc` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 61 | 20261007012856 | `harden_priced_service_request_compatibility` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 62 | 20261007032904 | `enforce_single_active_job_and_appointment` | B | 2/2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (2/2 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 63 | 20261007043358 | `create_service_appointment_rpc` | B | 3/3 | — | Nesneler TEST'te mevcut (T104 temel şeması) (3/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 64 | 20261007073033 | `allow_direct_job_completion` | B | 2/2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (2/2 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 65 | 20261007213150 | `assignment_timeout_redistribution` | B | 21/21 | — | Nesneler TEST'te mevcut (T104 temel şeması) (21/21 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 66 | 20261008000451 | `start_initial_distribution_on_request_creation` | B | 3/3 | — | Nesneler TEST'te mevcut (T104 temel şeması) (3/3 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 67 | 20261008094945 | `stage9_admin_manual_assignment` | B | 2/2 | — | Nesneler TEST'te mevcut (T104 temel şeması) (2/2 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 68 | 20261008135114 | `stage9_admin_manual_assignment_candidates` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 69 | 20261008150736 | `stage9_final_assignment_boundary` | B | 14/14 | — | Nesneler TEST'te mevcut (T104 temel şeması) (14/14 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 70 | 20261009120000 | `stage10_case_core` | B+C | 30/30 · son hali farklı: fn:public.stage10_require_category_warranty_policy() | service_category_warranty_policies 4/4 | Nesneler TEST'te mevcut (T104 temel şeması) (30/30 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 71 | 20261009121000 | `stage10_case_workflows` | B | 23/23 | — | Nesneler TEST'te mevcut (T104 temel şeması) (23/23 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 72 | 20261009122000 | `stage10_private_evidence_kpi_admin` | B+C | 11/11 | storage.buckets 3/3 | Nesneler TEST'te mevcut (T104 temel şeması) (11/11 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 73 | 20261011000625 | `customer_technician_auth_profiles` | B+C | 14/14 | storage.buckets 3/3 | Nesneler TEST'te mevcut (T104 temel şeması) (14/14 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 74 | 20261011084530 | `auth_profile_security_hardening` | B | 6/6 | — | Nesneler TEST'te mevcut (T104 temel şeması) (6/6 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 75 | 20261011215411 | `stage12_finance_core` | B+C | 20/20 | finance_runtime_config 1/1 | Nesneler TEST'te mevcut (T104 temel şeması) (20/20 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 76 | 20261011215509 | `stage12_finance_gate_lifecycle` | B | 21/21 | — | Nesneler TEST'te mevcut (T104 temel şeması) (21/21 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 77 | 20261013101905 | `email_auth_registration` | B | 22/21 · sonradan kaldırılan: 1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (21/22 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 78 | 20261013154300 | `admin_email_readiness` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 79 | 20261013172111 | `admin_session_authorization` | B | 4/4 | — | Nesneler TEST'te mevcut (T104 temel şeması) (4/4 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 80 | 20261014193758 | `stage12_iyzico_integration_draft` | B | 14/14 | — | Nesneler TEST'te mevcut (T104 temel şeması) (14/14 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 81 | 20261014220856 | `stage12_iyzico_lifecycle_activation` | B | 5/5 | — | Nesneler TEST'te mevcut (T104 temel şeması) (5/5 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 82 | 20261014234840 | `stage12_iyzico_refund_context_volatility` | B | 0/0 | — | Nesneler TEST'te mevcut (T104 temel şeması) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 83 | 20261015104311 | `stage12_iyzico_reconciliation_issue_resolution` | B | 1/1 | — | Nesneler TEST'te mevcut (T104 temel şeması) (1/1 nesne) | T104 hosted baseline (kaynak 1-5) içinde | Yüksek (DDL/ACL yeniden): guard T151_LEGACY_MIGRATION |
| 84 | 20261025000345 | `t100_lifecycle_core` | A | 10/10 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 85 | 20261025082226 | `t100_customer_cancellation` | A | 8/8 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 86 | 20261025082531 | `t100_technician_cancellation` | A | 7/7 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 87 | 20261025083252 | `t100_completion_queue` | A | 5/5 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 88 | 20261025083755 | `t100_complaint_finance_decisions` | A | 9/9 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 89 | 20261025084022 | `t100_finance_simulation` | A | 11/11 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 90 | 20261025090752 | `t100_integration_guards` | A | 15/15 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 91 | 20261025172322 | `t102_review_remediation` | A | 25/25 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 92 | 20261025191458 | `t103_additional_authorizations` | A | 11/11 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 93 | 20261025191958 | `t103_multi_payment_settlement` | A | 12/12 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 94 | 20261025192501 | `t103_provider_parts_and_review` | A | 19/19 | — | T104 statements içinde "-- T104 source N" bölümü; begin/commit hariç içerik birebir | T104 kaynak bölümü olarak uygulandı | Yüksek (ikinci kez DDL); guard T151_LEGACY_MIGRATION |
| 95 | 20261031102054 | `t111_central_admin_security` | A | 27/26 · sonradan kaldırılan: 1 | — | TEST schema_migrations 20261031102054: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 96 | 20261031111559 | `t111_verified_multi_authorization_fees` | A | 1/1 | — | TEST schema_migrations 20261031111559: içerik eşleşmesi (boşluk/yorum normalize) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 97 | 20261209125344 | `t142_staging_finance_and_cron_readiness` | A+C | 30/30 | t142_turkey_public_holidays 18/18 | TEST schema_migrations 20261209125344: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 98 | 20261209125405 | `t142_staging_cron_readiness` | A | 7/7 | — | TEST schema_migrations 20261209125405: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 99 | 20261210113828 | `t143_direct_additional_charge` | A | 18/18 | — | TEST schema_migrations 20261210113828: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 100 | 20261210190000 | `t144_direct_charge_outcome_and_settlement` | A | 9/9 | — | TEST schema_migrations 20261210190000: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 101 | 20261210230000 | `t145_finance_reconciliation_and_capture_fence` | A | 7/7 | — | TEST schema_migrations 20261210230000: içerik eşleşmesi (ham birebir) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 102 | 20261211090000 | `t147_refund_context_volatility_regression` | A | 0/0 | — | TEST schema_migrations 20261211090000: içerik eşleşmesi (boşluk/yorum normalize) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 103 | 20261211120000 | `t148_refund_context_direct_charge` | A | 1/1 | — | TEST schema_migrations 20261211120000: içerik eşleşmesi (boşluk/yorum normalize) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |
| 104 | 20261211150000 | `t149_full_refund_terminal_close` | A | 2/2 | — | TEST schema_migrations 20261211150000: içerik eşleşmesi (boşluk/yorum normalize) | T104 sonrası; TEST geçmişinde aynı sürüm | Yok: guard T151_ALREADY_APPLIED ile reddeder |

