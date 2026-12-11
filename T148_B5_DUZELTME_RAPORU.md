# T148 — B5 Ek Maliyet İade Hatası: Düzeltme Raporu

Tarih: 2026-12-11 · Dal: `codex/t112-native-mobile` (commit/push yok) · Ortam: yalnız izole yerel PostgreSQL 17 konteyneri (`hizmetpey-t145-final-20261210`).

> Tüm sağlayıcı sonuçları **simüle**dir: yanıtlar yerel imzalı sahte iyzico Sandbox'tan gelir. Gerçek iyzico Sandbox çağrısı yapılmadı. Supabase TEST/Staging/Production ve Vercel üzerinde işlem yapılmadı.

## Özet

- **B5 yerelde düzeltildi.** Doğrudan tahsil edilen ek maliyet (50.00) artık kendi imzalı işlem referansıyla bir kez iade ediliyor. T16 PASS: 150.00 tahsil edildi, 150.00 iade edildi.
- Yerel T01–T28 (+T08R/T08P) sonucu: **25 PASS / 0 FAIL / 1 BLOCKED / 4 NOT RUN**. T147'de sonuç 24 PASS / 1 FAIL idi.
- Diğer testler:
  - `npm test`: **1334/1334**
  - T145 E2E: **21/21**
  - T146 öz testleri: **26/26**
  - Yeni T148 testleri: **10/10**
- Yeni bulgu **B6**: Ek maliyetli bir işte tam iade sonrası finalizasyon kaydı `unknown` durumunda kalıyor. Para tarafı doğru; sorun durum kapanışında. Ayrıntı §6'da. Kapsam dışı olduğu için düzeltilmedi.

## 1. İnceleme

Mevcut fonksiyon (T147 sonrası; VOLATILE, SECURITY DEFINER, `search_path=""`, yalnız `service_role`):

- Sandbox kapısını kontrol eder.
- Intent'i `id + customer_id + iyzico + sandbox + purpose in (initial, additional)` ile `FOR SHARE` kilitleyerek okur.
- Durumun `captured`/`partially_refunded` olmasını ve müşterinin aktif test müşterisi olmasını şart koşar.
- Referansı yalnız `operation='authorize'` ve `state='succeeded'` olan, imzası doğrulanmış ve `payment_transaction_id` taşıyan ilk operasyondan alır (`order by created_at limit 1`).
- `kalan = captured_amount − refunded_amount` ve `kalan > 0` şartını uygular.

Yerel operasyon kayıtları:

| purpose | operation | phase | succeeded (imzalı, referanslı) |
|---|---|---|---|
| initial | authorize | PRE_AUTH | 137 |
| additional | direct_charge | AUTH | 39 |

- Ürün kodunda `directCharge` yalnız `purpose='additional'` için çalışır (`iyzico-stage12-server.ts:144`, `:280`).
- Başarılı tüm authorize/direct_charge kayıtlarında müşteri, talep ve `payment_id = intent.provider_reference` tutarlı.
- Hiçbir işlem referansı birden fazla intent'te geçmiyor.

**Kök neden:** Ek maliyet intent'inde `authorize` operasyonu hiç yok, yalnız `direct_charge` (AUTH) var. Bu yüzden fonksiyon her seferinde "Verified iyzico transaction reference required" hatası veriyordu. T103 iade parçası `unknown` durumunda kalıyordu ve para hareketi olmuyordu.

## 2. Çözüm — ileri migration

Yeni dosya: `supabase/migrations/20261211120000_t148_refund_context_direct_charge.sql`. T147 ve eski migration'lara dokunulmadı.

- **Ön koşul:** Fonksiyon mevcut, VOLATILE, SECURITY DEFINER ve `search_path=""` olmalı; imza `(uuid,uuid) → jsonb` olmalı. Değilse migration "T147 must be applied first" hatasıyla durur.
- `create or replace` ile aynı imza, `volatile security definer set search_path=''` korunur. Sahiplik değişmez; yerelde `supabase_admin` olarak doğrulandı.
- **Korunan kurallar** (aynen): Sandbox kapısı, intent sahipliği ve `FOR SHARE`, durum kontrolü, test müşterisi şartı, `kalan = captured − refunded > 0`.
- **Referans seçimi.** Yalnız şu operasyonlardan biri kabul edilir:
  - `authorize` (önceki davranış), veya
  - `direct_charge` + `provider_phase='AUTH'` + intent `purpose='additional'`.

  Operasyonun ayrıca şu şartların hepsini sağlaması gerekir:
  - aynı `intent_id`, `customer_id` ve `service_request_id`,
  - `state='succeeded'`, `signature_verified`, `payment_transaction_id is not null`,
  - `payment_id = intent.provider_reference` (null değil),
  - intent ile aynı para birimi,
  - `amount >= captured_amount`.
- **Belirsizlik reddi:** Uygun birden fazla farklı referans varsa "Ambiguous iyzico transaction reference" hatası verilir. Eski "ilk kaydı seç" davranışı kaldırıldı.
- **Başka intent'in referansı:** Seçilen referans başka bir intent'in authorize/direct_charge kaydında da geçiyorsa "…belongs to another intent" hatası verilir.
- **Yetkiler:** `anon`/`authenticated` için revoke, `service_role` için grant yeniden uygulanır.
- **Son koşul:** VOLATILE, SECURITY DEFINER ve `search_path` doğrulanır; istemci rollerinde EXECUTE yetkisi olmadığı kontrol edilir.

Ürün TypeScript kodu bu görevde **değiştirilmedi**. İade tutarı kontrolü (`context.remainingAmount === claim.amount`, `t100-finance-server.ts:84`) ve T102/T103 claim zinciri olduğu gibi duruyor.

Yerel uygulama: `apply_exit=0`. Fonksiyon gövdesinin md5 değeri `c16fade2…` → `fc3cb241…`. ACL değişmedi: yalnız `service_role` ve sahip.

## 3. Regresyon testleri — `tests/t148-refund-context.test.mjs` (10 test)

Statik testler (her ortamda çalışır):

1. Migration ileri yönlü ve T147'den sonra sıralanıyor.
2. Güvenlik ve volatility sözleşmesi korunuyor.
3. Sahiplik, durum, `FOR SHARE` ve kalan bakiye kuralları korunuyor.
4. Referans; intent, müşteri, talep, ödeme kimliği ve imzalı başarı şartlarına bağlı. Sessiz `limit 1` seçimi yok.

Veritabanı testleri (yalnız yerel konteyner; her vaka geri alınan bir alt blokta çalışır; konteyner yoksa atlanır):

| Vaka | Eski fonksiyon (kırmızı) | T148 sonrası |
|---|---|---|
| Ek maliyet `direct_charge` | `Verified … reference required` | **ok**: kendi tx referansı, kalan doğru |
| İlk ödeme `authorize` | ok | **ok** (değişmedi) |
| Başka müşteri | not found | **not found** |
| `payment_id` uyuşmazlığı | required | **required** |
| direct_charge, phase ≠ AUTH | required | **required** |
| direct_charge, `initial` intent üzerinde | required | **required** |
| İmzasız/`unknown` tahsilat | required | **required** |
| Tahsilat tutarı < captured | required | **required** |
| Referans başka intent'te de var | required | **belongs to another intent** |
| İkinci farklı referans (belirsiz) | required | **Ambiguous** |
| Tamamen iade edilmiş | not found | **not found** |
| Kısmi iade sonrası kalan | required | **ok**: kalan = captured − refunded |
| ACL / volatility | – | anon=false, authenticated=false, service_role=true, VOLATILE |

Kırmızı kontrol: Migration uygulanmadan önce DB testlerinden 3'ü FAIL, sonra 10/10 PASS.

Ek değişiklik: T147 testindeki "T147 olmadan" replay'i artık yalnız T147'den **önceki** migration'ları kullanıyor. T148 de fonksiyonu VOLATILE olarak yeniden oluşturduğu için eski filtre artık anlamsızdı. Bu bir test düzeltmesi; davranış değişikliği yok.

## 4. Yerel senaryo sonuçları (T01–T28)

Koşu `t146-202612102356-00a09d`, simüle Sandbox.

| Senaryo | T147 | T148 | Not |
|---|---|---|---|
| T16 İade | FAIL (ek 50.00 iade edilemedi) | **PASS** | İmzalı refund 100.00 + imzalı refund 50.00; iki intent de `refunded`. Uyarı: finalizasyon `unknown` (B6). |
| T17 Tekrar iade | PASS | **PASS** | Finalizasyon, tick ve doğrudan iade tekrarı **0** yeni sağlayıcı çağrısı yaptı. |
| T18 Muhasebe bütünlüğü | PASS (12 talep) | **PASS** (12 talep, 0 sorun) | |
| T20 Tick | PASS | **PASS** | Bu koşunun vakaları kesinleşti. |
| T01–T15, T19, T21, T22, T28, T08R, T08P | PASS | **PASS** | |
| T23 | BLOCKED | BLOCKED | 3DS; değişmedi. |
| T24–T27 | NOT RUN | NOT RUN | UI/mobil/admin deploy gerektirir. |
| **Toplam** | 24 / 1 / 1 / 4 | **25 / 0 / 1 / 4** | PASS / FAIL / BLOCKED / NOT RUN |

Sağlayıcı çağrıları: 23. Dağılım: preauth 11, postauth 4, auth 2, cancel 2, **refund 2**, detail 2. Reddedilen dış istek 0.

Diğer paketler:

| Paket | Sonuç |
|---|---|
| `npm test` | 1334/1334 |
| T145 E2E | 21/21 |
| T146 öz testleri | 26/26 |
| T147 + T148 | 22/22 |

## 5. Çift iade, yanlış referans ve ledger kanıtları

Yerel veritabanının tamamında, tüm koşular dahil:

| Kontrol | Sonuç |
|---|---|
| Aynı iş anahtarıyla birden fazla başarılı refund | **0** |
| `refunded_amount > captured_amount` olan intent | **0** |
| Birden fazla intent'te kullanılan authorize/direct_charge referansı | **0** |
| Kendi intent'inin başarılı authorize/direct_charge referansını kullanmayan başarılı refund | **0** |
| `refunded_amount ≠ Σ başarılı refund` olan intent | **0** (10 refund, toplam 900.00) |
| T18 `integrity()`, 12 talep | 0 sorun: mükerrer işlem/anahtar yok, imzasız başarı yok, tutar sınırı aşımı yok, borç = alacak |
| T17 tekrarları | 0 yeni refund çağrısı. Tamamen iade edilmiş intent için bağlam "not found" (fail-closed). |

## 6. Kalan hatalar ve riskler

- **B6 (yeni) — ORTA. Tam iade sonrası finalizasyon `unknown` kalıyor.**
  - Ek maliyeti kabul edilip ödenmiş bir işte, iki parçanın iadesi de sağlayıcıda imzalı olarak başarılı oluyor.
  - Ancak ek ödeme parçasının sonucu kaydedilirken `t100_private.t142_guard_rejected_cost_work` tetikleyicisi "T143 additional cost finance pauses service progress" hatası veriyor. Sebep: iade sonrası ek ödeme intent'i `refunded` olduğundan `t143_case_ready` false dönüyor ve guard, işi kapatan `service_jobs`/`t100_completion_reports` güncellemesini engelliyor.
  - Sonuç: parça ve finalizasyon `unknown` kalıyor; mutabakat veya yönetici gerekiyor.
  - Para güvenli: iade bir kez yapıldı ve tekrarlarda yeni çağrı yok.
  - Önerilen düzeltme (ayrı görev): Guard, finansal olarak sonuçlanmış (tam iade edilmiş) T142 vakasını "duraklatıcı" saymamalı veya T103 terminal kapanışını muaf tutmalı.
  - T16 notu bu durumu açıkça "UYARI" olarak yazıyor.
- **B4 / B3** (önceki raporlardan): İmzasız cancel/failure yanıtları `unknown` olarak saklanıyor. Değişmedi.
- **TEST farkı riski:** TEST'teki fonksiyon gövdesi ve sahibi (`postgres`) yerelden farklı olabilir.
  - Migration ön koşulu T147'nin uygulanmış olmasını şart koşar.
  - Uygulamadan önce TEST'te salt okuma ile kontrol edilmeli: authorize/direct_charge kayıtlarının yeni şartları sağladığı (müşteri/talep/`payment_id` tutarlılığı, `amount >= captured`, tekil referans). Aksi hâlde eski ama geçerli bazı iadeler yeni kurallarla reddedilebilir; bu fail-closed bir davranıştır.
- **Simülasyon sınırı:** Gerçek iyzico'da AUTH (direct charge) ödemesinin `paymentTransactionId` ile iadesi canlı Sandbox'ta henüz doğrulanmadı.

## 7. Değişen dosyalar

| Dosya | Tür |
|---|---|
| `supabase/migrations/20261211120000_t148_refund_context_direct_charge.sql` | Yeni ileri migration (yalnız yerelde uygulandı) |
| `tests/t148-refund-context.test.mjs` | Yeni regresyon testleri |
| `tests/t147-finance-regressions.test.mjs` | B1 replay filtresi `f<T147` olarak değişti (1 satır + açıklama) |
| `tests/t146-live-sandbox/scenarios.mjs` | T16 notuna açık finalizasyon uyarısı eklendi |

Ürün TS kodu, T147 migration'ı ve eski migration'lar değiştirilmedi. Kullanıcı dosyaları korunuyor.

## 8. Önerilen sıra ve geri alma

**Sıra** (onay sonrası):

1. TEST'te salt okuma önkontrolü (§6).
2. T147 migration'ı.
3. T148 migration'ı.
4. Fonksiyonun volatility, ACL ve sahibinin doğrulanması.
5. T147 kod deploy'u.
6. Sınırlı canlı Sandbox doğrulaması: ek ödemesiz ve ek ödemeli iade.
7. B6 ayrı bir görevde düzeltilmeli. O zamana kadar ek ödemeli işlerde iade sonrası finalizasyon manuel olarak kapanacak.

**Geri alma:**

- T148'in geri alınması, fonksiyonun T147 hâline dönmesi demektir. Bu, T148 öncesi gövdeyi yeniden tanımlayan bir ileri migration ile yapılabilir; gövde `20261025192501` dosyasındadır ve VOLATILE kalmalıdır.
- Bunun etkisi yalnız B5'in geri gelmesidir: ek maliyet iadeleri yine fail-closed `unknown` kalır.
- Veri biçimi değişmediği için temizlenecek kayıt yoktur.
