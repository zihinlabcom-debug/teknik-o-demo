# T149 — B6 Finalizasyon Hatasının Düzeltilmesi ve Finans Regresyon Testleri

Tarih: 2026-12-11
Dal: `codex/t112-native-mobile` (commit/push/merge yok)
Ortam: yalnız izole yerel PostgreSQL 17 konteyneri `hizmetpey-t145-final-20261210`

> Bu rapordaki tüm sağlayıcı sonuçları **simüle**dir. Yanıtlar yerel imzalı sahte iyzico Sandbox'tan gelir. Gerçek iyzico Sandbox çağrısı yapılmadı. Supabase TEST/Staging/Production, Vercel ve ortam değişkenlerinde hiçbir işlem yapılmadı. Kullanıcı dosyaları korundu. T147 ve T148 düzeltmeleri yerinde.

## Özet

- **B6 yerelde düzeltildi.** Tam iade sonrası finalizasyon artık `verified` oluyor. İş `cancelled`, talep `cancelled`, tamamlanma raporu geçersiz (voided) duruma geçiyor.
- Güvenlik tetikleyicisi **kaldırılmadı ve koşulsuz gevşetilmedi.** Yalnız kanıtla doğrulanabilen tek bir terminal kapanış zinciri için dar bir istisna eklendi.
- Yerel T01–T28 (+T08R/T08P): **25 PASS / 0 FAIL / 1 BLOCKED / 4 NOT RUN.** T16 artık sıkı kuralla (para + terminal durum) PASS.
- Yeni T149 testleri **9/9**. T146 öz testleri **32/32**; bunlara 6 yeni kalıcı "finans–terminal durum bağı" kontrolü dahil.

## 1. B6'nın doğrulanmış kök nedeni

Zincir, gerçek fonksiyon ve tetikleyici tanımlarından ve T16 verisi üzerinde geri alınan bir işlemde `VERBOSITY verbose` ile yeniden üretildi:

```
t103_record_part_result
 └ t100_private.t103_refresh_parent                    (tüm T103 parçaları verified)
   └ t100_private.commit_verified_finalization          (action = 'refund')
     ├ update t100_finalizations set state='verified'
     └ update service_jobs set status='cancelled'        ← 1. engel
        ├ BEFORE trigger t142_pause_job_progress → t142_guard_rejected_cost_work()
        └ AFTER  trigger t102_assignment_report → invalidate_assignment_report()
           └ update t100_completion_reports set voided_at=…  ← 2. engel
              └ BEFORE trigger t142_pause_completion_report → t142_guard_rejected_cost_work()
```

Sorulan sorular ve yanıtları:

1. **Tetikleyiciyi hangi güncelleme çalıştırıyor?**
   - Önce `commit_verified_finalization` içindeki `update public.service_jobs set status='cancelled'` (satır 29) çalışıyor.
   - Bu engel aşıldıktan sonra ortaya çıkan ikinci adım: aynı güncellemenin AFTER tetikleyicisi, `t100_completion_reports.voided_at` alanını yazıyor.
2. **`t143_case_ready` neden false oluyor?** Fonksiyon, paranın **hâlâ tutuluyor** olmasını şart koşuyor:
   - `t143_initial_capture_verified` → `t142_case_finance_evidence_verified`, ilk intent için `status='captured'` istiyor.
   - `t143_direct_charge_verified`, ek intent için `status='captured'` ve `refunded_amount=0` istiyor.
   - İki intent de `refunded` olunca ikisi de false dönüyor.
3. **İade bitince hizmet neden kapanamıyor?**
   - Tetikleyici `T143 additional cost finance pauses service progress` hatası veriyor.
   - `commit_verified_finalization` tümüyle geri alınıyor. Çağıran T103 işçisi parçayı `unknown` kaydediyor, finalizasyon da `unknown` kalıyor.
   - Para doğru iade edilmiş olsa da durum kapanmıyor.
4. **Kontrol nerede gerçekten gerekli?** Ek maliyet onaylanmış ama ödeme güvencesi tamamlanmamışken, ya da reddedilen ek maliyet yönetici veya sağlayıcı sonucunu beklerken işin ilerlemesini (`in_progress`, `completed`, tamamlanma raporu) durdurmak için. Doğrulanmış tam iade sonrasında işin **kapatılması** ilerleme değildir.
5. **Güvenli istisna nasıl tanımlanmalı?** Yalnız terminal kapanışa ve kalıcı kanıtla doğrulanabilir koşullara bağlanmalı (bkz. §3).

## 2. Değiştirilen dosyalar

| Dosya | Değişiklik |
|---|---|
| `supabase/migrations/20261211150000_t149_full_refund_terminal_close.sql` | **Yeni** ileri migration. Yalnız yerel konteynere uygulandı. |
| `tests/t149-full-refund-close.test.mjs` | **Yeni.** 4 statik + 5 veritabanı regresyon testi. |
| `tests/t146-live-sandbox/evidence.mjs` | Snapshot'a talep durumu eklendi. `terminalCoupling()` kalıcı kontrolü yazıldı ve `integrity()` içine bağlandı. |
| `tests/t146-live-sandbox/scenarios.mjs` | T16 PASS koşulu sıkılaştırıldı: finalizasyon, tüm T103 parçaları `verified`; iş ve talep `cancelled`. T148'deki "UYARI ile PASS" notu kaldırıldı. |
| `tests/t146-live-sandbox/selftest.mjs` | C01–C06: kalıcı kontrolün öz testleri. |
| `tests/t148-refund-context.test.mjs` | "T148 en son migration" doğrulaması kaldırıldı (T149 eklendiği için). Sıralama kontrolü duruyor. |

Değiştirilmeyenler:
- Ürün TypeScript kodu.
- T147 ve T148 migration'ları ve eski migration'lar.
- Diğer finans iş kuralları.

## 3. Yeni migration ve güvenlik kontrolleri

**Ön koşul:**
- Koruma fonksiyonu mevcut olmalı ve beklenen T143 gövdesini içermeli: duraklatma mesajı ve `t143_case_ready`.
- SECURITY DEFINER ve `search_path=""` olmalı.
- T100/T103 nesneleri mevcut olmalı.

**Yardımcı fonksiyon `t100_private.t149_full_refund_close_verified(job, request)`:** STABLE, SECURITY DEFINER, `search_path=""`. İstemci rollerinin yanı sıra `service_role` için de EXECUTE kapalı. Yalnız şu koşulların **hepsi** sağlanırsa true döner:
- Bu iş ve talep için `action='refund'` olan bir T100 finalizasyonu `verified` durumunda. `commit_verified_finalization` bunu, işi kapatmadan hemen önce yazar.
- Bu finalizasyonun **tüm** T103 parçaları `verified`.
- Talebin **tüm** ödeme intent'leri tamamen iade edilmiş:
  - ya `refunded` ve `refunded_amount = captured_amount > 0`,
  - ya da `voided`/`cancelled`/`authorization_failed` ve elde tutulan tahsilat yok.
- Bu intent'lerde `in_flight` veya `unknown` durumunda authorize/direct_charge/capture/cancel/refund operasyonu yok.

**Koruma fonksiyonu `t142_guard_rejected_cost_work()`:**
- Mevcut T143 kuralı **birebir** korundu.
- Önüne yalnız iki geçiş eklendi:
  1. `service_jobs`: `assigned`/`in_progress` → `cancelled`. Yardımcı fonksiyon true olmalı ve işe bağlı bir T142 vakası bulunmalı. Her kullanımda `finance.t149_full_refund_close` operasyon olayı yazılır.
  2. `t100_completion_reports`: **yalnız** `voided_at` null → dolu değişiyor olmalı (satırın geri kalanı aynı), iş zaten `cancelled` olmalı ve yardımcı fonksiyon true olmalı.
- PL/pgSQL kısa devre değerlendirmeyi garanti etmediğinden koşullar iç içe IF ile yazıldı. İlk sürümdeki `old.status` hatası bu yolla yakalandı ve düzeltildi.

**Son koşul:** İki tetikleyici yerinde; koruma fonksiyonu güvenlik sözleşmesini ve duraklatma kuralını koruyor; yardımcı fonksiyon istemci rollerince çalıştırılamıyor.

**Neler engelli kalıyor:**
- Ödenmemiş onaylı ek maliyet.
- Kısmi iade.
- `unknown` iade.
- İade edilmiş işin `completed` yapılması.
- Kapanış dışında rapor değişikliği.
- Yetkisiz roller.

### T149 testleri (9/9)

Veritabanı testleri yalnız yerel konteynerde, geri alınan işlemlerde çalışır.

| Senaryo | Sonuç |
|---|---|
| **A** Tam iade | Finalizasyon `verified`, iş `cancelled`, talep `cancelled`, açık rapor 0. 1 T149 olayı, 1 `t100_verified` olayı. Yeni işlem/ledger satırı: **0**. Düzeltme öncesi: `T143 … pauses service progress` (kırmızı). |
| **E** Tekrar kapanış | `verified`; yeni olay 0, yeni işlem 0, yeni ledger satırı 0. |
| **B** Eksik iade (ek ödeme hâlâ tahsil edilmiş) | Kapanış `T103 full return incomplete`. Doğrudan iş iptali `pauses service progress` ile duruyor. |
| **C** Belirsiz sonuç (parça `unknown` / refund op `unknown`) | `T100 financial resolution reserved` / `pauses service progress`. |
| **D** Normal ilerleme | İade edilmiş iş `completed` yapılamıyor. Ödenmemiş onaylı ek maliyette ilerleme ve iadesiz iptal engelli. |
| **D2** Rapor geçersizleştirme | İş iptal edilmeden veya başka bir alan da değişirken: engelli. |
| **F** Yetkisiz aktör | `authenticated` ve `anon`: yardımcı fonksiyon, `t103_refresh_parent` ve `t103_record_part_result` için **permission denied**. |
| Statik | Migration sırası, korunan T143 kuralı, iki geçişin tam biçimi, yardımcı fonksiyonun kuralları ve yetki kısıtları. |

## 4. T16/T17 önce–sonra

| | T148 (önce) | T149 (sonra) |
|---|---|---|
| T16 para | 100.00 + 50.00 imzalı refund, iki intent `refunded` | Aynı |
| T16 finalizasyon | `unknown` | **`verified`** |
| T16 T103 parçaları | refund/verified + refund/**unknown** | refund/verified + refund/**verified** |
| T16 iş / talep | `in_progress` / `created` | **`cancelled` / `cancelled`** |
| T16 hükmü | "UYARI ile PASS". Yeni sıkı kurala göre **FAIL** olurdu; öz test C02 bu durumu FAIL olarak yakalıyor. | **PASS** (sıkı kural) |
| T17 | 0 yeni sağlayıcı çağrısı; tekrar sonucu `unknown` | 0 yeni sağlayıcı çağrısı; tekrar sonucu **`verified`** |

## 5. Diğer finans testleri

| Paket | Sonuç |
|---|---|
| T149 regresyon | **9/9** |
| T146 öz testleri | **32/32** (önceki 26 + C01–C06) |
| T146 yerel T01–T28 + T08R/T08P | **25 PASS / 0 FAIL / 1 BLOCKED (T23 3DS) / 4 NOT RUN (T24–T27)** |
| T147 + T148 regresyon | **PASS** (tam `npm test` içinde) |
| T145 finans uygulama E2E | **21/21** |
| `npm test` (tests/*.test.mjs) | **1343/1343**. T148 sonrası 1334 idi; +9 T149 testi. |
| `tsc --noEmit` kök / customer / admin | **0 hata** (üçü de). T149'da TypeScript değişikliği yok. |

İlk `npm test` koşusunda 1 test FAIL oldu: T148 testindeki "T148 en son migration olmalı" doğrulaması, T149 migration'ı eklenince geçersiz kaldı. Bu doğrulama kaldırıldı; T148'in T147'den sonra sıralandığını kontrol eden test duruyor. Yeniden koşu 1343/1343 PASS. Ürün davranışı değişmedi.

B1, B2 ve B5 bozulmadı:
- İlk ödeme iadesi çalışıyor (T16 initial refund 100.00).
- Ek ücret tahsilatı çalışıyor (T09 direct_charge 50.00, T08P kısmi capture 30.00).
- Ek ücret iadesi çalışıyor (T16 additional refund 50.00).

## 6. Sağlayıcı çağrı sayıları

Koşu `t146-202612110031-38d958`, simüle: **23 çağrı**, reddedilen dış istek 0.

| Uç | Adet |
|---|---|
| preauth | 11 |
| postauth | 4 |
| auth (direct charge) | 2 |
| cancel | 2 |
| refund | 2 |
| detail | 2 |

- T16'nın iptal ve iade aşamasında tam **2** refund çağrısı yapıldı.
- T17 tekrarlarında **0** çağrı yapıldı.
- T149 veritabanı testleri sağlayıcıya hiç dokunmaz.

## 7. Çift iade ve çift tahsilat doğrulamaları

Yerel veritabanının tamamı, tüm koşular dahil:

| Kontrol | Sonuç |
|---|---|
| Aynı iş anahtarıyla birden fazla başarılı refund | **0** |
| Aynı intent'te birden fazla başarılı authorize/direct_charge/capture | **0** |
| `refunded_amount > captured_amount` | **0** |
| `refunded_amount ≠ Σ başarılı refund` | **0** |
| Kendi intent'inin tahsilat referansını kullanmayan refund | **0** |
| Mükerrer başarılı işlem anahtarı (finance_transactions) | **0** |
| Doğrulanmış iade finalizasyonu varken aktif iş | **0** |

## 8. Muhasebe bütünlüğü

- Dengesiz ledger işlemi (borç ≠ alacak): **0**.
- Refund işlemleri toplamı **1050.00** = refund operasyonları toplamı **1050.00**.
- T18 `integrity()`, 12 talepte 0 sorun buldu. Kontrolün kapsamı:
  - mükerrer operasyon/işlem,
  - imzasız başarı,
  - tutar sınırları,
  - borç = alacak,
  - yeni `terminalCoupling` kontrolü.
- **Kalıcı kontrol:** `terminalCoupling()` artık her senaryonun ve T18'in `integrity()` çağrısında çalışıyor. Aşağıdaki durumların her biri FAIL üretir:
  - Doğrulanmış iade/iptal finalizasyonu varken iş aktif veya talep açık.
  - Doğrulanmış dağıtım varken tamamlanmış iş yok.
  - Tüm T103 parçaları verified ama finalizasyon verified değil.
  - Para imzalı iadelerle tamamen iade edilmiş ama iade finalizasyonu verified değil.

## 9. Kalan açık hatalar ve riskler

| Kod | Öncelik | Açıklama |
|---|---|---|
| Eski yerel kayıtlar | Düşük | T147/T148 koşularından kalan 2 iade finalizasyonu yerelde `unknown`. Paraları iade edilmiş; parçaları `unknown` kaydedildi. Bunlar kendiliğinden yeniden işlenmez; mutabakat/yönetici yolu gerekir. TEST'te B1 iadeyi tamamen engellediği için böyle bir kayıt beklenmez, ancak bu **salt okuma ile doğrulanmalı**. |
| Vaka durumu | Düşük | Kapanış sonrası T142 vakası `ready_to_continue` olarak kalıyor. İş ve talep `cancelled`, finans `refunded`. Akışı engellemiyor; ileride vaka için terminal bir durum düşünülebilir. Kapsam dışı. |
| İptal + ücret | Bilgi | İstisna yalnız `action='refund'` için tanımlı. Ek ödeme tahsil edilmiş işte müşteri iptali zaten "T103 captured balance requires financial review" ile yönetici iadesine yönleniyor. `cancel` (ücretli) yolu bu görevde ele alınmadı. |
| B4 | Orta | İmzasız cancel yanıtı `unknown` + mutabakat (önceden bilinen). |
| B3 | Düşük | İmzasız failure yanıtı `unknown` (önceden bilinen). |
| TEST farkı | Orta | TEST'te fonksiyon sahibi `postgres` ve gövdeler yerelden farklı olabilir. T149 ön koşulu farklı bir gövdeyi reddeder; uygulamadan önce salt okuma kontrolü gerekir. |
| Simülasyon sınırı | – | Gerçek iyzico'da AUTH ödemesinin iadesi ve kısmi POST_AUTH yanıt biçimi canlı Sandbox'ta henüz doğrulanmadı. |

## 10. T147–T149 paketinin Supabase TEST'e geçiş hazırlığı

**Paket içeriği:**
- **Migration'lar (sırayla):**
  1. `20261211090000_t147_refund_context_volatility_regression.sql`
  2. `20261211120000_t148_refund_context_direct_charge.sql`
  3. `20261211150000_t149_full_refund_terminal_close.sql`
- **Kod (T147):** `apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts`, `src/lib/t100-finance-server.ts`.

**Yerel hazırlık:** Üç migration da izole konteynerde uygulandı ve doğrulandı. Hepsi ileri yönlü; ön ve son koşulları var.

**Onay sonrası önerilen sıra:**
1. TEST'te salt okuma ön kontrolü:
   - Fonksiyon imzaları, SECURITY DEFINER, `search_path`, ACL ve sahip.
   - `t142_guard_rejected_cost_work` gövdesinin beklenen T143 sürümü olduğu.
   - Mevcut authorize/direct_charge kayıtlarının T148 kurallarına uyduğu.
   - `unknown` durumda iade finalizasyonu olmadığı.
2. Migration'lar sırayla: T147 → T148 → T149. Her birinin ardından volatility, ACL ve son koşul kontrolü.
3. Vercel Preview'a kod deploy'u.
4. Sınırlı canlı Sandbox doğrulaması (§11'deki erişimlerle).

**Durum:** Yerel olarak hazır. TEST'e **uygulanmadı**; açık onay gerekiyor.

## 11. Gerçek iyzico Sandbox testleri için eksik erişimler

- iyzico Sandbox API anahtarı ve gizli anahtarı. Bunlar yalnız Vercel Preview ortam değişkeninde bulunmalı; bende yok ve ben girmem.
- Sandbox test kartlarıyla ödeme formunun **kullanıcı tarafından** doldurulması. Kart bilgisi giremem.
- Vercel Preview'a deploy ve gerekli ortam değişkenleri için onay.
- Supabase TEST'e migration uygulama onayı.
- T23 için üye işyerinin 3DS ayarı; T24–T27 için müşteri, usta ve yönetici oturumları, mobil build ve admin deploy.

## 12. Geri alma planı

- **T149:** Koruma fonksiyonunu T143 gövdesine döndüren ve yardımcı fonksiyonu kaldıran bir ileri migration. Gövde `20261210113828_t143_direct_additional_charge.sql` dosyasında.
  - Etkisi: B6 geri gelir. Para güvende kalır, finalizasyon `unknown` olur.
  - Yeni veri biçimi yok; yalnız `finance.t149_full_refund_close` olayları kalır, temizlenmesi gerekmez.
- **T148 / T147:** Önceki raporlardaki planlar geçerli. `finance_iyzico_refund_context` için STABLE'a dönüş **önerilmez**.
- **Test altyapısı:** `terminalCoupling` yalnız testleri etkiler; ürün davranışı yoktur.

Kanıtlar: `output/t146/t146-202612110031-38d958/result.json`.
