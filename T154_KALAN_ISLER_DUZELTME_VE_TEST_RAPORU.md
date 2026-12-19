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

## 5–10. Henüz yapılmayan maddeler

| Madde | Durum |
|---|---|
| 5 İade komisyonları (0,25 TL sabit ücret iade edilmeyen gider) | Bekliyor, çalıştırılmadı |
| 6 O2/O3/O5 tarihsel ve güncel pay gösterimi | Bekliyor. O5 TEST'te `blocked/full_refund_closed` (salt okunur) |
| 7 Süresi dolmamış teklifte iptal–kabul ve HTTP eşzamanlı otomatik iptal | Bekliyor; yeni Sandbox siparişi ve kullanıcı kartı gerekir |
| 8 Yeni sentetik O7 kurtarma | Bekliyor; yeni Sandbox siparişi gerekir |
| 9 Usta değişimi finans kontrolleri | Bekliyor |

## 11. Vadesi gelen hakedişler (12:53 TSİ salt okunur)

| Sipariş | Hakediş | Durum | Gerçek `approve_not_before` | Sonuç |
|---|---|---|---|---|
| O5 `2586cbbf` | `ddc22c2d` | blocked `full_refund_closed` | 19.12 15:12:32 | Vade gelmedi; vade öncesi engel doğru |
| O6 `feef5fce` | `73618554` | verified; net `g8_effective` 155150 | 19.12 15:25:09 | Bekliyor |
| O8 `381b494a` | `d0425ab2` | verified 185150 | 19.12 19:20:39 | Bekliyor; yalnız kayıt okumak yarış testi sayılmaz |
| O9 | — | `813dacca` kimliğiyle intent bulunamadı | — | Kimlik doğrulanacak |
| O11 `c8713378` | `9b30de2a` + `d381149e` | verified 185150 + 150000 = 335150 | 19.12 20:34:39 | Bekliyor |

## Commit, migration ve Preview

- Commit'ler: `a831906a`, `2c578c2a`, `613039e5`, `adfbab6a`, `3f784dd0`, `7d8b6928`. Tamamı normal push ile gönderildi.
- TEST migration'ları: `20261223210000`, `20261223220000`, `20261223230000`. Geçmiş ve manifest 64 kayıt; `t151-db-alignment` 10/10.
- Preview: customer, technician ve admin `7d8b6928` için READY (`teknik-o-demo` CANCELED ve `hizmetpey-t112-native` ERROR; ikisi hedef değil, önceki sürümlerdeki gibi).
