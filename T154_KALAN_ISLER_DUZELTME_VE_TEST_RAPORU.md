# T154 — Kalan düzeltmeler ve gerçek TEST doğrulamaları (ara rapor)

**Durum:** Devam ediyor. Bu dosya 19.12.2026 ~13:00 TSİ itibarıyla tamamlanan maddeleri kanıtlarıyla, kalanları açıkça "bekliyor / çalıştırılmadı" olarak gösterir. Nihai finans kapanışı ilan edilmez.

## 1. Başlangıç ve koruma

- Klasör `C:\Users\ibetu\hizmetpey-t112-native`, dal `codex/t112-native-mobile`. Başlangıç HEAD = origin = `48ada544` (fetch ile doğrulandı).
- TEST `ysbaycbflopdmzwfhhnc`: başlangıçta 61 migration, son `20261223200000`. Başlangıç sayıları (12:32 TSİ): intent 72, transaction 133, iyzico operasyonu 160, defter 118, hakediş 30, finalization 50.
- Üç hedef Preview (customer, technician, admin) başlangıçta `48ada544` için READY.
- Depo dışı yedek: `C:\Users\ibetu\hizmetpey-backups\t154-kalan-20261219-start`. 55 dosya, `local.diff`, `status.txt`, `HEAD.txt` alındı. `SHA256SUMS.txt` ile 55/55 eşleşti, uyuşmazlık 0.
- İlgisiz Kombi, EAS, T146/T152 ve diğer yerel değişikliklere dokunulmadı. Tüm staging dosya bazında yapıldı.
- `f1af1ced` (üç deneme sonrası form kapanışı) yeniden açılmadı.

## 2. Worker rota testindeki 6 hata — BAŞARILI (YEREL)

- **Kök neden:** Codex'in `aae8d6a7` commit'i tick rotasına `@/lib/finance/iyzico/t154-daily-tick` içe aktarımını ekledi. `tests/t100-worker-route.test.mjs` ise bu modülün taklidini içermiyordu. Uygulama hatası değil, test altyapısı eksiği.
- **Düzeltme (`a831906a`):**
  - `runDailyReportTick` taklidi eklendi ve çağrı sayısı izleniyor.
  - Yetkisiz (403/503) ve hata durumlarında günlük adım 0 kez çağrılıyor.
  - Yetkili çağrı gövdesi `daily:'idle'` içeriyor.
  - Hiçbir kontrol silinmedi ya da gevşetilmedi.
- **Sonuç:** ilgili dosya 6/6 geçti.
- **Tam paket** (düzeltmeden sonra, yeni migration TEST'e uygulanmadan önce): 1693 test; 1680 başarılı, 1 başarısız, 12 atlanan, 0 iptal.
  - Tek başarısızlık `t151-db-alignment` muhasebe testiydi: yeni migration dosyası henüz TEST geçmişinde değildi. TEST uygulaması ve manifest kaydından sonra bu dosya 10/10 geçti.
  - Atlanan 12 test başarılı sayılmadı.
  - Tam paketin son hâliyle yeniden çalıştırılması **bekliyor**.

## 3. O1 — Gönderilmemiş ikinci kısmi iade — BAŞARILI (YEREL + TEST + UI)

**Başlangıç durumu** (sipariş `ff9db0db-1cd2-4714-90b7-69f239ae5145`, intent `2eaf1340`, iyzico ödeme `39434233`):
- 500 TL ilk kısmi iade `5adee0f7` booked; imzalı refund `hp-refund-8e3fad64…` başarılı.
- İkinci kısmi karar `39b405b1` (300 TL):
  - aşama `share_updating`, `write_ahead=true`, `dispatched_at` yok;
  - pazaryeri düzeltmesi yok;
  - refund operasyonu `hp-refund-d435bddc…` `in_flight` ve imzasız;
  - kilit `update_refused:unknown:5221`.
- Hakediş `92edbef0`: `blocked`, `marketplace_payout_mismatch`. `g8_effective` net payı uygulamıyordu: 185150. Nedenleri: karar toplamı 800 TL ≠ booked 500 TL, ve açık `in_flight` operasyon.
- Sağlayıcı kanıtı: imzalı `item_retrieve` `t154r-92edbef0-…-3` (19.12 05:39:01 TSİ). Alt üye işyeri tutarı ve hakediş 135150, işlem kimliği eşleşiyor. Yani 300 TL'lik ikinci kesinti sağlayıcıda hiç uygulanmadı.

**Düzeltme** (`2c578c2a`, migration `20261223210000_t154_close_unsent_second_partial` + rollback):
- Yeni `public.t154_close_unsent_second_partial(admin, karar, gerekçe)` yalnız service_role ile çağrılabilir. Kapatma şu koşulların hepsini veritabanında arar:
  - yönetici aktif ve TEST hesabı;
  - gerekçe 20–1000 karakter;
  - karar, tek kısmi iade kuralına aykırı ikinci kısmi karar;
  - karar write-ahead, hiç gönderilmemiş, sağlayıcıda uygulanmamış;
  - refund satırı yalnız imzasız `in_flight` write-ahead satırı;
  - siparişin diğer iadeleri çözülmüş;
  - karardan sonra alınmış imzalı `item_retrieve` payın değişmediğini gösteriyor.
- Etki:
  - operasyon yeni terminal durum `not_sent`'e geçer; bir tetikleyici bu durumdan çıkışı ve kayıtsız girişi engeller;
  - karar `declined`, pay geri yüklendi olarak işaretlenir (zaten değişmemişti);
  - denetim satırı (`g10_audit policy_close`) ve `finance.second_partial_closed_unsent` olayı yazılır;
  - para, defter veya sağlayıcı çağrısı yok; geçmiş silinmez.
- `g8_effective` yalnız gerçekleşen iadeleri düşer: kapatılan karar toplamdan çıkar, `not_sent` operasyonu çözülmemiş sayılmaz.
- Yönetici finans ekranı: gerekçe alanı ve "Gönderilmemiş ikinci kısmi iadeyi kapat (para hareketi yok)" düğmesi. Sonuç metinleri `closed_unsent` ve `close_refused` olarak ayrıldı.

**Yerel kanıt:**
- `supabase/tests/t154-kalan-o1-close.mjs` 9/9 geçti: kapatma, yeniden oynatma, terminal tetikleyici, net hakediş, kanıtsız / imzasız / farklı pay / gönderilmiş / belirsiz / yetkisiz retler.
- Uygula → geri al → yeniden uygula döngüsü geçti. Geri almadan sonra kısıt ve `g8_effective` parmak izi TEST ile birebir aynıydı.
- G10 iade regresyonu yeni migration ile 12/12 geçti.

**TEST ve UI kanıtı:**
- Migration yalnız TEST'e uygulandı; geçmiş sürümü `20261223210000`, md5 `4ec53bc4…`, manifest ile eşleşiyor.
- 19.12.2026 12:51:06 TSİ'de gerçek admin oturumundan (dal alias'ı) gerekçeyle kapatıldı. Ekran şunu gösterdi: "Gönderilmemiş ikinci kısmi iade kararı kapatıldı. Müşteriye para gönderilmedi, usta payı değişmedi…"
- Sonuç kayıtları:
  - kapatma satırı 1, kanıt `t154r-92edbef0-…-3`, pay 135150;
  - operasyon `not_sent` / `g13_unsent_policy_closed`, imzasız;
  - aşama `declined`, kilit `g13_policy_second_partial_closed`;
  - intent `partially_refunded`, iade 500 TL;
  - transaction 3, defter 4, düzeltme 1 (tek kısmi iadeye ait), olay 1;
  - **`g8_effective` = 135150 (net 1.351,50 TL)**.
- Sağlayıcı çağrısı: 0 (kapatma hiç dış çağrı yapmaz).

**Kalan:**
- Hakediş kaydı hâlâ `blocked` / `marketplace_payout_mismatch` ve 185150 saklı tutarla duruyor. Gerçek engel açık şikâyet `45a13f5b` (`under_review`); şikâyet açıkken onay verilmez.
- `release_for_replan` kullanılmadı. Yeniden planlama sağlayıcıya pay güncellemesi (`item_update`) gönderebilir; O1 talimatı yeni pay güncellemesini yasaklıyor.
- Bunun yerine hakediş kartı düzeltildi (`7d8b6928`): açık şikâyet "Güncel engel" olarak, saklı kod ise Türkçe etiketiyle "Kayıtlı ilk engel" olarak gösteriliyor. İade satırı kapatılan kararı atlıyor. 19.12 12:55 TSİ'de `7d8b6928` Preview'ında gerçek admin oturumunda (UI) görüldü. Kart şunu gösteriyor: 'Net müşteri ödemesi 2.145,00 TL · İade sonrası usta 1.351,50 TL · HizmetPey 793,50 TL', 'Güncel engel: açık şikâyet incelemede…', 'Kayıtlı ilk engel: Hak ediş tutarı veya hedef uyuşmuyor (marketplace_payout_mismatch)'. İade kaydı olduğu için yeniden planlama düğmesi gösterilmiyor.

## 4. 89c259ea eski müşteri iptali — BAŞARILI (YEREL + TEST + gerçek zamanlayıcı + Sandbox rapor kanıtı, imzasız)

- **Kök neden:** çift rapor iptal kurtarması dört işlevde yalnız `technician_unavailable` kaynağını kabul ediyordu. Müşteri iptalinin finalization kaynağı `customer_cancel` olduğu için kapsam dışı kalıyordu.
- **Düzeltme 1** (`613039e5`, `20261223220000_t154_customer_cancel_report_recovery`):
  - Kaynak filtresi yalnız `customer_cancel` eklenerek genişletildi. Diğer koşulların hepsi aynı kaldı: tutar 0, yalnız provizyon, tahsilat ve iade 0, iş başlamamış, iptal operasyonu imzasız `unknown`, aynı ödeme / tutar / para birimiyle imzalı provizyon, iki rapor arasında ödeme / konuşma / iade kimliği / talep / tutar / para birimi eşleşmesi.
  - Kapanış, günlük dış mutabakattaki aynı CANCEL satırının farkını da çözüyor. Koşul: işlem kimliği, ödeme, tutar ve para birimi tam eşleşmeli.
- **Bulunan yan etki ve düzeltme 2** (`3f784dd0`, `20261223230000_t154_customer_cancel_needs_daily_finding`):
  - Genişletmeden sonraki ilk tick (12:47:02), 15.12.2026 tarihli 5.000 TL'lik eski bir müşteri iptalini (`70c04381`, sipariş `b6d6136a`) de seçti. Yalnız imzalı salt-okunur `retrieve` yapıldı; kayıt değişmedi, kapanmadı.
  - Bu kayıt talimatın yetkisi dışında olduğu için kapsam hemen daraltıldı. Müşteri iptali artık yalnız günlük dış mutabakat aynı intent için sağlayıcı CANCEL farkı açtıysa kabul ediliyor. Diğer eski müşteri iptalleri sorgulanmıyor, okunmuyor, kapatılmıyor.
  - `70c04381` hâlâ `unknown`, dokunulmadı.
- **Yerel kanıt:**
  - `supabase/tests/t154-kalan-customer-cancel.mjs` 7/7 geçti: seçim ve kapsam; tek kapanış ve tekrar; çelişen raporlar; başka satırın farkı açık kalır; ücretli iptal bu yol değil; başlamış iş reddi; farksız eski iptal hiç seçilmez.
  - İki migration için de uygula → geri al → yeniden uygula döngüsü geçti; parmak izleri TEST ile eşleşti.
  - Migration olmadan müşteri iptalinin seçilmediği de gösterildi.
- **TEST + gerçek zamanlayıcı:** 12:49:02 TSİ'de seçildi; 12:49:05'te `verified`.
  - intent `voided`;
  - iptal operasyonu `report_verified`, **`signature_verified=false`**;
  - tek `void` transaction 1.322,50 TL;
  - kanıt: 2 sayfa, `provider_report_dual_unsigned`, refundId `5829124`, ödeme `39443497`, 132250 kuruş, TRY, işlem günü 2026-12-18;
  - `iyzico_cancel_unknown` ve `g13_provider_without_matching_local` (`30d4da75`) çözüldü (`resolvedBy=t154_cancel_report`, refundId 5829124);
  - talep `cancelled`.
- **Sağlayıcı çağrıları:** 1 imzalı salt-okunur `retrieve` ve rapor GET'leri. Yeni iptal POST'u 0; iptal operasyonu sayısı 1.
- **Kalan:** `g8_free_cancellation_review` farkı açık kaldı; bu kurtarma yolu onu kapatmaz. Yönetici incelemesi gerekir.

## 4a. 89c259ea açık kalan ücretsiz iptal incelemesi — DÜZELTİLDİ VE DOĞRULANDI (YEREL + TEST + gerçek zamanlayıcı + UI)

**Başlangıç (TEST, 19.12 16:29 TSİ).**
- Finalization `b137a0bf`: `customer_cancel`, `cancel`, tutar 0, `verified` (09:49:05 UTC).
- Intent `15ed152b`: `voided`.
- İptal işlemi `hp-cancel-5081388b…`: `report_verified`, imzasız. Bölüm 4'teki gibi CANCEL 5829124 / ödeme 39443497 ile eşleşiyor.
- Yine de inceleme kaydı `4aa44a20` (`g8_free_cancellation_review`, 18.12 20:21) açıktı ve yönetici "TEST finans bildirimleri" listesinde kritik görünüyordu.

**Kök neden.** Bu kaydı yalnız `g8_dispatch` açıyor: bütün dağıtım turları bitip otomatik ücretsiz iptal yapılamadığında. Kaydın tek amacı siparişin ücretsiz iptalle bitmesi. Ancak kodda bu kaydı kapatan hiçbir yol yoktu. Bölüm 4'teki iptal kurtarması yalnız `iyzico_cancel_unknown` ve `g13_provider_without_matching_local` kayıtlarını kapatıyor. Bağımsız bir yönetici kararı gerekmiyor.

**Düzeltme.**
- Migration `20261223260000_t154_close_fulfilled_free_cancel_review` ve rollback.
- Yeni fonksiyon `t100_private.t154_close_fulfilled_free_cancel_reviews()`. Dakikalık `t154_test_watch` içinde `g8_dispatch`'ten hemen sonra çalışır.
- Kaydı yalnız şu koşulların hepsi sağlanınca `resolved` yapar:
  - aynı talep ve intent için tutarı 0 olan `verified` iptal finalization'ı var;
  - iptal işlemi imzalı `succeeded` ya da `report_verified`;
  - intent `voided`, tahsilat ve iade 0;
  - başka canlı intent, belirsiz işlem veya canlı iş yok.
- Kapanış nedeni, zamanı, finalization, iptal işlemi ve kanıt türü `detail` alanına yazılır. Kayıt silinmez; para hareketi, defter kaydı, sağlayıcı çağrısı veya bildirim üretilmez.

**Yerel (ağsız replika, `supabase/tests/t154-kalan-free-cancel-review.mjs`): 8/8 + uygula/geri al/yeniden uygula GEÇTİ.**
- Hedef kayıt bir kez kapandı; aynı siparişin başka bulgusu ve finalization'ı olmayan sipariş açık kaldı.
- Tekrar çalıştırma hiçbir şey değiştirmedi.
- İmzalı iptal de kanıt sayıldı.
- Şu durumlarda kayıt açık kaldı: finalization `unknown`, iptal işlemi belirsiz, intent `voided` değil, canlı iş var.
- Gerçek `t154_test_watch` kaydı kapattı.
- Geri alma `t154_test_watch` tanımını eski md5'ine döndürdü. Sahip postgres; `service_role` ve `authenticated` çalıştıramıyor.

**TEST.**
- 16:30:36 uygulandı; geçmiş 67 kayıt, baş `20261223260000`, md5 `2b754300…` depo dosyasıyla aynı. `t151-db-alignment` 10/10.
- Gerçek zamanlayıcı 16:31:02'de `4aa44a20`'yi kapattı:

  ```
  resolvedBy=t154_free_cancel_verified
  finalizationId=b137a0bf…
  cancelOperationId=hp-cancel-5081388b…
  cancelEvidence=provider_report_dual_unsigned
  ```

- 16:32:04'te F06 izlemesi ve üç bildirim seviyesi (`review`, `finance`, `critical`) kendiliğinden kapandı.
- Benzer ama finalization'ı olmayan `e6fe2b63` (sipariş `938c1aec`, intent `authorized`) açık kaldı.
- Önce ve sonra sayımları aynı: hareket 143, defter 122, iyzico işlemi 174, pazaryeri işlemi 341, bildirim 167, bulgu 53. Siparişin iyzico işlemi 3 (yeni çağrı yok). Açık bulgu 29'dan 28'e indi.

**UI.** Yönetici finans ekranında, yenilemeden sonra `4aa44a20` "TEST finans bildirimleri" listesinde görünmüyor; `e6fe2b63` kritik olarak görünmeye devam ediyor.

**Commit ve Preview.**
- `d9d01179`, normal push.
- customer, technician ve admin Preview READY.
- `teknik-o-demo` CANCELED ve `hizmetpey-t112-native` ERROR; ikisi hedef değil, önceki sürümlerdeki gibi.

**Kalan.** `e6fe2b63` açık; o siparişte iptal yapılmamış ve provizyon hâlâ `authorized`. Bu düzeltmenin kapsamı dışında, ayrı inceleme gerektiriyor.

## 5. İade komisyonları — GELİŞTİRİLDİ VE DOĞRULANDI (YEREL + TEST + gerçek zamanlayıcı + SAĞLAYICI RAPORU, imzasız); kesin tutar DIŞ BAĞIMLILIK

**Başlangıç ve kök neden.** `g8_fees.returned_rate8/returned_fixed8` 86 satırın hiçbirinde dolu değildi. `scripts/t154-refund-report.mjs` iade başına `iyziCommissionRateAmount` alanını okuyordu ama yalnız ekrana yazıyordu (`returnedRate8:null`). Günlük rapor kanıtında komisyon alanı yok. Uygulama bu veriyi hiçbir yere kaydetmiyordu.

**Sağlayıcı verisi (19.12 13:2x TSİ, salt okunur `GET /v2/reporting/payment/details`, imzasız):** iyzico her iade satırında geri verdiği oransal komisyonu kuruş altı hassasiyetle bildiriyor. İade satırlarında **sabit ücret alanı yok**; ödemenin `iyziCommissionFee` değeri 0,25 TL olarak kalıyor.

| Sipariş | Ödeme | İade (refundTxId) | Bildirilen geri verilen komisyon | İlk komisyon |
|---|---|---|---|---|
| O2 `4d080902` | 39434282 | 2.645 (3808396) | 92.3105 | 92.3105 |
| O3 `d84c6ab9` | 39434305 | 500 (3808391) + 2.145 (3808385) | 17.4499999977664 + 74.8605000022336 | 92.3105 |
| O5 `2586cbbf` | 39440455 | 500 (3808833) + 2.145 (3808840) | 17.4499999977664 + 74.8605000022336 | 92.3105 |
| O7 `abbf0d80` | 39442502 | 300 (3809012) | 10.47000000050605 | 92.3105 |
| O6 `feef5fce` | 39440631 | 300 (3808855) | 10.47000000050605 | 92.3105 |
| O1 `ff9db0db` | 39434233 | 500 (3808392) | 17.4499999977664 | 92.3105 |
| `310b0b08` ana | 39447201 | 1.983,75 (3809313) | 69.232875 | 69.232875 |
| `310b0b08` ek | 39447208 | 200 (3809309) | 6.98 | 6.98 |

**Değişiklik.**
- Migration `20261223240000_t154_refund_commission_reported` (+ rollback):
  - `t100_private.g13_refund_commission`: değer ham metin ve tam `numeric` olarak saklanır. Anahtarlar: bizim iade işlem kimliğimiz (= raporun `refundConversationId`) ve `(payment_id, refund_tx_id)`.
  - Kayıt sabit olarak `evidence_level='provider_report_unsigned'` ve `settlement_state='reported'` taşır. `fixed_fee_refunded` her zaman `false`.
  - `t154_record_refund_commissions`: yalnız imzalı başarılı veya çift raporla doğrulanmış kendi iademizle eşleşen satırı kabul eder. İşlem kalemi, tutar ve refundTxId eşleşmelidir.
  - Geri verilen toplam ilk komisyonu aşarsa reddeder. Sabit ücretin iade edildiği bildirilirse `T154 fixed fee refund reported` ile reddeder (kurucu kararı).
  - Aynı kanıt tekrar gelirse yeni satır açılmaz; değer değişmişse reddedilir.
  - `t154_refund_commission_due`: yalnız TEST müşterisi ve Sandbox; aynı ödeme en çok saatte bir sorgulanır.
  - `t154_refund_commission_summary`: net oransal gider ve sabit ücret dahil net gider. Yalnız okuma modeli; defter kaydı değildir.
- `apps/customer/src/lib/finance/iyzico/t154-refund-commission.ts`: kayıpsız ayrıştırıcı. Mevcut `readRefundReport` (yalnız GET, sabit Sandbox adresi) kullanılır.
- `src/lib/t100-service-server.ts`: T100 tick'ine tur başına en çok bir ödeme okuyan adım eklendi. Hata olursa yalnız kod kaydedilir ve bir sonraki saatlik denemeye kalır.
- **Defter, alacak, gelir veya hakediş üretilmez.** Kesin tutar iyzico hesap kesimi veya faturasıyla gelmeden muhasebeleştirilmez.

**Testler.**
- YEREL: `supabase/tests/t154-kalan-refund-commission.mjs` 4/4. Kapsam: kuyruk; birebir değer ve tekrar; aşım, sabit ücret, eşleşmeyen iade, yanlış tutar, bozuk sayı ve belirsiz iade retleri; yetkiler.
- YEREL: `tests/t154-kalan-refund-commission.test.mjs` 3/3. İlgili regresyonlar (worker, T102 sınırları, A5/A6 hakediş, G13 iptal/iade raporu) 71/71. `t151-db-alignment` 10/10.
- Geri alma: uygula → geri al → yeniden uygula döngüsü geçti.

**TEST (gerçek zamanlayıcı, `777cfceb`, 13:31–13:4x TSİ).** Kayıtlar dakikada bir ödeme okunarak oluştu: O2, O3, O5 ve O1 tabloda; O6, O7 ve `310b0b08` sırayla geldi. Sağlayıcıya yalnız raporlama GET'i gitti; para hareketi yok.

**Bulunan hata ve düzeltme (`354e238c`, migration `20261223250000`).** `310b0b08`'in iki iadesi (ana 1.983,75 TL ve ek 200 TL) 14:44 ve 14:45'te sorgulandı ama kaydedilmedi (`t154_refund_commission_unrecorded`).
- **Kök neden:** iyzico raporu `refundConversationId` olarak bizim konuşma kimliğimizi döndürüyor. Kayıt fonksiyonu bunu işlem kimliğiyle eşleştiriyordu. İnceleme (G10) yolunda iki kimlik aynı, ama `310b0b08`'in eski (T149) yolunda farklı: `hp-refund-5362…` ve `hp-refund-511e…`. Salt okunur GET ile doğrulandı.
- **Kapsam:** TEST'teki 20 Sandbox iadesinden yalnız bu ikisinde iki kimlik farklı. Daha önce yazılmış 15 satırın hepsinde aynı; hiçbiri etkilenmiyor.
- **Düzeltme:** Eşleşme artık konuşma kimliğiyle yapılıyor; saklanan anahtar yine bizim işlem kimliğimiz. Diğer bütün kontroller aynı.
- **Testler:**
  - YEREL SQL testi gerçek rapor biçimine göre güncellendi. Eski fonksiyonla hata birebir üretildi (`T154 refund commission unmatched`); düzeltmeyle 4/4 geçti. Rapor işlem kimliği taşırsa eşleşmenin reddedildiği de doğrulandı.
  - Geri alma eski davranışı geri getirdi, yeniden uygulama düzeltmeyi geri getirdi. Sahip ve yetkiler korunuyor (yalnız `service_role`).
- **TEST:** 66 kayıt, baş `20261223250000`, md5 `6b3213f4…` dosyayla aynı. `t151-db-alignment` 10/10.

- **Gerçek zamanlayıcı sonucu (TEST + SAĞLAYICI RAPORU, imzasız):**
  - 15:45:02'de ana iade yazıldı: `3809313`, geri verilen oransal komisyon 69,232875 TL (ilk kesinti 69,232875).
  - 15:46:02'de ek ödeme iadesi yazıldı: `3809309`, 6,98 TL (ilk kesinti 6,98).
  - Net oransal gider 0; iade edilmeyen sabit ücret ikisinde de 0,25 TL.
  - Satırlar bizim işlem kimliğimizle saklandı. Defter, alacak ve hakediş değişmedi.

**Kalan.** Kesin iade komisyonu alacağı için iyzico hesap kesimi veya fatura verisi gerekir; bu TEST erişiminde yok (DIŞ BAĞIMLILIK). 0,25 TL sabit ücret kilitli karar gereği iade edilmeyen gider olarak kalır; bunun için alacak oluşturulmadı.

## 6. Tam iade sonrası eski usta payları — DÜZELTİLDİ VE DOĞRULANDI (TEST + UI)

**Başlangıç (13:29 TSİ, salt okunur).**
- O2 `7faeb0b4`, O3 `e22fec57` ve O5 `ddc22c2d` `blocked/full_refund_closed` durumunda. `approve_operation_id` boş; sağlayıcıya onay isteği hiç gitmedi.
- Sağlayıcı raporunda O2 için `subMerchantPayoutAmount=1851.5`, O3 ve O5 için `1351.50000006` görünüyor. Bu tarihsel dağılımdır. Yerel ödenebilir hakediş 0; Sandbox'ta banka aktarımı kanıtı yok.

**Bulunan yanlış gösterim.** Yönetici hakediş kartında bu üç siparişte "Güncel engel: açık şikâyet" yazıyordu. Asıl kalıcı engel olan tam iade ise ham kodla ("Kayıtlı ilk engel: full_refund_closed") gösteriliyordu. İlk dağıtım "İlk dağıtım planı" diye ödenebilir tutar gibi duruyordu.

**Düzeltme (`e89e34ab`, `apps/admin/src/app/admin/hak-edis/page.tsx`).** Kart artık şunu gösteriyor: "Güncel engel: tam iade. Güncel ödenebilir hak ediş 0,00 TRY; hak ediş yeniden açılmaz. iyzico raporunda görünen eski usta payı ödeme veya aktarım kanıtı değildir." İlk dağıtım "Tarihsel ilk dağıtım (ödenebilir tutar değildir)" olarak etiketli. Açık şikâyet ikincil satırda görünmeye devam ediyor. Kod için Türkçe etiket eklendi. Admin `tsc` temiz; ilgili görünüm testleri 45/45.

**Ek bulgu (dokunulmadı).** S2 `3f35f196` tam iade edilmiş olmasına rağmen hakediş kaydı `f2d3b5be` `verified` (1.851,50). `g10_repair_hold` ve açık şikâyet nedeniyle onaylanmadı; 28 deneme yapıldı ve onay işlemi yok. Kart "Pay incelemesi sürüyor" gösteriyor. S2 onarım planı bu görevde yasak olduğu için değiştirilmedi.

## 7a. Süresi dolmamış teklifte iptal ve usta kabulü — BAŞARILI (API + TEST + SANDBOX), bir hata düzeltildi

Sipariş `eedd0455-a82d-4472-8714-eaba9c2bc6ae`, intent `8c808bcf`, 1.322,50 TL. Dağıtım `952eaeac`, aday usta `c1a3e33f`. Saatler 19.12 TSİ.

| Saat | Olay |
|---|---|
| 13:34:31 | Talep müşteri uygulamasından oluşturuldu |
| 13:36:06 | Kullanıcı kartıyla imzalı PRE_AUTH `39450309` |
| 13:36:07 | 1. tur açıldı; **doğal son süre 13:43:07** |
| 13:36:49 | Müşteri normal "Hizmeti iptal et" akışıyla iptal etti. Finalization `customer_cancel` oluştu |
| 13:36:50 | iyzico iptal yanıtı imzasız geldi (`unsigned_cancel_response`). İşlem `unknown`, intent `requires_review`. Yeniden gönderilmedi |
| 13:37:29 | Usta oturumundan kabul (`POST /api/operations/dispatches/952eaeac…/accept`) → **HTTP 500** "İş kabulü tamamlanamadı" |
| 13:40:36 | `0f6e9ec1` sürümünde aynı kabul → **HTTP 409** `cancellation_pending` "Talep iptal ediliyor; bu teklif artık kabul edilemez." |

**Kök neden ve düzeltme.** Veritabanı kabulü `G8 cancellation fence` ile doğru şekilde reddetti. Bu, TEST'te geri alınan tek seferlik bir çağrıyla görüldü. Usta API'sindeki `failDb` bu mesajı tanımadığı için genel 500 dönüyordu. `apps/technician/src/lib/operation-guard.ts` bu reddi 409'a eşler (`0f6e9ec1`); usta `tsc` temiz ve Preview READY.

**Sonuç (TEST).** İş 0; dağıtım 1; aday `offered`; yeni tur yok (süre dolduktan sonra 13:44:35'te de yok). Ödeme işlemi 2 (provizyon + tek iptal); intent 1; finans işlemi 1. Yeni tahsilat veya yeni sağlayıcı çağrısı yok.

**Not.** İptal teklifi kapatmıyor; kabulü durduran şey iptal kilidi. Teklif usta listesinde süresi dolana kadar görünüyor. Bu sırada kabul edilemiyor ve tur ilerlemesi de kilitli. İptalin finansal kapanışı belirsiz (`unknown`). Kapanış, ertesi günün günlük dış mutabakatı bu CANCEL kaydını bulduğunda 230000 yoluyla yapılabilir. Bu bekliyor.

## 7b. HTTP eşzamanlı otomatik iptal — BAŞARILI (TEST + gerçek HTTP + SANDBOX + SAĞLAYICI RAPORU, imzasız); 14:20'de kapandı

Sipariş `531b18b6-9790-4dcb-a275-f09c6d4cbe6f`, intent `db2200c6`, 1.322,50 TL. Saatler 19.12 TSİ.

- **13:41:53** Kullanıcı kartıyla imzalı PRE_AUTH `39450348`.
- **Doğal üç tur:** hiçbir usta kabul etmedi. Turların bitişi:
  - 1. tur: son süre 13:48:55, kapanış 13:49:02
  - 2. tur: son süre 13:56:02, kapanış 13:56:02
  - 3. tur: son süre 14:03:02, kapanış 14:04:04
  - Saat, süre veya durum elle değiştirilmedi.
- **14:04:04.75** Mevcut `g8_dispatch` adımı döngüyü `exhausted` yaptı ve tek finalization `cbef30d8` oluşturdu (`technician_unavailable`, `cancel`, `pending`). Sağlayıcıya iptal henüz gitmemişti; o, sonraki tick'in işi.
- **14:04:21.65** Tek SQL ifadesiyle sistemin kendi tetikleyicisi iki kez çağrıldı: `select public.t142_enqueue_finance_tick(), public.t142_enqueue_finance_tick()`. Gizli anahtar kullanılmadı ve görüntülenmedi; istekler vault'taki yetkili URL ve anahtarla gitti.
  - pg_net istekleri **21657** ve **21658**. `t142_cron_runs` 12380 ve 12381 kayıtlarında kuyruğa alınma saatleri 14:04:21.664 ve 14:04:21.667.
  - İkisi de HTTP 200 döndü; yanıtları Preview `c6d23bf9` (`dpl_23ddMkV2…`) verdi.

| İstek | Yanıt | Çekirdek süre | Anlamı |
|---|---|---|---|
| 21658 (Vercel `cxdn6-1797678261684`, başlangıç 11:04:21.684Z) | `unknown:1`, `cancelProbes:1` | 5.764 ms | Kaydı talep etti, iyzico'ya **tek** iptali 14:04:23.69'da gönderdi. Yanıt imzasız olduğu için `unknown` kaldı. Ardından imzalı salt-okunur `retrieve` (14:04:25.92) yaptı |
| 21657 | `pending:1` | 1.665 ms | Aynı finalization'ı gördü ama talep edemedi; kayıt diğer isteğin kilidindeydi |

- **Örtüşme kanıtı.** İki istek 3 ms arayla kuyruğa girdi. 21658, 21,684 sn'de başlayıp ~28 sn'ye kadar sürdü. 21657 kaydı `pending` gördü. Kendisi talep etmediğine göre 21658'in talebinden sonra baktı; `unknown` görmediğine göre de 21658 iptali kaydetmeden önce baktı. Yani 21657, 21658 çalışırken yürüdü.
- Vercel bu aralıkta yalnız 21658'in uyarı satırını (`t154_cancel_report_unverified`, 14:04:27.5) kaydetti. 21657'nin istek kimliği ayrıca görüntülenemedi.
- **Sonuç (14:06:59, iki doğal tick sonra).** Finalization 1. Sağlayıcı işlemleri: authorize 1, cancel 1, retrieve 1. Finans hareketi 1 (yalnız provizyon). İzleme kaydı 1 (`iyzico_cancel_unknown`). İş 0; talep `cancelled`. İkinci iptal POST'u yok; yeni çekim yok.
- **Sağlayıcı çağrıları:** iptal POST'u 1, imzalı retrieve 1, rapor GET'leri (sonuç: `cancel_report_unverified`; detay raporu henüz iptali göstermiyor).
- **Kapanış (14:20:05, gerçek zamanlayıcı):** Mevcut rapor kurtarma yolu (`technician_unavailable`) iptali iki ayrı rapor okumasıyla eşleştirdi: iptal `5829855`, ödeme `39450348`, 1.322,50 TL, TRY, konuşma kimliği `hp-cancel-2e3cadd7…`. Kanıt düzeyi `provider_report_dual_unsigned`, yani imzalı gösterilmedi.
  - İşlem `report_verified`; finalization `verified`; intent `voided`.
  - Tek `void` hareketi (1.322,50); `iyzico_cancel_unknown` kaydı 14:20:05'te çözüldü.
  - İkinci iptal POST'u yok.

## 8. Yeni sentetik O7 kurtarma — BAŞARILI (TEST + API + UI + SANDBOX + gerçek zamanlayıcı + SAĞLAYICI RAPORU, imzasız)

Sipariş `3b69dc76-2be0-4532-a633-780f0bbf101d`, intent `196c6c4f`, 1.322,50 TL. Usta `c1a3e33f`, iş `9af45548`, şikâyet `955728c8`, karar `40ddd2f7`. Saatler 19.12 TSİ.

**Geçici test desteği.**
- `c6d23bf9`: kesinti noktası yalnız bu Preview dalında, Sandbox adresinde, 16:00 UTC'ye kadar ve yalnız intent `196c6c4f`'nin ilk 300 TL kısmi iadesinde çalışıyordu. iyzico'nun imzalı başarı yanıtından sonra yerel kaydı durdurmak dışında hiçbir şey yapmıyordu. İmza kontrolü ve genel kurallar açık kaldı.
- `e32b5a0b` ile kaldırıldı. Dosya, mekanizmadan önceki haliyle birebir aynı (`git diff c6d23bf9~1 HEAD` boş).
- Kurtarma tamamen normal kodla yürüdü.

| Saat | Olay | Kanıt |
|---|---|---|
| 15:22:38 | Kullanıcı kartıyla imzalı PRE_AUTH `39451250` | SANDBOX |
| 15:22:52 | Usta oturumundan kabul (API 200) | API |
| 15:23:14 | Randevu 15:40 kaydedildi | UI |
| 15:24:0x | Usta tamamlandı bildirdi (API 202), müşteri "EVET" dedi | API + UI |
| 15:24:14 | İmzalı tahsilat 1.322,50 | SANDBOX |
| 15:25:06 | İlk dağıtım: usta 925,75 TL / platform 396,75 TL, imzalı `item_retrieve` ile doğrulandı | SANDBOX |
| 15:24:5x | Müşteri şikâyeti `955728c8` (müşteri ekranı) | UI |
| 15:27:42 | Yönetici 300 TL kısmi iade kararı `40ddd2f7` (yönetici finans ekranı) | UI |
| 15:28:0x | Pay 925,75 → 625,75 güncellendi. İade POST'u 15:28:05'te **bir kez** gönderildi. İmzalı başarı yanıtından sonra yerel kayıt durduruldu: `in_flight`, kilit `TEST_signed_reply_interrupted_before_apply`, yerel iade 0 | TEST |
| 15:31:03 | Normal kod, imzalı pay sorgusu: sağlayıcı payı 625,75 (`share_target`) | SANDBOX |
| 15:31:04 | Rapor okuması 1: `refundTxId=3809574`, 300 TL, `refundStatus=1` (`reported_success`) | SAĞLAYICI RAPORU (imzasız) |
| 15:32:03 | Rapor okuması 2 ve eşleşme (`provider_report_dual_unsigned`). İade `report_verified`, karar `booked` | TEST + SAĞLAYICI RAPORU |

**Sonuç (TEST).**
- İade POST'u 1, iade işlemi 1, iade hareketi 1 (`3809574`, 300 TL). Intent `refunded_amount=300`.
- Defter dengeli: 1.322,50 borç/alacak (tahsilat) ve 300 borç/alacak (iade).
- Pay ters kaydı tek satır: usta payından 300 TL (`not_approved`), platform 0 TL; HizmetPey komisyonu korunuyor.
- Net usta payı 625,75 TL; sağlayıcıdaki pay bir kez düşüldü.
- Hakediş `verified`; en erken 20.12 15:24:12. Şikâyet açık; erken onay yok.

**Tekrar.**
- Aynı kanıtla `t154_close_reported_refund` geri alınan bir işlemde yeniden çağrıldı: `T154 refund replay mismatch` ile reddedildi ve kayıtlar değişmedi.
- Zamanlayıcı bu yolu yalnız `in_flight` iadelerde açıyor; iade artık `report_verified`.

**F06.** İade yaklaşık 4 dakikada çözüldü; 10 dakikalık ilk eşik dolmadığı için izleme veya uyarı açılmadı (`g8_watch` ve `t154_test_inbox` kayıtları yok).

**Eski O7 (`abbf0d80`) değiştirilmedi.**

## 11a. O6 hakedişi — BAŞARILI (TEST + gerçek zamanlayıcı + SANDBOX)

Hakediş `73618554`, vade 19.12 15:25:09; şikâyet `resolved`.
- **15:26:03** İmzalı `item_retrieve`: sağlayıcı payı 1.551,49999999 → 1.551,50 TL (sapma 1e-8, mevcut tolerans), durum 1.
- **15:26:04** Tek onay işlemi `t154a-73618554…-r1-1`, `payout_minor=155150`. Onay yanıtı imzasız.
- **15:26:05** İmzalı sorgu: pay 1.551,50 TL, durum **2** (onaylı). Kayıt `approved` 15:26:05.
- Platform payı 793,50 TL. İkinci kesinti yok; tek onay.
- Kayıtta `technician_minor` alanı ilk dağıtımı (1.851,50) göstermeye devam ediyor; onaylanan ve sağlayıcıda görünen tutar 1.551,50.
- Onay ≠ banka transferi: Sandbox'ta banka kanıtı yok.

## 9. Usta değişiminin finansal güvenliği — DEVAM EDİYOR (TEST + API + SANDBOX)

**Başlangıç engeli ve çözümü.**
- Teklifler yalnız Sandbox alt üye işyeri olan ustalara gidiyor (`find_eligible_technicians` → `t154_g1_technician_payment_eligible`). Bu hesap yalnız `c1a3e33f`'de vardı.
- Ekim'deki iki ustalı eski kayıtlar pazaryeri öncesine ait ve hakediş kaydı içermiyor; kanıt sayılmadı.
- Kullanıcı onayıyla (19.12) normal yol kullanıldı. Test Usta 01 (`d2e9d2d7`, `is_test`) kendi oturumunu açtı. Kurgusal Sandbox başvurusu bu oturumla `POST /api/technician/odeme-hesabi` (`register`) olarak 16:08:04'te bir kez gönderildi.
- Uygulamada bu API'yi çağıran bir ekran yok (A6 raporundaki not); "ekran" ifadesi düzeltildi.
- **Sonuç:** `active`, `verified=true`, `PERSONAL`, IBAN son 4 hanesi 2315 (iyzico örnek IBAN'ı). TEST'te tek `sandbox` kaydı; uygunluk `true`.
- Uygunluk, iş durumu veya süre SQL ile değiştirilmedi.

**Senaryo:** İlk usta kabul eder, randevu oluşturmaz; 1 saat sonra `g8_dispatch` işi `timeout_service_job_for_missing_appointment` ile yeniden dağıtır.

Sipariş `78819e33-4d5c-4569-aee9-7f3f7f4cbf7d`, intent `2e7a7b17`, 1.322,50 TL.

| Saat | Olay | Kanıt |
|---|---|---|
| 16:10:35 | Müşteri arayüzünden sipariş | UI |
| 16:11:34 | Kullanıcı kartıyla imzalı PRE_AUTH `39451651` | SANDBOX |
| 16:11:35 | Tur 1 iki ustaya: `c1a3e33f` ve `d2e9d2d7` | TEST |
| 16:12:02 | `d2e9d2d7` oturumundan kabul (API 200), iş `c8641505`; diğer aday `withdrawn` | API + TEST |

**Değişim öncesi kayıt (16:12):** 1 intent (`authorized`); 1 imzalı `authorize` işlemi; 1 `authorize` hareketi 1.322,50; iptal ve tahsilat yok; hakediş kaydı 0.

**Bekleyen:**
- 17:12:02 sonrası zaman aşımı ve ikinci ustaya yönlendirme.
- İkinci ustanın kabulü, randevu, tamamlama ve müşteri onayıyla tek tahsilat.
- Hakedişin `c1a3e33f` ve onun alt üye işyerine bağlanması.
- 24 saat bekleme.

## 11. Vadesi gelen hakedişler (gerçek `approve_not_before`, TSİ)

| Sipariş | Hakediş | Vade | Sonuç | Kanıt |
|---|---|---|---|---|
| O5 `2586cbbf` | `ddc22c2d` | 19.12 15:12:32 | Vade sonrası da `blocked full_refund_closed`; onay işlemi yok. DOĞRU | TEST |
| O6 `feef5fce` | `73618554` | 19.12 15:25:09 | 15:26:05 onaylandı, 1.551,50 TL (bölüm 11a). BAŞARILI | TEST + SANDBOX |
| O8 `381b494a` | `d0425ab2` | 19.12 19:20:39 | Bekliyor; yarış 19:21 tikinde yapılacak | — |
| O9 `2e5402fd` | `b90fed64` (ana kalem 1.851,50) | 19.12 20:07:33 | Bekliyor. Ek ödeme `d6922f7e` 1.562,50 tahsil edildi ama hakediş kaydı yok (eski sepet; G12 kararı gereği açılmayacak) | TEST |
| O11 `c8713378` | `9b30de2a` 1.851,50 + `d381149e` 1.500,00 | 19.12 20:34:39 | Bekliyor | — |

**O8 yarış hazırlığı.**
- 15:38 müşteri arayüzünden sentetik şikâyet `43a99e8c` açıldı. 15:39 yönetici şikâyet ekranından "İşlem yok" kararıyla kapatıldı; finans hareketi yok.
- Böylece hakediş engellenmiyor. Ayrıca `t154_decide_reviewed` aynı talebe bağlı bir şikâyet istiyor.
- Hakediş `next_attempt_at` 19:20:43; onay 19:21 tikinde başlayacak.

**Yöntem.** TEST veritabanında tek bir oturum, aynı sipariş için `item_approve` işlemini görene kadar 0,1 sn aralıkla bekleyecek. Gördüğü anda gerçek `t154_decide_reviewed` korumasıyla 300 TL kısmi iade kararı deneyecek.
- Bütün oturum geri alınır; pencere kaçsa bile karar kalıcı olmaz ve iade gönderilmez.
- Karar uygulama arayüzünden değil, veritabanı fonksiyonuyla verilir. Bunun nedeni birkaç saniyelik pencere.

**Kontrol çalıştırması (15:4x).** Onay uçuşta değilken aynı çağrı kabul edildi (karar `9e8a61cd`) ve geri alındı; TEST'te kalıcı karar 0.

## Commit, migration ve Preview

- **Commit'ler** (tamamı normal push):

  | Commit | İçerik |
  |---|---|
  | `a831906a`, `2c578c2a`, `613039e5`, `adfbab6a`, `3f784dd0`, `7d8b6928`, `5588f3d7` | Bölüm 2–4 |
  | `716fb665` | Komisyon deposu |
  | `777cfceb` | Komisyon okuyucu ve worker |
  | `e89e34ab` | Yönetici tam iade kartı |
  | `0f6e9ec1` | Usta 409 iptal kilidi |
  | `c6d23bf9` | Geçici O7 kesinti noktası |
  | `e32b5a0b` | Kesinti noktasının kaldırılması |
  | `354e238c` | Komisyon eşleşme düzeltmesi |

- **TEST migration'ları:** `20261223210000`, `20261223220000`, `20261223230000`, `20261223240000`, `20261223250000`. Her biri için rollback dosyası var; yerel replikada uygula → geri al → yeniden uygula doğrulandı. TEST geçmişi ve manifest 66 kayıt; baş `20261223250000`; `t151-db-alignment` 10/10.
- **Preview:** customer, technician ve admin `354e238c` için READY. `teknik-o-demo` CANCELED ve `hizmetpey-t112-native` ERROR; ikisi hedef değil, önceki sürümlerdeki gibi.

## Vergi ve fatura — mali müşavir ve kurucu kararı bekleyen maddeler

Mevcut kilitli karar yalnız şu: **0,25 TL sabit işlem ücreti iade edilmeyen giderdir; iade alacağı oluşturulmaz.** Aşağıdakiler için kod varsayım yapmıyor; kesin muhasebe kaydı üretilmiyor.

1. **%4 ek maliyet payı (örnek 62,50 TL):** KDV dahil mi hariç mi? Dahilse KDV brüt payın içinden ayrılır. Hariçse müşteriye gösterilen tutar değişir.
2. **Fatura tarafı:**
   - Müşteriye hizmet faturasını kim keser: usta mı, HizmetPey mi?
   - HizmetPey ustaya aracılık faturası mı keser?
   - e-Arşiv/e-Fatura zorunluluğu.
3. **Usta ödemelerinde stopaj veya tevkifat:** Şahıs ustalar (PERSONAL alt üye) için uygulanıp uygulanmayacağı.
4. **iyzico komisyonunun muhasebe yeri:**
   - Ödeme anındaki oransal komisyon ve 0,25 TL'nin gider hesabı.
   - iyzico faturasıyla eşleştirme.
5. **İadede geri dönen oransal komisyon:** Rapordaki değerin (örnek 69,232875 TL) gider düzeltmesi mi, gelir mi sayılacağı; hangi belgeye (iyzico hesap kesimi veya faturası) dayanacağı.
6. **Kısmi iadede korunan HizmetPey payı:** Müşteriye kısmi iade yapılırken HizmetPey payının vergisel olarak gelir kalıp kalmayacağı ve fatura düzeltmesi.
7. **Tam iade:** Kesilmiş bir fatura varsa iptal veya iade faturası düzeni.
8. **Düşük tutarlı işlerde zarar:** iyzico gideri HizmetPey payını aştığında platformda kalan zarar veya teklif alt sınırı kararı.

Bu maddeler teknik işleri durdurmadı.

## Tam test paketi (19.12 15:4x)

`npm test`: 1.696 test; 1.684 geçti, 0 başarısız, 12 atlandı. Atlanan 12 test başarılı sayılmadı.
