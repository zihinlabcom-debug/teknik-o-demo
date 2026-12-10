```markdown
# HİZMETPEY — T145 NİHAİ FİNANS DÜZELTME VE UÇTAN UCA DOĞRULAMA RAPORU

Tarih: 2026-12-10 · Dal: codex/t112-native-mobile · HEAD: 9d05953d (değişmedi; commit/push yok)

## 1. Özet karar

| Konu | Sonuç |
|---|---|
| P1-A uygulamadan ek ödeme (direct_charge) mutabakatı | DÜZELTİLDİ — PASS |
| P1-B requires_review → authorization_failed (geç imzalı ret) | DÜZELTİLDİ — PASS |
| P1-C yakalanmış ödemeye ikinci POST_AUTH | DÜZELTİLDİ — PASS (0 sağlayıcı çağrısı) |
| finance_iyzico_mark_manual_review state_amount_check hatası | DÜZELTİLDİ — PASS |
| iyzico_direct_charge_unknown kaydının kapanmaması | DÜZELTİLDİ — PASS |
| T145'te bulunan ek kök neden: zaman aşımına uğrayan salt-okunur retrieve vakayı kalıcı kilitliyordu | DÜZELTİLDİ — PASS |
| T143 testi A06 eski beklentisi | Tek satır güncellendi (ayrıca raporlandı, bkz. §5) |
| Gerçek iyzico Sandbox doğrulaması | BLOCKED (talimat gereği yasak) |
| P1 olasılık sondası O-1…O-7 | 7 satır eski ölçüte göre FAIL; etkisi güvenli (bkz. §6.3) |

**Genel karar: KOŞULLU PASS.** P1-A, P1-B, P1-C ve tüm zorunlu SQL/uygulama/otomatik kontroller yerel, izole ortamda geçti. Koşulsuz PASS verilmemesinin nedenleri: (1) gerçek Sandbox doğrulaması talimat gereği yapılmadı, (2) T143 dönemi O-1…O-7 sondası eski "çağrı hata vermeli" ölçütüyle FAIL gösteriyor (etki doğrulandı, T144 ile birebir aynı), (3) uygulamada 3DS akışı yok, (4) "eşzamanlı ödeme + finalizasyon" doğrudan paralel olarak değil, yapısal kilitle kanıtlandı.

## 2. Kök nedenler

**P1-A.** `reconcileIyzicoSandboxAuthorization` her zaman `reconcileAuthorization` çağırıyordu. Bu da `authorize/initial` operasyon anahtarını türetiyor. Ek ödeme niyetinde PRE_AUTH yok; kanıt `direct_charge/customer-authorized` operasyonunda. Sonuç `operation_not_reconcilable`. Ayrıca ikinci "öde" tıklaması DB tarafından reddediliyordu; sonucu belirlemek için yol yoktu.

**P1-A (ek, T145'te bulundu).** Belirsizken yapılan salt-okunur `retrieve` sorgusu da zaman aşımına uğrarsa bu `retrieve` kaydı kalıcı olarak `unknown` kalıyordu. `t100_private.t143_finance_scope_verified`, operasyon türüne bakmadan her `unknown/in_flight` kaydı bekleyen para hareketi sayıyordu. Sonradan gelen imzalı başarı uygulanıyor (niyet `captured`), ama `t143_record_direct_charge_outcome` "T143 two verified captures required" hatası veriyordu. Vaka `additional_payment_unknown`'da kalıcı takılıyordu: para tahsil edilmiş, hizmet durmuş. Uygulama E2E ilk koşuda TS-08 ile yakalandı.

**P1-B.** Belirsiz sonuç `finance_iyzico_mark_manual_review` ile niyeti `requires_review` yapıyor. `guard_finance_intent_update` içinde `requires_review → authorization_failed` geçişi yoktu. İmzalı geç ret uygulanamıyordu: `coreApplied:false`, vaka asılı kalıyordu.

**P1-C.**
- `processT103Finalization` her `pending` parçayı `t103_claim_part` ile sahipleniyor ve `capturePart` ile sağlayıcıya gönderiyordu.
- T144 `settle` adımı çalışmamış bir ebeveynde (eski kod yolu, kısmi dağıtım, elle hazırlık) parçalar `pending` kalıyordu.
- Sağlayıcı katmanında yakalanmış niyet için yeni bir `capture` talebini durduran kalıcı bir kontrol yoktu. Bu yüzden 2.000 TL için ikinci `/payment/postauth` gidiyordu.

**mark_manual_review.** Fonksiyon, yakalanmış (`captured_amount>0`) niyeti de `requires_review` yapmaya çalışıyordu. `requires_review` yakalama öncesi bir durumdur (`captured_amount=0` şartı), bu yüzden `finance_payment_intents_state_amount_check` kısıtı patlıyordu. İnceleme kaydı da açılamıyordu.

**Açık kalan issue.** İmzalı sonuç uygulandıktan sonra `iyzico_direct_charge_unknown` ve `iyzico_direct_charge_persistence_failed` kayıtlarını kapatan bir adım yoktu.

## 3. Yapılan düzeltmeler

### 3.1 Yeni forward-only migration
`supabase/migrations/20261210230000_t145_finance_reconciliation_and_capture_fence.sql` (SHA-256 6EF8A1AB3B7888EF…). T142/T143/T144 migration'larına dokunulmadı.

**1. `finance_iyzico_mark_manual_review`**
- Issue her zaman açılır (idempotent upsert).
- Durum yalnız yakalama öncesi ve `captured_amount=0/refunded_amount=0` iken `requires_review` yapılır.
- Yakalanmış veya iade edilmiş para durumunu korur.
- Davranış farkı: dönüşteki `manualReviewRequired` artık her zaman `true`.

**2. `guard_finance_intent_update` (T144 gövdesi + tek dal)**
- `requires_review → authorization_failed` yalnız şu koşulların hepsi sağlanınca açılır:
  - niyet `purpose='additional'`, `captured_amount=refunded_amount=0` (önce ve sonra);
  - T142 vakası T143 yetkisiyle eşleşiyor ve `additional_operation_id` aynı operasyon;
  - vaka `awaiting_additional_payment`, `additional_payment_unknown` veya `awaiting_3ds` durumunda;
  - o operasyon `direct_charge`, `declined` ve `signature_verified`;
  - tutar ve para birimi eşleşiyor;
  - niyette hiçbir başarılı `authorize/direct_charge/capture` yok.
- PRE_AUTH geçişleri ve diğer tüm dallar aynen korundu.

**3. `t143_record_direct_charge_outcome` sarmalayıcısı**
- Eski gövde `t100_private.pre_t145_record_outcome` olarak saklandı.
- İmzalı ve uygulanmış terminal sonuçta (başarıda `succeeded` işlem, retde `failed` işlem şartı) açık `iyzico_direct_charge_unknown` ve `iyzico_direct_charge_persistence_failed` kayıtları `resolved` yapılır.

**4. `t100_private.t143_finance_scope_verified`**
- Birebir aynı gövde, tek ek koşul: `pending.operation<>'retrieve'`.
- Para hareketi yapan tüm operasyonların terminal olması şartı aynen duruyor.
- T103/T142 claim korumaları zaten `retrieve`'ü hariç tutuyordu.

**5. `public.t103_claim_part` sarmalayıcısı** (eski gövde `t100_private.pre_t145_claim_part`)
- Kilit sırası aynı: talep, ebeveyn, parça, niyet.
- Parça `pending`, işlem `capture` ve niyet zaten yakalanmışsa (`captured/partially_refunded/refunded`, `captured_amount>0` veya başarılı `capture/direct_charge` operasyonu varsa) sağlayıcı işçisine **hiç verilmez**:
  - Kanıt ispatlanabiliyorsa (`t145_captured_part_evidence`: T142 imzalı POST_AUTH ya da T143 doğrulanmış direct charge, tutar/işlem/ledger eşleşmesi, `t144_request_t143_settled`): parça `verified`, ebeveyn yenilenir, `finance.t145_part_settled_at_claim` olayı yazılır.
  - İspatlanamıyorsa: parça `blocked`, `t145_captured_part_blocked` issue, `finance.t145_capture_after_capture_blocked` olayı.
- Dönüş her iki durumda `claimed:false`.

**6. `public.finance_iyzico_claim_operation` sarmalayıcısı** (son çit; eski gövde `t100_private.pre_t145_claim`)
- Yeni bir `capture` veya `direct_charge` operasyon kimliği, niyet zaten yakalanmışsa `FOR UPDATE` kilidi altında "T145 provider charge refused: intent already captured" ile reddedilir.
- Mevcut operasyon kimliğinin tekrarı orijinal idempotent cevabı alır.
- Çağıran kod yolu ne olursa olsun (T100, T103, captureDecision, eski kod) sağlayıcı isteği DB'de engellenir.
- Bu kalıcı ve süreçler arası geçerli bir rezervasyondur; TypeScript bellek kontrolüne dayanmaz.

**7. ACL**
- Dört giriş noktası yalnız `service_role`.
- `t100_private` şemasındaki tüm fonksiyonlarda `public/anon/authenticated/service_role` yetkisi geri alındı (testle doğrulandı).

### 3.2 Dar TypeScript değişiklikleri

**`apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts`**
- Yeni `reconcileDirectCharge(intentId,customerId)`:
  - Operasyon kimliğini sunucu, kapsamdan türetir (`direct_charge/customer-authorized`).
  - `unknown` ise tek bir salt-okunur `retrieve` yapar ve mevcut `reconcile` zincirini kullanır.
  - İmzalı terminal sonuç zaten kayıtlıysa sağlayıcıya gitmeden idempotent `apply` ve `record` yapar.
  - `in_flight` veya imzasız durumda hata verir, karar vermez.
- `directCharge`: aynı operasyon zaten varsa yeni tahsilat başlatmaz, `reconcileDirectCharge`'a yönlenir. Belirsiz durumda yeni tahsilat başlatılmaz.

**`apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts`**
- `reconcileIyzicoSandboxAuthorization` kapsamı okur.
- `purpose==='additional'` ise `reconcileDirectCharge`, aksi halde eski `reconcileAuthorization` (PRE_AUTH yolu değişmedi).

**`src/lib/t100-finance-server.ts`** (2 satır)
- `t103_claim_part` `{claimed:false,state:'verified'}` dönerse döngü sonraki parçaya geçer.
- Diğer `claimed:false` durumları eskisi gibi döner (fail-closed).

### 3.3 Testler (yeni/güncel)
- `supabase/tests/t145_finance_reconciliation_integration.sql` (yeni, 778 satır, SHA A1AAFF2303B79561…): T143 A01–A16, T144 F1/F2 ve T145 bölümleri; sonunda rollback.
- `supabase/tests/t143_direct_charge_integration.sql`: yalnız A06 satırı (bkz. §5).
- `tests/t145-app-finance/`:
  - `app-finance.e2e.test.mjs` (TS-01…TS-19, TS-10b, TS-NEG)
  - `fixtures.sql` (yeni fixture'lar: ts3ds, tsneg, conc, drift, legacy2)
  - `pg-bridge.mjs` (yalnız T145 container'larına izin)
  - yeni `finalization-worker.mjs` (ayrı OS süreci)

## 4. Ortam ve koruma

**Yeni container'lar:**
- `hizmetpey-t145-fix-verify-20261210`: geliştirme ve iterasyon.
- `hizmetpey-t145-final-20261210`: nihai migration dosyasıyla sıfırdan kuruldu.
- Her ikisi: `--network none`, port yok, volume/mount yok, etiket `hizmetpey.scope=isolated`.
- Sıfırdan kurulum: baseline + T143 (`BASELINE_WITH_T143_READY`), sonra T144 (exit 0), sonra T145 (exit 0); 101 migration.

**Mevcut container'lar:** listede ve yerinde: t143-pg, t142-audit-source/supabase, t142-cron-real, t129-d2, t111, t143-p1-verify, t144-verify. Hiçbiri silinmedi, durdurulmadı veya sıfırlanmadı.
- T144 container'ında yalnız okuma yapıldı (fonksiyon tanımı, dosya kopyalama) ve sonunda rollback olan P1 sondası çalıştırıldı.
- Volume sayısı 4 (değişmedi).

**Ağ:**
- Hosted Supabase TEST, STAGING ve PRODUCTION'a bağlanılmadı.
- `NEXT_PUBLIC_SUPABASE_URL` yalnız kapı değeri; istemci PG köprüsü.
- Global fetch yalnız sahte `sandbox-api.iyzipay.com` cevaplıyor; engellenen ağ istekleri `[]`; proxy `127.0.0.1:9`.

**Git:**
- Commit, push, merge, reset, stash veya clean yok; stash listesi 0.
- `git status` farkı (T145 öncesi kayda göre): yalnız `M src/lib/t100-finance-server.ts` ve `?? …t145…migration.sql`.
- Diğer yeni dosyalar zaten izlenmeyen `tests/t145-app-finance/` dizininde; ayrıca yeni `supabase/tests/t145_finance_reconciliation_integration.sql` ve bu rapor eklendi.

**Dokunulmayan dosyaların hash'leri:**
- T143 migration A1B033A4…
- T144 migration 21393B2A…
- T144 testi 85A04005…
- T142 cron 4CAE7392…

**Önceden var olan kullanıcı değişiklikleri:** `iyzico-stage12-server.ts` ve `-actions.ts` zaten değiştirilmişti. T145 düzenlemeleri bunların üstüne eklendi; hiçbir kullanıcı satırı silinmedi.

## 5. A06 (ayrı bildirim)
- Dosya: `supabase/tests/t143_direct_charge_integration.sql`, satır 143.
- Eski: `'%Two verified T143 captures required%'`
- Yeni: `'%Two verified T143 captures and matching finance scope required%'`
- Neden: T143 migration'ının gerçek mesajı uzun hâli. Testin aynı dosyadaki 276. satırı zaten bu metni kullanıyordu.
- Başka hiçbir satır değişmedi (unified=0 diff ile doğrulandı).

## 6. Sonuçlar

### 6.1 SQL (nihai temiz container `hizmetpey-t145-final-20261210`)

| Paket | Sonuç | Ne doğruluyor |
|---|---|---|
| T143 orijinal A01–A16 | PASS (`T143_A01_A16_SQL_PASS`) | T143 akışları T145 sonrası bozulmadı |
| T144 F1-01…15, F2-01…04, A12 E2E 70/30, immutability, ACL | PASS | T144 davranışı korunuyor; gerçek finalizasyon 175.000/75.000 kuruş |
| T145 B-01 | PASS | İmzasız kanıtla `requires_review → authorization_failed` reddedilir; unknown ret sayılmaz, iade incelemesi açılmaz |
| T145 B-02 | PASS | İmzalı geç ret: tek `failed` işlem, 0 başarılı işlem, 1 iade incelemesi, unknown issue `resolved` (tekrar apply/record ile çoğalmaz) |
| T145 B-03 | PASS | Ret sonrası hizmet başlatılamaz |
| T145 B-04 | PASS | Reddedilmiş ödeme sonradan "succeeded" bildirimiyle canlanmaz |
| T145 B-05 | PASS | `captured` niyet ne `authorization_failed` ne `requires_review` olabilir |
| T145 A-01 | PASS | requires_review sonrası geç imzalı başarı; zaman aşımına uğramış `retrieve` kaydı varken bile `ready_to_continue`, ledger 2, issue'lar kapalı |
| T145 R-01 | PASS | Yakalanmış niyette manual review: issue açılır, durum `captured` kalır, kısıt ihlali yok |
| T145 C-01/02/03 | PASS | Yakalanmış niyete yeni `capture`/`direct_charge` claim'i reddedilir; satır oluşmaz |
| T145 C-04 | PASS | T144 settle atlanmış ebeveyn: iki parça claim sırasında kanıttan `verified`, yeni capture operasyonu yok, 70/30 doğru |
| T145 C-05 | PASS | Ledger sapması: parça `blocked`, issue açık, dağıtım yok, sağlayıcıya verilmez |
| T145 C-06 | PASS | Eski PRE_AUTH: `authorized` niyette capture claim'i hâlâ `claimed` |
| T145 ACL | PASS | anon/authenticated yetkisiz; t100_private hiçbir API rolüne açık değil |
| P1 olumsuz güvenlik sondası (50 satır) | 43 PASS / 7 FAIL | 41 negatif güvenlik satırı + O-8/O-9 PASS; O-1…O-7 için bkz. §6.3 |
| 6 bağlantılı eşzamanlılık (late/race) | PASS | Her vakada 1 başarılı işlem, 2 ledger, 0 iade incelemesi, unresolved kapalı, `fullySecured=true` |

### 6.2 Uygulama E2E (gerçek TS modülleri; nihai container; 21/21 PASS)

| Test | Ne doğruluyor | Sağlayıcı |
|---|---|---|
| TS-01 | Eski PRE_AUTH → tek gerçek POST_AUTH, 140.000/60.000, tekrar çağrısız | 1 postauth |
| TS-02/03/04 | T143 2.000+500 yakalanmış → finalizasyon 175.000/75.000; rol görünümleri tutarlı; tick | 0 |
| TS-05 | Direct charge başarı; 2. tıklama saklı imzalı sonuçla `succeeded`, ledger değişmez | 1 auth |
| TS-06 | Doğrulanmış ödemede funding review reddi | 0 |
| TS-07 | Timeout → unknown; retry yalnız salt-okunur sorgu (o da timeout), yeni tahsilat yok, hizmet durur, retry_authorization `payment_unresolved` | 1 auth + 1 detail |
| TS-08 (P1-A) | Müşteri aksiyonu direct_charge operasyonunu sorgular → succeeded, `captured`, ledger 4, `iyzico_direct_charge_unknown` resolved, unresolved kapalı | 1 detail |
| TS-09 | Tekrar mutabakat + tekrar tıklama → 0 çağrı, ledger aynı; sonra 70/30 finalizasyon | 0 |
| TS-10 (P1-B) | İmzasız hata → unknown (iade incelemesi yok); imzalı FAILURE → `authorization_failed`, vaka failed, 1 failed işlem, 1 iade incelemesi; tekrarlar çoğaltmaz; hizmet durur | 1 auth + 1 detail |
| TS-10b | 3DS tamamlanmadı → unknown; INIT_THREEDS sorgusu → hâlâ unknown, hizmet durur, ret sayılmaz; sonra imzalı başarı → ready | 1 auth + 2 detail |
| TS-NEG | Yanlış tutar, para birimi, sepet, konuşma kimliği, faz; bozuk imza; imzasız ret; imza sonrası kurcalama: 8/8 unknown kalır, para hareketi yok. Yanlış müşteri, teknisyen ve rastgele niyet sağlayıcıya ulaşmadan reddedilir | 1 auth + 8 detail |
| TS-11/12/13 | Funding review açılır; eski karar RPC'si reddedilir; admin distribute 175.000/75.000 | 0 |
| TS-14 (P1-C) | T144 settle atlanmış ebeveyn → worker **0 POST_AUTH**, claim'de kanıttan verified, 70/30, tekrar çağrısız | 0 |
| TS-16 (P1-C) | Yakalanmış niyete doğrudan `server.capture` (ana ve ek niyet) ve tekrar ödeme tıklaması → DB çitinde ret | 0 |
| TS-17 (P1-C) | Settle imkânsız (ledger sapması) → `blocked`, issue, dağıtım yok | 0 |
| TS-18 (P1-C) | İki ayrı OS süreci aynı T143 finalizasyonu için yarışır → toplam 0 çağrı, tek simülasyon | 0 |
| TS-19 | İki OS süreci eski PRE_AUTH finalizasyonu için yarışır → toplam tam 1 POST_AUTH, 140.000/60.000 | 1 postauth (worker) |
| TS-15 | Ağ izolasyonu: engellenen istek yok | — |

**Sağlayıcı çağrı sayımı (nihai koşu):**
- Ana süreç: `/payment/postauth` 1 (TS-01), `/payment/auth` 5, `/payment/detail` 13.
- TS-19 worker: `/payment/postauth` 1. TS-18 worker'ları: 0.
- **Yakalanmış paraya giden ikinci capture veya charge isteği: 0.**
- Gerçek iyzico çağrısı: 0; tüm cevaplar yerel imzalı sahte.

### 6.3 O-1…O-7 (dürüst bildirim)
- T143 P1 doğrulamasında yazılan sondalar "uyuşmayan sonuç bildirimi hata vermeli" ölçütünü kullanıyor.
- T144 tasarımı bu bildirimleri reddetmek yerine sonucu imzalı günlükten türetiyor ve uyuşmazlık issue'su açıyor.
- Etki her satırda doğrulandı:
  - `caseBefore=caseAfter`;
  - sağlayıcı operasyon durumu korunuyor;
  - yanlış iade incelemesi açılmıyor (O-3'teki 1 inceleme gerçek imzalı retten);
  - niyet durumu günlükle aynı.
- Sonuçlar T144 container'ında birebir aynı; T145 bunu değiştirmedi.
- Ölçüt eskidiği için FAIL olarak gizlenmeden bırakıldı.

### 6.4 Otomatik kontroller

| Kontrol | Sonuç |
|---|---|
| TypeScript `tsc --noEmit` (kök, apps/customer, apps/admin, apps/technician) | 4/4 exit 0, 0 hata |
| Kök test paketi (`npm test`, finans birim/entegrasyon dahil) | 1312/1312 PASS |
| Mobil typecheck | exit 0 |
| Mobil testler | 341/341 PASS |
| `git diff --check` + yeni izlenmeyen dosyalar | Boşluk hatası yok (yalnız CRLF uyarıları) |
| Secret taraması (değişen/yeni dosyalar) | 0 eşleşme; yalnız `sandbox-t145-local-fake-*` sahte test değerleri var |
| ESLint | Çalıştırılmadı (talimatta zorunlu değil) |

## 7. Çift tahsilat kanıtı
- TS-02, TS-04, TS-09, TS-13, TS-14, TS-16, TS-17, TS-18: yakalanmış 2.000+500 TL için 0 sağlayıcı çağrısı.
- `captureOps=1`: yalnız orijinal T142 POST_AUTH. `captures=2`, toplam 2.500 TL.
- SQL C-01/02/03: yeni capture/direct_charge claim'i satır bile oluşturmadan reddedildi.
- TS-19: kalıcı claim, iki süreç arasında yalnız tek POST_AUTH'a izin veriyor.

## 8. Geç başarı / geç ret / iade ve operasyon incelemesi
- **Geç başarı:** müşteri aksiyonuyla tek salt-okunur sorgu yapılıyor. Vaka `ready_to_continue`, ledger tek sefer, issue'lar kapanıyor, finalizasyon 70/30.
- **Geç ret:** `authorization_failed`, `additional_payment_failed`, tek `failed` işlem. `t143_initial_capture_refund_review` tek kez açılıyor, hizmet duruyor, admin görünümü çalışıyor.
- **İade:** gerçek iade işleminin yürütülmesi bu kapsamda otomatik test edilmedi. Yalnız inceleme kaydının açılması doğrulandı.

## 9. Kalan riskler
1. Uygulamada 3DS akışı yok. 3DS gerektiren veya eksik yanıtlar güvenli biçimde `unknown` olarak park ediliyor, ama müşteri için tamamlama yolu yok.
2. `t145_captured_part_blocked` durumu kendiliğinden iyileşmez; admin veya operasyon müdahalesi gerekir (bilinçli fail-closed).
3. Eşzamanlı "ödeme + finalizasyon" yapısal olarak imkânsız: vaka hazır olmadan iş başlatılamıyor (TS-07/TS-10/TS-10b, B-03). Doğrudan paralel bir test koşturulmadı.
4. `mark_manual_review` dönüşündeki `manualReviewRequired` artık her zaman `true`. Bu alanı okuyan çağıran bulunmadı; typecheck ve testler temiz.
5. `tests/t145-app-finance/` Docker gerektirir ve `npm test` glob'una dahil değil.
6. Migration hosted ortamlara uygulanmadı. TEST/STAGING'e uygulamadan önce mevcut verilerde `pending` T103 parçası ve açık `iyzico_direct_charge_unknown` kayıtları envanterlenmeli.

## 10. Sandbox hazırlığı
- Kod ve migration yerel izole ortamda kontrollü Sandbox denemesine hazır.
- Gerçek iyzico Sandbox doğrulaması **BLOCKED** (talimat gereği yasak).
- Önerilen sıradaki adım:
  1. T145 migration'ını önce TEST ortamına uygulama onayı;
  2. tek bir sentetik ek ödeme ile timeout/geç sonuç senaryosunun Sandbox'ta elle doğrulanması;
  3. 3DS kararının verilmesi.

T145 RAPOR SONU
```
