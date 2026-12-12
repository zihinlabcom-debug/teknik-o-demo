# T154 A5 — Pazaryeri Hak Ediş ve Ödeme Güvenliği: Sonuç Raporu

**Tarih:** 2026-12-12
**Dal / başlangıç:** `codex/t112-native-mobile` @ `3e7896025d775ea0c7a5e23c8ae343b360846fde`
**Durum:** Yerel geliştirme tamamlandı. **Commit, push, merge ve deploy yapılmadı.** Supabase TEST, eski Staging ve Production ortamlarına dokunulmadı. Gerçek iyzico Sandbox çağrısı yapılmadı. Ödeme modeli bayrakları açılmadı.

> **Önemli:** Bu rapordaki sağlayıcı testleri **sahte sağlayıcıyla** yapıldı. Veritabanı testleri **yerel, ağ bağlantısız PostgreSQL replikasında** çalıştı. Hiçbiri Sandbox başarısı değildir.

---

## 1. Başlangıç doğrulaması

- `git rev-parse HEAD` = `git rev-parse origin/codex/t112-native-mobile` = `3e7896025d775ea0c7a5e23c8ae343b360846fde`.
- Başlangıçta önceden var olan 22 girdi vardı: 10 değiştirilmiş (M) ve 12 izlenmeyen dosya. Hepsi korundu.
  - Değiştirilmiş: T152 raporları, `mobile/apps/*/eas.json`, `tests/t146-live-sandbox/*`.
  - İzlenmeyen: T142–T153 raporları, `IYZICO_SANDBOX_GECIS_DENETIMI.md`, `T142_INCELEME.patch`, `T145_BAGIMSIZ_DENETIM.zip`.
- `git reset/stash/clean` kullanılmadı. Önceden değiştirilmiş dosyalara dokunulmadı.

## 2. Dosya bazlı izin listesi ve sonuç

### 2.1 Yeni dosyalar

| Dosya | Satır | SHA-256 (ilk 16) | Görev |
|---|---|---|---|
| `supabase/migrations/20261214100000_t154_a5_marketplace_payout.sql` | 858 | `00ecbded49dd91c4` | A5 şeması, defter, kuyruk, onay kapısı, model kilidi |
| `supabase/hosted-test/rollback/20261214100000_t154_a5_marketplace_payout.rollback.sql` | 151 | `81d6162e9699ec74` | Güvenli geri alma |
| `supabase/tests/t154_a5_marketplace_payout_integration.sql` | 462 | `9f3067ba8c97c770` | PostgreSQL entegrasyon testi (92 doğrulama) |
| `apps/customer/src/lib/finance/marketplace/payout-contract.ts` | 155 | `eb5502597bd43b60` | Tipler, katı ayrıştırıcılar, hak ediş parmak izi |
| `apps/customer/src/lib/finance/marketplace/payout-repository.ts` | 84 | `fbd61c3227042be7` | Yalnızca A5 RPC'leri üzerinden kalıcılık |
| `apps/customer/src/lib/finance/marketplace/payout-service.ts` | 217 | `9af5c3b0057400d1` | Hak ediş işleyicisi (durum adımları) |
| `apps/customer/src/lib/finance/marketplace/payout-queue.ts` | 39 | `c99997c380a1e5e3` | Bayrakla kilitli tick giriş noktası (hiçbir rotaya bağlı değil) |
| `tests/t154-marketplace-payout.test.mjs` | 405 | `b9c6e4ad8b3c89d2` | 25 birim testi |

### 2.2 Değiştirilen dosyalar

| Dosya | Diff | Neden |
|---|---|---|
| `apps/customer/src/lib/finance/iyzico/iyzico-operation-fingerprint.ts` | +19 / −1 | Gereksinim 9: parmak izine alt üye anahtar özeti ve hak ediş tutarı eklendi |
| `supabase/tests/t154_a1_marketplace_foundation_integration.sql` | +8 / −6 | A5 ile uyum (bkz. §7.3) |
| `supabase/tests/t154_a3_submerchant_integration.sql` | +3 / −2 | A5 ile uyum (bkz. §7.3) |
| `tests/t151-db-alignment.test.mjs` | +3 / −2 | A5 migration'ı "bekleyen" olarak muhasebeye eklendi |

Bunların dışında hiçbir dosya değişmedi.

- `runT100Tick` dokunulmadı: `src/lib/t100-service-server.ts` ve `/api/internal/t100/tick`.
- Standart ödeme, iptal ve iade kodu dokunulmadı.
- A4 sepet dosyaları dokunulmadı.

## 3. Veritabanı bağımlılıkları ve operasyon defteriyle entegrasyon noktaları

| Bağımlılık | Kaynak | A5'te kullanımı |
|---|---|---|
| `finance_payment_items`, `finance_payout_assignments`, `finance_marketplace_split` | A1 | Genişletildi (amaç, 24 saat, kiralama kolonları) |
| `finance_submerchants`, `t154_submerchant_eligibility`, `t154_guard_payout_target_eligible` | A3 | Hedef uygunluğu (aktif, doğrulanmış, teknisyen hesabı aktif) |
| `finance_runtime_config.merchant_model` | A1 | Model kilidi ve tarihçe |
| `finance_payment_intents` | T100/T143 | Yakalanmış tutar, amaç (`initial` / `additional`), iade durumu |
| `finance_iyzico_operations` | T143–T145 | **Yalnızca okunur.** İmzalı capture / direct_charge kanıtı, iade / iptal ve çözülmemiş işlem kontrolü |
| `t100_finalizations` | T100 | Yalnızca `distribute` + `verified` hak edişe izin verir |
| `service_jobs.completed_at` | T100 | 24 saatlik bekleme için doğrulanmış tamamlanma zamanı |
| `service_additional_cost_requests` | T100 | Ek maliyetin teknisyeni; kararsız ek maliyet onayı engeller |
| `finance_reconciliation_issues` | T145 | Açık finansal uyuşmazlık onayı engeller; A5 blokları burada kayıt açar |

### 3.1 Mimari sapma: D5 yerine ayrı defter

- **Plan:** D5 / D6, `finance_iyzico_operations` defterinin genişletilmesini öngörüyordu.
- **Neden uymuyor:** Bu defterin durum kontrolü `succeeded` / `declined` için `signature_verified=true` şartı koşar. iyzico'nun `item_update` ve `item_approve` yanıtları imzasızdır. Bu nedenle bu işlemler o deftere doğru biçimde yazılamaz. Kontrolü gevşetmek T145 çift tahsilat çitini zayıflatırdı.
- **A5 çözümü:** Ayrı, salt ekleme yapılan `finance_marketplace_operations` defteri.
  - İmzasız mutasyon en fazla `accepted` olabilir.
  - `succeeded` durumu yalnızca **imzalı** bir `item_retrieve` kanıtıyla (`resolution_evidence_operation_id`) verilir.
- Mevcut defter **yalnızca okunur**. Mevcut finans operasyon kayıtları silinmedi veya değiştirilmedi.

### 3.2 Mimari sapma: ayrı tick

- `runT100Tick` değiştirilmedi.
- Hak ediş, ayrı ve bayrakla kilitli `runT154MarketplacePayoutTick` (`payout-queue.ts`) ile çalışır.
- Bu fonksiyon hiçbir cron veya rotaya bağlanmadı. Bağlantı A6'ya ve ayrı onaya bırakıldı. Bu durum A5-22 statik testiyle doğrulanır.

### 3.3 A1 eksikliği A5'te giderildi

- **Eksiklik:** A1 yalnızca "ana hizmet, ilk pay 0, 70/30" modelini destekliyordu. Ek maliyet kalemi ve %100 teknisyen payı veritabanında **mümkün değildi**.
- **A5 değişiklikleri:**
  - `finance_payment_items.purpose` (`service` / `additional`) eklendi.
  - `finance_marketplace_split_for(total, policy, purpose)` eklendi.
  - Amaca göre ayrılan ilk pay kısıtı eklendi.
  - Guard'lar yenilendi.

## 4. Migration ve rollback sonuçları (yalnızca yerel replika)

**Replika:** konteyner `hizmetpey-t151-t154a1-20261212`, PG 17.11, ağ bağlantısız. T104 bootstrap kaydı ve A1 + A3 yüklü, `merchant_model=standard`.

| Adım | Sonuç |
|---|---|
| Önce katalog anlık görüntüsü | md5 `83afe799054f0b7c151ba79e8b6bd4ca`, 606 kısıt |
| A5 uygula | exit 0; md5 `aca998c9e7f9f2b03b83af4a14cd6ff1`, 647 kısıt |
| İkinci kez uygula | **Reddedildi:** `T154 A5 objects already exist` |
| Rollback | exit 0 |
| Rollback sonrası katalog | **Birebir aynı** (`ROLLBACK_CATALOG_IDENTICAL`, 606 kısıt) |
| Yeniden uygula | exit 0, aynı md5 / 647 |

**Migration ön koşulları:**
- A1 ve A3 mevcut, A5 yok.
- `merchant_model=standard`.
- A1 hak ediş tabloları boş.

**Rollback ancak şu koşullarda çalışır:**
- T104 bootstrap kaydı var ve A5 nesneleri mevcut.
- `merchant_model=standard`.
- A5 defteri, kalemler ve atamalar **boş**.

Rollback A1'in `t154_guard_payout_assignment` ve `t154_guard_payment_item` fonksiyonlarını A1 dosyasındaki metinle aynen geri yükler. Sonunda artık nesne kontrolü yapar. Hiçbir defter satırını silmez (A5-24 testi).

**Yetkiler:**
- Yeni tablolar: yalnızca `service_role` için SELECT.
- RPC'ler: yalnızca `service_role` için EXECUTE.
- Onay kapısı, yardımcılar ve trigger fonksiyonları `service_role` tarafından bile çağrılamaz.
- `anon` / `authenticated` erişimi yok (S7 testi).

**Replikanın son durumu:** A5 uygulanmış halde, `schema_migrations` kaydı yok. Fixture satırı yok: intents = 0, marketplace ops = 0, model tarihçesi = 0, `merchant_model=standard`.

## 5. Hak ediş durum makinesi

### 5.1 Atama (`finance_payout_assignments`), guard'daki izinli geçişler

```
planned ──item_update──▶ updating ──imzalı retrieve eşleşti──▶ updated ──▶ verified ──item_approve──▶ approving ──imzalı retrieve status=2──▶ approved (son)
   │  (ek maliyet: kalem zaten teknisyende) ──▶ updated ──▶ verified
   │                       │ ▲ uygulanmadı (imzalı kanıt) → yeniden deneme (≤3)          │ uygulanmadı → 1 sınırlı yeniden deneme
   ▼                       ▼ │                                                            ▼
blocked ◀── uyumsuzluk / tükenme / kapı reddi ──────────────────────────────────── blocked / failed (iyzico kesin reddi)
superseded ◀── planned, updating, updated, verified, blocked
```

- **İzinli geçişler:**
  - `planned` → `updating`, `updated`, `blocked`, `superseded`
  - `updating` → `updated`, `failed`, `blocked`, `superseded`
  - `updated` → `updating`, `verified`, `blocked`, `superseded`
  - `verified` → `approving`, `blocked`, `superseded`
  - `approving` → `approved`, `blocked`, `failed`
  - `blocked` → `superseded`
- **`approved` son durumdur.** Değiştirilemez ve kiralanamaz.
- **Değişmez kolonlar:** `service_completed_at`, `approve_not_before`, tutarlar, hedef ve revizyon.

### 5.2 Defter (`finance_marketplace_operations`)

- **Geçişler:**
  - `in_flight` → `accepted`, `succeeded`, `declined`, `unknown`
  - `accepted` → `succeeded`, `not_applied`, `unknown`
  - `unknown` → `succeeded`, `not_applied`
- **Son durumlar:** `succeeded`, `declined`, `not_applied`. Bunlar kilitlidir.
- **Satır kuralları:**
  - Satır silinemez; kimlik ve parmak izi değiştirilemez.
  - Atama ve işlem başına aynı anda tek `in_flight` satır olabilir (kısmi benzersiz indeks).
- **Anahtarlar** yalnızca SHA-256 özeti olarak saklanır: `target_key_sha256`, `observed_key_sha256`. Ham anahtar yalnızca sunucu belleğinde ve iyzico'ya giden istekte bulunur.

### 5.3 Sıra koruması (gereksinim 4)

- **Sıra:** PRE_AUTH → POST_AUTH (veya T143 AUTH) → `item_update` → `item_retrieve` → `item_approve` → `item_retrieve`.
- **Aday seçimi:** Ödeme pazaryeri modelinde oluşturulmuş olmalı. Niyet `captured` olmalı ve imzalı capture / direct_charge başarısı bulunmalı.
- **Faz kuralı:** Kanıt fazı `AUTH` veya `POST_AUTH` olmalı. `PRE_AUTH` kanıtı onaya yetmez; A2 doğrulayıcısı da reddeder.
- **Güncelleme:** `item_update` yalnızca `planned` / `updating` durumundan yapılabilir. `verified` sonrası güncelleme reddedilir (S5 testi).
- **Onay:** `item_approve` yalnızca `verified` durumundan yapılabilir. İkinci deneme yalnızca `approving` durumunda ve en fazla 1 kez yapılır.

## 6. 24 saatlik onay mekanizması

**Kalıcı kuyruk.** Kuyruk tablonun kendisidir (`finance_payout_assignments`); ayrı bir bellek içi zamanlayıcı yoktur.
- `approve_not_before = service_completed_at + 24 saat` kısıtla zorunlu tutulur (`finance_payout_hold_check`).
- Değer INSERT'te guard tarafından `service_jobs.completed_at`'ten kopyalanır. İş `completed` değilse veya zaman yoksa atama oluşturulamaz.

**Kiralama (claim / lease):**
- `t154_payout_claim_next` `FOR UPDATE SKIP LOCKED` ile yalnızca vadesi gelmiş satırları verir.
- `verified` satırlar `approve_not_before` gelene kadar hiç verilmez (S4 testi).
- Kiralama süresi 30–600 saniyedir. Süresi dolmuş `in_flight` çağrılar yeniden kiralamada `unknown` olur (S6 testi).

**Saat.** Karar veritabanı saatiyle (`clock_timestamp()`) verilir. Uygulama `databaseNow` değerini kiradan alır ve A2 adaptörüne `now` olarak bu değeri geçirir.

**Üç katman:**
1. **İşleyici:** Süre dolmadıysa onay çağrısı yapmaz. Kiralamayı kalan süre kadar erteler (A5-2).
2. **Veritabanı kapısı:** `payout_hold_24h` döner. Bu ret bloklamaz, erteler (S4, A5-3).
3. **A2 adaptörü:** `MARKETPLACE_PAYOUT_HOLD_MS` ve kanıt yaşı ≤ 10 dakika kurallarını ayrıca kontrol eder.

**Taze kanıt.** Süre dolup kayıt geri geldiğinde işleyici önce yeni bir imzalı retrieve yapar (A5-4). Veritabanı 10 dakikadan eski kanıtı `evidence_stale` ile reddeder (S5 testi).

**Şikâyet.** Açık müşteri şikâyeti onayı **engellemez**: kapı şikâyet tablolarını hiç okumaz (S0, A5-23). Engelleyen yalnızca §7'deki finansal koşullardır.

## 7. Sağlayıcı doğrulama kuralları

### 7.1 Onay kapısı (`t154_payout_approve_gate`, satır kilidi altında, her onay talebinde)

| Kod | Engelleyen koşul | Test |
|---|---|---|
| `marketplace_disabled` | Çalışma zamanı pazaryeri + iyzico + sandbox + etkin değil | S5 |
| `assignment_not_verified` | Durum `verified` / `approving` değil veya revizyon farklı | S5 |
| `finalization_not_verified` | T100 sonuçlandırması `distribute` + `verified` değil | S5 |
| `wrong_technician` | İş tamamlanmamış, teknisyen farklı, daha yeni iptal edilmemiş iş var veya anahtar özeti farklı | S5 |
| `target_not_eligible` | Teknisyen alt üyesi aktif / doğrulanmış değil veya hesap pasif | S5 |
| `platform_target_refused` | Hedef platform alt üyesi | S5 |
| `wrong_amount` | Hak ediş veya alt üye fiyatı farklı | S5 |
| `payout_hold_24h` | Veritabanı saati `approve_not_before` öncesinde | S4 |
| `payment_not_marketplace` | Ödeme pazaryeri modelinde oluşturulmamış | — |
| `marketplace_refund_review` | İade edilmiş niyet veya herhangi bir iade işlemi (bloklar ve kayıt açar) | S5 |
| `payment_not_captured` | Yakalanmamış veya imzalı capture / direct_charge yok | — |
| `provider_operation_unresolved` | Standart defterde `in_flight` / `unknown` işlem | S5 |
| `financial_dispute_open` | Niyet için açık uzlaştırma kaydı | S5 |
| `additional_cost_undecided` | Bekleyen ek maliyet veya ek ödeme niyeti | S5 |
| `marketplace_operation_unresolved` | Çözülmemiş pazaryeri mutasyonu | S5 |
| `evidence_missing` | Son imzalı retrieve bağlı kanıt değil veya son güncellemeden eski | — |
| `evidence_stale` | Kanıt 10 dakikadan eski | S5 |
| `evidence_mismatch` | ptx, anahtar, fiyat, hak ediş, durum 1 veya faz uyuşmuyor | — |

**İşleyicinin ek kuralı:** Onaydan önce kanıt A2'nin gerçek `verifyMarketplaceItem` fonksiyonuyla yerelde de üretilir. Adaptör yalnızca kendi ürettiği kanıt nesnesini kabul eder (WeakSet). Bu nedenle doğrulayıcı servise **bağımlılık olarak enjekte edilir**; kuyruk gerçek fonksiyonu geçirir. Başka teknisyen anahtarı görülürse kanıt üretilmez ve onay yapılmaz (A5-12).

### 7.2 Doğru teknisyen ve doğru tutar (gereksinim 5–6)

- **Hedefin kaynağı:** Hedef istemciden gelmez. Sonuçlandırılmış işten türetilir: `t100_finalizations` → `service_jobs.technician_id` → A3 uygunluğu → aktif alt üye.
- **Kalem kaydı:** `t154_payout_register_item` imzalı retrieve kanıtıyla kaydedilir. Tutarlar yetkilendirilmiş ve yakalanmış tutarlarla karşılaştırılır.
- **İlk hedef kontrolü:**
  - Hizmet kaleminde platform alt üyesi ve pay 0 olmalı.
  - Ek maliyet kaleminde teknisyen ve tam tutar olmalı.
  - Yanlış ilk hedef veya yanlış tutar reddedilir (S2).
- **Doğrulama:** `updated` → `verified` geçişi yalnızca imzalı retrieve'da şu alanların hepsi eşleşirse yapılır: ptx, anahtar özeti, alt üye fiyatı, iyzico'nun bildirdiği hak ediş ve durum 1. Onaydan sonra kalemde farklı anahtar görülürse kayıt bloklanır (S5).

### 7.3 Ek maliyet %100 teknisyen (gereksinim 3, veritabanı düzeyinde)

- `finance_marketplace_split_for(1001, 1, 'additional')` = teknisyen 1001, platform 0. Hizmet için aynı tutar 701 / 300 eder (yarım yukarı, teknisyen lehine).
- Doğrudan 70/30 bölüşümle ek maliyet ataması eklemek guard tarafından reddedilir (S2).
- Kısmi yakalamada alt üye fiyatı ters ölçeklenir: `t154_submerchant_price_for(4200, 10000, 6000) = 7000`, fiyatı aşamaz (S0).

**A1 / A3 testlerinde yapılan uyum değişiklikleri.** Davranış bilerek sıkılaştı, gevşetilmedi:
1. A5 model kilidi bir BEFORE trigger olduğu için CHECK kısıtından önce reddedebilir. Desen her iki reddi de kabul eder; iki durumda da satır değişmez.
2. A5 ilk pay kısıtının adı değişti. Desen her iki adı da kabul eder.
3. Tamamlanmış iş fixture'larına `completed_at` eklendi. A5, 24 saat kuralı için bu zamanı zorunlu tutar. A5 öncesinde bu değişiklik etkisizdir.

Her iki test de **A5 olmadan ve A5 ile** geçer (§10).

### 7.4 Ödeme modeli değişikliği kilidi (gereksinim 8)

- `finance_runtime_config_merchant_model_lock` trigger'ı yalnızca `merchant_model` gerçekten değişirken çalışır.
- `t154_finance_work_in_progress()` boş değilse 55000 hatasıyla reddeder. Reddetmezse `finance_merchant_model_history` tablosuna salt ekleme kaydı yazar.
- **Engelleyen kodlar:** `payment_in_progress`, `provider_operation_unresolved`, `marketplace_operation_unresolved`, `finalization_in_progress`, `payout_in_progress`, `payout_pending`, `payout_not_registered` (S1, S2, S7).
- Bir ödemenin modeli `t154_merchant_model_at(created_at)` ile belirlenir. Böylece geçiş öncesi ödemeler standart kalır (S1).
- Kilidin TEST üzerindeki olası etkisi için bkz. §12, R2.

## 8. Operasyon parmak izi (gereksinim 9)

**Hak ediş parmak izi** (`payoutOperationFingerprint`, sürüm `t154-payout-v1`):
- **Bağlı alanlar:** işlem, atama, revizyon, niyet, ptx, hedef anahtar **özeti**, alt üye fiyatı ve hak ediş tutarı.
- **Davranış:** Bu alanlardan herhangi biri değişirse parmak izi değişir (A5-18).
- **Veritabanı tarafı:**
  - Aynı atama ve işlem için farklı bir parmak izini `fingerprint mismatch` ile reddeder (S5).
  - Değerler sunucu değerleriyle uyuşmazsa atamayı bloklar.

**Sağlayıcı parmak izi** (`iyzico-operation-fingerprint.ts`):
- **Pazaryeri sepet kalemleri:** `itemSubMerchantKeyHashes` ve `itemSubMerchantPrices` eklendi. Bu alanlar **yalnızca** kalemde alt üye alanı varsa yazılır. Standart parmak izi bayt düzeyinde aynı kalır; A4-4 testi hâlâ geçer.
- **`item_approve`:** Kanıttaki anahtar özeti ve yeni `payoutMinor` alanı eklendi. Farklı hak ediş tutarı farklı parmak izi verir (A5-19).
- **Ham anahtar** hiçbir parmak izinde ve veritabanına giden işleyici çağrılarında yer almaz (A5-21).

**Etki:** Pazaryeri bayrağı kapalı olduğu için TEST'te pazaryeri kalemli kayıtlı parmak izi yoktur. Bu değişiklik mevcut kayıtları etkilemez.

## 9. Uzlaştırma kuralları (gereksinim 10)

| Durum | Kural | Test |
|---|---|---|
| Tekrar işlem | Kayıt ve planlama idempotent. İşlem kimliği deterministik (`t154u-` / `t154a-<atama>-r<rev>-n`). Atama ve işlem başına tek `in_flight` satır | S2, S5 |
| Yarış koşulu | `SKIP LOCKED` kiralama, kiralama jetonu kontrolü (`lease lost`), satır kilidi altında kapı | S3, A5-10 |
| Zaman aşımı | Süresi dolan `in_flight` → `unknown`. Kiralama süresi sınırlı. Kayıp kirada sağlayıcı çağrısı yapılmaz | S6, A5-10 |
| Belirsiz mutasyon | Körlemesine tekrar yok: sonraki adım daima imzalı retrieve. Retrieve "uygulanmadı" derse `not_applied`, ardından aynı parmak izi ve hedefle sınırlı yeniden deneme (güncelleme ≤ 3, onay ≤ 2). Tükenince blok ve uzlaştırma kaydı | S5, S6, A5-6/7/9 |
| İmzasız retrieve | Hiçbir şeyi değiştirmez ve bloklamaz. Kiralama geri bırakılır | S5, A5-5 |
| İmzasız mutasyon yanıtı | En fazla `accepted`. Başarıya yalnızca imzalı kanıt çevirir | S5, A5-1 |
| iyzico kesin reddi | Yalnızca 5223 / 5225 `declined` sayılır, atama `failed` olur ve kayıt açılır. Yerel retler (bayrak, doğrulama) `unknown` kalır ve retrieve ile kapanır | S5, S6, A5-8 |
| Uyumsuzluk | Yanlış anahtar, tutar veya ptx görülürse blok ve uzlaştırma kaydı | S5, A5-12 |

## 10. Test sonuçları

| Test | Sonuç |
|---|---|
| `npm test` (tümü) | **1454 / 1454** geçti (A4 sonrası 1429 + 25 yeni) |
| `tests/t154-marketplace-payout.test.mjs` | 25 / 25 |
| `tests/t154-marketplace-basket.test.mjs` (A4) | 18 / 18 (birlikte 43 / 43) |
| `tests/t151-db-alignment.test.mjs` | 10 / 10 (108 dosya: 13 uygulanmış, 1 bekleyen A5, 94 eski) |
| `tsc --noEmit` customer / technician | 0 hata / 0 hata |
| eslint (A5 dosyaları ve değişen testler) | 0 hata, 0 uyarı |
| SQL `t154_a5_marketplace_payout_integration` (A5 ile) | `T154_A5_INTEGRATION\|PASS` |
| SQL `t154_a1_…` (A5 ile / A5 olmadan) | `T154_A1_INTEGRATION\|PASS\|A1_PLUS_A3` / aynı |
| SQL `t154_a3_…` (A5 ile / A5 olmadan) | `T154_A3_INTEGRATION\|PASS` / aynı |
| SQL `t143_direct_charge_integration` (A5 ile) | `T143_A01_A16_SQL_PASS` |
| SQL `t144_direct_charge_settlement_integration` (A5 ile) | `T144_A01_A16_F1_F2_SQL_PASS` |
| SQL `t145_finance_reconciliation_integration` (A5 ile) | `T145_SQL_REGRESSION_PASS` |
| Gerçek replika JSON'u ↔ TS ayrıştırıcıları | Aday ve lease JSON'u `parsePayoutCandidates` / `parsePayoutLease` ile hatasız ayrıştı |

**Ek kontroller:**
- RPC parametre adları replikadaki gerçek imzalarla birebir karşılaştırıldı.
- T143–T145 paketlerinin A5 ile geçmesi, standart ödeme / iptal / iade akışlarının ve T145 çift tahsilat çitinin korunduğunu gösterir (gereksinim 11).

**SQL entegrasyon testi kapsamı:**

| Bölüm | Kapsam |
|---|---|
| S0 | Standart modda her şey etkisiz, bölüşüm aritmetiği |
| S1 | Model kilidi ve tarihçe |
| S2 | Aday, imzalı kayıt, yanlış hedef / tutar reddi, %100 ek maliyet |
| S3 | Kiralama ve yarış |
| S4 | 24 saat |
| S5 | Tüm onay kapıları, parmak izi uyuşmazlığı, iade incelemesi, belirsiz onay, kesin red, mutlu yol |
| S6 | Güncelleme tükenmesi, kesin red, yarıda kalan çağrı |
| S7 | Defter korumaları, kilit, yetkiler |

Her negatif durum kendi alt işleminde geri alınır. Tüm test tek işlemde çalışır ve sonunda `rollback` edilir.

**Çalışma sırasında bulunan ve düzeltilen hata:** İmzasız bir `item_retrieve` satırı `unknown` olarak kalıp model kilidini ve onayı süresiz engelliyordu. Okuma iyzico'da hiçbir şey değiştirmediği için artık yalnızca `in_flight` okumalar ve çözülmemiş **mutasyonlar** engeller. Bunun için S5'e ek bir doğrulama eklendi.

## 11. Güvenlik sınırlarına uyum

| Sınır | Durum |
|---|---|
| Yalnızca yerel geliştirme ve izole test | Uyuldu (ağ bağlantısız replika, sahte sağlayıcı) |
| TEST / eski Staging / Production değişikliği yok | Uyuldu; hiçbir uzak veritabanı çağrısı yapılmadı |
| Gerçek iyzico Sandbox çağrısı yok | Uyuldu |
| Ödeme modeli bayrakları açılmadı | Uyuldu (`merchant_model=standard`; `IYZICO_MARKETPLACE_ENABLED` değiştirilmedi) |
| Commit / push / merge / deploy yok | Uyuldu; HEAD = origin = `3e789602` |
| Mevcut finans operasyon kayıtları değişmedi | Uyuldu (standart defter yalnızca okunur, rollback satır silmez) |
| Önceden değiştirilmiş dosyalar temizlenmedi | Uyuldu |
| Gizli veri yok | Yalnızca sentetik anahtarlar (`synthetic-*`) ve sentetik UUID'ler kullanıldı |

## 12. A6 ve A7'ye kalan riskler ve açık kararlar

Aşağıdakiler için varsayım yapılmadı. Bunlar ürün veya mimari kararı gerektirir.

| # | Konu | Risk / gereken karar | Aşama |
|---|---|---|---|
| R1 | Tick bağlantısı | `runT154MarketplacePayoutTick` hiçbir cron'a bağlı değil. Zamanlama, kilit, gözlemlenebilirlik ve alarm tasarımı gerekiyor | A6 |
| R2 | Model geçişi | Kilit, devam eden tüm iş bitene kadar geçişi engeller. TEST'teki eski yetkilendirilmiş / askıdaki niyetler geçişi süresiz bloklayabilir. Bunların nasıl kapatılacağına karar verilmeli (kayıtlar değiştirilmeden) | A6 |
| R3 | İadeler | Kısmen veya tamamen iade edilen pazaryeri ödemeleri aday olmaz; onay `marketplace_refund_review` ile bloklanır. Onay öncesi ve sonrası kalem bazlı iade ile hak ediş düzeltmesi tanımlanmalı | A7 |
| R4 | Muhasebe defteri | D7 hesapları (`technician_payable`, `provider_fee` vb.) uygulanmadı. Onaylanan hak ediş ve iyzico ücretleri (tamamı HizmetPey) henüz deftere yazılmıyor | A6 / A7 |
| R5 | Ek maliyet `item_update` | Ek maliyet kalemi doğrudan teknisyen anahtarı ve tam tutarla oluşturulduğu için güncelleme gerekmez. iyzico'nun ek tahsilattaki kalem davranışı Sandbox'ta henüz ölçülmedi | A6 (Sandbox, ayrı onay) |
| R6 | İptal ücreti | İptal ücretinin platform kalemi A5 kapsamı dışında | A7 |
| R7 | Kuruş kalanı | Kısmi yakalamada ters ölçekleme yarım yukarı yuvarlar ve fiyatı aşamaz. iyzico'nun kendi yuvarlamasıyla 1 kuruş fark olursa kayıt `evidence_mismatch` ile durur. Sandbox'ta doğrulanmalı | A6 |
| R8 | Finansal uyuşmazlık tanımı | Onayı yalnızca açık uzlaştırma kaydı, iade, çözülmemiş işlem ve kararsız ek maliyet engeller. Şikâyet akışındaki para iadesi talebinin ne zaman "finansal uyuşmazlık" kaydı açacağı ürün kararıdır | A7 |
| R9 | Onay sonrası | `approved` son durumdur. Onaydan sonra ortaya çıkan yanlış teknisyen veya geri ödeme senaryosu için iyzico tarafı (onay geri alma vb.) tanımlı değil | A7 |
| R10 | Saat bağımlılığı | 24 saat ve kanıt tazeliği veritabanı saatine göre işler. Adaptör aynı değeri kullanır, ancak sunucu ile veritabanı saatlerinin izlenmesi önerilir | A6 |
| R11 | Replika | A5 replikada `schema_migrations` kaydı olmadan uygulanmış duruyor. TEST'e uygulama ayrı onay gerektirir; t151 muhasebesinde "bekleyen" olarak işaretli | Onay |

## 13. Sonraki adım

A5 burada durduruldu. Commit için ayrı onay gerekir. Commit'e girecek dosyalar §2.1'deki 8 yeni dosya ve §2.2'deki 4 değişen dosyadır; bunlara bu rapor da eklenir. Push, TEST uygulaması veya A6 için de ayrı onay gerekir.
