# T154 Görev 13 — kalan finans açıkları ve TEST kanıtı

Bu raporda **YEREL**, **TEST veritabanı**, **SAĞLAYICI RAPORU (imzasız)** ve **SANDBOX imzalı yanıt** birbirinden ayrılır. `status=success` tek başına para hareketi kanıtı sayılmaz. Durumlar, yalnızca aşağıda yazılı kanıt düzeyine göredir.

## 1. Çalışma alanı ve koruma

- Dal: `codex/t112-native-mobile`. Başlangıç HEAD ve origin: `35231584fe8006560c2e99361c7ab9d52ca48453`; günlük rapor kodunun son push'u `aae8d6a7b672a3f4ded8e72a9bc828c8ca3e0ae3`.
- Kombi, EAS, T152 ve T146 çalışma dosyalarındaki ilgisiz yerel değişiklikler korundu. İlgili dosyalarda başlangıçta çakışan değişiklik yoktu. Branch/reset/stash/clean/force push yapılmadı.
- Depo dışı başlangıç yedeği: `C:\Users\ibetu\hizmetpey-backups\t154-g13-20261219-start`; 10 ilgili dosyada SHA-256 karşılaştırması 10/10. İzlenen yerel değişikliklerin `local.diff` kopyası alındı.
- Son yedek: `C:\Users\ibetu\hizmetpey-backups\t154-g13-20261219-final`; ilgili 32 dosya kopyalandı, kaynak ve kopya SHA-256 karşılaştırması 32/32, değerler `SHA256SUMS.txt` içinde. Başlangıç ve son yedek depo dışındadır.
- Başlangıç TEST: 65 intent, 129 iyzico operasyonu, 113 işlem, 102 defter satırı, 48 finalization, 31 açık fark; migration başı `20261223140000`. Yeni `57e1d136` siparişinden sonra 66 intent, 134 operasyon, 114 işlem, 102 defter satırı, 31 açık fark.
- Yalnız TEST projesi `ysbaycbflopdmzwfhhnc` ve bu dala bağlı Preview kullanıldı. Production/staging, eski finans kayıtları ve mevcut süreler değiştirilmedi.
- Son kontrol: `node --test tests/t151-db-alignment.test.mjs tests/t154-g13-refund-report.test.mjs tests/t154-g13-cancel-report.test.mjs tests/t154-g13-daily-report.test.mjs` 17/17 geçti; müşteri `npx tsc --noEmit` geçti. TEST migration başı `20261223191000`, customer Preview `aae8d6a` READY.

## 2–3. Ücretsiz otomatik iptal ve raporla finansal kapanış

**Önceki mevcut geliştirme:** `20261223130000_t154_unavailable_auto_cancel.sql` ve T100 tick, tur bitince ücretsiz iptal isteğini bir kez gönderiyor; imzasız yanıtı `unknown` ve kilitli tutuyordu. `PRE_AUTH` ayrıntısı iptal olmadığını kanıtlamıyor.

**Gerçek eksik ve düzeltme:** Sağlayıcının imzasız işlem ayrıntısı ile günlük `CANCEL` kaydı birlikte eşleştirilecek ayrı `provider_report_dual_unsigned` kanıtı eklendi. Bütün günlük sayfalar okunmadan kapanış yok. TEST migration `20261223150000_t154_cancel_report_recovery.sql`, rollback ve hosted TEST history uygulandı. Commit'ler `91583e6`, `6bcff03`, `7f9e92c4`; TEST Preview `7f9e92c4` customer READY. Hata aşamasını hassas veri yazmadan loglayan `90f7d1dc` Preview customer READY. Gerçek Sandbox sorgusunda detay `basketId=33265410`, günlük `basketId=a925c307-...` çıktı; ilki sağlayıcının sayısal sepeti, ikincisi bizim sipariş UUID'miz. Bu ayrım `d24276ee` ile düzeltildi: detayda imzalı ilk provizyonun `paymentConversationId` ve tutarı, günlükte sipariş UUID'si doğrulanıyor. Bu commit'in Preview sonucu ayrıca kontrol edilecek.

**Kanıt:** `39445026` ödeme / `a925c307-1fe4-438d-ba0c-b986d7602434` siparişte imzalı `/payment/detail` `PRE_AUTH`; imzasız rapor `TOTALLY_REFUNDED`, `refundId=5829349`, 2.645 TL, `refundStatus=1`, `TRY`, konuşma kimliği `hp-cancel-8eacb45b13403e29085cb4540808260e`. Günlük rapor 2026-12-18, sayfa 1/2, aynı `CANCEL` işlemi ve sipariş UUID'si; sayfa 2 de okundu. GET-only eşleştirici gerçek Sandbox üzerinde `provider_report_dual_unsigned`, `pages=2` döndürdü. Bu bir imza doğrulaması değildir. Yerel 16/16 ilgili test ve TypeScript denetimi geçti. TEST migration ayrı PostgreSQL replikasında uygula→rollback→tekrar uygula geçti.

**Yeni uçtan uca sipariş:** `57e1d136-c331-4e0d-bb62-cd64fcadc1d2`, gerçek kullanıcı kart adımı ve imzalı PRE_AUTH `39446795`, 1.322,50 TL. Dağıtım turları mevcut süreleriyle doğal olarak 22:19:55, 22:27:05 ve 22:35:02 UTC'de bitti. Ücretsiz finalization `8776744a-b2e8-43a2-9d83-ba7027e52336` tutar 0; tek iptal operasyonu `hp-cancel-3ef1664b7472fb0f2c9bf740a6a12396`. Gerçek zamanlayıcı, sağlayıcının imzasız ayrıntı `TOTALLY_REFUNDED` ve 2026-12-19 günlük raporunun 1/1 sayfasındaki `CANCEL` kaydını eşleştirdi: `refundId=5829567`, ödeme `39446795`, 1.322,50 TL, TRY, sipariş UUID'si aynı. TEST intent `voided`, finalization `verified`, operasyon `report_verified` ve `signature_verified=false`, tek void işlemi; ikinci iptal POST'u yok. **Durum: yeni siparişin doğal tur bitişi, ücretsiz otomatik iptali ve rapor kanıtlı provizyon çözülmesi BAŞARILI.** Eski teklifin reddi ile eşzamanlı HTTP tekrarları ayrıca kanıtlanmadı.

## 4. O7 300 TL iade

**Önceki mevcut geliştirme:** `g12_refund_report` imzasız raporu ayrı saklıyor ve belirsiz işlem kilidini koruyor. TEST `2ddd952a-ebcd-4ce0-82ca-a92c7f404d21` kararı, `4470b8f5-ef93-4275-a224-3fe77c4af6dd` operasyonu `in_flight`, aşama `dispatching`, kesinti hedefi 1.551,50 TL; ikinci iade yok.

**Sağlayıcı kanıtı:** `39442502` ödemesinin imzalı sorgusu `POST_AUTH` fakat iade bilgisini içermiyor. İmzasız ayrıntı `PARTIALLY_REFUNDED`, kalem `41410594`, `refundTxId=3809012`, aynı konuşma kimliği, 300 TL ve `refundStatus=1`. 2026-12-18 günlük raporunun iki sayfası okundu; sayfa 1'de aynı `REFUND`, `paymentTxId=41410594`, 300 TL, `TRY`, `basketId=abbf0d80-e2b0-4b5b-b0bc-3f9f936a9b6d` var. GET-only okuyucu gerçek Sandbox'ta `provider_report_dual_unsigned`, `pages=2` döndürdü.

**Düzeltme ve TEST sonucu:** `20261223170000_t154_dual_report_refund_recovery.sql` (dar, service-role-only, tek karar/işlem/refundTxId), `20261223180000_t154_refund_report_lease_guard.sql` (NOT NULL lease düzeltmesi). İkisi ayrı yerel PostgreSQL replikasında uygula→rollback→tekrar uygula geçti. TEST'te gerçek O7 kapsamıyla `BEGIN`/`ROLLBACK` denemesi `booked` döndürdü; sonrasında kanıt 0, operasyon `in_flight`, iade 0 kaldığı doğrulandı. Commit'ler `57f1bc8`, `a5b61ca`, `0b68a0f`; customer Preview `0b68a0f` READY. Gerçek zamanlayıcı sonrasında O7 kanıt satırı 1, operasyon `report_verified` ve `signature_verified=false`, intent `refunded_amount=300.00`, aşama `booked`; işlem `f24d3888-360c-4282-956e-1746f0f29d98` 300 TL, iki defter satırı ve sıfır bakiye; usta payı ters kaydı `51f4f603-bcfd-4f28-85e2-130ae9e9d7c3` 30000 minor, `not_approved`, platform 0. Yeni iade POST'u gönderilmedi; mevcut sağlayıcı iadesi muhasebeleştirildi. **Durum: O7 BAŞARILI (TEST + SANDBOX RAPOR KANITI); yeni sentetik kurtarma senaryosu ÇALIŞTIRILMADI.** Rapor yanıtları imzasızdır; bu durum imzalı sağlayıcı kanıtı olarak gösterilmiyor.

## 5. Ek ödemede üç deneme

**Önceki geliştirme:** `20261219110000_t154_g1_c06_additional_payment_attempts.sql` aynı isteği yeniden saymıyor, en çok üç doğrulanmış ret sonrası denemeye izin veriyor, belirsiz sonucu kilitliyor. **Gerçek eksik:** `9514cdc8-216f-470f-9c1d-28bf7c076f68` için `10051` imzasız yanıt kesin ret olarak doğrulanamadığından ikinci deneme açılamadı. **Durum: ÇALIŞTIRILMADI.** Yeni Sandbox kart denemeleri ve sağlayıcı çağrı sayısı kanıtı gerekli; imzasız yanıtı otomatik ret sayan değişiklik yapılmadı.

## 6. T149 çoklu ödeme tam iade

Önceki Görev 12 raporunda T149 eşdeğerleri yalnız yerel olarak geçti; tarihsel fikstür testi atlandı. Ürün kuralı: bir kısmi iade, ardından kalanın tam iadesi mümkün; ikinci kısmi iade yasak. **Durum: ÇALIŞTIRILMADI.** Yeni ana+ek ödemeli Sandbox siparişi, iki sağlayıcı iadesi, toplam sınırı, dengeli defter ve kalıcı hakediş engeli henüz test edilmedi.

## 7. Günlük dış mutabakat

`20261219160000_t154_g1_daily_reconciliation.sql` yalnız yerel farkları saptıyordu. Yeni `20261223191000_t154_daily_external_reconciliation.sql` TEST'e uygulandı; tam günlük sağlayıcı görüntüsünü digest ve sayfa sayısıyla saklayan, PAYMENT/CANCEL/REFUND satırlarını yerel operasyonlarla karşılaştırıp fark açan service-role RPC eklendi. `aae8d6a` müşteri Preview READY; zamanlayıcıya bağlanan GET-only okuyucu eksik sayfa veya çelişen tekrar kaydını reddediyor. **Gerçek zamanlayıcı sonucu:** 2026-12-18 için `finance_reconciliation_runs.provider_report_supplied=true`, iki sayfa ve 31 tekil satır (19 PAYMENT, 4 CANCEL, 8 REFUND), SHA-256 `3ed0c2d95a03c1f200d0e9f0799254f1a4bf1b17a7cb59d9ab0a30cf26502f67`. Bir açık fark: sağlayıcının `CANCEL` işlem `5829124`, ödeme `39443497`, sipariş `89c259ea-5d7c-439a-bab1-933ea19c695b`, 1.322,50 TL; yerel iptal operasyonu hâlâ `unknown` ve imzasız. `g13_provider_without_matching_local` issue `30d4da75-571a-4cbc-9882-4e73e5f89383` açıldı. Bu eski finans kaydı elle değiştirilmedi veya yeniden iptal POST'u gönderilmedi. **Durum: otomatik dış mutabakat BAŞARILI, bir fark AÇIK.** Sağlayıcı raporu imzasızdır; `settlementFinal=false`, kesin takas sonucu iddia edilmiyor.

## 8. Tam iade sonrası pay ve komisyon

Önceki imzalı ödeme ayrıntısında tarihsel `subMerchantPayoutAmount` sıfır olmayabiliyor; bu tek başına onay veya banka aktarımı değildir. Sağlayıcı, O7 iadesinde `iyziCommissionRateAmount=10.47000000050605` gösteriyor; geri verilen komisyon/gider kararı için işlem bazlı kayıt ve muhasebe bağlantısı henüz tamamlanmadı. **Durum: AÇIK.** Yeni tam iadeli siparişin hakediş açmaması ve gerçek banka transferi ayrıca doğrulanmalı. %4 modelinin vergi/fatura kararı mali müşavir/kurucuya bağlı; teknik sonuç gibi sunulmuyor.

## 9. Doğal 24 saatlik hakediş

Görev 12'nin en erken saatleri (TSİ): O4 19.12 06:00:48, O6 19.12 15:25:09, O11 ek tutar 19.12 20:34:39. Bu rapordaki ilk kontrol 19.12 yaklaşık 01:13 TSİ; süreler henüz dolmamıştı. **Durum: BEKLİYOR.** Süre değiştirilmedi; sağlayıcı onayı banka transferi sayılmayacak.

## 10. Atama kontrolleri

Mevcut `open_service_distribution_round` ve `process_service_job_appointment_timeouts` akışları, ret/sonraki tur ile randevusuz usta değişimini içeriyor. `50d52271` siparişinde ilk tur usta kabulü ve sonraki randevu zaman aşımı, ardından yeni dağıtım kayıtları TEST'te görüldü; ikinci uygun ustanın kabulü henüz kanıtlanmadı. **Durum: KISMEN DOĞRULANDI.** Atama süreleri veya uygunluk/durum kayıtları değiştirilmedi.

## 11. Sınırlar ve kalan bağımlılıklar

Üç başarısız kart denemesi, T149 tam iade, günlük mutabakattaki tek açık fark, vadesi gelen hakediş ve iki atama kontrolünün tamamı açık. Atlanan veya bekleyen senaryolar başarılı sayılmıyor. Sağlayıcı raporları imzasızdır; `signature_verified` bunlara dayanarak `true` yapılmadı. Yeni sentetik sipariş ve eski kayıt sorgusu birbirine karıştırılmadı.
