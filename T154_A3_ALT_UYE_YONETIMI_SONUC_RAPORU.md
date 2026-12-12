# T154 — A3 iyzico Alt Üye Yönetimi: Sonuç Raporu

- **Tarih:** 2026-12-12
- **Dal:** `codex/t112-native-mobile`
- **Başlangıç commit'i:** `96594292` (yerel ve uzak HEAD aynı)
- **Durum:** Yerel geliştirme tamamlandı.
  - Commit, push, merge ve deploy yapılmadı.
  - Migration hiçbir barındırılan veritabanına uygulanmadı.
  - Gerçek iyzico Sandbox çağrısı yapılmadı.

> **Önemli:** Sağlayıcıyla ilgili bütün sonuçlar sahte sağlayıcı veya sahte taşıma ile alındı. Veritabanı sonuçları yerel, ağsız TEST replikasından geliyor (`hizmetpey-t151-t154a1-20261212`). Bunların hiçbiri gerçek Sandbox başarısı değildir.

---

## 1. Kararlar ve izin listesi

### 1.1 Kullanıcı kararları (bu aşamada alındı)

| Konu | Karar |
|---|---|
| Veritabanı yazma yolu | Yazma RPC'lerini içeren yeni bir migration dosyası yazılacak. TEST'e uygulanmayacak; yalnızca yerel replikada denenecek. |
| Usta alt üye tipleri | Üç tipin tamamı: `PERSONAL`, `PRIVATE_COMPANY`, `LIMITED_OR_JOINT_STOCK_COMPANY` |
| Teknisyen API rotası | Eklenecek. Arayüz ekranları yapılmayacak. |
| Kişisel veri | Yalnızca son 4 hane ve durum tutulacak. |

### 1.2 Bulunan engel

A1'de `service_role` rolü `finance_submerchants` tablosunu yalnızca **okuyabiliyordu** ve tabloya yazan bir RPC yoktu. Bu nedenle yeni bir migration dosyası gerekti; bu kapsam dışı değişiklik için onay alındı.

### 1.3 Uygulanan izin listesi

| Durum | Dosya |
|---|---|
| Yeni | `supabase/migrations/20261213100000_t154_a3_submerchant_writers.sql` (uygulanmadı) |
| Yeni | `supabase/hosted-test/rollback/20261213100000_t154_a3_submerchant_writers.rollback.sql` |
| Yeni | `supabase/tests/t154_a3_submerchant_integration.sql` |
| Yeni | `apps/customer/src/lib/finance/marketplace/submerchant-contract.ts` |
| Yeni | `apps/customer/src/lib/finance/marketplace/submerchant-repository.ts` |
| Yeni | `apps/customer/src/lib/finance/marketplace/submerchant-service.ts` |
| Yeni | `apps/technician/src/app/api/technician/odeme-hesabi/route.ts` |
| Yeni | `tests/t154-submerchant.test.mjs` (14 test) |
| Yeni | Bu rapor |
| Değişti | `tests/t151-db-alignment.test.mjs`. Yalnızca bekleyen migration listesine A3 dosyası eklendi, test başlığı güncellendi. Bu değişiklik, yeni migration dosyasının doğrudan sonucudur; A1'de de aynısı yapılmıştı. |

Şunlara dokunulmadı:
- A2 dosyaları ve standart ödeme akışı;
- A1 migration'ı ve mevcut bütün migration'lar;
- önceden değiştirilmiş dosyalar: T152 raporları, `eas.json`, `tests/t146-live-sandbox/*`.

## 2. Mevcut sistemle entegrasyon noktaları

| Nokta | Kullanım |
|---|---|
| Teknisyen kimliği | `requireRole('technician')` ([operation-guard.ts](apps/technician/src/lib/operation-guard.ts)). `currentAccount()` hem web çerezli oturumu hem mobil oturumu (`mobileAccount()`) kapsıyor. Kullanıcı kimliği **yalnızca oturumdan** alınır, istek gövdesinden alınmaz. |
| Aktif teknisyen kontrolü | Veritabanında `stage10_active_role(user_id,'technician')`. A1 tetikleyicisi bunu kayıt anında, A3 ise aktivasyonda ve hak ediş kapısında kontrol eder. |
| Veri | A1 `finance_submerchants`: teknisyen başına ortam bazında tek satır (benzersiz indeks); `external_id` değiştirilemez; yalnızca `*_last4` alanları tutulur. |
| Sağlayıcı | A2 `IyzicoMarketplaceAdapter.submerchantCreate` ve `submerchantRetrieve`. İkisinin de yanıtı imzasız; sonuçları yalnızca `accepted_unverified` olabilir. |
| Bayraklar | `IYZICO_MARKETPLACE_ENABLED` (A2). DB çalışma zamanı ayarı `provider='iyzico'` olmalı ve ortam eşleşmeli. |
| Sonraki aşamalar | Hak ediş ataması (A5) ve dağıtım kapısı için `t154_submerchant_eligibility` ve `assertTechnicianPayoutEligible` |

## 3. Tasarım

### 3.1 Durum makinesi (veritabanı tetikleyicisi ile korunur)

```
draft ──(gönderim)──▶ submitted ──(detail eşleşti)──▶ active ──▶ needs_update | disabled
  ▲                     │  │                                        │
  └──(yerel ret,        │  └──▶ rejected | needs_update             ▼
      anahtar yokken)───┘        rejected | disabled ──▶ needs_update ──▶ submitted
```

- Son 4 hane yalnızca gönderim veya yeniden gönderim sırasında değişebilir.
- Anahtar yalnızca `submitted` durumunda yazılabilir. Yazıldıktan sonra A1 kuralıyla değiştirilemez.
- `last_verified_at` yalnızca `active` satırda güncellenir.
- Satır silme A1 tarafından zaten yasak.

### 3.2 Mükerrer koruma

- **Veritabanı:**
  - A1 benzersiz indeksleri: `(environment,user_id)` ve `(environment,external_id)`.
  - `reserve` RPC'si tekrar çağrıldığında aynı satırı döndürür.
  - `external_id` deterministiktir: teknisyen için `hp-tech-<uuid>`, platform için `hp-platform-<ortam>`.
- **Sağlayıcı:**
  - Satır, sağlayıcı çağrılmadan **önce** revizyon kontrollü olarak `submitted` durumuna alınır.
  - Revizyon yarışını kaybeden istek sağlayıcıyı hiç çağırmaz.
  - Testte 3 eşzamanlı istekten sağlayıcıya yalnızca 1 create gitti.
- **Create kuralı:** Create yalnızca `draft` durumundan gönderilir; bu durum o satır için daha önce hiçbir şey gönderilmediğini garanti eder. Diğer her şüphede detail sorgusu kullanılır, kör create yapılmaz.

### 3.3 Oluşturma, sorgulama, hata ve belirsiz sonuçların uzlaştırılması

| Sağlayıcı sonucu | Davranış |
|---|---|
| Create başarılı (anahtar geldi) | Anahtar kaydedilir → detail sorgusu yapılır → tam eşleşmede `active` |
| Create yerel ret (`declined`, sayısal olmayan kod; istek sunucudan çıkmadı) | Satır `draft` durumuna bırakılır (yalnızca anahtar yokken) ve hata döner. Yeniden denenebilir. |
| Create sağlayıcı reddi (sayısal kod) veya `unknown` | Satır `submitted` kalır, sonuç `pending` döner. Tekrar kayıt veya uzlaştırma create göndermez, detail sorgusu yapar. |
| Detail tam eşleşme (dış kimlik, tip, anahtar, IBAN son 4) | `active`, `last_verified_at` güncellenir, kanıt işlem kimliği kaydedilir |
| Detail uyuşmazlığı | `submitted` satır → `pending` (aktif olmaz). `active` satır → `needs_update`; hak ediş kapısı kapanır. |
| Detail `unknown` | Değişiklik yok |
| `needs_update`, anahtar var | `submerchant_update_not_supported`. iyzico güncelleme ucu (`PUT /onboarding/submerchant`) A2'de yok. |
| `needs_update`, anahtar yok | Önce gönderim yapılır, ardından detail sorgusu. Create gönderilmez. |
| `rejected` veya `disabled` | `submerchant_review_required`. Önce admin `needs_update` kararı vermeli. |

### 3.4 Platform alt üyesi (ayrı ve kontrollü)

- `registerPlatform(application, confirmExternalId)` ayrı bir servis yöntemidir.
- Çağıranın deterministik dış kimliği (`hp-platform-sandbox`) açık onay olarak tekrar yazması gerekir.
- Teknisyen rotası bu yönteme erişemez; bunu bir test denetliyor.
- Platform anahtarı hiçbir yanıtta dönmez.
- `platformReady()` pazaryeri kipinin fail-closed kapısıdır.
- A1 tetikleyicisi platform satırının hak ediş hedefi olmasını zaten reddediyor. A3 uygunluk tetikleyicisi de reddediyor.

### 3.5 Hak ediş uygunluk sözleşmesi

Kapı iki katmanlı:

- **Veritabanı (yeni tetikleyici `finance_payout_assignments_target_eligible`):**
  - Hak ediş ataması oluşturmak için hedef şunları sağlamalı: teknisyen rolü, `active` durum, anahtar mevcut, `last_verified_at` dolu, kullanıcı hâlâ aktif teknisyen.
  - Atamanın `updating` veya `approving` durumuna geçmesi için de aynı koşullar gerekir.
  - Replikada doğrulandı: aktif olmayan, kapatılmış, `needs_update` durumundaki ve hesabı pasifleştirilmiş teknisyene atama ve onay adımı reddediliyor.
- **Uygulama:**
  - `t154_submerchant_eligibility` RPC'si `{eligible, reason, submerchantId, lastVerifiedAt}` döndürür.
  - `assertTechnicianPayoutEligible(userId, verifiedAfter?)` uygun değilse 409 hatası verir.

### 3.6 Hassas veri

- Ham TCKN, IBAN, VKN, e-posta, telefon ve adres yalnızca doğrulanmış başvuru nesnesinde, tek bir sağlayıcı isteği süresince bellekte bulunur. Veritabanına, yanıta, hata mesajına ve loga yazılmaz.
  - **Sınır:** JavaScript'te belleği güvenle sıfırlamak mümkün değil; nesne yalnızca kapsam dışına çıkar.
- Doğrulama hata kodları gönderilen değeri tekrar etmez. Bunu testler denetliyor.
- İstemciye yalnızca şu alanlar döner: `registered`, `status`, `submerchantType`, `ibanLast4`, `identityLast4`, `verified`, `lastVerifiedAt`, `pending`. Anahtar, dış kimlik, iç kimlik ve kullanıcı kimliği dönmez.
- Veritabanı hataları sabit kodlara çevrilir; ham PostgreSQL mesajı, olası anahtar değerleri dahil, dışarı sızmaz.
- Servis, depo ve rota dosyalarında log çağrısı ve ortam değişkeni okuması yok. Bunu testler denetliyor.
- **Başvuru doğrulaması:**
  - TR IBAN: mod-97 kontrolü.
  - TCKN: resmi kontrol haneleri.
  - VKN: 10 hane.
  - GSM: `+905…` biçimi.
  - E-posta: biçim kontrolü.
  - Metin alanları: kontrol karakteri ve `<`/`>` reddi.
  - Beklenmeyen alan kabul edilmez. Örneğin gövdeden `userId` gönderilemez.

## 4. Migration (yalnızca yerel)

**İçerik:**
- 13 fonksiyonun tamamı `SECURITY DEFINER` ve `search_path=''` ile tanımlı.
- `EXECUTE` yalnızca `service_role` için. İç fonksiyonlar ve tetikleyici fonksiyonları hiçbir role açık değil.
- Tabloya doğrudan yazma yetkisi **verilmedi**; `service_role` yalnızca RPC üzerinden yazabiliyor.
- Mevcut tablo, kısıt, fonksiyon, tetikleyici ve yetkilerin hiçbiri değişmedi. `alter`, `drop` ve `create or replace` kullanılmadı.
- `merchant_model` değeri `standard` kalıyor; öz denetim bunu doğruluyor.

**RPC'ler:**
- Yazanlar: `reserve`, `mark_submitted`, `release`, `record_key`, `activate`, `set_status`.
- Okuyanlar: `get`, `eligibility`, `platform_submerchant_ready`.

**Geri alma:**
- Yalnızca A3 fonksiyonlarını ve tetikleyicilerini kaldırır; veri silmez.
- Pazaryeri açıksa veya hak ediş ataması varsa çalışmayı reddeder.

**Yerel replika döngüsü:**

| Adım | Sonuç |
|---|---|
| Uygula | PASS |
| `t154_a3_submerchant_integration.sql` | PASS (7 bölüm) |
| Geri al | PASS, kalıntı yok |
| Yeniden uygula | PASS |
| İkinci kez uygula | Beklendiği gibi reddedildi ("objects already exist") |
| Fixture verisi | Kalmadı (`finance_submerchants` 0 satır) |

## 5. Test sonuçları

### 5.1 Yeni birim testleri — `tests/t154-submerchant.test.mjs`: **14/14 PASS**

| # | Kapsam |
|---|---|
| A3-1 | Başvuru doğrulaması: 3 tip, tip bazlı zorunlu alanlar, IBAN, TCKN ve VKN; hata kodunda değer yankısı yok |
| A3-2 | İstemci görünümünde anahtar ve kimlik yok |
| A3-3 | Mutlu yol: create, anahtar, detail, `active`; sonuçta ve depoda kişisel veri yok; ikinci istekte sağlayıcı çağrısı yok |
| A3-4 | 3 eşzamanlı istekte tek create; tip değiştirilemez |
| A3-5 | Belirsiz create: kör create yok; detail ile kesinleşme; uygunluk sağlanıyor |
| A3-6 | Yerel ret satırı `draft`'a bırakıyor; sağlayıcı kodlu ret bırakılmıyor |
| A3-7 | Pazaryeri kapalı: DB'ye yazılmıyor, sağlayıcı çağrılmıyor; canlı ortam reddediliyor |
| A3-8 | 6 detail uyuşmazlığı aktivasyonu engelliyor; aktif satır `needs_update` oluyor; güncelleme ucu yok |
| A3-9 | İnceleme kararları, revizyon koruması, uygunluk sözleşmesi, bayat doğrulama |
| A3-10 | Platform: açık onay, ayrı yöntem, rotadan erişim yok, anahtar dönmüyor |
| A3-11 | Gerçek A2 adaptörü ve sahte taşımayla T153 biçimli uçtan uca akış; ham veri yok |
| A3-12 | Supabase deposu: RPC adları ve argümanları; ham DB hatası sızmıyor |
| A3-13 | Migration statik denetimi: yalnızca ekleme, yetkiler, `search_path`, geri alma |
| A3-14 | Rota statik denetimi: oturumdan kimlik, gövde sınırı, log yok, `no-store` |

**Mutasyon kontrolü** (kod geçici olarak bozuldu, sonra birebir geri yüklendi; `cmp` ile doğrulandı):

| Bozma | Sonuç |
|---|---|
| `submitted` durumunda yeniden create | 1 test düştü |
| Sağlayıcı reddinde satırı bırakma | 1 test düştü |
| Tip kontrolünü atlama | 1 test düştü |
| IBAN kontrol hanesini kaldırma | 1 test düştü |
| `submitted` kilidini kaldırma | 8 test düştü |

### 5.2 Veritabanı (yerel replika, A3 uygulanmış)

| Paket | Sonuç |
|---|---|
| `t154_a3_submerchant_integration.sql` | **PASS** |
| `t143_direct_charge_integration.sql` | **PASS** |
| `t144_direct_charge_settlement_integration.sql` | **PASS** |
| `t145_finance_reconciliation_integration.sql` | **PASS** |
| `t142_finance_cron_integration.sql` | **FAIL**: "T143 additional PRE_AUTH is forbidden". **A3'ten önce de vardı**; T151, T152 ve A1 raporlarında belgeli. |
| `t154_a1_marketplace_foundation_integration.sql` (A3 sonrasında) | **PASS** (`A1_PLUS_A3`). İlk sürümde 127. satırda bilinçli olarak reddediliyordu; düzeltmesi §5.5'te. |

### 5.3 Tam paket — `npm test`

**1410/1410 PASS**, 0 fail, 0 skipped (çıkış kodu 0, yaklaşık 315 sn). Önceki taban 1396 testti; artış yeni 14 A3 testinden geliyor. Değişen tek mevcut test dosyası `t151-db-alignment` (bekleyen listesi). Paket koşarken A3 test dosyasında yalnızca kullanılmayan parametre adları temizlendi (lint); ardından A3 testleri ayrıca 14/14 geçti.

### 5.4 Statik kontroller

- `tsc --noEmit`, müşteri uygulaması: **0 hata**
- `tsc --noEmit`, teknisyen uygulaması: **0 hata**
- `eslint` (A3 dosyaları ve değişen test): **0 hata, 0 uyarı**

### 5.5 Düzeltme: A1 entegrasyon testi A3 sonrasında (kullanıcı onayıyla, 2026-12-12)

**Sorun:**
- A1 testinin 126–127. satırları, `needs_update` durumundaki satırı doğrudan `active` yapıp revizyonun 3 olduğunu doğruluyordu.
- A3 durum koruması bu kısayolu bilinçli olarak reddediyor: işaretlenmiş bir satır önce yeniden gönderilmeli, sonra yeniden doğrulanmalı.

**Çözüm:**
- Yalnızca `supabase/tests/t154_a1_marketplace_foundation_integration.sql` değişti.
- Üretim kodu, A1 ve A3 migration'ları ve A3 durum koruması **değişmedi**. Hiçbir kontrol atlanmıyor veya gevşetilmiyor.

Test, veritabanındaki durumu `to_regprocedure('public.t154_guard_submerchant_status()')` ile tespit edip o duruma ait kuralları doğruluyor:

| Durum | Doğrulanan |
|---|---|
| Ortak | `needs_update` güncellemesi revizyonu 2 yapar |
| Yalnızca A1 (TEST'teki tarihsel durum) | Doğrudan `active` geçişi kabul edilir ve revizyon 3 olur. Bu, özgün A1 doğrulamasının aynısıdır. |
| A1 + A3 | Doğrudan `active` geçişi "transition needs_update -> active refused" hatasıyla **reddedilir**. Reddedilen işlem satırı değiştirmez (`needs_update/2`). Geçerli yol `submitted` → `active` (`last_verified_at` yenilenerek) izlenir ve sonuç `active/4` olur. |

Sonuç satırı hangi durumda çalıştığını gösteriyor: `T154_A1_INTEGRATION|PASS|A1_ONLY` veya `|A1_PLUS_A3`.

**Çalıştırma kanıtı** (yerel ağsız replika `hizmetpey-t151-t154a1-20261212`; TEST'e dokunulmadı):

| Adım | Durum | Sonuç |
|---|---|---|
| 1 | A1 + A3 (güncel) | A1 testi `PASS / A1_PLUS_A3`; A3 testi `PASS` |
| 2 | A3, geri alma betiğiyle kaldırıldı → yalnızca A1 | A1 testi `PASS / A1_ONLY`. A3 testi beklendiği gibi çalışmayı reddetti ("Refusing … with A3"). |
| 3 | A3 yeniden uygulandı → A1 + A3 | A1 testi `PASS / A1_PLUS_A3`; A3 testi `PASS` |
| Son durum | — | Fixture satırı kalmadı (`finance_submerchants` ve `finance_payment_items` 0 satır). Replika `merchant_model=standard`. |

**Güncel replikada (A1 + A3) çalışması gereken bütün SQL paketleri:**

| Paket | Sonuç |
|---|---|
| `t154_a1_marketplace_foundation_integration.sql` | **PASS** (`A1_PLUS_A3`) |
| `t154_a3_submerchant_integration.sql` | **PASS** |
| `t143_direct_charge_integration.sql` | **PASS** |
| `t144_direct_charge_settlement_integration.sql` | **PASS** |
| `t145_finance_reconciliation_integration.sql` | **PASS** |

**Önceden bilinen T142 uyumsuzluğu (ayrı tutuluyor):**
- `t142_finance_cron_integration.sql` **FAIL** veriyor: "T143 additional PRE_AUTH is forbidden".
- Bu, T143'ün ek PRE_AUTH yasağının T142 senaryosuyla çakışmasından kaynaklanıyor. A1'den ve A3'ten bağımsız; T151, T152 ve A1 raporlarında aynı hata belgelenmiş.
- `t142_finance_concurrency.mjs` iki bağlantılı ayrı bir T142 denetim konteyneri gerektiriyor; bu aşamada çalıştırılmadı.

**Yeniden çalıştırılan kontroller:**

| Kontrol | Sonuç |
|---|---|
| `npm test` | **1410/1410 PASS**, 0 fail, 0 skipped (çıkış kodu 0, yaklaşık 256 sn) |
| `tsc --noEmit` (müşteri ve teknisyen uygulamaları) | **0 hata** |
| `eslint` (`apps/customer/src/lib/finance` klasörünün tamamı, A3 rotası, A2/A3 testleri, `t151` testi) | **0 hata**. 2 uyarı var: `iyzico-operation-store.ts:65` ve `iyzico-stage12-actions.ts:92`. Bu dosyalar en son `29192965` (T143–T145) commit'inde değişti; A2/A3'te dokunulmadı. Uyarılar kontrol kapsamı genişletildiği için göründü. |

## 6. Güvenlik riskleri ve açık konular

| # | Risk veya konu | Durum |
|---|---|---|
| 1 | **Alt üye yanıtları imzasız.** Aktivasyon imzasız bir detail yanıtına dayanıyor. Güven, A2'nin sabitlenmiş ve yönlendirmesi kapalı Sandbox TLS taşımasından ve dış kimlik, tip, anahtar ve IBAN son 4 eşleşmesinden geliyor. | Plan §8.7 ile uyumlu. iyzico'nun bunu yazılı olarak teyit etmesi gerekiyor (T153 soruları). |
| 2 | **Şirket tipleri Sandbox'ta denenmedi.** `PRIVATE_COMPANY` ve `LIMITED_OR_JOINT_STOCK_COMPANY` alanları T153'teki belge analizine dayanıyor. `PRIVATE_COMPANY` için TCKN zorunlu tutulmadı, çünkü kanıt bunu söylemiyor. | A7'de veya ayrı onaylı bir Sandbox koşusunda doğrulanmalı |
| 3 | **IBAN kayıtta zorunlu tutuldu.** iyzico kayıtta isteğe bağlı bırakıyor, ancak ödeme onayından önce zorunlu kılıyor. A3 kayıtları ödeme almak için yapıldığından IBAN zorunlu. | Ürün tarafının teyidi önerilir |
| 4 | **Usta bilgisi güncellemesi yok.** `PUT /onboarding/submerchant` A2 taşıma izin listesinde yok. Anahtarı olan bir `needs_update` satırı şu anda güncellenemiyor. | A2'ye ek ve ayrı onay gerekir |
| 5 | **Doğrulama tazeliği kararı yok.** "Son doğrulama ne kadar eski olabilir?" sorusu karar bekliyor. `verifiedAfter` arayüzü hazır, varsayılan değer yok. | Ürün kararı |
| 6 | **Dağıtım kapısı bağlanmadı.** Pazaryeri kipinde alt üyesi olmayan ustaya iş dağıtılmaması plan §6.3 madde 5'te hâlâ açık bir karar. Sözleşme (`eligibility`) hazır ama dağıtım koduna bağlanmadı. | Karar ve A4/A5 |
| 7 | **`needs_update` durumunda anahtarsız satır.** Daha önce gönderilmiş ama sonucu belirsiz kalmış bir create varsa, detail sorgusu bulunamadı kodu döndürdüğünde satır `pending` kalır. iyzico'nun "bulunamadı" hata kodu bilinmediği için otomatik yeniden create yapılmaz. | Admin müdahalesi gerekir; iyzico kodu öğrenilmeli |
| 8 | **Kişisel verinin bellekte kalması.** JavaScript'te bellek güvenle sıfırlanamaz. | Kabul edilen sınır |
| 9 | **Platform satırının canlıdaki tipi bilinmiyor.** | iyzico yazılı cevabı bekleniyor |
| 10 | **Kişisel veri saklama politikası.** Son 4 hane modeli uygulandı. Hukuki saklama süresi ve aydınlatma metni gibi KVKK konuları bu aşamada ele alınmadı. | Hukuk kararı |

## 7. Sonraki aşamalara kalan işler

| Aşama | Kalan iş |
|---|---|
| A3 devamı / UI | Usta web ve mobil ödeme hesabı ekranları; admin inceleme ekranı ve rotası (`reviewTechnician` hazır); platform kaydı için operatör aracı (`registerPlatform` hazır) |
| TEST uygulaması | A3 migration'ının ön kontrolü ve TEST'e uygulanması (ayrı onay). Ardından T151 manifest kaydı ve bekleyen listesinin güncellenmesi. |
| A2 eki | `PUT /onboarding/submerchant` (güncelleme) için taşıma ve adaptör desteği |
| A4 | PRE_AUTH sepetinde platform anahtarı; `platformReady()` kapısının bağlanması |
| A5 | Atama oluşturmadan önce `assertTechnicianPayoutEligible`; DB uygunluk tetikleyicisi zaten etkin. D5/D6 ve ek ücretin %100 kuralı için DB değişikliği (A2 raporundaki bağımlılık). |
| Periyodik doğrulama | `reverifyTechnician` için zamanlanmış çalıştırma (cron) ve tazelik kararı |
| A7 | Gerçek Sandbox'ta alt üye kaydı: PERSONAL ve şirket tipleri, T29 |

## 8. Değişen dosyalar (commit edilmedi)

```
M  tests/t151-db-alignment.test.mjs
M  supabase/tests/t154_a1_marketplace_foundation_integration.sql   (§5.5 düzeltmesi)
?? apps/customer/src/lib/finance/marketplace/submerchant-contract.ts
?? apps/customer/src/lib/finance/marketplace/submerchant-repository.ts
?? apps/customer/src/lib/finance/marketplace/submerchant-service.ts
?? apps/technician/src/app/api/technician/odeme-hesabi/route.ts
?? supabase/migrations/20261213100000_t154_a3_submerchant_writers.sql
?? supabase/hosted-test/rollback/20261213100000_t154_a3_submerchant_writers.rollback.sql
?? supabase/tests/t154_a3_submerchant_integration.sql
?? tests/t154-submerchant.test.mjs
?? T154_A3_ALT_UYE_YONETIMI_SONUC_RAPORU.md
```

A3 burada durduruldu. Commit, TEST uygulaması veya A4 için ayrı onay bekleniyor.
