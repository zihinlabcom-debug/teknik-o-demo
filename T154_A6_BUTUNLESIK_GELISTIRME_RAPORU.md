# T154 A6 — Otomatik Hak Ediş: Bütünleşik Geliştirme ve Test Raporu

- **Tarih:** 2026-12-12
- **Dal:** `codex/t112-native-mobile`, başlangıç `2bcd29d6`. Commit yapılmadı.
- **Kapsam:** Yalnızca yerel geliştirme ve testler. TEST, Staging ve Production'a yazılmadı. Vercel deploy yapılmadı, cron etkinleştirilmedi, bayraklara ve `merchant_model`'e dokunulmadı, iyzico çağrısı yapılmadı.
- **Ön kontrol (TEST, salt okunur):** `t154_finance_work_in_progress() = null`, runtime `sandbox/standard`, 18 migration kaydı, son kayıt `20261214100000`. R1 temizliği tamamlanmış durumda; R1 yedekleri ve arşivleri korundu.

## 1. B1–B10 çözüm durumu

| # | Sorun | Çözüm | Yer |
|---|---|---|---|
| B1 | Hatalı kayıt kuyruğu tıkıyor | Adaylar en az denenenden başlayarak sıralanıyor. Her ödeme niyeti için kayıt okuması 1 dk'dan 1 saate kadar artan aralıklarla tekrarlanıyor. 5 başarısız okumadan sonra niyet listeden çıkıyor ve `marketplace_registration_stuck` kaydı açılıyor. Yönetici bu kaydı gerekçeyle çözerse sayaç sıfırlanıyor. Aynı niyet için ikinci eşzamanlı kayıt okuması reddediliyor. | `t154_payout_candidates`, `t154_payout_registration_scan`, `t154_payout_claim_retrieve` |
| B2 | Yarım kalan sağlayıcı işlemi süresiz kilit oluşturuyor | Kiralama süresi dolan her `in_flight` işlem, kapsamından bağımsız olarak `unknown / interrupted_before_confirmation` durumuna geçiyor. Bu, kayıt okumalarını da kapsıyor. Başarı ya da başarısızlık sayılmıyor; sonucu yalnızca imzalı okuma belirliyor. TS tarafında sağlayıcı hata fırlatırsa okuma hemen `unknown` olarak kapatılıyor. | `t154_payout_expire_stale_operations`, `payout-service.ts` (`registerOne`, `retrieve`) |
| B3 | Zamanlayıcıya bağlı değil | Ayrı rota `POST /api/internal/t154/payout-tick` eklendi; ayrı sır `T154_PAYOUT_CRON_SECRET` (en az 32 karakter) ve sabit zamanlı karşılaştırma kullanıyor. `t154_enqueue_payout_tick()` pg_cron → pg_net yolunu izliyor. Vault anahtarları `hizmetpey_t154_payout_tick_url` ve `hizmetpey_t154_cron_secret`. Yalnızca onaylı Preview adresi kabul ediliyor. Pazaryeri kapalıyken hiçbir şey yapmıyor. `t154_install_payout_cron()` yalnızca postgres tarafından çalıştırılabiliyor; **migration onu çağırmıyor**. | rota, migration §4 |
| B4 | iyzico `5223` | `item_approve` sırasında gelen 5223 artık `unknown` sayılıyor ve sonraki imzalı okuma karar veriyor (durum 2 ise onaylandı). `item_update` 5223/5225 ve `item_approve` 5225 kesin ret olarak kalıyor. | `payout-service.ts` (`DETERMINISTIC_DECLINES`) |
| B5 | Süre ve çağrı sınırı yok | Bütçe varsayılan 40 sn, en fazla 50 sn. Son 15 sn içinde yeni kiralama, son 10 sn içinde yeni iyzico çağrısı başlatılmıyor. Bütçe dolunca kayıt `next_attempt_at=now` ile bırakılıyor ve bir sonraki tick taze imzalı okumayla devam ediyor. Çalışma başına en fazla 10 kayıt okuması ve 10 kiralama yapılıyor (üst sınır 50). Kiralama başına adım sınırı 8. Rotada `maxDuration=60`. | `payout-tick-contract.ts`, `payout-queue.ts` |
| B6 | iyzico işlem ücreti kaydedilmiyor | **(Son düzeltme, §10)** Ücret = imzalı yanıttaki kalem bazında `iyziCommissionRateAmount + iyziCommissionFee`. İki alandan biri yoksa ücret tahmin edilmiyor ve `marketplace_fee_unobserved` kaydı açılıyor. Ücret ödenen tutarı aşıyorsa `marketplace_fee_anomaly` kaydı açılıyor. Blokaj (`blockageRateAmountMerchant/SubMerchant`) ayrıca kaydediliyor, ücret sayılmıyor. `merchantPayoutAmount` yalnızca bilgi amaçlı saklanıyor. | migration §1, §3, adapter, `payout-repository.ts` |
| B7 | Usta alacağı, komisyon ve ücret muhasebesi eksik | Ayrı, yalnızca ekleme yapılabilen `finance_marketplace_ledger_entries` tablosu eklendi. Her onayda dengeli bir grup yazılıyor (Dr alacak = Cr usta + Cr komisyon; Dr ücret gideri / Cr alacak). Denge, ertelenmiş kısıt tetikleyicisiyle zorlanıyor. `(assignment, group, line)` benzersiz olduğu için **mükerrer kayıt oluşamıyor** ve kayıt idempotent. Standart `finance_ledger_entries` ve T145 çifte tahsilat koruması değişmedi. | migration §1, §3 |
| B8 | Yönetici paneli yok | `/admin/hak-edis` sayfası eklendi: durum, uyarılar, hak edişler, açık uzlaştırma kayıtları, iyzico işlemleri, çalışma kayıtları ve müdahaleler. RPC'ler `t154_admin_payout_overview` (yalnızca yönetici; anahtar yerine 12 karakterlik özet döndürüyor) ve `t154_admin_payout_action`. | migration §5, `apps/admin` |
| B9 | Tekrar deneme, geri çekilme, manuel inceleme | Kiralama yükü artık `attemptCount` taşıyor. Bekleme süresi `max(deneme+1, adım)` ile artıyor ve 7. denemede 1 saat tavanına ulaşıyor. 10 ve üzeri denemede yönetici uyarısı çıkıyor. Engellenmiş kayıt yalnızca denetlenen `release_for_replan` ile yeni revizyona geçebiliyor. | contract, service, `t154_payout_plan_assignment` |
| B10 | Çalışma kaydı yok | `finance_payout_tick_runs` tablosu eklendi (worker ve scheduler satırları). Aynı anda yalnızca bir çalışan çalışıyor: son 90 sn içinde başlamış bir çalışma varken yenisi `tick_overlap` olarak kaydedilip atlanıyor. 10 dakikayı aşan çalışmalar `tick_abandoned` olarak kapatılıyor. Özet yalnızca sayılardan oluşuyor; satırlar silinemiyor. | migration §1, §4 |

**Korunan kurallar:**
- Hizmette %70 usta, %30 HizmetPey (half-up); ek maliyette %100 usta. Kontrol `finance_marketplace_split_for` içinde.
- iyzico ücreti usta payından düşülmüyor. Onay kapısı imzalı usta ödemesinin `technician_minor` ile eşit olmasını istiyor; ücret HizmetPey gideri olarak kaydediliyor.
- 24 saatlik bekleme veritabanı saatine göre işliyor. Yönetici bunu kısaltamıyor.
- Belirsiz sağlayıcı sonucu kanıt olmadan başarı ya da başarısızlık sayılmıyor.
- "Onaylandı", iyzico'nun hak edişi serbest bırakması anlamına geliyor. Banka transferi iyzico'nun hesap kesimi; burada kaydedilmiyor.
- Toplu hak ediş ve çapraz ödeme uyuşmazlığı bağlantısı eklenmedi.

## 2. Tamamlanan alt aşamalar

| Paket | Durum |
|---|---|
| A6-1 Kuyruk düzeltmeleri (B1, B2, B4, B9) | Tamamlandı |
| A6-2 Çalışma kaydı ve zamanlayıcı hazırlığı (B10, B3 DB tarafı) | Tamamlandı. Zamanlayıcı **kurulmadı**. |
| A6-3 Rota ve zaman bütçeli tick (B3, B5) | Tamamlandı |
| A6-4 İşlem ücreti ve defter (B6, B7) | Tamamlandı. Hesap adları D7 kararına bağlı (§6). |
| A6-5 Yönetici paneli (B8, okuma) | Tamamlandı |
| A6-6 Yönetici müdahaleleri (B8, yazma) | Tamamlandı. Üç izinli işlem var, hepsi denetim kaydı bırakıyor. |
| A6-7 Gerçek Sandbox hazırlığı | Salt okunur hazırlık sorgusu ve çalışma sırası hazır. Gerçek çağrı yapılmadı. |

## 3. Yönetici müdahaleleri (A6-6)

Her müdahale için şunlar zorunlu:
- yönetici rolü (`t100_private.assert_actor`),
- 20–2000 karakterlik gerekçe,
- idempotency anahtarı (aynı anahtar farklı içerikle gelirse istek reddediliyor),
- değiştirilemez `finance_payout_admin_actions` kaydı ve `operational_events` olayı.

| İşlem | Ne yapar | Ne yapamaz |
|---|---|---|
| `retry_now` | Canlı ve kiralanmamış kaydı hemen işlenecek hale getirir | `verified` durumundaki kaydın 24 saatlik beklemesini kısaltamaz |
| `resolve_issue` | Açık `marketplace_*` uzlaştırma kaydını kapatır | Standart iyzico/T145 kayıtlarını kapatamaz |
| `release_for_replan` | `blocked` kaydı `superseded` yapar; sonraki plan sunucu verisinden yeni revizyon üretir | Sonucu belirsiz mutasyonu olan kayıtta, iyzico'nun onayladığı kalemde (durum 2) ve canlı kayıtta çalışmaz |

Hiçbir yönetici işlemi onay veremez, tutarı ya da hedefi değiştiremez, onay kapısını atlayamaz.

## 4. Değişen dosyalar

**Yeni**
- `supabase/migrations/20261216100000_t154_a6_payout_automation.sql`: SHA-256 `49af2e52f648da4f766f5864d9b16809808d15bd77d373600be2f1f4267d39cc`, md5 `c8c25624730c3433c0084f1b4e976042`, 61.004 bayt (§10 sonrası).
- `supabase/hosted-test/rollback/20261216100000_t154_a6_payout_automation.rollback.sql` (`69739dd4…28a9`). A5'in 5 fonksiyonunu A5 dosyasındaki metinle birebir geri yükler. Pazaryeri açıkken, cron kuruluyken veya A6 verisi varken çalışmayı reddeder.
- `supabase/tests/t154_a6_payout_automation_integration.sql` (`a64c6f13…cd0e`)
- `supabase/hosted-test/t154_a6_sandbox_readiness.sql` (`cef6dd6b…d4d3`): salt okunur.
- `apps/customer/src/app/api/internal/t154/payout-tick/route.ts`
- `apps/customer/src/lib/finance/marketplace/payout-tick-contract.ts`
- `apps/admin/src/lib/t154-payout-admin.ts`
- `apps/admin/src/app/api/admin/t154/payouts/route.ts`
- `apps/admin/src/components/t154-payout-actions.tsx`
- `apps/admin/src/app/admin/hak-edis/page.tsx`
- `tests/t154-a6-payout-automation.test.mjs` (16 test)
- `T154_A6_BUTUNLESIK_GELISTIRME_RAPORU.md` (bu rapor)

**Değişen**
- `apps/customer/src/lib/finance/marketplace/payout-contract.ts`: `attemptCount`, `merchantPayoutMinor`, geri çekilme tavanı.
- `payout-service.ts`: B2, B4, B5, B9.
- `payout-repository.ts`: `p_merchant_payout_minor` ve `payout_registration_busy`.
- `payout-queue.ts`: bütçe ve çalışma kaydı.
- `apps/admin/src/app/admin/layout.tsx`, `apps/admin/src/components/admin-dashboard-shell.tsx`: menü bağlantısı.
- `tests/t154-marketplace-payout.test.mjs`: A5-22 artık "yalnız A6 rotasına bağlı" kuralını doğruluyor.
- `tests/t151-db-alignment.test.mjs`: A6 bekleyen dosya olarak sayılıyor (109 dosya).

**Değişmeyenler**
- A5 migration dosyası (SHA-256 `00ecbded…cf57e`, test A6-16 doğruluyor), manifest ve geçmiş kayıtları.
- T100/T142 kodu ve `runT100Tick`.
- Önceden var olan 22 çalışma alanı girdisi, R1 dosyaları ve `supabase/hosted-test/archive/`.

## 5. Test sonuçları

**Yerel replika** (`hizmetpey-t151-t154a1-20261212`, ağ bağlantısız, TEST kataloğu, 18 migration)

| Test | Sonuç |
|---|---|
| A6 migration uygulama | Başarılı; öz denetim geçti |
| A6 SQL entegrasyon (A6-0…A6-7) | **Tümü geçti** (iki kez) |
| T143 / T144 / T145 SQL (A6 uygulanmışken) | `T143_A01_A16_SQL_PASS`, `T144_A01_A16_F1_F2_SQL_PASS`, `T145_SQL_REGRESSION_PASS` |
| A1 / A3 SQL (A6 uygulanmışken) | `T154_A1_INTEGRATION\|PASS`, `T154_A3_INTEGRATION\|PASS` |
| A5 SQL (A6 uygulanmışken) | S0–S6 senaryoları geçti. S7'deki bir yetki satırı A6'nın bilerek değiştirdiği eski `finalize_retrieve` imzasını sorguladığı için hata verdi. Repo dosyası değiştirilmeden, bu satırda yeni imzayı kullanan geçici bir kopyayla çalıştırıldı: `T154_A5_INTEGRATION\|PASS`. A6 TEST'e uygulandıktan sonra A5 paketindeki bu tek satırın güncellenmesi gerekecek. |
| Rollback | Başarılı. Sonrasında katalog parmak izi TEST ile birebir aynı (fn `6ec5cbed…/225`, con `9bf44a98…/647`, rel `2b3c5027…/318`, trg `ba5d9b6c…/104`). Yeniden uygulama ve rollback döngüsü de aynı sonucu verdi. |
| Rollback reddi | A6 verisi varken `T154_A6_ROLLBACK_REFUSED: A6 data exists` |
| A6 iki kez uygulama | Reddedildi |
| Son durum | Replika A6'sız ve TEST ile aynı. Yalnızca replikaya eklenen deneme satırı silindi. |

**Node testleri**
- `tests/t154-a6-payout-automation.test.mjs`: 16/16
- `tests/t154-marketplace-payout.test.mjs`: 26/26
- `tests/t151-db-alignment.test.mjs`: 10/10
- `npm test` (tam paket): 1459 geçti, 0 hata, 12 atlandı (§5.1).
- `tsc --noEmit`: customer ve admin, 0 hata.
- `eslint` (değişen dosyalar): 0 hata. Kaçışsız tek tırnak düzeltildi.

### 5.1 Tam `npm test`

- **1471 testin 1459'u geçti, 0 hata, 12 atlandı.** Çıkış kodu 0. A5 sonrası 1455 testti; A6 ile 16 test eklendi.
- **Atlanan 12 test:** T148/T149 paketlerine ait DB testleri (B5 doğrudan tahsilat referansı, A–F iade sonrası kapanış). Gerekli yerel konteyner kapalı olduğu için atlandılar ("isolated local container not available").
- A6 bu testlerin kapsadığı tablolara ve fonksiyonlara dokunmuyor. Aynı testler R1 hazırlığında konteyner açıkken 19/19 geçmişti; bu turda yeniden çalıştırılmadı.

**Yapılamayanlar**
- Gerçek iyzico Sandbox uçtan uca akışı: yetki kapsamı dışında.
- Next uygulamasında tarayıcıyla panel görünümü: TEST'te A6 olmadığı için sayfa veri alamaz. Tip ve lint denetimi yapıldı.

## 6. Kalan teknik riskler ve kullanıcı kararı gereken konular

1. **D7, hesap adları:** `marketplace_provider_receivable`, `technician_payable`, `platform_commission_revenue`, `iyzico_fee_expense`. Muhasebe planına uygunluğu onaylanmalı. Değişiklik gerekirse A6 TEST'e uygulanmadan önce yapılmalı.
2. **B1 eşiği:** Kullanıcı tarafından kabul edildi (§10).
3. **Zamanlayıcı sırrı:** Ayrı sır kullanılıyor (`T154_PAYOUT_CRON_SECRET` ve Vault'ta `hizmetpey_t154_cron_secret`). Mevcut `CRON_SECRET` kullanılmıyor.
4. **Vercel süre sınırı:** 60 sn destekleniyor (§10.3).
5. **İşlem ücretinin görünmemesi:** iyzico imzalı yanıtta `merchantPayoutAmount` döndürmezse ücret satırı yazılmaz ve uzlaştırma kaydı açılır. Gerçek Sandbox yanıtında bu alanın varlığı A6-7'de doğrulanmalı.
6. **Kayıt sonrası iade:** Onaylanmış bir hak edişten sonra iade olursa defterde ters kayıt yok. Ters kayıt ve uyuşmazlık bağlantısı kapsam dışında bırakıldı.
7. **A5 SQL paketi:** Düzeltildi (§10.2).
8. **Çalışan çakışması:** Çakışma koruması 90 sn'lik bir pencereye dayanıyor. `maxDuration` 60 sn'yi geçecek şekilde artırılırsa bu pencere de büyütülmeli.

## 7. TEST uygulaması için migration sırası

1. Ön kontrol (salt okunur):
   - TEST migration kayıtları 18, son kayıt `20261214100000`, `merchant_model=standard`.
   - A5 tabloları boş, wip `null`.
   - t151 guard'ın katı kipte `allowed` vermesi ve bekleyen tek dosyanın A6 olması.
2. Kapılı gönderim: `20261216100000_t154_a6_payout_automation.sql`, değiştirilmeden, tek işlem olarak. Gönderim A5'teki yöntemle mi yoksa Supabase MCP ile mi yapılacağı onayınıza bağlı. CLI geçici giriş rolü oluşturduğu için MCP öneriyorum.
3. Doğrulama (salt okunur):
   - Migration kayıtları 19.
   - Katalog parmak izi replikadaki A6 durumuyla aynı.
   - Öz denetim geçmiş, yetkiler doğru, cron kurulu değil.
   - `t154_payout_health().runtimeReady=false`.
4. Manifest kaydı: ayrı ve onaylı bir R2 benzeri commit; manifestte 19. kayıt.
5. Daha sonra, ayrı onaylarla: Vault anahtarları → Vercel Preview ortam değişkeni `T154_PAYOUT_CRON_SECRET` → `t154_install_payout_cron()` → gerçek Sandbox testi (A6-7).

## 8. A6-7 gerçek Sandbox çalışma sırası (onay sonrası)

1. `t154_a6_sandbox_readiness.sql` çalıştırılır; bütün `ok` alanları `true` olmalı.
2. `merchant_model=marketplace` ve `IYZICO_MARKETPLACE_ENABLED=true` yapılır (bayrak onayı gerekir).
3. Bir test hizmeti ödenir ve tamamlanır; tick ile kalem kaydı ve `item_update` yapılır.
4. **En az 24 saat beklenir** (kısaltılamaz). Ardından `item_approve` ve imzalı okuma yapılır; defterde 5 satır olmalı, ücretin görünüp görünmediği kontrol edilir.
5. Ek maliyet senaryosunda %100 usta payı doğrulanır.
6. Panelde uyarılar ve çalışma kayıtları kontrol edilir; rapor yazılır.

## 9. Kullanıcı onayı gereken işlemler

- A6 migration'ının TEST'e (`ysbaycbflopdmzwfhhnc`) uygulanması.
- Ardından manifest kayıt commit'i.
- Yerel A6 değişikliklerinin commit edilmesi (ve isteğe bağlı push).
- D7 hesap adları ve B1 eşiği kararları.
- Vault anahtarları, Vercel ortam değişkeni ve cron kurulumu.
- Marketplace bayrağı ve gerçek Sandbox testi.

## 10. TEST öncesi son düzeltmeler

### 10.1 B6/B7 ücret muhasebesi, iyzico belgeleriyle karşılaştırma

Kaynaklar: docs.iyzico.com, CF-Retrieve yanıt şeması (`itemTransactions`), pazaryeri ödeme şeması (İngilizce ve Türkçe) ve pazaryeri SSS sayfası. Belgelerde sayısal örnek yanıt yok; yalnızca alan tanımları var.

| Alan | Belgedeki anlamı | A6'daki kullanım |
|---|---|---|
| `merchantPayoutAmount` | Kalem için üye işyerine ödenecek tutar; ücret, komisyon **ve blokaj** düşülmüş | Yalnızca bilgi amaçlı saklanıyor (`observed_merchant_payout_minor`); **ücret hesabında kullanılmıyor** |
| `subMerchantPayoutAmount` | Alt üyeye ödenecek tutar | Değişmedi: onay kapısı bu tutarın `technician_minor` ile eşit olmasını istiyor |
| `iyziCommissionRateAmount` | iyzico işlem komisyonunun kaleme düşen payı | Ücretin birinci bileşeni |
| `iyziCommissionFee` | iyzico işlem (sabit) ücretinin kaleme düşen payı | Ücretin ikinci bileşeni |
| `blockageRateAmountMerchant` / `SubMerchant` | Risk blokajı; `blockageResolvedDate` sonrasında çözülüyor | Ayrı sütunlarda saklanıyor; **ücret sayılmıyor**, deftere yazılmıyor |
| `merchantCommissionRateAmount` | Üye işyerinin taksit/komisyon tutarı (bilgi amaçlı) | Kullanılmıyor |

**Hatanın nedeni ve düzeltme**
- **Önceki formül:** ücret = ödenen − usta payı − `merchantPayoutAmount`. `merchantPayoutAmount` blokajı da düştüğü için bu formül blokajı iyzico ücreti sayardı.
- **Yeni formül:** ücret = `iyziCommissionRateAmount + iyziCommissionFee`. İkisi de imzalı yanıtta açıkça yer almıyorsa ücret satırı yazılmıyor ve uzlaştırma uyarısı açılıyor.
- **%70/%30 dağılımı:** Ücret hesabında hiç kullanılmıyor. Test A6-12 `post_ledger` gövdesinde bunu statik olarak doğruluyor.

**Değişen yerler**
- migration: dört ek sütun; `finalize_retrieve` beş isteğe bağlı tutar alıyor; `post_ledger` yeni formülle çalışıyor.
- rollback: aynı değişiklikler ve yeni ret koşulu.
- `provider-contract.ts`, `iyzico-adapter.ts`: alanların okunması.
- `payout-contract.ts`, `payout-service.ts`, `payout-repository.ts`.
- Testler: SQL A6-4 (komisyon 275 + sabit ücret 25 = 300; blokaj 100 ücrete karışmıyor; `merchantPayoutAmount` 2600 yalnızca bilgi), A6-5 (komisyon tutarı var, sabit ücret yok → ücret görünmüyor sayılıyor); birim testleri A6-11, A6-12 ve yeni A6-17.

**Kalan belirsizlikler (Sandbox'ta doğrulanmalı)**
- Belgeler iki alanın toplamının "toplam iyzico ücreti" olduğunu açıkça yazmıyor; bu bir çıkarım.
- SSS'ye göre ücret "yeterli bakiyesi olan pazaryeri payından" düşülüyor.
- Alt üye blokajı uygulanırsa `subMerchantPayoutAmount`, `technician_minor`'dan küçük gelebilir. A5 onay kapısı bu durumda kaydı **engeller** (`wrong_amount` / uyuşmazlık); para hareketi olmaz, ama manuel inceleme gerekir. Bu A5 davranışı değiştirilmedi.
- Alan düzeyindeki değerlerin iyzico yanıt imzasının kapsamında olup olmadığı belgelerde yazmıyor. A5'teki usta payı alanı için de durum aynı.

### 10.2 A5 SQL regresyon uyumu

`supabase/tests/t154_a5_marketplace_payout_integration.sql` S7'deki yetki satırı imzadan bağımsız hale getirildi: istemci rolleri `t154_payout_finalize_retrieve`'in hiçbir sürümünü çağıramıyor, `service_role` çağırabiliyor. A5 migration dosyası değişmedi. Sonuç: A6 öncesinde `T154_A5_INTEGRATION|PASS`, A6 sonrasında `T154_A5_INTEGRATION|PASS`.

### 10.3 Vercel `maxDuration=60` (salt okunur)

- **Proje:** `teknik-o-customer`, Next.js, Node 24.x, bölge `iad1`.
- **Dağıtım:** Bu dalın `2bcd29d6` commit'i için alınan Preview dağıtımı `dpl_En66WCVp…` **READY** durumunda. Takma adı `teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app`, migration'daki onaylı adres kalıbına uyuyor.
- **Neden 60 sn destekleniyor:** Aynı dağıtımda `maxDuration=180` (`/api/chat`, `/api/diagnose`) ve `maxDuration=60` (`/api/mobile/v1/assessment`) kullanan rotalar derlenip yayına alınmış. Vercel, plan sınırını aşan değerle derlemeyi reddettiği için 60 sn bu planda destekleniyor.
- **Sonuç:** Tick bütçesi değiştirilmedi: 40 sn, en fazla 50 sn.
- **Doğrudan görülemeyen:** Plan adı ve Fluid Compute ayarı Vercel API'sinden okunamadı. Sonuç yukarıdaki derleme kanıtına dayanıyor.

### 10.4 Testler (yeniden)

| Test | Sonuç |
|---|---|
| T148/T149 (konteyner `hizmetpey-t145-final-20261210` açık) | **19/19**, 0 atlanan |
| Tam `npm test` | **1472/1472 geçti, 0 hata, 0 atlanan** |
| A6 birim testleri | 17/17 |
| Replikada A6 öncesi A5 SQL | PASS |
| Replikada A6 sonrası SQL (T143, T144, T145, A1, A3, A5, A6) | Hepsi PASS |
| Hazırlık sorgusu | Çalışıyor |
| Rollback sonrası katalog | TEST ile birebir aynı (`6ec5cbed…/225`, `9bf44a98…/647`, `2b3c5027…/318`, `ba5d9b6c…/104`) |
| `tsc` (customer, admin) | 0 hata |
| eslint | 0 hata; iki uyarı değişmemiş dosyalarda ve önceden var |

**TEST doğrulaması için beklenen A6 katalog parmak izi (replikada ölçüldü):** fn `15a482ea8b460ef74a234dd7c63ce392/239`, con `121353639ad9f5ab6daf0b569521a2b0/683`, rel `f09dd32b1c19ed3e4d3651f9484ad6ec/331`, trg `a3243437e0e8cc0938e046804d4b4083/108`.

Başlattığım iki konteyner yeniden durduruldu.

**Karar:** B1 için 5 deneme ve artan bekleme süresi kabul edildi; manuel inceleme koruması yerinde. §6'daki 2. madde kapandı.
