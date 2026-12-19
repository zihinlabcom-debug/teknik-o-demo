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

Önceki Görev 12 raporunda T149 eşdeğerleri yalnız yerel olarak geçti; tarihsel fikstür testi atlandı. Ürün kuralı: bir kısmi iade, ardından kalanın tam iadesi mümkün; ikinci kısmi iade yasak. Yeni ana+ek ödemeli Sandbox siparişi oluşturuldu; iki sağlayıcı iadesi, toplam sınırı, dengeli defter ve kalıcı hakediş engeli henüz doğrulanmadı.

**Yeni TEST/Sandbox zinciri:** Gerçek müşteri oturumunda `dcc116a3-8955-4128-b6da-0619e0bfee00` siparişi açıldı. Kullanıcının kart adımıyla `39446995` ödeme, 1.983,75 TL imzalı PRE_AUTH doğrulandı. Gerçek usta onayıyla tur 1 `accepted`, iş `612f12ae-c4d2-4334-97ab-0db8e7a66de3` `assigned`; randevu mevcut Preview ekranından 19.12.2026 03:00 TSİ olarak kaydedildi. Ek maliyet ekranında normal yeni işin yanlışlıkla yalnız `T154 G8 ` başlıklı test işlerini kabul eden özel hedef hakediş moduna girdiği bulundu. `36424cb5` ile form iş kapsamına göre standart tutar veya G8 hedef modu kullanacak şekilde düzeltildi; technician Preview `36424cb5` READY. 200 TL talep `5574bf6a-536d-4f84-bcd3-23c44ede7846` usta, admin ve müşteri TEST oturumlarında oluşturulup onaylandı. Ana ödeme imzalı capture `39446995` 1.983,75 TL; ek ödeme kullanıcı kart adımıyla imzalı direct charge `39447117` / kalem `41415317` 200 TL. İki intent `captured`; toplam 2.183,75 TL. Usta tamamlanma bildirimi `t100_completion_reports` içinde 18.12.2026 23:14:15 UTC'de kaydedildi. Müşteri “HAYIR” kararıyla TEST şikâyeti `8c2db196-db17-44b0-ae86-d8b59e897201` açıldı.

**Tam iade engeli:** Admin finans ekranında ek ödeme için 200 TL tam iade formu gerçek oturumda gönderildi; uygulama “girilen bilgiler bu sipariş için geçerli değil” diyerek reddetti. TEST'te yeni iade kararı, iade operasyonu veya sağlayıcıya iade çağrısı oluşmadı. Okuma incelemesinde henüz `finance_payout_assignments` satırı yok; mevcut `t154_decide_reviewed` bunu ön koşul sayıyor. Şikâyet yönetimindeki “TAMAMLANMAMIŞ HİZMETİ FİNANSAL KAPAT” düğmesi ise şikâyete bağlı en az bir kanıt dosyası olmadan kapalı. Mevcut şikâyete dosya ekleme arayüzü bulunmadı; kanıt üretip hizmet kanıtı gibi sunulmadı. **Durum: iki gerçek Sandbox tahsilatı BAŞARILI; iki parçalı tam iade ve pay/defter kapanışı ENGELLİ, başarı iddiası yok.**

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

## 12. Claude devralma kontrolü (19.12.2026 02:26 TSİ)

- **Git:** HEAD, yerel origin ref'i ve canlı `git ls-remote` aynı: `36424cb577326f9c60ac828f44b35f0a56b71302`. Tek izlenen ilgili değişiklik bu rapordaki T149 paragrafı (devir notuyla aynı). Codex uygulaması açık; 02:24'ten sonra depoda yeni dosya değişikliği yok.
- **Yedek:** `C:\Users\ibetu\hizmetpey-backups\t154-g13-claude-20261219-0226`; 14 ilgili dosya + `local.diff`, SHA-256 14/14 eşleşti.
- **TEST:** migration başı `20261223191000`, toplam 60 kayıt. Preview: customer, technician, admin `36424cb5` READY (TEST veritabanı + Vercel API). Hedef dışı `hizmetpey-t112-native` ERROR, `teknik-o-demo` CANCELED.
- **Ek maliyet formu (`36424cb5`):** commit edilmiş, push edilmiş ve üç Preview'da yayında. Normal işte standart form gerçek usta Preview'ında kullanıldı (Codex, UI). G8 başlıklı yeni işte geriye uyumluluk canlı olarak denenmedi; yalnız kod ve TypeScript düzeyinde.
- **T149 siparişi `dcc116a3` (TEST, salt okunur):** ana intent 1.983,75 TL `captured`, ek intent 200 TL `captured`, iade 0; işlemler yalnız imzalı authorize, capture ve direct_charge. Finalization 0, pay ataması 0, defter 4 satır; tamamlanma raporu yanıtı "no", şikâyet bağlı, müşteri yanıt sonu 19.12 23:14:15 UTC. Yeni işlem gönderilmedi.
- **Engelin kök nedeni:** müşteri şikâyete kanıt dosyasını yalnız şikâyeti açarken ekleyebiliyor (`createCustomerComplaint` → `uploadCaseEvidence`); sonradan bilgi talebine verilen yanıt yalnız metin (`t111_information_responses`). "Tamamlanmamış hizmeti finansal kapat" kararı en az bir şikâyet kanıtı istiyor. Bu mevcut ürün kuralı; değiştirilmedi. `dcc116a3` bu yolla kapatılamaz. Ek intent için finans ekranındaki iade ise pay ataması olmadığı için reddediliyor; bu da tamamlanmamış hizmette beklenen davranış.
- **Sonraki adım:** T149 tam kapanışı için şikâyeti kanıt dosyasıyla açılan yeni bir ana + ek ödemeli Sandbox siparişi gerekiyor. Kart ve 3D Secure adımları kullanıcıda.
- **24 saat:** O4 (`af3011e6`) 06:00:48, O6 (`feef5fce`) 15:25:09, O11 (`c8713378`) ana + ek 20:34:39. 02:27 itibarıyla dördü de `verified`, `approved_at` boş; **vadesi gelmedi, BEKLİYOR.**

## 13. T149 — yeni çoklu ödemeli sipariş ve tam finansal kapanış (19.12.2026 02:30–02:40 TSİ)

**Neden yeni sipariş:** `dcc116a3`'ün şikâyetinde kanıt dosyası yok ve sonradan eklenemiyor (bölüm 12). Bu siparişe dokunulmadı; iki intent hâlâ `captured`, iade 0, şikâyet `under_review`.

| Adım | Kimlik | Kanıt |
|---|---|---|
| Talep, 1×3'lü + 1×berjer, 1.983,75 TL | sipariş `310b0b08-0800-4927-b1ea-ef1a39af4121` | UI (müşteri) |
| PreAuth (kart kullanıcıda) | intent `19d2d373`, ödeme `39447201`, imzalı | SANDBOX |
| Usta kabulü, randevu 04:00 | dağıtım `abe5aa55`, iş `0b3a020c-ae8f-4fb1-a585-fce3f7aa7268` | API (usta oturumu) |
| 200 TL ek maliyet, standart form | talep `23e14e49-1086-49d0-a8dc-c81ad097ae07` | UI; `36424cb5` düzeltmesi yeni normal işte de standart formu açtı |
| Yönetici onayı, müşteri kabulü | aynı talep → `customer_accepted` | UI |
| Ana tahsilat (capture) 1.983,75 TL | `39447201`, imzalı | SANDBOX |
| Ek tahsilat (direct charge, kart kullanıcıda) 200 TL | intent `8acca0f4`, ödeme `39447208`, imzalı | SANDBOX |
| Usta işi başlattı ve tamamladı | `awaiting_customer` | API (usta oturumu) |
| Müşteri "HAYIR" | rapor `40ae9f08…`, yanıt `no` | UI |
| Şikâyet + kanıt dosyası | şikâyet `a0f19c8c-af3b-4164-9395-613cbcfcc989`, kanıt `ff7bcf25` (`t154-g13-test-kanit.png`) | UI. **Dosya "TEST – sentetik kanıt, gerçek hizmet kanıtı değildir" yazılı üretilmiş bir görsel; gerçek hizmet kanıtı olarak sunulmuyor.** |
| Yönetici "Tamamlanmamış hizmeti finansal kapat" | finalization `8e6f7a55-f19a-40d1-8b87-b8014cae284d`, refund, 2.183,75 TL, `multi_payment=true` | UI |

**Kimlik eşleşmesi (TEST, salt okunur):** `a0f19c8c` şikâyetin kimliği, `310b0b08` siparişin kimliği; yönetici ekranı şikâyeti sipariş numarasıyla gösteriyor. `service_complaints.a0f19c8c.service_request_id = 310b0b08`; kanıt `ff7bcf25.complaint_id = a0f19c8c`; `t100_completion_reports` ve `t100_reviews` aynı şikâyete, aynı işe (`0b3a020c`) ve aynı siparişe bağlı. Finalization `8e6f7a55` aynı sipariş ve işe ait. Son 15 dakikada başka siparişte finalization oluşmadı. Onay düğmesi tıklanmadan önce düğmenin bulunduğu kartın "Talep 310b0b08" kartı olduğu ekranda doğrulandı.

**Sonuç (gerçek zamanlayıcı, elle tetikleme yok):**
- İki iade operasyonu: ana `39447201` 1.983,75 TL ve ek `39447208` 200 TL; ikisi de `succeeded` ve `signature_verified=true` (SANDBOX imzalı yanıt). Toplam iade 2.183,75 TL = toplam tahsilat; fazla iade yok.
- Finalization `verified` (23:38:07 UTC); iki intent `refunded`, iade tutarları 1.983,75 ve 200.
- Defter: 8 satır (2 tahsilat + 2 iade işlemi); `provider_clearing` net 0, `service_settlement` net 0.
- Sipariş `cancelled`; hakediş ataması 0. Bu sipariş pazaryeri kalemi (`finance_payment_items`) üretmeyen T100 akışında; usta ve HizmetPey payı hiç yazılmadığı için ters pay kaydı gerekmedi ve yeniden açılacak hakediş yok.
- Açık mutabakat farkı yok.
- **Durum: T149 çoklu ödemeli tam finansal kapanış BAŞARILI (TEST + SANDBOX imzalı iade yanıtları).**

**Sınırlar:**
- Pazaryeri (alt üye işyeri) çoklu ödeme tam iadesi bu siparişte denenmedi.
- Aynı kararın HTTP düzeyinde yeniden gönderilmesi denenmedi; ekran artık "Yeni bir karşıt işlem başlatılamaz" gösteriyor.
- Kısmi iade ardından kalan tutarın iadesi bu siparişte denenmedi (Görev 10 O3/O5'te kanıtlı).
- Şikâyet kaydı `under_review` kaldı; `t100_reviews` `resolved` oldu. Şikâyetin nihai kararı ayrı yönetici adımı.
- Sağlayıcı raporundan ayrıca doğrulama yapılmadı; yerel ağdan `sandbox-api.iyzipay.com` erişimi yok.

## 14. İptal sonrası eski teklif ve atama kontrolleri (19.12.2026 02:45 TSİ)

**İptal sonrası eski teklif (API, gerçek usta oturumu):** otomatik iptal edilen `57e1d136` siparişinin üç teklifinin adayı oturumdaki usta (`c1a3e33f`). Son (`55f54534`) ve ilk (`cc5299fe`) teklif usta oturumundan kabul edilmeye çalışıldı. İkisi de HTTP 409 döndü: "Kayıt artık kabul edilebilir durumda değil." Sonrasında TEST: iş 0, sipariş `cancelled`, teklifler `expired`, intent `voided`, sağlayıcı işlemi sayısı değişmedi (3). **Durum: BAŞARILI.** Sınır: teklifler zaten süresi dolmuş durumdaydı; bu deneme iptal kilidini süre dolumundan ayrı göstermiyor. İptal ile kabulün aynı anda geldiği yarış yalnız yerel testte kanıtlı (G12, `t154-g12-f09-race.mjs`).

**Randevu oluşturmayan ustanın değiştirilmesi (TEST, mevcut kayıt `50d52271`):** usta 18.12 23:22'de kabul etti. Randevu süresi 00:25:08'de doldu ve 00:26:02'de aynı anda `job.appointment_timeout`, `job.cancelled` ve `distribution.redistributed` (`reset_to_round=1`) kaydedildi. Yeni turlarda (00:26, 00:33, 00:40) zaman aşımına uğrayan usta aday olarak yer almadı. Üç tur 00:47'de tükendi ve ücretsiz iptal (`feeMinor=0`) başladı. **Durum: KISMEN BAŞARILI.** Ustanın işten çıkarılması ve yeniden dağıtım kanıtlı; başka bir ustanın işi devralması kanıtlanmadı.

**İlk usta kabul etmezse ikinci uygun ustaya yönlendirme:** son 3 günde TEST'te tüm dağıtımlarda tek uygun usta var (`c1a3e33f`); toplamda 4 usta aday olmuş. Testi geçirmek için usta uygunluğu veya hesap oluşturulmadı. **Durum: ENGELLİ.** Bağımlılık: TEST'te bölge ve hizmet için uygun ikinci bir test usta hesabı.

## 15. Üç deneme hakkının açılmamasının kök nedeni (19.12.2026 02:55 TSİ)

**TEST kaydı (`9514cdc8`):** `direct_charge` `unknown`, `signature_verified=false`, `error_code=10051`, `payment_id` boş. Ardından yapılan imzalı sorgu (`retrieve`) da aynı imzasız `10051` yanıtını aldı ve `unknown` kaldı; intent `requires_review`.

**Kod:** `iyzico-adapter.ts` reddi yalnız imzası doğrulanmış bir sorgu `paymentStatus=FAILURE` döndürürse kesin sayıyor (`iyzico-operation-manager.ts`, mutabakat dalı). iyzico reddedilen kart ödemesinde hem ödeme hem sorgu için imzasız hata yanıtı veriyor. Bu yüzden mevcut güvenli kuralla **hiçbir kart reddi kesinleşemiyor** ve ikinci/üçüncü deneme hakkı pratikte hiç açılmıyor. Kod hatası değil; kanıt kaynağının eksikliği.

**Sağlayıcı raporu (GET-only, imzasız, 19.12 02:52):**
- `/v2/reporting/payment/details?paymentConversationId=hp-direct_charge-d82ff165…`: `paymentId=39444330`, `paymentStatus=0`, `phase=AUTH`, 200 TL, TRY, aynı konuşma kimliği, `NOT_REFUNDED`.
- `/v2/reporting/payment/transactions?transactionDate=2026-12-18`: iki sayfanın ikisi de okundu; bu konuşma kimliğiyle kayıt yok.
- **Karşılaştırma (başarılı ek ödeme `39447208`, sipariş `310b0b08`):** detay `paymentStatus=1`; 19.12 günlük raporunda `PAYMENT`, durum 1, 200 TL var.
- **Resmî doküman** (https://docs.iyzico.com/ek-servisler/raporlama-servisi): `paymentStatus` 0=Failure, 1=Success, 2=INIT_THREEDS, 3=CALLBACK_THREEDS. Reddedilen kart ödemesinin raporda görüneceği ve günlük raporun başarısız ödemeleri içermediği **açıkça yazmıyor**; bu iki nokta gözleme dayanıyor.

**Durum: ENGELLİ (kanıt modeli kararı bekliyor).** Kart reddi, iptal/iade için kullanılan "çift imzasız rapor" modeline benzer şekilde kesinleştirilebilir: detayda `paymentStatus=0` + tutar, para birimi ve konuşma kimliği eşleşmesi + günün bütün sayfalarında aynı konuşma kimliğiyle `PAYMENT` olmaması. Farkı şu: iptal ve iade kapanışı para hareketini sonlandırıyor; bu ise **yeni bir tahsilat denemesine izin veriyor**. Kanıt yanlışsa müşteriden ikinci kez çekim yapılabilir. Bu nedenle geliştirme yapılmadı; kullanıcı onayı isteniyor. `9514cdc8` kaydına dokunulmadı.

## 16. Üç deneme hakkı — rapor kanıtlı 10051 reddi: düzeltme ve gerçek Sandbox doğrulaması (19.12.2026 03:15–10:54 TSİ)

Kullanıcı §15'teki kanıt modelini dar kapsamla onayladı. §5 ve §15'teki "ÇALIŞTIRILMADI / ENGELLİ" durumları bu bölümle güncellenir. `9514cdc8` kaydına dokunulmadı.

**Kesin ret koşulları (hepsi birlikte):** sunucunun o denemeye iyzico'dan doğrudan `status=failure`, `errorCode=10051` alması; imzalı `retrieve` sonucunun hâlâ belirsiz kalması; ödeme detay raporunda aynı konuşma kimliğiyle tek ödeme, `paymentStatus=0`, `phase=AUTH`, `price=paidPrice=tutar`, `TRY`, `NOT_REFUNDED`, boş iptal/iade; günlük raporun (UTC ve İstanbul günü) bütün sayfalarında aynı konuşma kimliği veya ödeme kimliğiyle hiçbir satır olmaması; sayfa bilgisinin tutarlı olması. Raporda kayıt bulunmaması tek başına kanıt sayılmaz. Zaman aşımı, yanıt kaybı ve diğer hata kodları sınıflandırmaya alınmadı; belirsiz kalır ve kilitlenir.

**Geliştirme:**
- `3dce5357` — `20261223200000_t154_direct_charge_report_decline.sql` + rollback + TEST history/manifest. Yeni durum `report_declined` (yalnız `direct_charge`, imzasız, `10051`, ödeme kimliği boş); kanıt tablosu `t100_private.t154_direct_charge_decline_evidence` (RLS açık, yetkiler kapalı); yalnız service_role çağırabilen `t154_close_reported_decline` tek işlemde kanıt + durum + 0 TL başarısız işlem + dosya durumu + olay yazar; aynı kanıtın tekrarı yeni kayıt üretmez, uyuşmazlık reddedilir. Mevcut dört fonksiyon (`guard_finance_intent_update`, `t143_authorize_additional_payment`, `pre_t145_claim`, `t154_g1_additional_attempts_exhausted`) `report_declined`'ı imzalı retle aynı şekilde sayar; deneme sayacı ve çift çekim korumaları değişmedi.
- `21f618c6` — `iyzico-decline-report.ts` (yalnız GET rapor okuyucu), `iyzico-stage12-server.ts` (10051 doğrudan hatada tek bir salt okunur doğrulama; şüphede sonuç belirsiz kalır), repository/factory/store bağlantıları.

**Yerel (Sandbox kanıtı değildir):** yeni DB entegrasyonu 36 kontrol; mevcut imzalı ret testi C06 25 kontrol; yeni birim testi 30/30; ilgili finans regresyonları 90/90; T151 hizalama 10/10; pazaryeri sepeti 23/23; customer/technician/admin/kök `tsc` temiz. Migration uygula → geri al → tekrar uygula özdeş. Tam `npm test` (değişiklik sürerken): 1692 test, 1671 geçti, 9 kaldı, 12 atlandı; 3 hata bu değişiklikten kaynaklıydı ve düzeltildi; kalan 6 hata `tests/t100-worker-route.test.mjs` içinde, `aae8d6a7` commit'inin eklediği `t154-daily-tick` importu test mock listesinde yok — bu işle ilgisiz, kapsam dışı, değiştirilmedi. Tam paket düzeltmelerden sonra yeniden çalıştırılmadı.

**TEST ve dağıtım:** migration yalnız TEST'e uygulandı (61 kayıt; history sürümü `20261223200000` ile eşlendi, md5 eşleşiyor). Altı nesnenin TEST tanımı yerel replikayla birebir aynı. Customer, technician ve admin Preview'ları `21f618c6` için READY.

**Gerçek uçtan uca TEST/Sandbox (yeni sipariş `dd857784-fde9-410f-aabd-33a2667e4e30`):**
- PreAuth 1.983,75 TL imzalı başarılı (iyzico `39449366`, kullanıcı kartı); usta kabulü ve 13:00 randevu (usta oturumu, API); 200 TL ek maliyet usta UI'dan (`cc32d59b`), admin onayı ve müşteri kabulü UI'dan; ana tahsilat 10:47:04 imzalı. Ek ödeme intent'i `98cd051c-f511-4fd1-a0bb-3683d5409c45`.
- Kart: iyzico resmi "yetersiz bakiye" test kartı; her denemeyi kullanıcı müşteri ekranından girdi.

| Deneme | Yetki | Tahsilat çağrısı | İmzalı sorgu | Rapor ödemesi | Sonuç | Finans işlemi |
|---|---|---|---|---|---|---|
| 1 | `attempt_no=1` | 10:48:27, doğrudan `10051` | 10:48:30, imzasız `10051` | `39449403`, `paymentStatus=0`, 20000 minor, TRY | `report_declined` 10:48:31 | 0 TL `failed` `10051` |
| 2 | `attempt_no=2` | 10:50:20, doğrudan `10051` | 10:50:23, imzasız `10051` | `39449412`, `paymentStatus=0`, 20000 minor, TRY | `report_declined` 10:50:24 | 0 TL `failed` `10051` |
| 3 | `attempt_no=3` | 10:51:19, doğrudan `10051` | 10:51:22, imzasız `10051` | `39449413`, `paymentStatus=0`, 20000 minor, TRY | `report_declined` 10:51:25 + `direct_payment_attempts_exhausted` | 0 TL `failed` `10051` |
| 4 | yok | **yok** | **yok** | — | `POST /api/finance/iyzico/authorize` → **409**; UI: "Ek ödeme için üç deneme hakkı kullanıldı. Ana hizmetiniz iptal edilmedi…" | yok |

- Sağlayıcı çağrısı toplamı: 3 tahsilat + 3 imzalı sorgu = 6; rapor okumaları yalnız GET. 4. istekten sonra (10:53:39) operasyon 6, yetki 3, kanıt 3, finans işlemi 3 — yeni kayıt yok, son operasyon 10:51:22. Her denemenin konuşma kimliği farklı ve kendi rapor kaydıyla eşleşti. Üç kanıtın seviyesi `direct_failure_10051_report_unsigned`; `signature_verified=false` korunuyor. Para çekilmedi. Son durum: intent ve ek maliyet dosyası `authorization_failed`, ana hizmet iptal edilmedi, ana tahsilat değişmedi.
- Aynı isteğin tekrarı: her deneme kendi yetki kaydını aldı; tekrarlanan istek yeni deneme açmadı (yerel testte ayrıca kanıtlı; Sandbox'ta ayrı çift tıklama denenmedi). Başarılı tahsilat sonrası yeni çekim engeli yerel DB testinde kanıtlı, bu siparişte Sandbox'ta denenmedi. Ek maliyet kabulü sonrası iptal engeline bu değişiklik dokunmadı; bu turda ayrıca test edilmedi.

**Yeni bulgu (sonradan düzeltildi, aşağıya bakın):** 3. retten sonra müşteri ekranı hâlâ "Aynı veya farklı bir kartla yeniden deneyebilirsiniz (toplam 3 deneme hakkı)" gösterdi; hak bittiği hâlde müşteriyi yeniden denemeye yönlendiriyor. Sunucu 4. denemeyi doğru reddettiği için finansal risk yok; yalnız mesaj yanıltıcı.

**Durum: GELİŞTİRİLDİ VE DOĞRULANDI (YEREL + TEST + SANDBOX; rapor kanıtı imzasız).** Ek maliyeti ödenmeyen dosyanın sonraki yönetici süreci bu testin kapsamı dışında kaldı.

### 16.1 Üçüncü retten sonra müşteri ekranı düzeltmesi (19.12.2026 10:55–11:15 TSİ)

**Hata:** 3. kesin retten sonra müşteri sipariş sayfası `Ek ödemeniz … yeniden deneyebilirsiniz (toplam 3 deneme hakkı)` diyordu; sayfa yenilenince kart formu yeniden açılıyordu. Sunucu 4. isteği 409 ile reddettiği için para riski yoktu, ama müşteri boşuna yeniden denemeye yönlendiriliyordu. Sayfada aynı ek ödeme için **iki** form vardı: `Ek maliyet ödemesi` kartı ve `Hizmet işlemleri → Ek hizmet ödeme güvencesi` paneli.

**Düzeltme:** sayfa, veritabanının 3. kesin retle kendisi yazdığı `additional_cost.direct_payment_attempts_exhausted` olayını okur (`t154_g1_additional_attempts_exhausted` tetikleyicisi; imzalı ret veya `report_declined` sayar) ve iki forma da `attemptsExhausted` iletir. Bu durumda kart alanları ve gönder düğmesi gizlenir, sunucunun 409 metni gösterilir; canlı denemede `router.refresh()` sonrası form kendiliğinden kapanır. Yetki genişletilmedi.

- `1d13d7bb` ilk sürüm `finance_iyzico_operations` tablosunu okuyordu; bu tabloya service_role okuma yetkisi olmadığı için Preview'da sayfa **HTTP 500** verdi (runtime log: `Ek ödeme denemeleri doğrulanamadı.`). Yetki verilmedi.
- `b44be6cf` sayfayı veritabanı olayını okuyacak şekilde düzeltti; 500 giderildi.
- `f1af1ced` aynı işareti ikinci forma (`t100-service-actions` → `t103-funding-actions`) iletti.

**Yerel:** `tests/t154-g13-decline-report.test.mjs` 31/31 (yeni R-15); ilgili UI/finans regresyonları 52/52 ve 51/51; customer, technician, admin ve kök `tsc` temiz.

**Preview ve gerçek ekran:** customer, technician, admin Preview'ları `f1af1ced` için READY. `dd857784` müşteri sayfasında iki form da kart alanı ve düğme olmadan `Ek ödeme için üç deneme hakkı kullanıldı. Ana hizmetiniz iptal edilmedi; ek ödeme beklemede ve ustanız bilgilendirildi.` gösteriyor (UI). Hakkı bitmemiş ek ödemede formun açık kalması yalnız kaynak koduna bakan R-15 testiyle (bayrak yalnız olay varken kapatır) destekleniyor; canlı ekranda ayrıca denenmedi (açık bekleyen ek ödemeli sipariş yok). Bu düzeltme yeni para hareketi veya sağlayıcı çağrısı oluşturmadı.

**Durum: GELİŞTİRİLDİ VE DOĞRULANDI (YEREL + UI).**
