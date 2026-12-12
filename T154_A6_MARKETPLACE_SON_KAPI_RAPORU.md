# T154 A6 — Marketplace TEST Açılışı Öncesi Son Kapı

- **Tarih:** 2026-12-12, 22:46–22:48 UTC
- **Kapsam:** Yalnızca okuma yapıldı.
- **Yapılmayanlar:** Git, Supabase ve Vercel değişikliği; ödeme; Marketplace etkinleştirmesi.

**Karar: AÇILIŞA HAZIR.** Koşullar 4. ve 6. bölümde.

## 1. Alt üyelik uygunluğu — BAŞARILI

| | Platform | Test teknisyeni |
|---|---|---|
| Durum | `active`, anahtar kayıtlı | `active`, anahtar kayıtlı |
| Doğrulama | `sm-detail-…` (22:32 UTC) | `sm-detail-…` (22:44 UTC) |
| Uygunluk | `t154_platform_submerchant_ready('sandbox')=true` | `eligible=true`, aktif teknisyen rolü |

**Not:** İki kayıtta da aynı kurgusal Sandbox IBAN'ı (son 4 hanesi 2315) kullanıldı. Onay kapısı IBAN'a değil alt üye anahtarına baktığı için sorun yaratmıyor. Canlıda gerçek ve farklı IBAN'lar olacak.

## 2. Customer Preview bağlantısı — BAŞARILI

- **Supabase:** Dala özel `NEXT_PUBLIC_SUPABASE_URL` TEST'i gösteriyor; bu daha önce doğrulandı.
- **iyzico:** Sandbox API ve gizli anahtarı tüm Preview'larda tanımlı. Dalda `IYZICO_BASE_URL` yok, bu yüzden varsayılan Sandbox adresi kullanılıyor. Kod Sandbox dışı adresleri ve `sandbox-` öneki olmayan anahtarları reddediyor.
- **Dal değerleri:** `T100_SIMULATION_ONLY=false`, `STAGE12_IYZICO_SANDBOX_ENABLED=true`, `T100_IYZICO_EXECUTION_ENABLED=true`. Customer gerçek Sandbox ödemesi yapabiliyor; T153 standart testleri de böyle yapılmıştı.
- **Eksik:** `IYZICO_MARKETPLACE_ENABLED` customer'da yok. Açılışın ilk adımı bu değişkeni eklemek.

## 3. Açılışta cron'un başlatabileceği işlemler

- **Kurulu işler:** T100 finans tick'i ve T154 hak ediş tick'i, ikisi de dakikada bir çalışıyor.
- **T154'ün son durumu:** son çalışma 22:48, hata 0. Model `standard` olduğu için kuyruk şu an `null` dönüyor; ne çalışma kaydı ne HTTP isteği oluşuyor.

Model `marketplace` olduktan sonra:
- **Her dakika istek:** Kuyruk bir çalışma kaydı açar ve Preview rotasına `Bearer` başlıklı tek bir istek gönderir. Adres yalnızca onaylı customer Preview kalıbına izin veriyor.
- **Rota kapısı:** Rota yalnızca `IYZICO_MARKETPLACE_ENABLED=true` ise çalışır; değilse `disabled` döner, iyzico'ya istek gitmez.
- **Kayıt aşaması:** Yalnızca **pazaryeri sepetiyle yakalanmış** ödemeler için iyzico'dan imzalı okuma yapılır (`item_retrieve`). Eski kayıt taraması **0** satır döndü: 6 yakalanmış ödemenin hepsi standart modelden ve sahte sağlayıcıya ait. Bu yüzden açılışta otomatik işlenecek eski kayıt yok.
- **Atama aşaması:** Kayıtlı bir kalem için hak ediş planlanır.
  - Kalem teknisyene taşınır (`item_update`): hizmette %70, ek maliyette %100.
  - Onay (`item_approve`) en erken, doğrulanmış tamamlanmadan 24 saat sonra verilir.
  - Yanlış teknisyen, yanlış tutar, mükerrer onay ve belirsiz yanıtlarda işlem durur.
- **Banka transferi:** Tick banka transferi başlatmaz. Onay ile para transferi ayrı kavramlar.
- **Sınırlar (A6):** 40 saniyelik süre bütçesi, tick çakışma kilidi, denemeler arasında artan bekleme ve 5 denemeden sonra manuel inceleme.

## 4. Geçişin kesin sırası

1. **Ön kontrol (salt okunur):** `wip=null`, alt üyelikler aktif, eski kayıt taraması 0.
2. **Customer Preview değişkeni:** `IYZICO_MARKETPLACE_ENABLED=true`, yalnızca `teknik-o-customer` ve `codex/t112-native-mobile` için. Ardından yalnızca customer Preview yeniden derlenir. Model hâlâ `standard` olduğu için hiçbir davranış değişmez.
3. **Doğrulama:** Yeni dağıtım READY olmalı, yanlış anahtarlı tick isteği `403` almalı, standart ödeme yolu değişmemiş olmalı.
4. **Model geçişi:** `finance_runtime_config.merchant_model='marketplace'`. Bu tek bir UPDATE; değişiklik tetikleyicisi `wip` doluysa geçişi reddeder ve geçmiş tablosuna kayıt yazar.
5. **Açılış sonrası doğrulama:** `runtime_ready=true`. İlk tick çalışması `succeeded` olmalı ve iyzico çağrısı 0 olmalı; işlenecek kayıt yok. Bu çalışma, doğru anahtarla uçtan uca isteği de ilk kez kanıtlar.

**Neden bu sıra?** Model önce değiştirilirse, değişken gelene kadar veritabanı `marketplace` derken yeni ödemeler standart sepetle yapılır. Böyle ödemeler hak ediş taramasına girmez ama kayıt tutarsızlığı oluşur. Değişkeni önce eklemek tamamen etkisiz bir adım.

**Riskler**
- **R1 – Geri dönüş kilidi (en önemlisi):** Açık bir pazaryeri ödemesi varken model `standard`'a döndürülemez; tetikleyici bunu reddeder. Bu tasarım gereği. Test sırasında geri dönüş, değişkeni kaldırmakla yapılır.
- **R2 – Preview yenilenmesi:** Dala yapılan yeni bir push Preview'ı yeniden derler. Değişkenler korunur ve dal adresi aynı kalır, ama derleme hatası olursa tick isteği başarısız olur. Bu durum kuyruğu bozmaz, sonraki çalışmada tekrar denenir.
- **R3 – 24 saat:** Hak ediş onayı en az 24 saat sürecek. Bu sürede iki cron çalışmaya devam eder.
- **R4 – Sağlayıcı alanı:** `merchantPayoutAmount` ve iyzico ücret alanlarının gerçek yanıtta gelip gelmediği ilk ödemede görülecek. Alan eksikse uzlaştırma uyarısı açılır, tahmin yapılmaz.

**Geri dönüş planı**
- **Açık ödeme yoksa:** Önce model `standard`'a döndürülür. Ardından customer değişkeni kaldırılır ve Preview yeniden derlenir.
- **Açık ödeme varsa:** Customer değişkeni kaldırılıp Preview yeniden derlenir. Yeni ödemeler standart sepetle yapılır; tick `disabled` döner ve hak ediş işlemi yapılmaz. Bekleyen kalem iyzico'da onaysız kalır, para çıkmaz. Ödeme tamamlanınca model `standard`'a döndürülür.
- **Zamanlayıcıyı tamamen durdurmak için:** `cron.unschedule('hizmetpey-t154-payout-tick')`.

## 5. İlk güvenli Sandbox ödeme senaryosu

**S1 — Ek maliyetsiz tek hizmet, küçük tutar (örnek 100,00 TRY)**
1. Test müşterisi customer Preview'da talep oluşturur. Test teknisyeni teklif verir, müşteri kabul eder.
2. **PRE_AUTH:** Sepet kalemi platform alt üyesine, `subMerchantPrice=0.00` ile oluşturulur. Kart bilgisini müşteri kendisi girer. Bu adresler test ortamı olarak işaretli olmadığı için kart ve şifreyi ben giremem.
3. Teknisyen işi tamamlar, T100 tick ödemeyi yakalar (POST_AUTH).
4. **A6 tick, kayıt:** İmzalı `item_retrieve` yapılır; ödeme kalemi ve planlı atama oluşur.
5. **Teknisyene taşıma:** `item_update` ile teknisyen anahtarı ve 70,00 TRY yazılır. HizmetPey'in payı 30,00 TRY olur.
6. **24 saat sonra:** `item_approve` gönderilir, onay defter kayıtlarına yazılır, iyzico ücreti imzalı alanlardan kaydedilir.

**Beklenen:**
- Yönetici panelinde kalemler sırasıyla planlı, güncellendi ve onaylandı durumlarından geçer.
- Uyarı yok, mükerrer işlem yok.
- Defter dengeli: teknisyen alacağı 70,00, komisyon 30,00, iyzico ücreti ayrı.

**Sonraki senaryolar:** S2 (onaylı ek maliyet, %100 teknisyen) ve diğer ret senaryoları, S1 başarılı olduktan sonra.

## 6. Git kalıcılık riski

**Commit edilmemiş dosyalar:**
- `platform-submerchant-operator.ts` ve `scripts/t154-platform-submerchant.mjs`.
- `tests/t154-submerchant-onboarding.test.mjs` ve `.replica.mjs`.
- Bu turun raporları.

| Risk | Etki | Öneri |
|---|---|---|
| Çalışma etkisi | **Yok.** Preview'lar bu dosyaları kullanmıyor; tick, ödeme ve kayıt rotaları commit `003e0572` içinde. | — |
| Denetlenebilirlik | Canlı platform kaydı, depoda olmayan bir kodla yapıldı. Dosyalar kaybolursa kaydın nasıl yapıldığı yeniden kurulamaz. | 4 dosya ve raporun açılıştan önce commit edilmesi |
| Tek kopya denetim kaydı | `output/t154-submerchant/platform-audit.jsonl` git dışında ve tek kopya. | Yedek klasörüne ikinci bir kopya |
| Regresyon koruması | TS-1…TS-3 testleri commit edilmezse technician tarafındaki iyzico yolu kilidi CI'da korunmaz. | Commit |
| Vercel değişiklikleri | Technician değişkenleri Git'te değil. | Bu raporda ve alt üye raporunda belgelendi |

**Değerlendirme:** Açılışı engellemiyor, ama açılıştan **önce** commit edilmesini öneriyorum.
