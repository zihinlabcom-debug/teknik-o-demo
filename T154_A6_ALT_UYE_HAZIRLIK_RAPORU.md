# T154 A6 — Marketplace Alt Üye İşyeri Hazırlığı

- **Tarih:** 2026-12-13
- **Kapsam:** Yalnızca yerel geliştirme ve testler.
- **Yapılmayanlar:** iyzico çağrısı; Supabase TEST, Staging veya Production'a yazma; Vercel değişkeni değişikliği; Marketplace, cron veya Vault işlemi; commit ya da push.

## 1. Platform alt üyesi: operatör kayıt işlemi

**Yeni dosyalar**
- `apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts`: karar mantığı. Mevcut `SubmerchantService.registerPlatform()` ve `reconcilePlatform()` fonksiyonlarını kullanıyor; yeni mimari yok.
- `scripts/t154-platform-submerchant.mjs`: yalnızca bağımlılıkları bağlayan ince operatör betiği.

**Komutlar**

| Komut | Ne yapar | iyzico çağrısı |
|---|---|---|
| `preflight` / `status` | Platform kaydını ve `platformReady` durumunu okur | yok |
| `register --application <dosya> --confirm hp-platform-sandbox` | Kayıt yoksa (veya serbest bırakılmış bir taslak varsa) tek bir oluşturma isteği ve ardından detay doğrulaması yapar | 1 oluşturma + 1 okuma |
| `reconcile` | Gönderilmiş kaydı iyzico'dan okuyarak doğrular; **asla yeniden oluşturmaz** | yalnız okuma |

**Güvenlik kuralları**
- **Hedef sabit:** `NEXT_PUBLIC_SUPABASE_URL` tam olarak TEST adresi olmalı ve `T154_OPERATOR_PROJECT_REF=ysbaycbflopdmzwfhhnc` ile ayrıca onaylanmalı. Production, eski Staging ve sondaki `/` gibi farklı biçimler bile herhangi bir ağ isteğinden önce reddediliyor. iyzico yalnızca Sandbox (mevcut A2 kuralı).
- **Açık onay:** `--confirm hp-platform-sandbox` olmadan rezervasyon da sağlayıcı çağrısı da yapılmaz.
- **Mükerrer kayıt yok:**
  - Kayıt aktifse `already_active` döner, iyzico çağrılmaz.
  - Kayıt `submitted` ya da `needs_update` durumundaysa `register` reddedilir (`platform_reconcile_required`) ve yalnızca `reconcile` çalıştırılabilir.
  - Eşzamanlı çalıştırmaları A3'ün revizyon kontrolü çözüyor; iyzico'ya tek oluşturma isteği gider.
- **Belirsiz sonuç:** Kayıt `submitted` kalır. Sonraki adım yalnızca detay okumasıdır; yeni oluşturma isteği gönderilmez.
- **Denetim:** Her komut `output/t154-submerchant/platform-audit.jsonl` dosyasına (git dışı, 0600) başlangıç, bitiş, ret ve hata kayıtları yazar. Kayıtlarda proje, ortam, sonuç kodu, durum, revizyon ve iyzico çağrı sayıları bulunur.
- **Gizlilik:** Başvuru verisi, alt üye anahtarı ve kimlik bilgileri çıktıya veya denetim dosyasına yazılmaz. Başvuru dosyası depo içindeyse yalnızca `output/` altında kabul edilir. Betik `.env` dosyası okumaz; değerleri yalnızca operatörün kabuğundan alır.
- **Bayrak:** `IYZICO_MARKETPLACE_ENABLED=true` yalnızca o komut süreci içindir. Hiçbir dağıtımı ve veritabanındaki modeli değiştirmez; model `standard` kalır. A3 veritabanı fonksiyonları kayda standart modelde izin veriyor.

## 2. Teknisyen alt üyesi: `T100_SIMULATION_ONLY=false` etki analizi

Technician uygulamasında iyzico'ya ulaşabilen bütün yollar incelendi:

| Yol | `T100_SIMULATION_ONLY=false` ile durum |
|---|---|
| `/api/technician/odeme-hesabi` (alt üye kaydı) | **Açılır.** Bunun için `IYZICO_MARKETPLACE_ENABLED=true` da gerekir. Teknisyen kimliği oturumdan alınır; port yalnızca `submerchantCreate` ve `submerchantRetrieve` sunar. |
| İş tamamlamada tahsilat (`iyzico-job-capture.ts`) | **Kapalı kalır.** Yardımcı fonksiyonlar hiçbir rotadan çağrılmıyor (yalnızca import ediliyor). Ayrıca `assertIyzicoStage12Environment`, `STAGE12_IYZICO_SANDBOX_ENABLED=true` istiyor; bu değer technician'da `false`. |
| Stage12 ödeme, tahsilat, iade, iptal (`IyzicoStage12Server`) | **Kapalı kalır.** Her işlem `repository.assertEnabled` → `assertIyzicoStage12Enabled` kapısından geçiyor; `STAGE12_IYZICO_SANDBOX_ENABLED=false` ve `T100_IYZICO_EXECUTION_ENABLED=false`. |
| `/api/t83-sandbox-check` | **Kapalı kalır.** Rota eski Staging adresine sabitlenmiş; TEST'te `404` veriyor. |
| Müşteri tarafındaki `mobile-*` sandbox yardımcıları | Technician uygulaması bunları import etmiyor. |

**Sonuç:** Değişiklik tek başına başka bir ödeme, tahsilat veya iade yolunu açmıyor; bu yollar ikinci bir bağımsız kapıyla kapalı kalıyor. Daha dar bir çözüm, paylaşılan iyzico taşıma katmanındaki genel simülasyon kilidine istisna eklemeyi gerektirirdi; bu, mevcut güvenlik kuralını zayıflatacağı için seçilmedi. Rota kodu değişmedi. Bunun yerine bu durumu kilitleyen regresyon testleri eklendi (TS-1…TS-3): technician'da iyzico'ya ulaşan dosya kümesi değişirse ya da tahsilat yardımcısı bir rotadan çağrılırsa test kırılır.

**Planlanan technician Preview ortamı** (`codex/t112-native-mobile`):
- Değişecekler: `T100_SIMULATION_ONLY=false`, yeni `IYZICO_MARKETPLACE_ENABLED=true`.
- Aynen kalacaklar: `STAGE12_IYZICO_SANDBOX_ENABLED=false`, `T100_IYZICO_EXECUTION_ENABLED=false`, `STAGE12_FAKE_FINANCE_ENABLED=false`.

**Not:** Technician web veya mobil uygulamasında bu rotayı çağıran bir ekran yok. Kayıt, giriş yapmış test teknisyeninin oturumuyla API'ye doğrudan gönderilecek. Yeni ekran kapsam dışı bırakıldı.

## 3. Testler

| Test | Sonuç |
|---|---|
| `tests/t154-submerchant-onboarding.test.mjs` (yeni; birim, güvenlik, CLI) | **16/16 geçti** |
| `tests/t154-submerchant-onboarding.replica.mjs` (yeni; ağsız yerel replika, gerçek A3 fonksiyonları, sahte sağlayıcı) | **10/10 geçti** (iki ayrı temiz kopyada) |
| `npm test` (tam regresyon) | **1477 geçti, 0 hata, 12 atlandı** (toplam 1489). Atlanan 12 test önceki turlarda da atlanan T148/T149 paketleri; gereken yerel konteyner kapalı olduğu için çalışmadı. Bu değişiklik o paketlerin kapsadığı koda dokunmuyor; son çalıştırmalarında 19/19 geçmişlerdi. |
| `tsc --noEmit` (customer, technician) | 0 hata |
| eslint (yeni dosyalar) | 0 hata |

**Birim / güvenlik / CLI (OP-1…OP-13, TS-1…TS-3):**
- **Ortam kapısı:** Production, Staging ve eğik çizgi eklenmiş adres ile proje onayının, sunucu anahtarının, simülasyon ve bayrak koşullarının eksik olduğu durumlar reddediliyor.
- **Salt okunur komutlar:** preflight ve status iyzico'yu çağırmıyor, veritabanına yazmıyor.
- **register:** Onay şartı ve tek oluşturma isteği doğrulandı. Aktifken iyzico çağrısı yapılmıyor.
- **Belirsiz yanıt:** `register` reddediliyor ve `reconcile` yalnızca okuyor. Detay okuması da belirsizse hiçbir şey değişmiyor.
- **Diğer senaryolar:** eşzamanlı çalıştırmada tek oluşturma isteği; yerel retten sonra taslağa dönüş; uyuşmazlıkta aktif olmama; bayrak kapalı veya başvuru geçersizken rezervasyon yapılmaması; veritabanı hatasında `failed` denetim kaydı.
- **CLI:** Gerçek alt süreçte ağa çıkmadan ret ve doğru hata kodu üretiliyor; çıktıda gizli veya kişisel veri yok.
- **Statik denetimler:** `.env` okuma yok, `console.log` yok, denetim dosyası `output/` altında.
- **Technician:** planlanan ortamda alt üye yolu açık, Stage12 kapalı; iyzico'ya ulaşan dosya kümesi sabit; rota kuralları yerinde.

**Replika (R0…R9)**, TEST kopyası, `--network none`:
- **Hazırlık:** Kopya TEST ile aynı çalışma ayarlarına (`iyzico/sandbox/standard`) getirildi.
- **Yetki:** `anon` ve `authenticated` rezervasyon yapamıyor.
- **Platform akışı:**
  - Eşzamanlı iki `register` ve belirsiz yanıt: tek oluşturma isteği, kayıt `submitted`.
  - Yeniden `register` reddedildi.
  - Belirsiz `reconcile` hiçbir şeyi değiştirmedi; uyumlu `reconcile` kaydı gerçek fonksiyonlarla `active` yaptı (anahtar, `last_verified_at`, `sm-detail-…` kanıtı, IBAN son 4 hanesi).
  - Aktifken `register` iyzico'yu çağırmadı; tek satır kaldı.
- **Teknisyen akışı:** Gerçek bir aktif teknisyenle `registerTechnician` kaydı `active` yaptı ve `eligibility=true` döndü. İkinci kayıt iyzico'yu çağırmadı. Bayrak kapalıyken `marketplace_disabled` ile reddedildi, iyzico çağrısı yapılmadı.
- **Sızıntı ve yan etki:** Denetim kayıtlarında anahtar veya başvuru verisi yok. Model `standard` kaldı; ödeme kalemi ve atama sayısı 0.
- **Temizlik:** Kopya konteyner ve imaj silindi; asıl replika dokunulmadan duruyor.

## 4. Gerçek Sandbox uygulama sırası (onay sonrası)

**Platform**
1. **Başvuru dosyası:** Operatör platform başvurusunu hazırlar. Sandbox için kurgusal değerler kullanılır, T153'teki gibi. Dosya depo dışında ya da `output/t154-submerchant/` altında durur.
2. **Kabuk değişkenleri:** Operatör kendi kabuğunda şunları ayarlar: `NEXT_PUBLIC_SUPABASE_URL` (TEST), `T154_OPERATOR_PROJECT_REF`, TEST `SUPABASE_SERVICE_ROLE_KEY`, `IYZICO_SANDBOX_API_KEY` / `IYZICO_SANDBOX_SECRET_KEY`, ve yalnızca bu süreç için `IYZICO_MARKETPLACE_ENABLED=true`. Vercel'deki Secret değerler geri okunamadığı için anahtarlar iyzico Sandbox ve Supabase panellerinden alınmalı. Kimlik bilgilerini ben girmeyeceğim; bu adımı operatör yapar.
3. **`preflight`:** `not_registered` beklenir. Ardından TEST'te salt okunur kontrol yapılır: platform kaydı yok, runtime `iyzico/sandbox/standard`.
4. **`register … --confirm hp-platform-sandbox`:** `active` ve `providerCalls={create:1,detail:1}` beklenir. Sonuç `pending` olursa yeniden `register` çalıştırılmaz; yalnızca `reconcile` yapılır.
5. **Doğrulama:** `status`, hazırlık betiğinde `platformSubmerchant=true` ve denetim dosyası kontrol edilir.

**Teknisyen**
6. **Vercel:** Technician Preview'da (yalnızca `codex/t112-native-mobile`) `T100_SIMULATION_ONLY=false` ve `IYZICO_MARKETPLACE_ENABLED=true` ayarlanır, ardından yalnızca technician Preview yeniden derlenir.
7. **Kapı kontrolü:** Oturumsuz `/api/technician/odeme-hesabi` isteği `401/403`, `/api/t83-sandbox-check` `404` vermeli.
8. **Kayıt:** Test teknisyeni tarayıcı panelinde kendisi giriş yapar. Kurgusal Sandbox başvurusu bu oturumla `POST /api/technician/odeme-hesabi` (`action:"register"`) olarak gönderilir. `active` beklenir; `pending` gelirse yalnızca `action:"reconcile"` gönderilir.
9. **Doğrulama:** Hazırlık betiğinde `technicianSubmerchant=true` olmalı; eligibility kontrol edilir; model `standard` ve Marketplace kapalı kalmalı.

**Geri dönüş:**
- Technician değişkenleri eski değerlerine döndürülüp Preview yeniden derlenir.
- Alt üye kayıtları silinmez; gerekirse mevcut durum geçişiyle `disabled` yapılır.

## 5. Değişen dosyalar (commit edilmedi)

- Yeni: `apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts`
- Yeni: `scripts/t154-platform-submerchant.mjs`
- Yeni: `tests/t154-submerchant-onboarding.test.mjs`
- Yeni: `tests/t154-submerchant-onboarding.replica.mjs`
- Yeni: `T154_A6_ALT_UYE_HAZIRLIK_RAPORU.md`
- Mevcut hiçbir kod dosyası değişmedi.

## 6. Gerçek Sandbox uygulaması (2026-12-12, 22:31–22:44 UTC)

### Platform alt üyesi (operatör kendi terminalinden)
- Kullanıcı `preflight` ve `register` komutlarını kendi PowerShell oturumunda çalıştırdı; kimlik bilgileri ajan tarafından görülmedi.
- Denetim kaydı: `preflight` → `not_registered`; `register` → `active`, iyzico çağrısı `{create:1, detail:1}`.
- TEST: `hp-platform-sandbox`, `PERSONAL`, `active`, anahtar kayıtlı, `sm-detail-…` kanıtı, `platformReady=true`. Yeniden oluşturulmadı.
- Başvuru kurgusal; T153'te Sandbox'ın kabul ettiği örnek değerlerle hazırlandı. Kimlik numarası, TCKN sağlaması doğru bir kurgusal değerle değiştirildi.

### Technician Preview (yalnızca `teknik-o-technician`, `codex/t112-native-mobile`)
- `T100_SIMULATION_ONLY=false` (değer güncellendi), `IYZICO_MARKETPLACE_ENABLED=true` (yeni). `STAGE12_IYZICO_SANDBOX_ENABLED`, `T100_IYZICO_EXECUTION_ENABLED` ve `STAGE12_FAKE_FINANCE_ENABLED` değişmedi, üçü de `false`. Production kapsamlı değişken eklenmedi.
- Yeniden derleme: `dpl_3vUdNP1Krw3RZdj7RSWBAwip4c7D` (READY, target preview, commit `003e0572`). Dal takma adı bu dağıtıma geçti.
- Kapılar: oturumsuz `GET/POST /api/technician/odeme-hesabi` → `401`; `/api/t83-sandbox-check` → `404`.

### Teknisyen alt üyesi
- Test teknisyeni tarayıcı panelinde kendisi giriş yaptı. Ajan önce durumu okudu (`not_registered`), sonra kurgusal başvuruyu bu oturumla bir kez gönderdi (`action:"register"`).
- Yanıt: `outcome=active`, `verified=true`, `PERSONAL`, IBAN son 4 hanesi `2315`.
- TEST: teknisyen satırı `active`, anahtar kayıtlı, `sm-detail-…` kanıtı, kullanıcı aktif teknisyen; `t154_submerchant_eligibility` → `eligible=true`.

### Son durum
- Hazırlık betiğindeki `ok` alanlarının hepsi `true`: a6, sandboxOnly, noWorkInProgress, platformSubmerchant, technicianSubmerchant, vault.
- Model `standard`, `runtime_ready=false`, Marketplace kapalı. A5/A6 tabloları 0 satır; cron hatası 0.
- Finans toplu md5 değeri `e86448238f0623b3543ef19787f39389`, değişmedi.
- Ödeme, provizyon, tahsilat, hak ediş veya iade başlatılmadı.

### Açık konu
- Technician Preview'da `T100_SIMULATION_ONLY=false` ve `IYZICO_MARKETPLACE_ENABLED=true` duruyor. Stage12 kapıları kapalı olduğu için ödeme yolları açılmıyor.
- Alt üye kaydı bittiği için geri almak isterseniz eski değerlere dönülüp Preview yeniden derlenebilir. Marketplace testinde teknisyen tarafı ek kayıt veya yeniden doğrulama gerektirirse bu değerler yine lazım olur. Karar sizin.
