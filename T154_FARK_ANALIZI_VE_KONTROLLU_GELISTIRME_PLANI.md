# T154 — Fark Analizi ve Kontrollü Geliştirme Planı (iyzico Pazaryeri, Seçenek A)

Tarih: 2026-12-11 · **Revizyon 2: 2026-12-12** (kesinleşen iş kararları işlendi; bkz. §8) · Dal: `codex/t112-native-mobile` (HEAD `eae23189`)
Durum: **Yalnızca analiz.** Bu çalışmada şunlar yapılmadı: kod değişikliği, migration, veritabanına yazma, commit, push, deploy. Gizli anahtar okunmadı.

Dayanak:
- **Depodaki kaynak dosyalar**, salt okunur incelendi; dosya ve satır numaraları aşağıda verilmiştir.
- **T153 Sandbox kanıtları:**
  - Koşular: `t153m-202612111711-92baa3`, `t153m-202612111711-5b7b00`, `t153a-202612111937-527f3f`
  - Raporlar: `T153_PAZARYERI_A_SECENEGI_DOGRULAMA_RAPORU.md`, `T153_PAZARYERI_A_IZOLE_TEST_PLANI.md`

Etiketler:
- **[VARSAYIM]**: Kaynaktan veya ölçümden doğrulanamayan nokta.
- **[iyzico]**: iyzico'nun yazılı cevabına bağlı nokta (`T153_IYZICO_YAZILI_SORULAR.md`).

Değişmez akış (kullanıcı kararı):
1. Maksimum fiyat
2. PRE_AUTH (platform alt üyesi; pay 0 olabilir)
3. Dağıtım
4. Teknisyen atama ve değişim
5. Hizmet
6. POST_AUTH
7. `PUT /payment/item` → teknisyen + hak ediş
8. Sağlayıcıdan doğrulama
9. `item/approve`

PRE_AUTH sırasında alt üye güncellemesi **denenmez**: iyzico bunu 5225 ile reddediyor; T153'te iki ayrı koşuda kanıtlandı.

---

## 0. Yönetici özeti

1. **Çekirdek büyük ölçüde korunabilir.** Şu yapılar pazaryerine olduğu gibi taşınabilir: operasyon defteri (claim, lease, fingerprint, tek uçuş, `unknown` → mutabakat), imzalı yanıt doğrulaması, sabitlenmiş Sandbox taşıması, T100/T103/T142 sonuçlandırma kuyruğu ve kalem bazlı iade bağlamı.
2. **Eksikler dört başlıkta toplanıyor:**
   - **Sağlayıcı katmanı:** `PUT` desteği yok. 5 uç nokta yok. Sepet kaleminde alt üye alanı yok. Kalem bazlı doğrulama yok.
   - **Veri modeli:** Alt üye kayıtları, ödeme kalemi ve hak ediş durumu, `merchant_model` bayrağı yok.
   - **Hak ediş:** Bugün yalnızca simülasyon yazılıyor (`bank_transfer=false`). Gerçek atama, doğrulama ve onay yürütücüsü yok. **%70 teknisyen / %30 HizmetPey artık onaylı iş kuralıdır** (kullanıcı kararı, 2026-12-12). Oran tek merkezden ve kuruş hassasiyetinde hesaplanacak (§8.1).
   - **Usta alt üye kaydı:** Hiç yok.
3. **En kritik yeni risk geri alınamaz `approve`.** Yanlış teknisyene ödeme ancak veritabanında zorunlu kılınan bir "doğrula, sonra onayla" kapısıyla kesin olarak önlenebilir (§3.5).
4. **Canlıya geçiş engelleri:** iyzico'dan yazılı cevap gelmeden canlıya geçilemez. Konular: platform alt üyesinin kabulü, iadenin paylara etkisi, onay süresi. Sandbox'ta geliştirme ise bayrak arkasında başlayabilir.

---

## 1. Mevcut mimari ve eksikler (dosya ve fonksiyon bazında)

### 1.1 Sağlayıcı katmanı — `apps/customer/src/lib/finance/`

| Dosya / fonksiyon | Bugünkü davranış | Pazaryeri için durum |
|---|---|---|
| `provider-contract.ts:3-4` `FinanceProviderOperation` | `authorize, direct_charge, capture, cancel, refund, retrieve` | **Eksik:** `item_update`, `item_approve`, gerekirse `item_disapprove`, `submerchant_create`, `submerchant_retrieve`. |
| `provider-contract.ts:26-35` `FinanceProviderAdapter` | 6 metot | **Eksik:** yukarıdaki metotlar. Arayüz genişletilmeli. Sahte sağlayıcı da aynı arayüzü uygulamalı. |
| `iyzico/iyzico-types.ts:34-37` `IyzicoBasketItem` | `subMerchantKey` ve `subMerchantPrice` yok | **Eksik:** iki alan; pazaryeri kipinde zorunlu. |
| `iyzico/iyzico-types.ts:3` `IyzicoOperation` | 6 değer | **Eksik:** yeni operasyonlar ve girdi tipleri. |
| `iyzico/iyzico-transport.ts:6-10` `IYZICO_ENDPOINTS` | 6 yol, yalnızca **POST** (`post()`; `method:'POST'` satır 78) | **Eksik:** `PUT /payment/item`, `POST /payment/iyzipos/item/approve` (gerekirse `/disapprove`), `POST /onboarding/submerchant`, `POST /onboarding/submerchant/detail`. Yöntem bazlı izin listesi gerekir; yol tek başına yetmez. |
| `iyzico/iyzico-transport.ts:68-71` köken ve yol kontrolü | Köken sabit Sandbox | **Korunur.** |
| `iyzico/iyzico-client.ts:12-21` `authorize` | `basketItems` aynen geçirilir | **Korunur**; alanlar tipten gelir. |
| `iyzico/iyzico-client.ts` (tümü) | Yeni çağrılar yok | **Eksik:** `updateItem`, `approveItem`, `createSubMerchant`, `retrieveSubMerchant`. |
| `iyzico/iyzico-adapter.ts:36-58` `assertIyzicoOperationInput` | Sepette tam 1 kalem; kalem fiyatı = tutar; alt üye alanı **kontrol edilmez** | **Değişir:** model bazlı doğrulama gerekir. Pazaryerinde anahtar zorunlu, `0 ≤ subMerchantPrice ≤ price` olmalı. Tek kalem kuralı **korunabilir**: Seçenek A tek kalemle çalıştı. |
| `iyzico/iyzico-adapter.ts:101-106` `paymentTransactionId()` | Tek `itemTransactions` varsayımı | **Korunur** (tek kalem). |
| `iyzico/iyzico-adapter.ts:125-189` `normalizeSigned` | Ödeme düzeyinde imza, tutar ve faz kontrolü; kalem düzeyinde kontrol yok | **Eksik:** `retrieve` yanıtından kalem düzeyinde alanlar çıkarılmalı: `subMerchantKey`, `subMerchantPrice`, `subMerchantPayoutAmount`, `transactionStatus`. Bu, akıştaki 8. adımın ("sağlayıcıdan doğrula") tek güvenilir kaynağıdır. |
| `iyzico/iyzico-adapter.ts:132-139` | Her `failure` yanıtı `unknown` olarak işaretlenir | **Değişir:** Kesin iş kuralı hataları ayrıştırılmalı: 5225, 5223, 5077, 5250. Ayrım yalnızca sınırlı bir kod listesi için ve `conversationId` eşleşmesiyle yapılmalı. Diğer hatalar `unknown` kalır. |
| `iyzico/iyzico-adapter.ts:191-213` `normalizeCancel` | İmzasız → her zaman `unknown`, mutabakatla kapanır | **Desen yeniden kullanılır.** `PUT /payment/item` ve `approve` yanıtlarında `signature` alanı yok (T153 kanıtı). Aynı yaklaşım uygulanır: yanıt "kanıt değil"; sonuç `retrieve` ile kesinleşir. |
| `iyzico/iyzico-response-signature.ts:8-14` | 5 imzalı operasyon | **Korunur.** Yeni operasyonlar imzasız sayılır. |
| `iyzico/iyzico-operation-manager.ts` | Tek uçuş, önbellek, mutabakat | **Korunur.** Yalnızca `call()` switch'ine ve `actionFor()` fonksiyonuna yeni operasyonlar eklenir. |
| `iyzico/iyzico-operation-fingerprint.ts` | Girdi parmak izi | **Genişler:** parmak izi `subMerchantKey` ve `subMerchantPrice` alanlarını da kapsamalı. Aynı anahtarla farklı teknisyen yazılırsa çakışma olarak yakalanmalı. |
| `iyzico/supabase-iyzico-operation-store.ts:29` | Operasyon adı listesi kodda sabit | **Genişler.** |
| `iyzico/iyzico-stage12-contract.ts:115-126` `IyzicoStage12Scope` | Kapsamda alt üye bilgisi yok | **Eksik:** `merchantModel` ve kalem referansı. |
| `iyzico/iyzico-stage12-contract.ts:128-156` ortam kapıları | Yalnızca Preview veya yerel; TEST/Staging projesi; `test_only` | **Korunur.** Pazaryeri ek bir bayrakla açılmalı. |
| `iyzico/iyzico-stage12-actions.ts:73-82` `authorizeIyzicoSandboxIntent` | Sepette `subMerchantKey` yok; `identityNumber:'11111111111'` (satır 71) | **Değişir:** pazaryeri kipinde platform alt üyesi anahtarı ve `subMerchantPrice` eklenir. Değerler sunucu yapılandırmasından gelir, istemciden asla alınmaz. Alıcı TCKN sabiti canlıda uygun değil; ayrı bulgu. |
| `iyzico/iyzico-stage12-server.ts:89-123` `settle` | Sonuç, `apply`, ardından `release` (dağıtımı başlat) | **Korunur.** PRE_AUTH başarılı olunca dağıtımın başlaması akıştaki 3. adımla aynı. |
| `iyzico/iyzico-stage12-server.ts:158-212` `capture*` | POST_AUTH (tam, karar, iptal ücreti, parça) | **Korunur.** Pazaryeri adımları POST_AUTH'tan **sonra** ayrı yürütülür; capture zinciri değişmez. |
| `iyzico/iyzico-stage12-server.ts` | `assignPayout`, `verifyPayout`, `approvePayout` yok | **Eksik.** |
| `iyzico/iyzico-stage12-repository.ts` | RPC sarmalayıcıları | **Eksik:** hak ediş RPC sarmalayıcıları. |
| `iyzico/iyzico-sanitizer.ts` | Kanıt maskeleme | **Genişler:** `subMerchantKey`, TCKN, IBAN, VKN maskelenmeli. |

### 1.2 Yürütme ve tetikleme noktaları

| Panel / yüzey | Dosya | Finans işlemi | Pazaryeri etkisi |
|---|---|---|---|
| Müşteri web | `apps/customer/src/app/api/finance/iyzico/{authorize,cancel,reconcile,refund}/route.ts` → `iyzico-stage12-actions.ts` | PRE_AUTH, ek ödeme AUTH (T143), iptal (T100 politikası üzerinden), iade, mutabakat | PRE_AUTH sepeti değişir. İade, onay durumuna bağlı kural ister (§3.6). |
| Müşteri mobil | `apps/customer/src/lib/mobile-provider-sandbox.ts:3-25` | Aynı eylemler | Aynı. Durum ekranı kalem ve hak ediş durumunu okumamalı; yalnızca müşteri durumu gösterilir. |
| Usta | `apps/technician/src/lib/operation-server.ts:65` ("A technician report never captures money") | **Para hareketi yok.** `iyzico-job-capture.ts:31` içindeki `captureCompletedIyzicoJob` import ediliyor ama çağrılmıyor. | Yeni: alt üye kaydı ve durum ekranı (web ve mobil). Usta panelinden **hiçbir** sağlayıcı çağrısı tetiklenmemeli. |
| Admin | `apps/admin/src/lib/t100-server.ts:6-13` `adminT100Decision` → `t111_admin_finance_decision`, ardından `processRequestFinalization`. `stage10-server.ts:62` `t142_admin_decide_rejected_cost`. `stage10-server.ts:101` `stage10_admin_change_technician`. | Karar (dağıt/iade), ek maliyet kararı, **teknisyen değişimi** | Yeni: alt üye inceleme, hak ediş durumu ve onay öncesi uyuşmazlık kuyruğu. Teknisyen değişimi hak ediş hedefini **yeniden hesaplatmalı** (§3.3). |
| Zamanlanmış (cron) | `apps/customer/src/app/api/internal/t100/tick/route.ts` → `src/lib/t100-service-server.ts:21-51` `runT100Tick` → `src/lib/t100-finance-server.ts` (`processT100Finalization:14`, `processT103Finalization:53`, `processT142AdditionalFinanceAction:99`) | POST_AUTH, iptal ücreti tahsili, void, iade | Yeni kuyruk adımları: **atama → doğrulama → onay**. Hepsi yalnızca cron veya sunucudan yürütülür. |

### 1.3 Veritabanı (migration'lar)

| Yapı | Kaynak | Pazaryeri durumu |
|---|---|---|
| `finance_runtime_config` | `20261011215411_stage12_finance_core.sql:21-35` | **Eksik:** `merchant_model` alanı ('standard' veya 'marketplace', varsayılan 'standard'). |
| `finance_payment_intents` | aynı dosya `:52-105`; amaç alanı daha sonra `initial`/`additional` (`20261025192501…:321`) | **Korunur.** Tutar ve durum kısıtları değişmez. Hak ediş durumu ayrı tabloda tutulmalı; intent durum makinesi genişletilmemeli. |
| `finance_iyzico_operations` | `20261014193758…:44-95`; operasyon ve faz kısıtları `20261210113828_t143…:6-12`; claim RPC'si en son `20261210230000_t145…:235` | **Genişler.** Operasyon kısıtı yeni değerleri almalı. `amount>0` kısıtı `approve` ve 0 tutarlı güncelleme için düşünülmeli [VARSAYIM: tutar = kalem fiyatı yazılır]. Hedef alt üye ve pay sütunları ya da ayrı kalem tablosuna referans gerekir. `finance_iyzico_claim_operation` yeni operasyonlar için ön koşul kapısı almalı. |
| `finance_transactions` / `finance_ledger_entries` | `…finance_core.sql:107-142`; hesaplar `20261025084022_t100…:5` (`provider_clearing`, `service_settlement`, `platform_cancellation_revenue`) | **Genişler:** usta hak ediş hesapları (ör. `technician_payable`, `technician_released`) ve iyzico kesintisi. Mevcut kayıtlar **değiştirilmez**. |
| `finance_reconciliation_issues` | `…finance_core.sql:144-158` | **Korunur.** Yeni kodlar eklenir (ör. `marketplace_item_update_unknown`, `marketplace_payout_mismatch`). |
| `t100_finalizations` / `t100_distribution_simulations` | `20261025000345_t100_lifecycle_core.sql:17-48`; ekleme `20261025191958_t103…:146-153` (`commit_verified_finalization`, en son `20261211150000_t149…`) | Simülasyonda `technician_minor=round(total*0.70)` hesaplanıyor; `bank_transfer=false`, `mode='simulation'`. **Standart modelde korunur.** Pazaryeri modunda hak ediş tutarı **ayrı ve gerçek** bir tabloda tutulmalı. Simülasyon tablosu gerçek ödemeye **dönüştürülmemeli**; kısıtları buna izin vermez. |
| `t103_finance_parts` | `20261025191458_t103…:18` | Çok parçalı ödemede her parça ayrı intent ve ayrı `paymentTransactionId` demek. Her biri için ayrı atama ve onay gerekir. |
| `t142_*` / `t143_additional_payment_authorities` | `20261209125344_t142…`, `20261210113828_t143…` | Ek maliyet AUTH (`/payment/auth`) yapıldığında usta zaten belli. Sepete doğrudan ustanın alt üyesi yazılabilir; ancak bu **Sandbox'ta ölçülmedi** [VARSAYIM]. |
| `technician_profiles` | `20260926000001_core_schema.sql:29-42` ve sonraki eklemeler | **Eksik:** alt üye tipi, kimlik ve vergi bilgisi, IBAN durumu, `subMerchantKey`. |
| Teknisyen değişimi | `20261009122000_stage10…:51-89` `stage10_admin_change_technician` | Eski iş iptal edilir, **yeni `service_jobs` satırı** açılır. Capture anahtarı iş kimliğine bağlı (`t100-finance-server.ts:25`). Hak ediş hedefi "tamamlanan iş"ten türetilmeli (§3.5). |

---

## 2. Soruların yanıtları

### 2.1 Doğrudan korunabilecek bölümler
- Sağlayıcı taşıma güvenliği: köken sabitleme, `redirect:'error'`, sınırlı yanıt boyutu, simülasyon kapısı (`iyzico-transport.ts:51-101`).
- İstek imzası: `iyzico-signature.ts`.
- Yanıt imzası doğrulaması: mevcut 5 operasyon (`iyzico-response-signature.ts`).
- Operasyon defteri: claim, lease, fingerprint, `unknown` → `retrieve` ile kesinleştirme (`iyzico-operation-manager.ts`, `supabase-iyzico-operation-store.ts`, `finance_iyzico_claim_operation`).
- Deterministik işlem anahtarları: `stage12IyzicoOperationKeys` (`iyzico-stage12-contract.ts:164-175`).
- T100, T103 ve T142 kuyrukları ile claim, bind ve record zinciri (`t100-finance-server.ts`); T145 capture çiti; T147–T149 iade bağlamı ve tam iade kapanışı.
- PRE_AUTH başarılı olunca dağıtımın başlaması: `IyzicoStage12Server.settle` → `finance_release_iyzico_sandbox_request`.
- Ortam kapıları: `assertIyzicoStage12Environment`, `finance_iyzico_integration_status` (`test_only`).
- Usta panelinin para hareketi yapmaması (`operation-server.ts:65`).

### 2.2 Eksik alanlar, servisler ve veritabanı yapıları
Ayrıntılar §1 tablolarında. Özet:
1. Sağlayıcı: 5 uç nokta, `PUT` yöntemi, alt üye alanları, kalem düzeyinde `retrieve` ayrıştırması, kesin hata kodu sınıflandırması, imzasız operasyonların `retrieve` ile kesinleştirilmesi.
2. Servisler: `PayoutAssignmentService` (atama), `PayoutVerificationService` (doğrulama), `PayoutApprovalExecutor` (onay), `SubMerchantService` (kayıt ve senkron), pazaryeri kuyruğu (cron).
3. Veritabanı: `finance_submerchants`, `finance_payment_items`, `finance_payout_assignments` (bkz. §4); `merchant_model`; yeni operasyon değerleri; yeni defter hesapları; yeni mutabakat kodları; claim kapısı.
4. Arayüz: usta alt üye kaydı ve durumu (web ve mobil), admin alt üye ve hak ediş kuyruğu.

### 2.3 Geçici alt üye ve gerçek teknisyen alt üyeliği
- **Platform alt üyesi** tekildir; ortam bazında tutulur (`sandbox`/`live`).
  - `finance_submerchants` tablosunda `role='platform'` satırı olarak bulunur.
  - Anahtar yalnızca sunucuda tutulur ve istemciye dönmez.
  - Pazaryeri kipi, platform satırı `active` değilse **kapalı başarısız** olur (fail-closed).
- **Teknisyen alt üyesi:**
  - `role='technician'`, satırda `user_id` bulunur.
  - Durumlar: `draft → submitted → active | rejected | needs_update`.
  - `subMerchantExternalId` deterministiktir (ör. `hp-tech-<user_uuid>`) ve değiştirilemez.
  - Canlı ortamda IBAN onaydan önce zorunlu (iyzico belgesi).
- **Ham kişisel veri:** TCKN, IBAN ve VKN veritabanında tutulmaz; yalnızca son 4 hane ve durum tutulur (karar maddesi). Loglara ve kanıtlara asla yazılmaz.
- **Teknisyen alt üyesinin kullanılabilirliği.** Ödenebilir olması için şu koşulların tamamı gerekir:
  - `status='active'`
  - ortam eşleşmesi
  - son `submerchant_retrieve` başarılı
  - anahtar eşleşmesi
- **Dağıtım kapısı (karar maddesi):** Pazaryeri kipinde aktif alt üyesi olmayan ustaya iş dağıtılmamalı. Aksi halde POST_AUTH'tan sonra atanacak hedef bulunamaz.
- **Platform alt üyesinin rolü:** Yalnızca PRE_AUTH yer tutucusu ve iptal ücreti hedefidir. Platform anahtarı, `purpose='service'` hak edişi için onaylanabilir hedef **olamaz**. Bu kural veritabanında kısıtla korunmalı.

### 2.4 POST_AUTH başarılı, güncelleme veya onay başarısız olursa
Bu durumda para tahsil edilmiştir ve onaysız kalemde iyzico havuzunda bekler (T153 ölçümü: `transactionStatus=1`). Para kaybolmaz; bekletilmesi güvenlidir.

| Durum | Davranış |
|---|---|
| `item_update` kesin ret (ör. 5223 = zaten onaylı) | Atama `failed`, mutabakat kaydı açılır, **onay engellenir**, admin kuyruğuna düşer. Otomatik tekrar yoktur. |
| `item_update` sonucu belirsiz (zaman aşımı veya 5xx) | Operasyon `unknown` olur. Sonraki adım **yalnızca** `retrieve`: kalem beklenen anahtar ve pay ile eşleşiyorsa `succeeded` (kanıt operasyonu), eşleşmiyorsa aynı parmak izi ve **aynı** hedefle tekrar. Tekrar, mevcut manager kuralına göre yeni bir deneme anahtarıyla, sınırlı sayıda ve cron üzerinden yapılır. |
| `retrieve` uyuşmazlığı (anahtar, pay veya `transactionStatus` beklenenden farklı) | `marketplace_payout_mismatch` açılır, hak ediş `blocked` olur, onay **asla** yapılmaz. |
| `approve` kesin ret | `failed` + mutabakat kaydı. Ödeme durumu `retrieve` ile okunur. |
| `approve` sonucu belirsiz | `retrieve`: `transactionStatus=2` ise `approved` (kanıt). `1` ise ve doğrulanmış hedef hâlâ geçerliyse tek bir sınırlı tekrar. Diğer durumlarda manuel inceleme. |
| Uzun süre onaysız kalma | Süre sınırı **bilinmiyor [iyzico]**. Yaşlanma alarmları (ör. 24 saat, 72 saat) ve admin kuyruğu kurulur. Süre öğrenilince kesin kurala çevrilir. |

POST_AUTH (capture) zinciri bu hatalardan **etkilenmez**. Müşteri tarafındaki finans durumu `captured` kalır; hak ediş durumu ayrı tutulur.

### 2.5 Yanlış teknisyene hak ediş gönderilmesini kesin olarak önlemek
Onay ancak aşağıdaki koşulların **tamamı** veritabanında tek işlemde ve kilit altında doğrulanırsa claim edilebilir. Bu kapı `finance_iyzico_claim_operation` içinde, `operation='item_approve'` için kurulmalı.

1. Kalemin `payout_assignment` satırı `state='verified'` durumunda.
2. `expected_submerchant_key` şu zincirden türetilmiş: sonuçlandırmanın (`t100_finalizations.job_id`) işi → o işin `technician_id` değeri → o ustanın `active` alt üyesi. İş `completed` durumunda ve aynı talep için daha yeni, iptal edilmemiş bir iş yok.
3. `verified_*` değerleri **son** `retrieve` kanıtından geliyor:
   - anahtar eşleşmesi,
   - `subMerchantPrice = beklenen` (kuruş düzeyinde),
   - `transactionStatus=1`.
   - Kanıt, atama revizyonundan **sonra** üretilmiş olmalı.
4. Atama revizyonu `approve` parmak izinin parçası. Doğrulamadan sonra herhangi bir değişiklik (teknisyen değişimi, iade, pay değişimi) revizyonu artırır ve onayı geçersizleştirir.
5. Hedef platform anahtarı değil (hizmet amaçlı kalem).
6. Hizmet finansal olarak sonuçlanmış olmalı: T100 sonuçlandırması `action='distribute'` ve `state='verified'`; POST_AUTH imzalı olarak `succeeded`.
   Ayrıca intent'e ait şunların hiçbiri bulunmamalı:
   - açık **finansal** mutabakat kaydı,
   - `in_flight` veya `unknown` durumunda iade, iptal ya da tahsilat operasyonu,
   - kararı verilmemiş ek maliyet finans işlemi.
   **Açık müşteri şikâyeti onayı durdurmaz** (kullanıcı kararı, 2026-12-12; §8.2).
7. Onay, kalem başına tek iş anahtarıyla yürütülür: `business_operation_key` benzersizliği zaten var.
8. Onay yalnızca cron yürütücüsünden çalışır. Hiçbir panel doğrudan `approve` çağıramaz; admin yalnızca "yeniden dene" veya "beklet" kararı verir.

Bu kapı uygulama koduna değil **veritabanına** konmalı. Böylece kod hatası veya yarış koşulu yanlış onaya dönüşemez.

### 2.6 Senaryolar

| Senaryo | Kural |
|---|---|
| **İptal (POST_AUTH öncesi)** | Mevcut `cancel`/void akışı korunur. T153'te platform alt üyeli PRE_AUTH void edildi. Pazaryeri adımı yoktur. |
| **İptal ücreti** (T100 `captureCancellation`) | Kısmi POST_AUTH yapılır, kalem platform alt üyesinde kalır, pay 0 olur [karar]. Onaylanıp onaylanmayacağı ve platform alt üyesine aktarımın anlamı **[iyzico]**. O zamana kadar onaylanmaz. |
| **Ek ücret** (T143 `/payment/auth`) | Usta belli. Sepete ustanın alt üyesi ve payı yazılır. Faz AUTH olduğu için güncelleme mümkün olmalı (5225 mesajı "AUTH ve POST_AUTH sonrası" diyor), ancak **ölçülmedi** [VARSAYIM]. Ayrı ödeme ve ayrı kalem olduğu için onayı da ayrıdır. |
| **Kısmi tahsilat** (T142 `captureDecision`, T103 parçaları) | iyzico pay değerini `paidPrice/price` oranıyla ölçekliyor (ölçüldü: 42 × 0,6 = 25,2). Bu yüzden `subMerchantPrice = istenen_usta_payı × price / paidPrice` yazılmalı. Kuruş yuvarlaması tek fonksiyonda yapılmalı. Yuvarlama sonrası iyzico'nun hesapladığı tutar `retrieve` ile doğrulanmalı; fark 0 değilse onay engellenmeli. Tahsil tutarını aşan pay iyzico tarafından reddedilmiyor (ölçüldü). Bu yüzden ürün `istenen_usta_payı ≤ paidPrice` sınırını kendisi uygulamalı. |
| **Şikâyet** | Şikâyet ayrı bir süreçtir. Hak edişi durdurmaz, otomatik iade tetiklemez (§8.2). Mevcut T100/T111 admin "iade" kararı ayrı ve açık bir finans kararı olarak korunur. |
| **İade — onay öncesi** | Mevcut iptal ve iade kuralları korunur. Ölçülen: iyzico iadeyi kabul ediyor, ama `retrieve` ödeme ve pay alanlarını **değiştirmiyor**. İadenin kimin payından düştüğü bilinmiyor **[VARSAYIM / iyzico]**. Kural: iade operasyonu bulunan kalemin otomatik onayı durur. `marketplace_refund_review` mutabakat kaydı açılır; admin manuel değerlendirme yapar. |
| **İade — onay sonrası** | Etkisi bilinmiyor **[VARSAYIM / iyzico]**. Mevcut T100 iade yolu pazaryeri kipinde onaylı kalem için otomatik çalışmaz; `marketplace_refund_after_approval` mutabakat kaydı açılır ve manuel değerlendirmeye düşer. Ustadan geri alma politikası ayrı karardır. |
| **Teknisyen değişimi — POST_AUTH öncesi** | iyzico çağrısı yapılmaz (ölçüldü: gerek yok). Hedef, tamamlanan işten türetildiği için kendiliğinden doğru olur. |
| **Teknisyen değişimi — POST_AUTH sonrası, onay öncesi** | **Mevcut sistemde mümkün değil:** `stage10_admin_change_technician` yalnızca `assigned`/`in_progress` işte ve tamamlanmamış talepte çalışıyor (`20261009122000_stage10…:66-68`). POST_AUTH ise tamamlanmadan sonra yapılıyor. iyzico tarafında mümkün (ölçüldü: tech1 → tech2), ama ürün bunu ancak yeni ve ayrı onaylı bir "hak ediş hedefi düzeltme" admin işlemiyle sunabilir. O işlemde atama revizyonu artar, ardından yeni `item_update` ve `retrieve` gelir. |
| **Teknisyen değişimi — onay sonrası** | Mümkün değil (5223). Yalnızca manuel düzeltme süreci kalır. |
| **Tekrar deneme** | Mutasyonlar deterministik anahtarla bir kez yapılır. Belirsiz sonuç yalnızca `retrieve` ile kesinleşir. Otomatik tekrar yalnızca aynı hedef ve aynı parmak iziyle, sınırlı sayıda ve cron'dan yapılır. Mevcut `automaticReplayAllowed:false` ilkesi korunur. |

### 2.7 T01–T28: yeniden hazırlanması gerekenler
Bkz. §5.2 tablosu. Özet:
- **Değişmeden kalabilir:** T21, T22, T23.
- **Yeniden hazırlanmalı:** T02–T13, T08R, T08P, T16–T20, T28.
- **Arayüz kapsamı genişler:** T24–T27.
- **Yeni senaryolar:** T29–T36.

---

## 3. Gereken değişiklikler — dosya bazlı izin listesi (allowlist) önerisi

Kural: Her aşama **yalnızca** kendi listesindeki dosyalara dokunur. Liste dışı her dosya için ayrı onay gerekir.

| Aşama | İzinli dosyalar |
|---|---|
| A1 Veritabanı | **Yeni** `supabase/migrations/<ts>_t154_marketplace_foundation.sql` · **Yeni** `supabase/migrations/<ts>_t154_marketplace_foundation.down.sql` (geri alma betiği; uygulanmaz, saklanır) · `supabase/hosted-test/*` içindeki T151 koruma manifesti (yeni migration kaydı) · **Yeni** `tests/t154-marketplace-schema.test.mjs` |
| A2 Sağlayıcı | `apps/customer/src/lib/finance/provider-contract.ts` · `iyzico/iyzico-types.ts` · `iyzico/iyzico-transport.ts` · `iyzico/iyzico-client.ts` · `iyzico/iyzico-adapter.ts` · `iyzico/iyzico-operation-manager.ts` · `iyzico/iyzico-operation-fingerprint.ts` · `iyzico/supabase-iyzico-operation-store.ts` · `iyzico/iyzico-sanitizer.ts` · `iyzico/iyzico-config-contract.ts` (pazaryeri bayrağı) · sahte sağlayıcı (`apps/customer/src/lib/finance/sandbox-*.ts`, yalnızca arayüz uyumu) · **Yeni** `tests/t154-marketplace-provider.test.mjs` |
| A3 Alt üye | **Yeni** `apps/customer/src/lib/finance/marketplace/submerchant-service.ts` · usta web ve mobil ekranları (yeni dosyalar: `apps/technician/src/app/.../odeme-hesabi/*`, `mobile/apps/technician/...`) · admin inceleme (yeni dosyalar `apps/admin/src/...`) · **Yeni** `tests/t154-submerchant.test.mjs` |
| A4 PRE_AUTH ve ek ücret sepeti | `iyzico/iyzico-stage12-actions.ts` (yalnızca sepet üretimi) · `iyzico/iyzico-stage12-contract.ts` (kapsam) · `iyzico/iyzico-stage12-repository.ts` (kapsam okuma) |
| A5 Atama, doğrulama, onay | **Yeni** `apps/customer/src/lib/finance/marketplace/payout-*.ts` · `iyzico/iyzico-stage12-server.ts` (yeni metotlar; mevcut metotlar değişmez) · `src/lib/t100-service-server.ts` (`runT100Tick` içine yeni kuyruk) · **Yeni** `src/lib/t154-marketplace-queue.ts` · ilgili migration (A1'e ek, ayrı dosya) |
| A6 Senaryo sertleştirme | `src/lib/t100-finance-server.ts` (yalnızca pazaryeri kipinde iade engeli) · `apps/admin/src/lib/stage10-server.ts` (teknisyen değişiminde revizyon tetikleme, gerekirse) |
| A7 Uçtan uca | `tests/t146-live-sandbox/*` (pazaryeri kipi, yeni uç noktalar ve T29–T36) |

**Dokunulmaması önerilenler:**
- Mevcut migration dosyaları (yalnızca ileri yönlü yeni migration yazılır).
- `t100_distribution_simulations` tablosunun kısıtları.
- T142–T149 RPC'lerinin mevcut davranışı.
- `mobile/apps/*/eas.json`, T142–T150 raporları.

---

## 4. Veritabanı değişikliği ihtiyacı

Bütün değişiklikler **yalnızca ekleme yapar** (additive). Mevcut satırlar ve RPC davranışı değişmez. Standart model varsayılan kalır.

| # | Değişiklik | Gerekçe | Geri dönüş |
|---|---|---|---|
| D1 | `finance_runtime_config.merchant_model text not null default 'standard' check in ('standard','marketplace')` | Kipi tek kaynaktan, kapalı başarısız biçimde seçmek | Değer `standard` yapılır; sütun bırakılabilir. Kaldırma betiği: `drop column`, yalnızca değer `standard` iken. |
| D2 | `finance_submerchants(id, role platform/technician, user_id null, environment, external_id unique, submerchant_key, submerchant_type, status, iban_last4, last_verified_at, revision, …)`; ortam başına tek aktif platform satırı için kısmi benzersiz indeks; RLS ile yalnızca `service_role` yazar, usta yalnızca kendi satırını ve maskeli alanları okur | Alt üye kaydı hiç yok | Tablo boşsa `drop table`. Doluysa yalnızca bayrak kapatılır; veri silinmez. |
| D3 | `finance_payment_items(intent_id, payment_transaction_id unique, item_price, paid_price, current_submerchant_id, transaction_status, approved_at, …)` | Kalem bazlı durum (onay, `transactionStatus`) intent'te yok | Aynı yaklaşım |
| D4 | `finance_payout_assignments(item_id, finalization_id, job_id, technician_id, target_submerchant_id, desired_minor, submerchant_price, revision, state planned/updating/updated/verified/approving/approved/blocked/failed, verified_evidence_operation_id, …)`; geçiş kuralları trigger ile korunur | Doğrulama → onay kapısının veritabanı dayanağı (§2.5) | Aynı yaklaşım |
| D5 | `finance_iyzico_operations` operasyon kısıtına `item_update`, `item_approve`, (`item_disapprove`), `submerchant_create`, `submerchant_retrieve` eklenir. Gerekirse `amount` kısıtı operasyona göre düzenlenir. `assignment_id` referansı eklenir. | Mevcut defter yeni operasyonlarla yeniden kullanılır | Kısıt eski listeye döndürülebilir; ancak yalnızca yeni operasyon satırı yoksa. Satır varsa yalnızca bayrak kapatılır. |
| D6 | `finance_iyzico_claim_operation` için yeni sürüm: `item_update` ve `item_approve` ön koşul kapıları (§2.5 maddeleri) | Yanlış onayın veritabanı düzeyinde önlenmesi | Önceki fonksiyon gövdesi geri yüklenir (T145 sürümü). Geri alma betiğinde birebir saklanır. |
| D7 | Defter hesaplarına `technician_payable`, `technician_released`, `provider_fee` eklenir | Gerçek hak edişin muhasebesi | Kısıt eski listeye döner (yeni hesapta kayıt yoksa). |
| D8 | Pazaryeri kuyruk RPC'leri (`t154_pending_payout_queue`, `t154_claim_payout_step`, `t154_record_payout_result`) | Cron yürütücüsü | `drop function` |

**Geri dönüş ilkesi:**
- Önce bayrak kapatılır (`merchant_model='standard'`).
- Açık ve onaylanmamış pazaryeri ödemeleri admin kuyruğunda kalır. Para iyzico havuzundadır, kaybolmaz.
- **Onaylanmış kalemler geri alınamaz.** Onay aşaması bu yüzden en son ve ayrı onayla açılır.
- Hiçbir mevcut finans kaydı silinmez veya yeniden oluşturulmaz.

---

## 5. Aşamalı geliştirme sırası, kabul kriterleri ve testler

Bütün aşamalar için ortak kabul kriterleri:
- Mevcut `npm test` paketi tam yeşil.
- Standart model davranışı değişmemiş: mevcut finans testleri **düzenlenmeden** geçer.
- Gizli veri taraması 0 eşleşme.
- Her aşama ayrı kullanıcı onayıyla başlar.

### 5.1 Aşamalar

| Aşama | İçerik | Kabul kriterleri | Testler |
|---|---|---|---|
| **A0 — Kararlar ve iyzico** (kod yok) | §6.3 kararları; iyzico yazılı cevapları | Kararlar yazılı. iyzico cevabı gelene kadar canlı yasak, Sandbox serbest. | — |
| **A1 — Veritabanı temeli** | D1–D5 ve D7. Yalnızca eklemeli. Önce yerel, sonra TEST (ayrı onay). | Migration yerelde temiz uygulanır. Geri alma betiği yerelde denenir. Mevcut satırlar değişmez (öncesi/sonrası sayım). RLS: `anon` ve `authenticated` yazamaz. T151 koruma manifesti güncel. | Şema testi; RLS testi; "standart model değişmedi" regresyon testi |
| **A2 — Sağlayıcı katmanı** (bayrak arkasında) | Tipler; `PUT` ve yöntem bazlı izin listesi; yeni istemci çağrıları; adaptör model doğrulaması; kalem düzeyinde `retrieve`; kesin hata sınıflandırması; imzasız operasyonların `unknown` + `retrieve` ile kesinleşmesi; parmak izi; maskeleme | Standart kipte yeni uç noktalar **reddedilir**. Pazaryeri kipinde sepette anahtar yoksa ret. `PUT` yalnızca `/payment/item` için. 5225 ve 5223 kesin `declined`; diğer hatalar `unknown`. | Birim testleri: izin listesi (yöntem × yol), doğrulama, normalizasyon, parmak izi çakışması, maskeleme. Sahte taşıma ile T153 yanıt örnekleri (maskeli). |
| **A3 — Alt üye yönetimi** | Platform alt üyesi yapılandırması; usta kaydı (web ve mobil); admin inceleme; `detail` ile senkron; dağıtım kapısı | Platform satırı yoksa pazaryeri kipi kapalı. Ham TCKN ve IBAN veritabanında, logda ve kanıtta yok. Alt üyesi aktif olmayan usta pazaryeri kipinde dağıtıma girmiyor. | Birim ve entegrasyon testleri; kişisel veri taraması; Sandbox'ta gerçek kayıt (ayrı onay) |
| **A4 — PRE_AUTH ve ek ücret sepeti** | Platform alt üyesi + `subMerchantPrice` (0 ya da karar değeri); T143 ek ücret sepetinde ustanın alt üyesi | Sepet değerleri yalnızca sunucudan gelir. Standart kip sepeti **bayt düzeyinde aynı** kalır. | Birim testi; Sandbox T02 ve T08 (ayrı onay) |
| **A5 — Atama, doğrulama, onay** | Kuyruk; `item_update`; `retrieve` doğrulaması; D6 kapısı; `approve`; defter kayıtları; yaşlanma alarmları | §2.5'teki 8 koşulun her biri için "koşul bozuk → onay yok" testi. Yanlış teknisyen, platform anahtarı, revizyon değişimi, iade ve açık şikâyet senaryolarında onay **claim edilemez**. | Veritabanı kapı testleri; yarış testi (eşzamanlı onay); Sandbox T11 ve T29–T33 |
| **A6 — Senaryo sertleştirme** | Kısmi tahsilat pay formülü ve yuvarlama; iade engelleri; teknisyen değişiminde revizyon; iptal ücreti politikası | Kısmi tahsilatta `retrieve` ile ölçülen usta tutarı beklenen değere kuruşu kuruşuna eşit. İade yapılmış kalem onaylanmaz. | Birim ve Sandbox: T08P, T16–T17, T34–T36 |
| **A7 — Uçtan uca doğrulama** | T146 koşucusunu pazaryeri kipine taşıma; T01–T36 gerçek Sandbox koşusu | Her senaryoda PASS, FAIL veya BLOCKED ve kanıt dosyası. Sahte sağlayıcı sonucu Sandbox başarısı olarak raporlanmaz. | — |

Production, canlı anahtarlar ve canlı alt üye kaydı **bu planın dışında**dır; ayrı karar gerektirir.

### 5.2 T01–T28 etkisi

| Test | Durum | Neden |
|---|---|---|
| T01 intent | Küçük güncelleme | `merchant_model` ve kalem kaydı kontrolü eklenir |
| T02 PRE_AUTH | **Yeniden hazırlanmalı** | Sepette platform alt üyesi; 5077 artık beklenmez |
| T03 ret kartı | Yeniden hazırlanmalı | Sepet değişir; kesin hata sınıflandırması |
| T04–T05 tekrar ve eşzamanlılık | Yeniden hazırlanmalı | Parmak izi alt üye alanlarını kapsar |
| T06–T07 zaman aşımı ve mutabakat | Yeniden hazırlanmalı | Sepet değişir |
| T08–T10 ek maliyet | **Yeniden hazırlanmalı** | AUTH sepetinde ustanın alt üyesi; ayrı onay |
| T08R red + void | Küçük güncelleme | Void değişmez; sepet değişir |
| T08P kısmi tahsilat | **Yeniden hazırlanmalı** | Pay ölçekleme formülü |
| T11–T13 sonuçlandırma ve POST_AUTH | **Yeniden hazırlanmalı** | POST_AUTH ardından atama, doğrulama ve onay zinciri |
| T14–T15 ücretsiz iptal | Küçük güncelleme | Akış aynı; kalem kaydının kapanması kontrol edilir |
| T16–T17 iade | **Yeniden hazırlanmalı** | Onay öncesi ve sonrası iade kuralları |
| T18 muhasebe | **Yeniden hazırlanmalı** | Yeni defter hesapları |
| T19 dağıtım | **Yeniden yazılmalı** | Simülasyon yerine gerçek hak ediş doğrulaması |
| T20 cron | Yeniden hazırlanmalı | Yeni kuyruk adımları |
| T21 test dışı hesap | Değişmez | — |
| T22 yetkisiz erişim | Değişmez + genişler | Yeni uç noktalara yetkisiz erişim denemeleri eklenir |
| T23 3D Secure | Değişmez (BLOCKED) | Kapsam dışı |
| T24–T27 arayüz | Genişler | Usta alt üye ekranı, admin hak ediş kuyruğu |
| T28 hata sonrası bütünlük | Yeniden hazırlanmalı | Kalem ve atama bütünlüğü |
| **Yeni T29** | — | Alt üye kaydı ve senkron |
| **Yeni T30** | — | POST_AUTH → `item_update` → `retrieve` → onay (mutlu yol) |
| **Yeni T31** | — | POST_AUTH sonrası teknisyen değişimi (revizyon) |
| **Yeni T32** | — | Yanlış hedef veya platform anahtarı → onay engeli |
| **Yeni T33** | — | `item_update` ve `approve` belirsiz sonuçlarının `retrieve` ile kesinleşmesi |
| **Yeni T34** | — | Onay sonrası güncelleme reddi (5223) ve uyuşmazlık kaydı |
| **Yeni T35** | — | İade yapılmış kalemde onay engeli |
| **Yeni T36** | — | İptal ücreti kalemi (platform; onay politikası) |

---

## 6. Riskler, engeller ve ayrı onay gerektiren işlemler

### 6.1 Riskler (önem sırasıyla)
1. **KRİTİK — Geri alınamaz onay.** Önlem: §2.5 veritabanı kapısı, tek yürütücü, revizyonlu parmak izi.
2. **KRİTİK — Platform alt üyesinin canlıda kabulü bilinmiyor [iyzico].** Kabul edilmezse Seçenek A canlıda kullanılamaz.
3. **YÜKSEK — İadenin paylara etkisi bilinmiyor [iyzico].** Önlem: iade yapılan kalemde onay engeli ve manuel süreç.
4. **YÜKSEK — Kısmi tahsilatta ölçekleme ve yuvarlama.** Kuruş farkları mutabakat hatası üretir. Önlem: tek fonksiyon + `retrieve` ile birebir eşitlik şartı.
5. **YÜKSEK — İmzasız yeni yanıtlar.** Önlem: sonuç yalnızca imzalı `retrieve` kanıtıyla kesinleşir. T153'te `PUT /payment/item` ve `approve` yanıtlarında `signature` alanı **yoktu**; `detail` yanıtlarında vardı. Yapısal uyum kontrolü §8.4'te; HMAC eşitliği henüz test edilmedi.
6. **YÜKSEK — Kişisel veri (KVKK).** Önlem: ham veri tutulmaz, maskeleme testleri yapılır.
7. **ORTA — Onay süresi bilinmiyor [iyzico].** Önlem: yaşlanma alarmları.
8. **ORTA — Ek ücret (AUTH) sonrası güncelleme ölçülmedi.** Önlem: A4 öncesi Sandbox ölçümü.
9. **ORTA — Çok parçalı ödeme (T103) her parçada ayrı onay ister.** Karmaşıklık ve test yükü getirir.
10. **ORTA — Regresyon.** Önlem: standart kip varsayılan; mevcut testler düzenlenmeden geçmeli.

### 6.2 Engeller
- **Canlıya geçiş:** iyzico'nun A1, A3, C11, C12 ve B6 sorularına yazılı cevabı (`T153_IYZICO_YAZILI_SORULAR.md`).
- **A3 öncesi:** usta kişisel verisinin saklanma politikası kararı.
- **A1 öncesi:** TEST veritabanına migration için kullanıcı onayı.

### 6.3 Kullanıcının karar vermesi gereken konular
**Kesinleşenler (2026-12-12):**
- PRE_AUTH'ta platform alt üyesi payı `0`.
- Komisyon %70 / %30, bütün kategorilerde.
- iyzico ücretleri ayrıca muhasebeleştirilir.
- Şikâyet hak edişi durdurmaz ve otomatik iade tetiklemez.
- Hak ediş, hizmet tamamlanınca normal süreçte onaylanır.

**Açık kalanlar** (gerekçeli öneriler §8.6'da):
1. Yuvarlama kuralı: kuruş farkı kimde kalır?
2. Ek ücret (T143) tahsilatlarına da %70/%30 uygulanır mı?
3. Onay zamanı: T100 `verified` sonrası hemen mi, belirli bir bekleme süresiyle mi?
4. iyzico kesintisinin tamamının HizmetPey payından düşmesi kabul edilir mi? (Ölçümlerde böyle oldu.)
5. Alt üyesi olmayan usta pazaryeri kipinde dağıtıma alınmasın mı?
6. Kişisel veride yalnızca son 4 hane ve durum mu tutulsun?
7. Usta tipleri yalnızca `PERSONAL` mı olsun?
8. İptal ücreti kalemi onaylanacak mı?
9. Onay sonrası iade için ustadan geri alma politikası ne olacak?

### 6.4 Ayrı onay gerektiren işlemler
- Her aşamanın başlatılması (A1–A7).
- TEST veritabanına migration uygulanması (A1, A5).
- Sandbox'ta yeni alt üye oluşturma ve ödeme koşuları (A3–A7).
- Commit, push, PR ve merge.
- Preview veya diğer deploy'lar.
- Production, eski Staging, canlı anahtarlar: **bu planın kapsamında değil.**

---

## 7. Açık varsayımlar

1. `PUT /payment/item` ve `approve` yanıtları için imza formülü belgelenmemiş. T153 kanıtı (`t153a-…-527f3f/calls.json`): bu iki yanıtta ve alt üye `detail` yanıtında `signature` alanı **yok**; `preauth`, `postauth`, `detail` ve `refund` yanıtlarında **var**. Planda bu yanıtlar kanıt sayılmıyor; sonuç imzalı `retrieve` ile kesinleşiyor.
2. AUTH (ek ücret) ödemesinde `PUT /payment/item` çalışır; 5225 mesajının ifadesinden çıkarım, ölçülmedi.
3. Ödeme tek sepet kalemiyle sürdürülür. Çok kalemli sepet gerekmez (T153 tek kalemle doğrulandı).
4. Sandbox davranışı canlıyla aynıdır **[iyzico]**.
5. `technician_profiles` ve diğer tablo yapıları migration dosyalarından okundu. Bu çalışmada canlı TEST şeması yeniden sorgulanmadı. T153 analizinde TEST şeması salt okunur kontrol edilmişti ve sonuç aynıydı.
6. Önerilen tablo, fonksiyon ve dosya adları önerilerdir; uygulama aşamasında kesinleşir.

---

## 8. Revizyon 2 — Kesinleşen kararlar ve ek analizler (2026-12-12)

Bu bölüm önceki bölümlerle çelişirse **bu bölüm geçerlidir**.

### 8.1 Komisyon (A) — onaylı iş kuralı
- **Oranlar:** %70 teknisyen, %30 HizmetPey. Bütün kategorilerde geçerli. Oran yönetici kararı olmadan değişmez.
- **Tek merkez:** Oran sürümlü bir politika tablosunda tutulur (A1, `finance_commission_policies`). Hesaplama tek bir veritabanı fonksiyonunda yapılır (A1, `finance_marketplace_split`).
  - Uygulama kodu oranı **sabit olarak tutmaz**; fonksiyondan alır.
  - Gelecekte oran değişikliği yeni sürüm satırı ve admin kaydıyla yapılabilir. Bu tasarımda desteklenir, ama A1'de değişiklik ekranı yoktur.
- **Kuruş hassasiyeti:** Hesap `bigint` kuruşla yapılır:
  - `technician_minor = round(total_minor × 7000 / 10000)` (yarım yukarı; mevcut T100 simülasyonundaki `round(minor*0.70)` ile aynı sonuç)
  - `platform_minor = total_minor − technician_minor`

  Toplam her zaman birebir tutar; yuvarlama artığı oluşmaz. Kuruş farkının kimde kalacağı **açık karar** (§8.6-1).
- **Kısmi tahsilat:** iyzico payı `paidPrice/price` oranıyla ölçekliyor (ölçüldü). Bu yüzden `subMerchantPrice` istenen payın ters ölçeklenmiş hâlidir. Ters ölçekleme kuruşta tam sonuç vermeyebilir. Kabul ölçütü: iyzico'nun hesapladığı `subMerchantPayoutAmount` × 100, `technician_minor` ile **birebir** eşit. Eşit değilse onay engellenir ve uyuşmazlık kaydı açılır.
- **iyzico ücretleri:** Ayrı muhasebeleştirilir (`provider_fee` hesabı; A5). Ölçümde kesinti HizmetPey payından düştü; usta payı tam kaldı.

### 8.2 Şikâyet ve hak ediş (B, C)
- Şikâyet kaydı hak edişi **durdurmaz**, otomatik iade **tetiklemez**. Şikâyet ve iade ayrı süreçlerdir.
- Mevcut kodda şikâyet, T100/T111 sonuçlandırma akışında admin kararına (`t111_admin_finance_decision`: dağıt veya iade) giden yolu belirliyor. Bu mevcut davranış **korunur**. Pazaryeri kapısı şikâyet tablosunu **okumaz**; yalnızca T100 sonuçlandırmasının `distribute` + `verified` olmasına bakar. Admin "iade" kararı verirse bu ayrı bir finans kararıdır; hak edişi şikâyet değil iade kararı etkiler.
- Onayı engelleyen durumlar (§2.5 güncellendi):
  - finansal olarak sonuçlanmamış hizmet,
  - doğrulanmamış teknisyen alt üyesi,
  - yanlış tutar,
  - açık finansal uyuşmazlık,
  - işlemde finansal operasyon.

### 8.3 İade (C)
- Mevcut iptal ve iade kuralları değişmez: T100, T103, T147–T149.
- Pazaryeri hak edişiyle çakışan iadelerde otomatik onay durur ve **manuel değerlendirme ile mutabakat** başlar. Kodlar: `marketplace_refund_review` (onay öncesi), `marketplace_refund_after_approval` (onay sonrası).
- **[VARSAYIM]** İadenin usta veya platform payına etkisi bilinmiyor. T153 ölçümü: onay öncesi ve sonrası iadelerden sonra `/payment/detail` yanıtında `paidPrice`, `subMerchantPrice` ve `subMerchantPayoutAmount` **değişmedi**. Bu yüzden iade durumu **yalnızca kendi iade operasyonu kayıtlarından** okunmalı; `retrieve` iadeyi yansıtmıyor.

### 8.4 Sağlayıcı doğrulaması (D) — T153 kanıt incelemesi

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| `retrieve` yanıtında ürün imza alanları var mı (`paymentId`, `currency`, `basketId`, `conversationId`, `paidPrice`, `price`; `iyzico-response-signature.ts:8-14`) | **Evet**; tüm `/payment/detail` yanıtlarında, ayrıca `signature` (64 hex) | `t153a-…-527f3f/calls.json` #5, #8, #10, #12 |
| `conversationId` eşleşmesi (`normalizeSigned:144`) | **Evet**; yanıt, isteğin `conversationId` değerini döndürüyor | aynı |
| `paymentStatus='SUCCESS'`, `fraudStatus=1`, `phase ∈ {PRE_AUTH, POST_AUTH}` (`normalizeSigned:168-184`) | **Evet** | aynı |
| Kısmi tahsilatta `price` ve `paidPrice` | `price=100`, `paidPrice=60`. Ürünün kısmi `retrieve` kuralına uyuyor (`expectedPrice=authorizationAmount`, `requirePaidPrice=captured`) | `t153m-…-5b7b00/calls.json` #4 |
| Tutar biçimi | Sayı (`100`, `25.2`); `amountForIyzicoSignature` sayıyı kabul ediyor (`iyzico-money.ts:20-27`) | — |
| **HMAC eşitliği** | **Test edilmedi.** Gizli anahtar gerektirdiği için bu görevde yapılmadı. | A2'de yerel test (ayrı onay) |
| `PUT /payment/item`, `approve`, alt üye `detail` | `signature` alanı **yok**; çağrı başarılı dönse bile sonuç kesinleşmiş sayılmaz | #9, #11, #13, #15, #18 … |

Kural:
- `item_update` ve `item_approve` yanıtı en fazla "gönderildi" bilgisidir.
- Kesin sonuç yalnızca sonradan yapılan **imzalı** `retrieve` ile belirlenir: kalem anahtarı, `subMerchantPrice`, `subMerchantPayoutAmount` ve `transactionStatus` beklenen değerle eşleşmeli.
- Bu yüzden `itemTransactions` kalem alanlarının ödeme düzeyindeki imzanın **kapsamında olmadığı** bilinmelidir. Güven, imzalı ödeme düzeyi + sabitlenmiş TLS taşıması birleşimine dayanır. Mevcut faz ve durum alanları için de durum aynıdır (`iyzico-adapter.ts:179-180` yorumu).

### 8.5 İşlem güvenliği (E)

| Tehdit | Mevcut koruma | Ek koruma (aşama) |
|---|---|---|
| Aynı ödemenin iki kez tahsili | T145 çiti: intent tahsil edilmişse yeni `capture`/`direct_charge` claim'i reddedilir (`finance_iyzico_claim_operation`, `20261210230000_t145…:235-252`). Deterministik işlem anahtarları, `business_operation_key` benzersizliği. `t100_finalizations.service_request_id` benzersiz. | Değişmez. Pazaryeri adımları POST_AUTH zincirine dokunmaz. |
| Yanlış teknisyene atama | Yok | §2.5 veritabanı kapısı (A5). A1'de: atama satırı `job_id` + `technician_id` + hedef alt üye ile bağlı, hedefin `role='technician'` ve aynı `user_id` olduğu tetikleyiciyle zorunlu. |
| Teknisyen değişimi ile onayın eşzamanlılığı | `stage10_admin_change_technician` tamamlanmış talepte çalışmıyor; POST_AUTH ise tamamlanmadan sonra. Doğal olarak ayrık. | Onay claim'i atama satırını `for update` kilitler ve revizyonu parmak izine katar (A5). Yeni "hedef düzeltme" işlemi aynı satırı kilitler. Biri kazanır, diğeri revizyon uyuşmazlığıyla reddedilir. |
| POST_AUTH başarılı, `item_update` başarısız | — | Para havuzda bekler. Atama `updating`/`failed`. Yalnızca `retrieve` ile kesinleşir. Sınırlı tekrar cron'dan yapılır; onay engellidir (§2.4). |
| Onay sonucunun belirsiz kalması | Defter `unknown` → `retrieve` deseni mevcut | `transactionStatus=2` → onaylı (kanıtlı). `1` → tek sınırlı tekrar. Diğer → manuel (§2.4). |
| Bağlantının işlem sırasında kesilmesi | Lease süresi + `markInterruptedUnknown` + mutabakat (`iyzico-operation-store.ts`) | Aynı desen yeni operasyonlara uygulanır. Cron kesintiden sonra yalnızca `retrieve` ile devam eder; mutasyonu körlemesine tekrar etmez. |

### 8.6 Açık ürün kararları — gerekçeli öneriler (kesinleştirilmedi)
1. **Kuruş farkı:** Öneri "yarım yukarı, teknisyen lehine": mevcut T100 simülasyonu ve kısıtı (`round(total_minor*0.70)`) ile birebir aynı sonuç verir, regresyon riski sıfırdır.
2. **Ek ücrete komisyon:** Öneri %70/%30 aynen uygulanır. Gerekçe: "bütün hizmetlerde geçerli" kararına en yakın yorum. Ama ek ücret ayrı ödeme ve ayrı kalem olduğu için **ayrı onay** gerekir.
3. **Onay zamanı:** Öneri T100 sonuçlandırması `verified` olduktan sonraki ilk cron turu. Şikâyet beklemesi yoktur. Gerekçe: mevcut T100 zaten müşteri onayı veya zaman aşımıyla sonuçlanıyor.
4. **iyzico kesintisi:** Öneri tamamı HizmetPey payından. Gerekçe: ölçülen iyzico davranışı bu; usta payı tam kalır.
5. **Alt üyesiz usta:** Öneri pazaryeri kipinde dağıtıma alınmaz. Gerekçe: aksi halde POST_AUTH'tan sonra hedef bulunamaz.
6. **Kişisel veri:** Öneri veritabanında ham TCKN, IBAN ve VKN tutulmaz; yalnızca son 4 hane ve durum tutulur.
7. **Usta tipi:** Öneri ilk sürümde yalnızca `PERSONAL`; şirket tipleri sonraki sürüm.
8. **İptal ücreti kalemi:** Öneri iyzico cevabına kadar onaylanmaz ve admin kuyruğunda bekler.
9. **Onay sonrası iade:** Öneri yalnızca manuel; ustadan otomatik geri alma yok.

### 8.7 Alt üye güvenliği (G)
- TCKN, IBAN ve VKN **yalnızca** sunucu belleğinde, iyzico'ya gönderilen istek süresince bulunur.
  - Veritabanına, loga, kanıta ve hata mesajına yazılmaz.
  - Veritabanında `iban_last4` ve `identity_last4` (isteğe bağlı) ile durum alanları tutulur.
- `submerchant_key` bir gizli bilgi değildir ama hassastır:
  - Yalnızca `service_role` okuyabilir.
  - İstemciye ve usta paneline dönmez.
  - Kanıtlarda rol adıyla maskelenir.
- **Doğrulama:** Kayıt sonrası `submerchant_retrieve`; anahtar, tip ve ortam eşleşmesi kontrol edilir. Ancak bundan sonra `status='active'` olur. Admin reddi `rejected` yapar.
- Ham kişisel verinin veritabanına sızmaması A1'de kısıtlarla da korunur: `*_last4` alanları tam 4 hane.

### 8.8 Sandbox ve gerçek ödeme ayrımı (H)
- Sandbox'ta başarılı `item/approve` **gerçek banka hesabına ödeme yapıldığını kanıtlamaz**. Sandbox'ta para hareketi yoktur.
- Bütün test ve kabul raporlarında her sonuç seviyesiyle birlikte yazılır:
  - `Sandbox sağlayıcı` (gerçek iyzico Sandbox yanıtı),
  - `sahte sağlayıcı`,
  - `veritabanı/yerel`.

  "Hak ediş ödendi" ifadesi yalnızca canlı ortamda iyzico hak ediş raporu veya banka kanıtıyla kullanılabilir.
- Veritabanında her alt üye, ödeme kalemi ve atama satırında `environment ('sandbox','live')` zorunludur. Sandbox satırı canlı akışta kullanılamaz.

### 8.9 A1 kapsamı (revize)
A1, **mevcut hiçbir tabloyu, kısıtı veya RPC'yi değiştirmeyecek** şekilde daraltıldı:
- Yeni tablolar ve yardımcı fonksiyonlar.
- `finance_runtime_config` tablosuna tek bir eklemeli sütun.
- `finance_iyzico_operations` kısıtları, claim RPC'si ve defter hesapları A2 ve A5'e ertelendi.

Ayrıntı: `T154_A1_VERITABANI_TEMELI_HAZIRLIK_RAPORU.md`.
