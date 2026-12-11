# T152 — Supabase Güvenlik ve Migration Raporu

Tarih: 11 Aralık 2026. TEST'te yalnız salt okunur sorgu çalıştırıldı. Tüm değişiklikler yerel ve izole replikalarda test edildi.

## 1. Yeniden doğrulama: TEST, salt okunur (§9)

| Bulgu | Değer |
|---|---|
| anon rolünde TRUNCATE olan public tablo | **25** (aşağıdaki liste) |
| authenticated rolünde TRUNCATE olan public tablo | **25** |
| Aynı tablolarda anon REFERENCES / TRIGGER / MAINTAIN | 25 / 25 / 25 |
| anon SELECT | yalnız `cities`, `districts` |
| authenticated SELECT | 9 tablo (cities, districts, service_appointments, service_dispatch_candidates, service_dispatches, service_jobs, service_quotes, technician_documents, users); INSERT/UPDATE/DELETE yok |
| `public.set_updated_at()` | `=X/postgres` (PUBLIC EXECUTE). SECURITY DEFINER değil; 27 tetikleyici kullanıyor |
| PUBLIC'in çalıştırabildiği başka fonksiyon (public, t100_private, account_private) | yok |
| authenticated'ın çalıştırabildiği fonksiyonlar | 10: RLS yardımcıları (`can_access_service_request` vb., `is_app_admin`, `is_active_app_technician`, `email_account_ready`, `stage10_can_read_case_evidence`) ve `set_updated_at` |
| SECURITY DEFINER fonksiyon | 167; **hepsinde `search_path` sabit** |
| RLS kapalı public tablo | **0** |
| Varsayılan ACL | `postgres` ve `supabase_admin` için yeni tablolarda anon/authenticated'a `arwdDxtm` |

Etkilenen 25 tablo:
- boiler_diagnosis_answers, boiler_diagnosis_candidates, boiler_diagnosis_sessions
- boiler_diagnostic_questions, boiler_fault_candidates
- boiler_field_parts, boiler_field_results, boiler_followups
- boiler_model_aliases, boiler_model_families, boiler_official_models
- boiler_question_effects, boiler_repair_pricing
- cities, districts
- customer_addresses, customer_profiles
- diagnostic_logs, official_error_codes_raw
- service_categories, service_requests, service_types
- technician_profiles, technician_service_areas, technician_service_categories

**Kök neden:** Bu tablolar platformun varsayılan ACL'i (`arwdDxtm`) ile oluşturuldu. Sonraki sertleştirmeler SELECT/INSERT/UPDATE/DELETE'i geri aldı, ancak TRUNCATE, REFERENCES, TRIGGER ve MAINTAIN'e dokunmadı.

TRUNCATE RLS'ye tabi değildir. PostgREST TRUNCATE sunmadığından bugün doğrudan sömürülebilir bir yol bulunmadı. Ancak bu yetki tüm satır politikalarını aşar ve gereksizdir.

## 2. Düzeltme: en dar kapsam

Dosya: `supabase/migrations/20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql`

Yaptıkları:
- public tablolarda anon ve authenticated'dan **yalnız** `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` geri alınır.
- `postgres` varsayılan ACL'inden aynı 4 yetki çıkarılır; yeni tablolar da bu yetkileri almaz.
- `set_updated_at()` EXECUTE yetkisi PUBLIC, anon ve authenticated'dan alınır. Tetikleyici çalışırken EXECUTE kontrol edilmez.
- Sonunda öz denetim yapılır: kalan açık yetki varsa `raise exception`.

Dokunmadıkları:
- SELECT/INSERT/UPDATE/DELETE
- RLS politikaları
- fonksiyon gövdeleri
- service_role
- SECURITY DEFINER fonksiyonlar
- uygulama RPC yetkileri

Yeniden çalıştırılabilir: ikinci çalıştırma işlem yapmaz.

## 3. Yerel testler

`tests/t152-security/permission-check.sql`, replikada `BEGIN … ROLLBACK` içinde çalıştırıldı; replika değişmedi. Sonuç **12/12 PASS**:
- Öncesi: anon TRUNCATE 25 tablo.
- Migration iki kez çalıştırıldı (rerun); sonrasında 4 yetki için anon ve authenticated açık tablo sayısı 0.
- NEG: anon ve authenticated `TRUNCATE service_requests` → *permission denied*.
- NEG: anon ve authenticated `select set_updated_at()` → *permission denied*.
- POS: anon `cities` ve authenticated `districts` okunabiliyor.
- POS: authenticated `is_app_admin()` çalışıyor.
- POS: service_role `service_requests` okuyabiliyor.
- POS: EXECUTE yetkisi olmayan service_role güncelleme yaptığında `set_updated_at` tetikleyicisi çalışıyor.

`tests/t152-security/integration.sh`: yeni replika kuruldu, yetki kontrolü yapıldı, migration iki kez uygulandı, ardından T151 kombi ve finans senaryosunun tamamı çalıştırıldı. Sonuç **tamamı PASS**.

Aynı replikada (migration uygulanmış) finans SQL takımları:

| Takım | Sonuç |
|---|---|
| T143 | `T143_A01_A16_SQL_PASS` |
| T144 | `T144_A01_A16_F1_F2_SQL_PASS` |
| T145 | `T145_SQL_REGRESSION_PASS` |

Finans ve kombi RPC'leri bozulmadı.

## 4. Migration hattı ve guard (§8)

T151'de kurulanlar korundu:
- Ayrı Hosted TEST hattı: `supabase/hosted-test/`, 14 kayıt
- Beklenen proje kimliği kontrolü
- Beklenen geçmiş kontrolü (md5)
- dry-run
- 94 eski migration'ın yeniden çalıştırılmasını reddetme

**Hiçbir eski migration uygulanmış gibi işaretlenmedi. TEST sıfırlanmadı.**

T152'de `scripts/t151-migration-guard.mjs`'e eklenenler:

| Eklenti | Açıklama | Ret kodu |
|---|---|---|
| Yetki kontrolü | `--privileges <json>` (`supabase/hosted-test/privilege-snapshot.sql` çıktısı). Uygulayıcı rol `postgres` olmalı ve public'te CREATE yetkisi bulunmalı. RLS kapalı tablo veya search_path'siz SECURITY DEFINER varsa her aşamada ret | `T152_APPLIER_REFUSED`, `T152_PRIVILEGE_REGRESSION`, `T152_PRIVILEGES_UNREADABLE` |
| Geri alma şartı | Planlanan her dosya için `supabase/hosted-test/rollback/<dosya>.rollback.sql` gerekir. Geri alma otomatik değildir | `T152_ROLLBACK_MISSING` |
| Uygulama sonrası doğrulama | `--verify-after`: canlı geçmiş tam olarak manifest + planlanan dosyalar olmalı; önceki kayıtlar değişmemiş olmalı. Sonrası yetki görüntüsünde açık yetki kalmamalı | `T152_APPLY_UNVERIFIED`, `T151_HISTORY_DRIFT` |
| Katı mod | CLI'da `--ci` dışında varsayılan. Programatik `evaluate()` geriye uyumlu, böylece T151 testleri değişmedi | — |

Geri alma dosyası `rollback/20261211160000_….rollback.sql`:
- Hedef korumalıdır: 20261211160000 uygulanmamışsa veya T104 bootstrap yoksa reddeder.
- Tek işlemdir.
- TEST'te gözlenen önceki yetkileri birebir geri verir.
- Uygulandıktan sonra sırayla `supabase migration repair --status reverted 20261211160000` ve `--verify-after` çalıştırılır.
- **Yalnız ayrı onayla** kullanılır.

Test sonuçları:
- `tests/t152-migration-guard.test.mjs`: 5/5
- `tests/t151-db-alignment.test.mjs`: 10/10

Muhasebe testi, yeni dosyayı açık bir "bekleyen" listesiyle sayar. 104 dosyanın 10 uygulanmış + 94 eski dağılımı aynen korunuyor.

## 5. TEST'e uygulama prosedürü

1. `history-snapshot.sql` ve `privilege-snapshot.sql`'i salt okunur çalıştır, çıktıları JSON olarak kaydet.
2. Dry-run:
   ```
   node scripts/t151-migration-guard.mjs --project-ref ysbaycbflopdmzwfhhnc --history before.json --privileges priv-before.json --pending supabase/migrations/20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql
   ```
3. **Ayrı onayla:** dosyayı `postgres` olarak tek işlemde uygula ve geçmişe kaydet.
4. Sonrası:
   ```
   node scripts/t151-migration-guard.mjs --verify-after --project-ref ysbaycbflopdmzwfhhnc --history after.json --privileges priv-after.json --pending <aynı dosya>
   ```
5. Aynı değişiklikte `history-manifest.json` ve `history/*.json`'a yeni kaydı ekle.

**Sıra kısıtı:** T151 kombi ve il/ilçe paketleri TEST geçmişinin tam 14 kayıt olmasını şart koşar. Bu migration'dan önce uygulanmalıdır. Ters sırada paketler güvenli biçimde reddeder; veri bozulmaz.

## 5a. TEST'e uygulama (11.12.2026, kurucu onayıyla)

| Adım | Sonuç |
|---|---|
| Ön durum (salt okunur) | Geçmiş 14 kayıt, son kayıt `20261211150000`. Uygulayıcı `postgres`. 25 tablo açık. `set_updated_at()` PUBLIC EXECUTE. RLS kapalı tablo yok. `search_path` ayarsız SECURITY DEFINER yok. |
| Koruma betiği kuru çalıştırma (katı mod) | `allowed`; yalnız `20261211160000` bekliyor. Geri alma dosyası bulundu. Dosya sha256 `ccdeb01f…4fc8`. |
| Uygulama | Supabase MCP `execute_sql` ile **tek işlem** (`begin … commit`). Migration ve `schema_migrations` kaydı aynı işlemde yazıldı: sürüm `20261211160000`, ad `t152_revoke_app_role_table_maintenance_privileges`, tek deyim = dosyanın birebir içeriği. `apply_migration` kullanılmadı, çünkü sürümü kendi zaman damgasıyla yazar ve manifestle uyuşmazdı. |
| Sonrası (salt okunur) | Açık tablo 0. PUBLIC EXECUTE fonksiyon 0. RLS kapalı tablo 0. Uygulama DML/SELECT yetkileri değişmedi: 11 yetki; anon yalnız `cities` ve `districts` okuyabiliyor. `set_updated_at` tetikleyicileri 27. Kombi ve il/ilçe verisi yerinde. |
| Kayıt doğrulaması | TEST'teki kaydın md5 değeri `ecb1348e…ef29`; depodaki dosyanın md5 değeriyle birebir aynı. |
| Koruma betiği `--verify-after` | `verified`: 15 kayıt; yetki kontrolü `after` PASS. |
| Manifest | `history-manifest.json` ve `history/20261211160000_…json` aynı değişiklikte eklendi. Yeni manifestle aynı dosya `T151_ALREADY_APPLIED` ile reddediliyor. Bekleyen dosya yok. |
| Testler | `t151-db-alignment` ve `t152-migration-guard` yeni gerçek duruma göre güncellendi; assertion'lar gevşetilmedi. Uygulama öncesi senaryolar artık 14 kayıtlık manifesti açıkça kullanıyor. Yeni test, kaydın birebir aynı olduğunu ve tekrar uygulamanın reddedildiğini doğruluyor. Sonuç: 29/29. |
| Replika betiği | `build-replica.sh`, `REPLICA_HEAD` sınırı aldı. Varsayılan `20261211150000`, yani T151 paketlerinin sabitlendiği durum. Tam geçmiş için `REPLICA_HEAD=99999999999999`. |

**Geri alma notu:** Bu migration'ın geri alma dosyası hazır; ayrı onay gerektirir. Kombi ve il/ilçe paketlerinin T151 geri alma dosyaları 14 kayıtlık geçmişe sabitlendiği için artık TEST'te `T151_TARGET_REFUSED` ile reddeder. Veri bozulmaz, ama geri alma gerekirse ya önce bu migration geri alınmalı ya da paketler yeni geçmişe göre yeniden üretilmeli.

## 6. Kalan risk

- Varsayılan ACL'de `supabase_admin` için de aynı geniş yetkiler var. Supabase platform rolü olduğundan bu migration ona dokunmuyor; platform tarafından yönetilen bir alan.
- Production ve eski Staging incelenmedi ve değiştirilmedi. Aynı sorun büyük olasılıkla oralarda da vardır; ayrı manifest ve onay gerekir.
- **Yayını engelliyor mu:** Bugün doğrudan sömürü yolu bulunmadı. Yine de yayın öncesi uygulanması önerilir.
