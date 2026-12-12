# T154 A5 — TEST Migration Uygulama Raporu

**Tarih:** 2026-12-12
**Commit:** `5158deeb810838befbb2317e713dc63b5d1f2f7f`
**TEST projesi:** `ysbaycbflopdmzwfhhnc` (`hizmetpey-ui-test`)

**Onay:** Kullanıcı önce TEST uygulamasını yetkilendirdi. Ön kontrol raporundan (`T154_A5_TEST_UYGULAMA_ON_KONTROL_RAPORU.md`) sonra da gönderim yöntemi için "CLI ile gönder" dedi.

**Sonuç:** A5 TEST'e **tek işlemle uygulandı ve doğrulandı**. Eski Staging, Production ve diğer projelere dokunulmadı. Commit, push, deploy, Sandbox çağrısı ve bayrak değişikliği yapılmadı.

## 1. İşlem öncesi durum

Ayrıntılar ön kontrol raporunda. Özet:

| Alan | Değer |
|---|---|
| Migration geçmişi | 17 kayıt, son kayıt `20261213100000`; manifestle aynı (t151 guard, katı kip: `allowed`) |
| `merchant_model` | `standard` |
| `finance_payment_items` / `finance_payout_assignments` | 0 / 0 |
| A1 / A3 nesneleri | Mevcut |
| A5 nesneleri | Yok |
| Fonksiyon kataloğu | md5 `83afe799054f0b7c151ba79e8b6bd4ca`, 606 kısıt (replikanın A5 öncesi durumuyla aynı) |
| Finans kayıtları | 18 niyet, 6 iyzico işlemi, 10 sonuçlandırma, 5 uzlaştırma kaydı, 0 alt üye |

Gönderimden hemen önce aynı durum tekrar doğrulandı: 17 kayıt, `standard`, 0 / 0, A5 yok.

## 2. Çalıştırılan dosya

**Migration:** `supabase/migrations/20261214100000_t154_a5_marketplace_payout.sql`
- md5 `1d41f69bdebc75e04b815be587b42dd2`
- SHA-256 `00ecbded49dd91c43fd2bd736e3dbb47fa16eb203892cf0f5d920bf13c4cf57e`
- İçeriği değiştirilmedi.

**Gönderilen uygulama metni:** `output/t154-a5/a5-test-apply.sql`
- 131.683 bayt, SHA-256 `6045aac9838c33f167b8a95cd35e48ede653adc78566148200f8d7e03e87dc1f`
- `output/t154-a5/build-apply.cjs` betiği tarafından commit'teki dosyanın baytlarından üretildi. Yerleşimi A3 ile aynı:
  - Migration gövdesi, dosyanın kendi `begin;`/`commit;` satırları çıkarılarak dış işleme yerleştirildi.
  - Geçmiş kaydına dosyanın tamamı aynen yazıldı.
- Gönderimden önce doğrulandı: metindeki kayıt bölümü commit'teki dosyayla birebir aynı.

**İşlemdeki güvenlik kapıları:**
1. Ön durum: tam 17 kayıt, son kayıt `20261213100000`, A5 kaydı yok.
2. Yazılan kaydın md5'i commit'teki dosyayla aynı.
3. Uygulama sonrası tam 18 kayıt.
4. Katalog parmak izi replikayla aynı: `4680bcecb7a387a4aa4b3ad0258ab70c`.

Migration'ın kendi öz denetimleri de işlem içinde çalıştı: A1/A3 mevcut, A5 yok, `merchant_model=standard`, A1 tabloları boş, yetki sapması yok.

**Gönderim yöntemi:**
```
supabase db query --linked --project-ref ysbaycbflopdmzwfhhnc -f output/t154-a5/a5-test-apply.sql
```
- Supabase CLI v2.119.0, Management API üzerinden.
- MCP `execute_sql` kullanılmadı; metin büyüklüğü nedeniyle aracısız dosya gönderimi tercih edildi (bkz. ön kontrol raporu §3).
- Doğrulama sorgularının hepsi MCP üzerinden ve salt okunur yapıldı.

## 3. Migration sonucu

- CLI çıkış kodu **0**; sonuç satırı yok.
- Kapıların hepsi geçti. Herhangi biri başarısız olsaydı işlemin tamamı geri alınacaktı.

## 4. Migration geçmişi doğrulaması

| Kontrol | Sonuç |
|---|---|
| Kayıt sayısı | **18** |
| İlk 17 kayıt | Önceki anlık görüntüyle birebir aynı (sürüm, ad, md5) |
| Yeni kayıt | `20261214100000 t154_a5_marketplace_payout`, md5 `1d41f69bdebc75e04b815be587b42dd2` (= commit), 1 ifade |
| t151 `verifyAfter` | **`verified`**: 18 kayıt; uygulanan kayıt planlanan dosyayla eşleşiyor |
| Repo manifesti ↔ canlı | `T151_HISTORY_DRIFT`. Bekleniyordu; manifest A5 kaydını henüz içermiyor (bkz. §8) |

## 5. Uygulama sonrası doğrulama (MCP, salt okunur)

| # | İstenen kontrol | Gerçek sonuç |
|---|---|---|
| 1 | A5 nesneleri | `finance_marketplace_operations` ve `finance_merchant_model_history` tabloları var, RLS açık. 20 A5 fonksiyonu var. Tetikleyiciler: `finance_runtime_config_merchant_model_lock`, `finance_marketplace_operations_guard`, `finance_merchant_model_history_append_only`. İndeksler: `finance_payout_queue_idx`, `finance_marketplace_ops_one_in_flight_uq`, `…_assignment_idx`, `…_intent_idx`. Kısıtlar: `finance_payout_hold_check`, `finance_payout_lease_check`, `finance_payment_items_initial_price_check`. Eski A1 "= 0" kısıtı kaldırılıp amaca göre ayrılan kısıtla değiştirilmiş. **Katalog parmak izi `4680bcec…` = replika.** Fonksiyon kataloğu `aca998c9e7f9f2b03b83af4a14cd6ff1`, 647 kısıt (= replika). |
| 2 | Ek maliyet %100 / %0 | `finance_marketplace_split_for(1001,1,'additional')` → teknisyen **1001**, platform **0**, 10000 bps |
| 3 | Ana hizmet %70 / %30 | `split_for(1001,1,'service')` → **701 / 300**; `finance_marketplace_split(10000,1)` → **7000 / 3000**. Kısmi yakalama ters ölçekleme: `t154_submerchant_price_for(4200,10000,6000)` = 7000 |
| 4 | 24 saat kuralı | `CHECK ((service_completed_at IS NOT NULL) AND (approve_not_before = service_completed_at + '24:00:00'))`. Onay kapısında `payout_hold_24h` kuralı mevcut |
| 5 | Yanlış teknisyen / tutar | Onay kapısında `wrong_technician` ve `wrong_amount` kuralları mevcut. Kapı şikâyet tablolarını okumuyor |
| 6 | `anon` / `authenticated` | Hiçbir `t154_*` / `finance_marketplace_split*` fonksiyonunu **çağıramıyor** (iki liste de boş). Dört hak ediş tablosunda SELECT yetkisi de yok |
| 6 | `service_role` | Dört tabloda yalnızca SELECT var, yazma yok. 9 kuyruk RPC'sini (`t154_payout_*`) çağırabiliyor. İç fonksiyonlardan yalnızca `t154_finance_work_in_progress` çağrılabiliyor; bu, migration'da bilinçli verilmiş salt okunur bir durum fonksiyonu. Onay kapısı, `block`, `open_issue` ve tetikleyici fonksiyonları çağrılamıyor |
| 6 | Genel yetki görüntüsü | RLS kapalı tablo yok; `search_path` tanımsız SECURITY DEFINER yok; herkese açık EXECUTE yok; uygulama rollerinde bakım yetkisi yok. t151 `checkPrivileges(after)`: temiz |
| 7 | Standart yapılar | `finance_payment_intents`, `finance_iyzico_operations`, `t100_finalizations`, `finance_reconciliation_issues`, `finance_runtime_config`, `finance_commission_policies` mevcut. `finance_iyzico_claim_operation` (T145 çiti) mevcut. `finance_iyzico_operations` imza kısıtı mevcut. Finans kayıt sayıları değişmedi: 18 / 6 / 10 / 5, 0 alt üye |
| 8 | `merchant_model` | **`standard`**; model tarihçesi 0 kayıt |
| 9 | Kuyruk ve iyzico | `t154_payout_runtime_ready()` = **false**; `t154_payout_candidates` = `[]`; `t154_payout_claim_next` = `null`; pazaryeri işlem kaydı 0; kalem / atama 0 / 0. `IYZICO_MARKETPLACE_ENABLED` değiştirilmedi; tick hiçbir cron'a bağlı değil |
| 10 | Geçmiş ↔ şema | Geçmiş kaydı md5'i commit dosyasıyla, katalog parmak izi replikayla aynı. `verifyAfter = verified` |

`t154_payout_candidates` ve `t154_payout_claim_next`, `postgres` rolüyle yalnızca durumu okumak için çağrıldı. Çalışma zamanı hazır olmadığından ikisi de ilk satırda döndü ve yazma yapmadı.

## 6. Yerel entegrasyon ve regresyon testleri

Ağ bağlantısız replika `hizmetpey-t151-t154a1-20261212` üzerinde, TEST'ten önce çalıştırıldı.

| Adım | Sonuç |
|---|---|
| Kapılı uygulama metni | exit 0; 18 kayıt; md5 ve parmak izi eşleşti |
| İkinci çalıştırma | Reddedildi (`T154_A5_APPLY_REFUSED`) |
| Rollback | Katalog başlangıçla birebir aynı (`83afe799…`, 606) |
| Yeniden kurulum | exit 0; aynı parmak izi |
| SQL paketleri | `T154_A5_INTEGRATION\|PASS`, `T154_A1_INTEGRATION\|PASS\|A1_PLUS_A3`, `T154_A3_INTEGRATION\|PASS`, `T143_A01_A16_SQL_PASS`, `T144_A01_A16_F1_F2_SQL_PASS`, `T145_SQL_REGRESSION_PASS` |

Replikanın son durumu: A5 uygulanmış ve 18 kayıtlı. TEST ile aynı.

## 7. Tespit edilen sorunlar ve kalan riskler

| # | Konu | Durum |
|---|---|---|
| S1 | **`cli_login_postgres` rolü** | Supabase CLI her çağrıda bu geçici giriş rolünü oluşturuyor veya parolasını yeniliyor. Rol `postgres` üyesi; şu anki geçerlilik sonu `2026-12-12 04:43:58 UTC`. Rol kaldırılmadı ve değiştirilmedi. Parola süresi dolunca giriş yapılamaz, ama rol TEST'te kalır. Kaldırılıp kaldırılmayacağı ayrı bir karar |
| R1 | Model geçişi | TEST'te 2 `pending_authorization` ve 5 `requires_review` niyet, 6 çözülmemiş iyzico işlemi ve 5 açık uzlaştırma kaydı var. `t154_finance_work_in_progress()` = `payment_in_progress`. Bu kayıtlar kapanmadan `merchant_model` geçişi reddedilir. Kilit tasarlandığı gibi çalışıyor; A6 öncesinde bu kayıtların nasıl kapatılacağına karar verilmeli |
| R2 | Repo manifesti | `history-manifest.json` ve `history/20261214100000_….json` henüz güncellenmedi. t151 guard canlı geçmişe karşı `T151_HISTORY_DRIFT` verir. `tests/t151-db-alignment.test.mjs` A5'i hâlâ "bekleyen" sayıyor. A1/A3'teki gibi ayrı, onaylı bir "record" commit'i gerekir |
| R3 | A5 rollback | TEST'te rollback ancak A5 tabloları boşken çalışır; geçmiş kaydını silmez. Gerekirse ayrı onayla ve kaydın silinmesi ayrıca planlanarak yapılmalı |
| R4 | A5 raporundaki A6/A7 riskleri | Değişmedi: tick bağlantısı, iadeler, D7 muhasebe hesapları, Sandbox ölçümleri vb. |

## 8. TEST'in son durumu

| Alan | Durum |
|---|---|
| Migration geçmişi | 18 kayıt; son kayıt `20261214100000 t154_a5_marketplace_payout` |
| A5 şeması | Uygulandı; parmak izi replikayla aynı |
| `merchant_model` | `standard` |
| Pazaryeri çalışma zamanı | Kapalı (`runtime_ready=false`) |
| Hak ediş kuyruğu | Boş ve etkin değil |
| Finans verisi | Değişmedi |
| Bayraklar | Değişmedi |
| Ek rol | `cli_login_postgres` mevcut (S1) |

## 9. Sonraki adımlar

İşlem burada durduruldu. Aşağıdakiler ayrı onay gerektiriyor:
- R2 kayıt commit'i (manifest + history JSON + t151 testi + bu raporlar)
- S1 rol kararı
- A6

## 10. Kayıt eşitlemesi (R2), yerel hazırlık

A1 ve A3 kayıt commit'leriyle (`e453d03a`, `a3857585`) aynı yöntem izlendi.

**Kayıt dosyaları**
- `supabase/hosted-test/history/20261214100000_t154_a5_marketplace_payout.json`:
  - Biçim: `JSON.stringify([ifade])`, A3 ile aynı. 64.606 bayt.
  - İçerik TEST'teki kayıtla bayt düzeyinde aynı: SHA-256 `00ecbded…cf57e`, 63.742 bayt, md5 `1d41f69bdebc75e04b815be587b42dd2`, `created_by` boş.
- `supabase/hosted-test/history-manifest.json`: 18. kayıt eklendi (8 satır). Eski 17 kayıt ve diğer alanlar değişmedi; biçim korundu (`JSON.stringify(…,null,1)` ve sondaki satır sonu).

**Testler**
- `tests/t151-db-alignment.test.mjs`:
  - 18 kayıt; A5 artık "uygulanmış", bekleyen dosya yok.
  - Guard başı `20261214100000`.
  - Örnek bekleyen sürümler yeni başın ötesine taşındı (`20261215…`).
- `tests/t154-marketplace-payout.test.mjs`: yeni **A5-26** testi.
  - Uygulamadan önce A5 tek bekleyen dosya olarak izinliydi.
  - Kayıt commit dosyasıyla bayt düzeyinde aynı (md5 ve SHA-256).
  - Yeniden çalıştırma `T151_ALREADY_APPLIED` ile reddediliyor.

**Canlı karşılaştırma (salt okunur)**
- TEST'in 18 kaydı yeni manifestle sürüm, ad ve md5 bazında birebir aynı.
- t151 guard (katı kip): `allowed`, baş `20261214100000`, 18 kayıt, bekleyen 0.
