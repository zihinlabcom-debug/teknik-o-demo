# T154 A6 — Marketplace Açılış Öncesi Son Kontrol

- **Tarih:** 2026-12-12, 21:55–21:59 UTC
- **Yöntem:** Yalnızca okuma. TEST sorguları `begin transaction read only … rollback` içinde çalıştırıldı. Vercel ortam değişkenlerinin yalnızca adları ve kapsamları okundu; şifreli veya gizli değerler çözülmedi.
- **Yapılmayanlar:** Ödeme, provizyon, tahsilat, hak ediş, iade veya alt üye kaydı başlatılmadı. Bayrak, cron, Vault, Git, Vercel ve Supabase ayarları değiştirilmedi.

## 1. `t154_a6_sandbox_readiness.sql`

| `ok` alanı | Değer |
|---|---|
| a6 | true |
| sandboxOnly | true (`iyzico / sandbox / sandboxEnabled=true`) |
| noWorkInProgress | true |
| vault | true (adres ve anahtar kayıtlı) |
| **platformSubmerchant** | **false**: Sandbox'ta etkin platform alt üyesi yok |
| **technicianSubmerchant** | **false**: etkin teknisyen alt üyesi 0 |

Diğer alanlar: `payoutCronInstalled=true`, `t100CronInstalled=true`, `openMarketplaceIssues=0`. `health` sayaçlarının hepsi 0, `runtimeReady=false`. `finance_submerchants` tablosu tamamen boş.

## 2. iyzico Sandbox pazaryeri yetkisi, alt üyeler ve ön provizyon

| Kontrol | Sonuç | Kanıt / not |
|---|---|---|
| Sandbox hesabında pazaryeri yetkisi | **BAŞARILI** | T153'te (2026-12-11) gerçek Sandbox'ta alt üye oluşturma, platform alt üyesiyle `subMerchantPrice=0` PRE_AUTH, POST_AUTH sonrası `PUT /payment/item` ile teknisyene atama ve `item/approve` başarılı oldu. Bu turda yeni iyzico çağrısı yapılmadı. |
| Ön provizyon akışının kodla uyumu | **BAŞARILI** | A4 sepeti PRE_AUTH'ta platform alt üyesini `subMerchantPrice=0.00` ile kullanıyor; platform veya teknisyen alt üyesi yoksa iyzico çağrısından önce reddediyor (`marketplace_platform_unavailable` / `marketplace_technician_unverified`). Bu T153 bulgusuyla aynı. |
| **Platform alt üyesi** | **HATALI (engel)** | Kayıt yok. Üstelik `SubmerchantService.registerPlatform()` fonksiyonunu çağıran hiçbir rota, betik veya yönetici işlemi yok; yalnızca birim testleri çağırıyor. T153'teki alt üyeler bağımsız bir deney betiğiyle oluşturuldu ve veritabanında yok. Marketplace açılırsa ilk müşteri ödemesi provizyondan önce reddedilir. |
| **Teknisyen alt üyesi** | **HATALI (engel)** | Kayıt yok. Kayıt rotası technician uygulamasında (`/api/technician/odeme-hesabi`), ama technician Preview'da (`codex/t112-native-mobile`) `T100_SIMULATION_ONLY=true`. Bu ayarla hem iyzico istemcisi (`iyzico_simulation_only`) hem pazaryeri bayrağı reddediliyor, yani teknisyen bu Preview'dan alt üye kaydı yapamaz. Bu dalda technician uygulamasında `IYZICO_MARKETPLACE_ENABLED` de yok. |

## 3. Customer Preview → TEST, iyzico → yalnızca Sandbox

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Customer Preview TEST'e bağlı | **BAŞARILI** | Dala özel `NEXT_PUBLIC_SUPABASE_URL` = `https://ysbaycbflo…` (TEST), `APP_ENV=staging`. Production kapsamlı değişken yok. |
| iyzico yalnızca Sandbox | **BAŞARILI** | Dalda `IYZICO_BASE_URL` tanımlı değil; kod varsayılan olarak `https://sandbox-api.iyzipay.com` kullanıyor ve başka hiçbir adresi kabul etmiyor. Anahtarlar `sandbox-` önekiyle zorunlu tutuluyor. `IYZICO_SANDBOX_API_KEY` ve `IYZICO_SANDBOX_SECRET_KEY` tüm Preview dallarında Secret olarak tanımlı. `T100_SIMULATION_ONLY=false`, `T100_IYZICO_EXECUTION_ENABLED=true`. |
| Pazaryeri bayrağı | Kapalı (beklenen) | Customer'da `IYZICO_MARKETPLACE_ENABLED` yok. Açılış adımında eklenmesi gerekiyor. |

## 4. A6 cron bağlantısı

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Doğru Preview adresi | **BAŞARILI** | Vault adresi `…customer-git-codex-t112-native-mobile…/api/internal/t154/payout-tick` ile birebir aynı. Dal takma adı `dpl_G9chom9X…` dağıtımını gösteriyor. |
| Anahtar ve koruma | **BAŞARILI** | Vault anahtar özeti değişmedi; rota yanlış anahtara `403` veriyor. |
| Çalışma durumu | **BAŞARILI** | 8 çalışmanın hepsi `succeeded`; son çalışma 21:58. Marketplace kapalı olduğu için T154 çalışma kaydı 0, HTTP isteği yok. |

## 5. Açılışta otomatik işlenebilecek eski kayıt

**BAŞARILI.** Böyle bir kayıt yok.
- **Ödeme niyetleri:** 11 niyet var (6 `captured`, 4 `voided`, 1 `authorization_failed`). Yakalanmış 6 niyetin hepsi `provider=fake` ve standart model döneminde oluşturulmuş. Kayıt taraması yalnızca `iyzico` sağlayıcılı ve pazaryeri döneminde oluşturulmuş niyetleri alıyor, bu yüzden bunlar asla aday olmaz: `t154_payout_registration_scan()` = 0.
- **Diğer kayıtlar:** Açık uzlaştırma kaydı 0, açık iyzico işlemi 0. 10 finalization'ın hepsi `verified`. Ödeme kalemi, hak ediş ataması ve pazaryeri işlemi 0.
- **Finans verisi:** Toplu md5 `e86448238f0623b3543ef19787f39389`, önceki ölçümlerle aynı.

## 6. Açılış sonrası test senaryoları ve beklenen sonuçlar

| # | Senaryo | Beklenen |
|---|---|---|
| S1 | Platform alt üyesi kaydı (operatör) | iyzico `success` + `subMerchantKey`; detay okumasıyla doğrulanır ve kayıt `active` olur. Hazırlık betiğinde `platformSubmerchant=true`. |
| S2 | Teknisyen alt üyesi kaydı | `active`; anahtar hiçbir yanıtta dönmez. Hatalı IBAN veya kimlikte kayıt reddedilir ya da `needs_update` olur. |
| S3 | Model geçişi `standard → marketplace` | Kilit `null` olduğu için kabul edilir; geçmiş tablosuna kayıt düşer. Açık iş varken geçiş reddedilir. |
| S4 | Müşteri ödemesi (PRE_AUTH, test kartı) | Platform alt üyesine `subMerchantPrice=0.00` ile provizyon. Alt üye yoksa iyzico çağrısından önce ret. |
| S5 | Hizmet tamamlama ve POST_AUTH | Tahsilat başarılı; niyet `captured`. Cron'un sonraki çalışmasında ödeme kalemi kaydedilir (imzalı `item_retrieve`). |
| S6 | Teknisyene atama | %70 hizmet payı ve %100 ek ücret teknisyene; `PUT /payment/item` yanıtı imzalı okumayla doğrulanır. |
| S7 | 24 saat kuralı | 24 saat dolmadan onay denenmez; cron yalnızca kaydı izler. |
| S8 | Onay | 24 saat sonra `item/approve`; deftere usta alacağı, komisyon ve iyzico ücreti (`iyziCommissionRateAmount + iyziCommissionFee`) dengeli yazılır. Ücret alanı yoksa uzlaştırma uyarısı açılır, tahmin yapılmaz. |
| S9 | Yanlış teknisyen veya tutar | Onay kapısı `wrong_technician` / `wrong_amount` ile durur; para hareketi olmaz, uzlaştırma kaydı açılır. |
| S10 | Mükerrer onay / `5223` | İkinci onay engellenir; `5223` için imzalı detay okuması yapılır, kanıt yoksa kayıt incelemeye alınır. |
| S11 | Zaman aşımı veya belirsiz yanıt | İşlem `unknown` kalır, kanıtsız başarı veya başarısızlık yazılmaz; 2 dakikalık sahiplik süresi dolunca yeniden okunur. |
| S12 | Paralel tick | İkinci çalışma `tick_overlap` ile atlanır; çifte onay olmaz. |
| S13 | Yönetici paneli | Kayıtlar, ücretler, uyarılar ve çalışma geçmişi görünür; müdahaleler gerekçe ister ve denetim kaydı bırakır. |

Gerçek Sandbox akışının tamamı, kısaltılamayan 24 saat kuralı nedeniyle en az 24 saat sürer.

## Karar

### **HAZIR DEĞİL**

A6 altyapısı (migration, cron, Vault, Preview, korumalar) hazır ve eski kayıt riski yok. Ancak iki zorunlu ön koşul eksik:

1. **Platform alt üyesi yok ve kaydedecek bir giriş noktası yok.** Gereken: `registerPlatform()` için operatöre özel, tek seferlik bir betik veya yönetici işlemi (küçük bir geliştirme). Ardından onaylı tek bir Sandbox `POST /onboarding/submerchant` çağrısı.
2. **Teknisyen alt üyesi yok; technician Preview'da kayıt yapılamıyor.** Gereken: technician projesinin `codex/t112-native-mobile` Preview ortamında `T100_SIMULATION_ONLY=false` ve `IYZICO_MARKETPLACE_ENABLED=true`, sonra technician Preview'ın yeniden derlenmesi. Ardından test teknisyeninin uygulamadan alt üye kaydı yapması. Not: `T100_SIMULATION_ONLY=false`, technician uygulamasında başka iyzico yollarını da açabilir; etkisi ayrıca incelenmeli.

Bu iki adım tamamlanıp hazırlık betiğindeki bütün `ok` alanları `true` olduğunda açılış için sıralama şu olur: customer'a `IYZICO_MARKETPLACE_ENABLED=true` eklenir, Preview yeniden derlenir, ardından model `marketplace` yapılır. Her adım ayrı onay gerektirir.
