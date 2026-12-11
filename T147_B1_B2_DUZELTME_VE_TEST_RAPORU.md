# T147 — B1/B2 Finans Hatalarının Düzeltilmesi ve Test Raporu

Tarih: 2026-12-11 · Dal: `codex/t112-native-mobile` (commit yok) · Ortam: yalnız izole yerel PostgreSQL 17 konteyneri (`hizmetpey-t145-final-20261210`).

> **Önemli:** Bu rapordaki tüm sağlayıcı sonuçları **simüle**dir. Yanıtlar, yerel imzalı sahte iyzico Sandbox'tan gelir. Gerçek iyzico Sandbox çağrısı yapılmadı. Supabase TEST/Staging/Production'a ve Vercel'e hiçbir şey uygulanmadı. Commit, push veya dal değişikliği yapılmadı.

## Özet

| Hata | Durum | Kanıt |
|---|---|---|
| **B1** — İade hiç çalışmıyor | **Düzeltildi (yerel)** | Yeni ileri migration. `refund_context` artık VOLATILE. İlk ödemenin iadesi uçtan uca `verified` (imzalı refund 100.00). |
| **B2** — Ek maliyet provizyon kapatma jobId uyuşmazlığı | **Düzeltildi (yerel)** | T09, T10 ve T20 PASS. Yeni T08R (void→cancel) ve T08P (kısmi capture) senaryolarında sağlayıcıya ulaşıldı, "reservation mismatch" yok. |
| B2c — sayısal `claim.amount` (B2 düzeltilince ortaya çıktı) | **Düzeltildi** | `claimTryAmount`. T09 artık `unknown` kalmıyor. |
| B2b — T103 iade/iptal parçalarında aynı jobId eksikliği (B1 düzeltilince ortaya çıktı) | **Düzeltildi** | Yönetici iade kararı sonrası ilk ödeme iadesi `verified`. |
| **B5 (yeni)** — Doğrudan tahsil edilmiş ek maliyet iade edilemiyor | **Açık, düzeltilmedi (kapsam dışı)** | T16 hâlâ FAIL. Güvenli tarafta kalıyor: para hareketi yok, parça `unknown`. Bkz. §6. |

Testler:

- `npm test`: **1322/1322 PASS**. Önceki 1312 teste ek olarak 10 yeni T147 testi. Daha sonra 2 test daha eklendi; T147 dosyası tek başına 12/12 PASS.
- T145 uygulama finans E2E: **21/21 PASS**.
- T146 öz testleri: **26/26 PASS**.
- `tsc --noEmit`: kök ve `apps/customer` için 0 hata.

## 1. Kök nedenler

### B1 — `finance_iyzico_refund_context` STABLE'a geri döndürülmüş

- Fonksiyon gövdesinde `select … for share` var.
- PostgreSQL, satır kilidi alan sorguları STABLE/IMMUTABLE fonksiyonlarda reddeder ("SELECT FOR SHARE is not allowed in a non-volatile function").
- `20261014234840` migration'ı fonksiyonu VOLATILE yapmıştı.
- `20261025192501_t103_provider_parts_and_review.sql:299-303` fonksiyonu `create or replace … stable` ile yeniden tanımladı ve bu düzeltmeyi sessizce geri aldı.
- Sonuç: Her iade denemesi RPC hatası (`refund_context_missing`, 409) ile bitiyordu.
- Bu hata TEST'te de var (salt okuma sorgusuyla doğrulandı, T146).

### B2 — T142 sağlayıcı claim'ine iş kimliği (jobId) iletilmiyordu

Zincir:

1. `processT142AdditionalFinanceAction`
2. `IyzicoStage12Server.captureDecision` / `cancel`
3. `repository.store(scope)`
4. `SupabaseIyzicoOperationStore`
5. `finance_iyzico_claim_operation(p_job_id => null)`
6. `t100_private.pre_t143_claim`

Hata:

- `pre_t143_claim`, T142 ek maliyet aksiyonunda (`action_operation_id = p_operation_id`) `p_job_id = case.job_id` şartı arar. Eşleşmezse `T142 finance action reservation mismatch` hatası verir.
- `captureDecision` ve `cancel`, store'u jobId olmadan oluşturuyordu, bu yüzden `p_job_id` her zaman `null` gidiyordu.
- Claim sağlayıcıya gitmeden düşüyor, vaka `unknown`/`requires_review` durumunda kalıyordu.
- Tick/cron her turda aynı vakayı yeniden deniyordu.

Yan bulgu **B2c**:

- jobId düzeltilince bir sonraki hata ortaya çıktı.
- `t142_claim_additional_finance_action`, `amount` alanını numeric kolondan JSON **sayı** olarak döndürüyor.
- `canonicalTryAmount(value:string)` içindeki `.split` çağrısı bu yüzden hata atıyordu ve sonuç `catch` → `unknown` oluyordu.

Yan bulgu **B2b**:

- B1 düzeltilince T103 iade parçası aynı jobId eksikliğine takıldı (`T103 capture job mismatch`).
- `pre_t142_claim` (T103 katmanı) iade/iptal parçalarında da `f.job_id = p_job_id` şartını arar.
- `processT103Finalization`, `server.refund` ve `server.cancel` çağrılarına jobId geçirmiyordu.
- Parça claim'i (`t103_claim_part` → `pre_t145_claim_part`) `jobId` alanını zaten sunucu tarafında döndürüyor.

## 2. Değişen dosyalar ve satırlar

| Dosya | Satırlar (yeni) | Değişiklik |
|---|---|---|
| `apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts` | 36-37 | `Stage12DecisionCapturePayload` tipine `jobId:string` eklendi; belge: yalnız sunucu claim'inden gelir. |
| aynı | 40-41 | `Stage12CancelPayload` tipine isteğe bağlı `jobId` eklendi. |
| aynı | 43-48 | `serverJobId()`: katı UUID doğrulaması. Geçersizse `iyzico_stage12_job_scope_invalid` hatası; store, RPC ve sağlayıcıdan **önce** reddedilir. |
| aynı | 52-53 | `Stage12RefundPayload` tipine isteğe bağlı `jobId` eklendi. |
| aynı | 181-183 | `captureDecision`: `this.repository.store(scope, serverJobId(payload.jobId))`. |
| aynı | 219-224 | `cancel`: jobId varsa doğrulanıp store'a bağlanır. Sağlayıcı isteğine **eklenmez**. jobId yoksa davranış eskisiyle aynıdır. |
| aynı | 234-235 | `refund`: `cancel` ile aynı desen. |
| `src/lib/t100-finance-server.ts` | 7-13 | `AdditionalClaim.amount: string\|number` ve `claimTryAmount()`. Sonlu sayı veya string kabul eder; diğer her şeyde `t142_claim_amount_invalid` (fail-closed). |
| aynı | 64 | T103 parça claim tipine `jobId` alanı eklendi. |
| aynı | 81 | T103 `server.cancel(…, {…, jobId: claim.jobId})`. |
| aynı | 85 | T103 `server.refund(…, {…, jobId: claim.jobId})`. |
| aynı | 114-115 | T142 cancel/capture: `jobId: claim.jobId` ve `amount: claimTryAmount(claim.amount)`. |

Neler değişmedi:

- `catch` yolu hâlâ yalnız `p_outcome:'unknown'` kaydeder; hiçbir hata başarı olarak raporlanmaz.
- Retry mekanizması eklenmedi.
- Operasyon kimliği, konuşma kimliği ve idempotency anahtarları değişmedi; jobId bu hesaplara girmiyor (testle kanıtlandı).
- jobId hiçbir yerde istemciden alınmıyor. Tek kaynaklar sunucu tarafı SQL claim'leridir: `t142_claim_additional_finance_action` → `c.job_id` ve `pre_t145_claim_part` → `f.job_id`.
- SQL claim, jobId'yi vakadaki/finalizasyondaki değerle yeniden karşılaştırır; yanlış jobId yine reddedilir.

Diff ölçüsü: 2 ürün dosyası, +32 / −11 satır.

## 3. Migration

Dosya: `supabase/migrations/20261211090000_t147_refund_context_volatility_regression.sql`. Yeni ve ileri yönlü; eski migration'lara dokunulmadı.

1. Ön koşul DO bloğu. Fonksiyonun:
   - var olduğunu,
   - `SECURITY DEFINER` olduğunu,
   - `search_path=""` taşıdığını,
   - imzasının `(p_intent_id uuid, p_customer_id uuid) → jsonb` olduğunu doğrular.
   Uymazsa migration durur.
2. `alter function public.finance_iyzico_refund_context(uuid,uuid) volatile;`
   - `create or replace` değil; gövde, sahiplik, SECURITY DEFINER ve `search_path` aynen korunur.
3. Yetkiler:
   - `revoke all … from public, anon, authenticated;`
   - `grant execute … to service_role;`
   - Bunlar mevcut ACL'nin aynısını yeniden teyit eder.
4. Fonksiyona açıklama (comment) eklenir.
5. Son koşul DO bloğu:
   - Fonksiyon VOLATILE değilse hata verir.
   - `public` veya `t100_private` şemasında satır kilidi (`for share/update/no key update/key share`) içeren STABLE/IMMUTABLE başka bir fonksiyon kalmışsa hata verir.

Yerelde uygulandı ve doğrulandı: `provolatile='v'`, `prosecdef=t`, `proconfig={search_path=""}`, ACL yalnız `service_role` + sahip.

TEST'e karşı yalnız **salt okuma** sorgusuyla önkontrol yapıldı: son koşul TEST'te de geçer. Uygulama yapılmadı.

## 4. Test sonuçları — önce / sonra

Ortam: yerel simüle iyzico Sandbox, `--local`.

| Senaryo | T146 (önce) | T147 (sonra) | Not |
|---|---|---|---|
| T09 Ek maliyet tahsilatı | **FAIL** (B2: ilk provizyon kapatma `unknown`) | **PASS** | POST_AUTH 100.00 imzalı `succeeded`. Ek ödeme direct_charge 50.00 imzalı `succeeded`. Vaka `ready_to_continue`. |
| T10 Ek ödeme tekrarı | NOT RUN (T09'a bağlı) | **PASS** | İkinci deneme mevcut sonucu döndürdü; yeni sağlayıcı çağrısı yok. |
| T08R (yeni) Ret → void → iptal | – | **PASS** | 1 cancel çağrısı, mismatch yok. Sonuç B4 nedeniyle `unknown` + mutabakat (beklenen). |
| T08P (yeni) Ret → kısmi tahsilat 30.00 | – | **PASS** | İmzalı kısmi POST_AUTH 30.00, vaka `resolved_partial_capture`, 2 defter satırı. |
| T16 İade | **FAIL** (B1: `refund_context_missing`) | **FAIL (kısmi)** | B1 ve B2b düzeltildi: ilk ödeme 100.00 imzalı refund ile `verified`, intent `refunded`. Ek ödeme 50.00 iadesi **B5** nedeniyle `unknown` (sağlayıcı çağrısı yok). |
| T17 Tekrar iade | BLOCKED | **PASS** | Finalizasyon, tick ve doğrudan iade tekrarı **sıfır** yeni sağlayıcı çağrısı yaptı. |
| T18 Muhasebe bütünlüğü | PASS (10 talep) | **PASS** (12 talep, 0 sorun) | |
| T20 Cron / tick | **FAIL** (tick `unknown` bıraktı) | **PASS** | Tick hatası 0. Bu koşunun tüm T142 vakaları kesinleşti. |
| Genel (30 senaryo) | 18 PASS / 3 FAIL / 2 BLOCKED / 5 NOT RUN (28 senaryo) | **24 PASS / 1 FAIL / 1 BLOCKED / 4 NOT RUN** | Kalan FAIL yalnız T16 (B5). |

Diğer çalıştırmalar:

| Paket | Önce | Sonra |
|---|---|---|
| `npm test` (tests/*.test.mjs) | 1312/1312 | **1322/1322** |
| T147 regresyon testleri | – | **12/12** |
| T145 uygulama finans E2E | 21/21 (T145) | **21/21** |
| T146 öz testleri | 26/26 | **26/26** |
| `tsc --noEmit` (kök, customer) | 0 hata | **0 hata** |

Kırmızı kontrol:

- B2 yaması geri alınınca T147 B2 testlerinin 6'sı FAIL oluyor.
- T147 migration'ı olmadan B1 dedektörü `public.finance_iyzico_refund_context` fonksiyonunu `20261025192501_t103…` dosyasında yakalıyor.

Yeni T147 testleri: B1 migration replay ve güvenlik sözleşmesi; `p_job_id` bağlama; geçersiz jobId'nin her çağrıdan önce reddi; operasyon kimliğinin sabitliği; jobId'nin sağlayıcı isteğine sızmaması; catch yolunun yalnız `unknown` yazması; T103 iade/iptal bağlama.

## 5. Mükerrer operasyon ve defter kontrolleri

Son tam yerel koşu: `t146-202612102340-710d8a`.

- **Sağlayıcı çağrıları:** 22 çağrı, tamamı bütçe içinde:
  - preauth 11
  - postauth 4
  - auth 2
  - cancel 2
  - refund 1
  - detail 2
  Reddedilen dış istek 0; izinli olmayan bir kaynağa hiçbir istek çıkmadı.
- **Çift tahsilat yok:**
  - T10: ek ödeme tekrarı yeni `/payment/auth` üretmedi. 2 auth çağrısı = T09 + T16'nın birer ek ödemesi.
  - T145 TS-19: iki işletim sistemi süreci aynı finalizasyonda yarıştı, toplamda **tam 1** POST_AUTH.
  - T145 TS-18: yarışta 0 sağlayıcı çağrısı.
- **Çift iade yok:** T17 tekrarları (finalizasyon, tick, doğrudan iade) 0 yeni refund çağrısı yaptı. İlk ödeme `refunded_amount = captured_amount = 100` ve aşılmadı.
- **T18 `integrity()` (12 talep):** Hiçbirinde aşağıdakiler yok; borç = alacak:
  - mükerrer başarılı operasyon,
  - imzasız başarı,
  - mükerrer işlem anahtarı,
  - tutar sınırı aşımı.
- **Kısmi tahsilat:** T08P yalnız 30.00 POST_AUTH yaptı (100.00 değil). Defter 2 satır.
- **Hata yolu:** Başarısız claim/sağlayıcı yollarında vaka/parça `unknown` olarak kaldı. Hiçbiri `succeeded` raporlanmadı (T08R, B5 parçası).

## 6. Kalan hatalar ve riskler

| Kod | Öncelik | Açıklama |
|---|---|---|
| **B5 (yeni)** | YÜKSEK | `finance_iyzico_refund_context` işlem referansını yalnız `operation='authorize'` operasyonundan alıyor. Doğrudan tahsil edilen (`direct_charge`, AUTH) ek maliyet intent'inde böyle bir operasyon yok, bu yüzden "Verified iyzico transaction reference required" hatası veriyor. Ek ödeme içeren bir işte yönetici iadesi ek kısmı iade edemiyor; parça `unknown` kalıyor ve finalizasyon tamamlanmıyor. Para hareketi yok (fail-closed). Düzeltme için bir SQL migration gerekir: `operation in ('authorize','direct_charge')`, ayrıca imzalı ve `succeeded` şartı. B1/B2 kapsamı dışında olduğu için yapılmadı. |
| B4 | ORTA | iyzico cancel yanıtı imzasız olduğundan iptal hep `unknown` + mutabakat sonucuna gidiyor (T08R, T14). Bilinen bir sorun; mutabakatla çözülür. |
| B3 | DÜŞÜK | İmzasız ret (failure) yanıtı `unknown` saklanıyor (T03). Güvenli tarafta. |
| Risk | ORTA | TEST'teki fonksiyon gövdesinin md5'i yereldekinden farklı. Migration `create or replace` yapmadığı için gövdeye dokunmaz, ancak TEST'te ön koşul bloğu önce salt okuma ile yeniden doğrulanmalı. TEST'te sahip `postgres`; `alter function` sahip veya süper kullanıcı ile çalıştırılmalı. |
| Risk | DÜŞÜK | Kalan T103 `canonicalTryAmount(claim.amount)` çağrıları güvenli: `pre_t145_claim_part` tutarı `p.amount::text` olarak string döndürüyor (doğrulandı). |
| Kapsam | – | T23 (3DS) BLOCKED; T24–T27 (UI/mobil/admin deploy) NOT RUN. Bunlar bu düzeltmeyle ilgisiz. |
| Test altyapısı | – | Sahte Sandbox'ta kısmi POST_AUTH artık gerçek iyzico biçimini taklit ediyor: `price` = provizyon, `paidPrice` = tahsil edilen. Bu ürün kodu değişikliği değil. Gerçek iyzico'nun kısmi POST_AUTH ve iade yanıtları **canlı Sandbox'ta doğrulanmadı**. |

## 7. TEST için önerilen kontrollü yayın sırası

1. Onay alınmalı. Bu raporda TEST'e hiçbir şey uygulanmadı.
2. Salt okuma önkontrolü (TEST `ysbaycbflopdmzwfhhnc`):
   - Fonksiyon imzası, `prosecdef`, `proconfig` ve ACL.
   - STABLE + kilit içeren fonksiyon listesi (beklenen: yalnız `refund_context`).
3. **Önce migration** `20261211090000_t147…` uygulanmalı. Bu güvenli ve geriye uyumlu: kod değişmeden de B1'i düzeltir.
4. Migration sonrası doğrulama: `provolatile='v'`, ACL değişmemiş, son koşul geçmiş.
5. **Sonra kod deploy** (Preview): iki ürün dosyası. Kod migration'a bağımlı değil; jobId bağlaması mevcut SQL claim'leriyle çalışır.
6. Önceden `requires_review`/`unknown` kalmış T142 vakaları otomatik yeniden denenmez. Mutabakat ve yönetici incelemesiyle ele alınmalı; toplu "retry" yapılmamalı.
7. Canlı Sandbox doğrulaması, ayrı onayla ve sınırlı bütçeyle, şu sırayla:
   - T02 (tek PRE_AUTH),
   - T09/T10,
   - T08P,
   - ilk ödeme iadesi (T16'nın B5'ten etkilenmeyen kısmı: ek ödemesiz bir iş).
8. B5 düzeltmesi ayrı bir görev olarak, kendi migration'ı ve testiyle yapılmalı. O zamana kadar ek ödeme içeren işlerde iade senaryosu canlıda çalıştırılmamalı.

## 8. Geri alma planı

- **Kod:** İki dosyanın değişikliği `git checkout`/revert ile geri alınabilir.
  - Geri alınırsa B2 geri gelir: vakalar `unknown` kalır, para hareketi olmaz (fail-closed).
  - jobId/tutar alanları ek bilgi olduğundan DB'de iz bırakmaz.
- **Migration:** Geri alınması **önerilmez**.
  - VOLATILE, fonksiyonun doğru ve güvenli hâlidir.
  - `alter function … stable` ile geri dönüş B1'i (iadenin tamamen çalışmaması) yeniden getirir.
  - Migration gövdeyi ve yetkileri değiştirmediği için yerinde kalması risksizdir.
  - Acil bir durumda yalnızca kod geri alınmalı.
- **Veri:** Düzeltmeler yeni veri biçimi üretmiyor. Geri almada temizlenmesi gereken kayıt yok.

## Ek — Yerel ortamda yapılanlar (yalnız izole konteyner)

- Migration yalnız `hizmetpey-t145-final-20261210` konteynerine uygulandı.
- T146 test verisi yerel konteynere yazıldı: talepler, kanıt satırları, şikâyetler.
- T146 koşularının açık bıraktığı dağıtım teklifleri sentetik ustaları (en fazla 3 açık teklif) doldurduğu için T145 kurulumu bozulmuştu. Yalnız T146 test müşterilerine ait 39 açık dağıtım/102 teklif yerelde `expired` yapıldı. Runner artık koşu sonunda bunu kendisi yapıyor (`releaseLocalOffers`, yalnız `--local`). Hiçbir Docker konteyneri veya volume'u silinmedi ya da değiştirilmedi.
- Test altyapısı değişiklikleri (`tests/t146-live-sandbox/`):
  - T08R/T08P senaryoları.
  - Yaşam döngüsü üzerinden T16/T17 (tamamlanma itirazı → şikâyet → yönetici iade kararı).
  - Benzersiz kanıt yolu.
  - T103 parça operasyonlarının kanıta eklenmesi.
  - T20'nin bu koşuya göre kapsamlandırılması.
  - Sahte Sandbox'ta kısmi POST_AUTH biçimi.
- Kanıtlar: `output/t146/t146-202612102340-710d8a/result.json`.
