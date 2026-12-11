# T154 — A2 İyzico Pazaryeri Sağlayıcı Katmanı: Sonuç Raporu

- **Tarih:** 2026-12-12
- **Dal:** `codex/t112-native-mobile`
- **Başlangıç commit'i:** `e453d03a` (HEAD ve `origin` aynı)
- **Durum:** Yerel geliştirme tamamlandı. **Commit, push, merge ve deploy yapılmadı.**
- **Dokunulmayanlar:** TEST, Staging ve Production veritabanları. Gerçek iyzico Sandbox çağrısı yapılmadı.

> **Önemli:** Bu rapordaki bütün sonuçlar **sahte taşıma** (fake fetch ve fake transport) ile alındı. Bunlar gerçek Sandbox başarısı değildir. Gerçek Sandbox doğrulaması A7'de, ayrı onayla yapılacak.

---

## 1. Başlangıç doğrulaması

| Kontrol | Sonuç |
|---|---|
| HEAD | `e453d03aad1c26eefd0159431e484a5bab34d91c`, `origin/codex/t112-native-mobile` ile aynı |
| Çalışma alanı | Yalnızca önceden var olan ve dokunulmayan dosyalar vardı: T152 raporları, `eas.json`, `tests/t146-live-sandbox/*`, T142–T153 raporları. A2 değişikliği yoktu. |
| İzin listesi kaynağı | `T154_FARK_ANALIZI_VE_KONTROLLU_GELISTIRME_PLANI.md` §3 "A2 Sağlayıcı" satırı ve §5.1 A2 kabul kriterleri |

## 2. İzin listesi ve kullanım

| Plandaki A2 dosyası | Değişti mi? |
|---|---|
| `apps/customer/src/lib/finance/provider-contract.ts` | Evet (+51, yalnızca ekleme) |
| `iyzico/iyzico-types.ts` | Evet (+72, yalnızca ekleme) |
| `iyzico/iyzico-transport.ts` | Evet (+33 / −5) |
| `iyzico/iyzico-client.ts` | Evet (+42 / −1; değişen tek satır import satırı) |
| `iyzico/iyzico-adapter.ts` | Evet (+368 / −4; değişen satırlar yalnızca import satırları) |
| `iyzico/iyzico-operation-fingerprint.ts` | Evet (+31 / −1; değişen tek satır import satırı) |
| `iyzico/iyzico-sanitizer.ts` | Evet (+8 / −1; hassas anahtar listesi genişletildi) |
| `iyzico/iyzico-config-contract.ts` (pazaryeri bayrağı) | Evet (+17, yalnızca ekleme) |
| `iyzico/iyzico-operation-manager.ts` | **Hayır** (gerekçe §6'da) |
| `iyzico/supabase-iyzico-operation-store.ts` | **Hayır** (gerekçe §6'da) |
| sahte sağlayıcı `sandbox-*.ts` | **Hayır**: standart arayüz değişmediği için uyum değişikliği gerekmedi |
| **Yeni** `tests/t154-marketplace-provider.test.mjs` | Evet (463 satır, 17 test) |
| **Yeni** bu rapor | Evet |

- İzin listesi dışında **hiçbir** dosya değişmedi.
- Satır sonları mevcut dosyalarla aynı tutuldu (CRLF).

## 3. Eklenen API işlemleri

| İşlem | HTTP | Uç nokta | İmzalı yanıt? | Başarı sonucu |
|---|---|---|---|---|
| `item_update` | **PUT** | `/payment/item` | Hayır | `accepted_unverified` (kesin değil) |
| `item_approve` | POST | `/payment/iyzipos/item/approve` | Hayır | `accepted_unverified` (kesin değil) |
| `submerchant_create` | POST | `/onboarding/submerchant` | Hayır | `accepted_unverified` |
| `submerchant_retrieve` | POST | `/onboarding/submerchant/detail` | Hayır | `accepted_unverified` |
| `item_retrieve` | POST | `/payment/detail` (mevcut uç nokta) | **Evet** | `verified` (kalem listesiyle birlikte) |

İstek gövdeleri T153'te gerçekten çalışan çağrılarla aynı alanları kullanır. Örneğin `item_update` yalnızca `locale`, `conversationId`, `paymentTransactionId`, `subMerchantKey` ve `subMerchantPrice` gönderir.

### 3.1 Yeni tipler ve yardımcılar

- **Tipler** (`iyzico-types.ts`):
  - `IyzicoMarketplaceBasketItem`: `subMerchantKey` ve `subMerchantPrice` alanlarını taşır.
  - Girdi tipleri: `IyzicoItemUpdateInput`, `IyzicoItemApproveInput`, `IyzicoSubmerchantCreateInput`, `IyzicoSubmerchantRetrieveInput`, `IyzicoItemRetrieveInput`.
  - `IyzicoPreApprovalEvidence`: onay öncesi doğrulama kanıtı.
- **Sözleşme** (`provider-contract.ts`):
  - `MarketplaceProviderOperation`, `MarketplaceProviderOutcome` (`accepted_unverified | verified | declined | unknown`).
  - `MarketplaceItemState`: tutarlar BigInt kuruş olarak tutulur.
  - `MarketplaceProviderResult` ve `MarketplaceProviderAdapter` arayüzü.
- **Taşıma** (`iyzico-transport.ts`):
  - `IYZICO_MARKETPLACE_ENDPOINTS`.
  - `isAllowedIyzicoRoute(method, path, marketplace)`: yöntem × yol kararını verir.
  - `IyzicoHttpTransport.put()`.
  - İsteğe bağlı 4. kurucu parametresi `marketplace`. Varsayılanı kapalıdır.
- **İstemci** (`iyzico-client.ts`): `IyzicoMarketplaceClient` ve `IyzicoMarketplaceTransportLike`. Mevcut `IyzicoClient` aynen duruyor.
- **Adaptör** (`iyzico-adapter.ts`):
  - `IyzicoMarketplaceAdapter`, `verifyMarketplaceItem`, `parseIyzicoItemTransactions`.
  - `assertIyzicoMarketplaceInput`, `assertMarketplaceBasketItem`.
  - `marketplaceTechnicianShareMinor` ve `minorUnitsToTryAmount`.
  - Sabitler: `MARKETPLACE_PAYOUT_HOLD_MS` (24 saat), `MARKETPLACE_EVIDENCE_MAX_AGE_MS` (10 dakika), `IYZICO_ITEM_STATUS`.
- **Parmak izi:** `fingerprintIyzicoMarketplaceOperation`, ayrı sürüm etiketiyle (`iyzico-marketplace-v1`).
- **Maskeleme:** `maskSubMerchantKey` geri döndürülemez bir kısaltma üretir: `[SM:<sha256 ilk 10 hane>]`.
- **Bayrak:** `parseIyzicoMarketplaceConfig(env)` ve `IYZICO_MARKETPLACE_DISABLED`.

## 4. Güvenlik tasarımı (T153 kanıtına dayalı)

1. **Pazaryeri varsayılan olarak kapalı.** İki kat koruma var:
   - **Ortam bayrağı:** `IYZICO_MARKETPLACE_ENABLED` yalnızca tam `true` değerinde açılır. Geçersiz değer hata verir. Simülasyon kipinde bayrak açılamaz.
   - **Taşıma:** Pazaryeri uç noktaları, bayrak açık değilse **ağ çağrısı yapılmadan** reddedilir (`sandbox_endpoint_denied`).
   - **Adaptör:** Kapalı kipte `marketplace_disabled` döner ve hiçbir çağrı yapılmaz.
   - Üretim fabrikası (`iyzico-stage12-factory.ts`) **değişmedi**. Taşıma hâlâ bayraksız kuruluyor. Bunu bir test denetliyor.
2. **PUT yalnızca `/payment/item` için.**
   - Standart yollar yalnızca POST kabul eder; davranışları değişmedi.
   - `POST /payment/item`, `PUT approve` ve benzeri bütün çapraz kombinasyonlar reddedilir.
   - PUT isteği de aynı IYZWSv2 imza kuralıyla imzalanır (randomKey + yol + gövde). Yönlendirme kapalıdır (`redirect:'error'`).
3. **İmzasız yanıt kesin kanıt sayılmaz.**
   - Güncelleme, onay ve alt üye yanıtları en fazla `accepted_unverified` olur. Sonuçta `signatureVerified:false` yazar.
   - Yanıttaki değerler istekle eşleşmezse (`paymentTransactionId`, `subMerchantKey`, `subMerchantPrice`) sonuç `unknown` olur.
4. **Kesinleştirme yalnızca imzalı `item_retrieve` ile yapılır.** Bunun için:
   - ödeme düzeyindeki HMAC doğrulanmalı;
   - `conversationId`, `paymentId` ve `basketId` eşleşmeli;
   - `price` yetkilendirilen tutara, `paidPrice` tahsil edilen tutara eşit olmalı;
   - `paymentStatus=SUCCESS`, `fraudStatus=1` ve faz geçerli olmalı.

   Kalem alanları ödeme imzasının kapsamında değildir. Bu yüzden `verifyMarketplaceItem` kalem alanlarını ayrıca karşılaştırır:
   - doğru `paymentTransactionId`, tek eşleşme;
   - doğru alt üye;
   - doğru `subMerchantPrice`;
   - doğru payout tutarı;
   - `transactionStatus`: onay öncesi 1, onay sonrası 2;
   - faz `POST_AUTH` veya `AUTH`.

   Kısmi tahsilatta beklenen payout verilmezse sonuç `payout_unverifiable` olur ve onayı **engeller**.
5. **Onay kapısı** (`item_approve`, ağ çağrısından önce):
   - Hizmet tamamlanmasından en az **24 saat** geçmiş olmalı. Sınır testlerle doğrulandı: 1 ms eksik ret, tam 24 saat kabul.
   - Kanıt yalnızca `verifyMarketplaceItem` tarafından üretilmiş olabilir. Bunu bir WeakSet kaydı sağlar; elle yazılmış nesne kabul edilmez.
   - Kanıt onay öncesi aşamaya ait olmalı ve aynı `paymentTransactionId` için üretilmiş olmalı.
   - Kanıt en fazla **10 dakika** eski olmalı.
   - Açık şikâyet tek başına onayı engellemez. Bu karara uygun olarak adaptör şikâyet durumuna bakmıyor; karar A5 kuyruğunda verilecek.
6. **Hata sınıflandırması:**
   - **5225** (PRE_AUTH sırasında güncelleme) ve **5223** (onaydan sonra güncelleme veya onay): kesin `declined`.
   - **5077**, **5250** ve diğer bütün hatalar: `unknown`.
   - HTTP 5xx: `unknown` ve yeniden denenebilir.
   - `conversationId` uyuşmazlığı ve güvenilmeyen taşıma: `unknown`.
   - Ağa gitmeden yapılan yerel retler `declined` olur ve hiçbir şey gönderilmez. Bu retler: girdi doğrulaması, bayrak, 24 saat kapısı, kanıt.
   - Gönderildikten sonra oluşan her hata `unknown` kalır (zaman aşımı dahil, yeniden denenebilir). `unknown` sonuç körü körüne tekrar gönderilmez; `item_retrieve` ile uzlaştırılır.
7. **Kişisel veri:**
   - Alt üye sonuçlarında ham IBAN, TCKN, e-posta ve telefon yoktur; yalnızca son 4 hane döner.
   - Loglarda `subMerchantKey`, `iban`, `gsm`, `tax`, `contact` ve `legalCompany` anahtarları her zaman düşürülür.
   - Parmak izine kişisel veri ve ham alt üye anahtarı girmez; anahtarın yalnızca SHA-256 değeri girer.
8. **Para hesabı:**
   - Tamamen BigInt kuruş kullanılır.
   - Ana hizmet: `(t×7000+5000)/10000`, yani `half_up_technician`. Bu formül A1'deki `finance_marketplace_split` ve PG `round()` ile aynı sonucu verir; 0..200.000 aralığının tamamı testle doğrulandı.
   - Ek ücret: %100 teknisyen.
   - iyzico ücreti teknisyen payından düşülmez.

## 5. Mevcut finans sistemine etkisi

| Bileşen | Etki |
|---|---|
| Standart akış (authorize, direct charge, capture, cancel, refund, retrieve) | **Değişmedi.** `IyzicoSandboxAdapter`, `IyzicoClient`, `assertIyzicoOperationInput` ve `normalizeSigned` aynen duruyor. Mevcut testler düzenlenmeden geçti. |
| Taşıma `post()` | Aynı kontroller, aynı imza ve aynı hata eşlemesi. Tek fark: yol kontrolü `isAllowedIyzicoRoute('POST', …)` üzerinden yapılıyor. Standart yollar için sonuç birebir aynı. |
| Operasyon defteri (`finance_iyzico_operations`), claim ve lease, T145 çift tahsilat çiti | **Dokunulmadı.** Yeni işlemler deftere yazılmıyor (§6). |
| Yanıt imza doğrulaması (`iyzico-response-signature.ts`) | **Değişmedi.** `item_retrieve` mevcut `retrieve` alan listesini kullanıyor. |
| Sanitizer | Hassas anahtar listesi genişledi. Güvenli anahtar listesi aynı kaldı; mevcut log çıktısı değişmedi. |
| Veritabanı | Yeni migration yok. TEST, Staging ve Production'a bağlantı kurulmadı. |

## 6. Bilinçli olarak yapılmayanlar ve sonraki aşamalara bağımlılıklar

- **Operasyon defterine kayıt (A5'e bağlı):**
  - T143 kısıtı `finance_iyzico_operations.operation` değerlerini sınırlıyor. Bu yüzden yeni işlemler DB'ye yazılamaz.
  - Gerekenler: plan D5 (yeni işlem değerleri, `assignment_id`) ve D6 (claim kapıları).
  - Bu nedenle `iyzico-operation-manager.ts` ve `supabase-iyzico-operation-store.ts` değiştirilmedi.
  - A2 bunun yerine parmak izini, sonuç sözleşmesini ve uzlaştırma doğrulayıcısını sağlıyor.
- **Ek ücretin %100 teknisyen kuralı DB'de yok:**
  - A1 politikası ve payout tetikleyicisi `paid_minor` üzerinde yalnızca 70/30'u zorunlu kılıyor.
  - Ek ücret içeren ödemelerin atama satırı için A5'te ek bir migration gerekiyor. Uygulama tarafındaki yardımcı (`marketplaceTechnicianShareMinor`) hazır.
- **Komisyon yardımcısının yeri:** Plan A2 için ayrı bir dosya öngörmediğinden yardımcı `iyzico-adapter.ts` içinde. A5'te `marketplace/payout-*.ts` modülüne taşınabilir.
- **İki bayrağın birleştirilmesi:** Ortam bayrağı ile DB bayrağı (`merchant_model='marketplace'`) A4 ve A5 çağıranlarında birlikte kontrol edilecek. A2 yalnızca ortam bayrağını ve taşıma kapısını sağlıyor.
- **HMAC eşitliği gerçek yanıtla doğrulanmadı.** Testler, test anahtarıyla üretilmiş sentetik imza kullanıyor. Gerçek Sandbox yanıtında HMAC eşitliği A7'de (ayrı onay) kontrol edilecek.

## 7. Test sonuçları

### 7.1 Yeni A2 testleri — `tests/t154-marketplace-provider.test.mjs`: **17/17 PASS**

| # | Kapsam |
|---|---|
| A2-1 | Bayrak: varsayılan kapalı, katı değer, simülasyonda ret; standart yapılandırmanın şekli değişmedi |
| A2-2 | İzin listesi yöntem × yol (tam matris) |
| A2-3 | Taşıma: PUT imzası ve gövde eşitliği; standart kipte ağ çağrısı yok |
| A2-4 | Standart istemcide `subMerchant` sızıntısı yok; fabrika bayraksız |
| A2-5 | Kapalı kipte adaptör hiçbir çağrı yapmıyor |
| A2-6 | `item_update`: `accepted_unverified`; yanıt istekle eşleşmezse `unknown` |
| A2-7 | 5225 ve 5223 kesin `declined`; 5077, 5250, 5xx, zaman aşımı ve `conversationId` uyuşmazlığı `unknown` |
| A2-8 | Girdi doğrulaması ağ çağrısından önce yapılıyor |
| A2-9 | Pazaryeri sepet kalemi doğrulaması |
| A2-10 | İmzalı `item_retrieve`: ayrıştırma ve 8 bozulma senaryosu; kısmi tahsilat |
| A2-11 | Doğrulama: 13 "koşul bozuk → onay yok" senaryosu |
| A2-12 | Onay: 24 saat sınırı, sahte, bayat, uyuşmayan ve onay sonrasına ait kanıt |
| A2-13 | Alt üye create ve detail: kişisel veri sızıntısı yok |
| A2-14 | Komisyon: 0..200.000 aralığının tamamında PG half-up eşdeğerliği; ek ücret %100 |
| A2-15 | Parmak izi: sürüm ayrımı, hedef ve tutar farkı, kişisel veri hariç |
| A2-16 | Maskeleme |
| A2-17 | T153 sayı biçimli tutarların kuruşa ayrıştırılması |

**Mutasyon kontrolü** (testlerin gerçekten hata yakaladığını göstermek için kod geçici olarak bozuldu, sonra birebir geri yüklendi; `cmp` ile doğrulandı):

| Bozma | Sonuç |
|---|---|
| Yuvarlama sabiti 5000 → 4999 | 1 test düştü |
| 5077 kesin ret listesine eklendi | 1 test düştü |
| Bayat kanıt kontrolü kaldırıldı | 1 test düştü |
| Standart yola PUT izni verildi | 2 test düştü |
| Bayrak yok sayıldı | 2 test düştü |

### 7.2 Tam paket — `npm test`

**1396/1396 PASS**, 0 fail, 0 skipped (çıkış kodu 0, yaklaşık 257 sn). Önceki taban 1379 testti; artış yeni 17 A2 testinden geliyor. Mevcut testlerin hiçbiri düzenlenmedi.

### 7.3 Statik kontroller

- `tsc --noEmit -p apps/customer/tsconfig.json`: **0 hata**
- `eslint` (değişen 8 kaynak dosyası ve yeni test): **0 bulgu**

## 8. Güvenlik kontrolleri

| Kontrol | Sonuç |
|---|---|
| Gizli anahtar okundu mu, yazıldı mı? | Hayır. Testler `sandbox-api-key-test` ve `sandbox-secret-key-test` sabitlerini kullanıyor. Ortam değişkeni okunmadı. |
| Diff'te sır ve kişisel veri taraması (JWT, uzun `sandbox-…`, IBAN, 11 haneli TCKN kalıbı) | Kaynak kodda 0 eşleşme. Testte yalnızca açıkça sentetik değerler var (`TR0000…1234`, `00000000098`, `@example.invalid`). |
| Gerçek müşteri ve teknisyen verisi | Kullanılmadı. Alt üye anahtarları `synthetic-sm-*`; ödeme ve kalem numaraları uydurma. |
| Ağ | Hiçbir test ağa çıkmıyor (fake fetch ve fake transport). |
| Veritabanı | Bağlantı ve yazma yok. |
| Git | Commit, push, merge ve deploy yok. `reset`, `stash` ve `clean` kullanılmadı. Önceden var olan değiştirilmiş dosyalara dokunulmadı. |

## 9. A3 ve sonrası için kalan işler

| Aşama | A2'nin sağladığı | Kalan iş |
|---|---|---|
| **A3 Alt üye** | `submerchantCreate` ve `submerchantRetrieve`; kişisel veri içermeyen sonuç (son 4 hane) | Servis katmanı, usta ve admin ekranları, `finance_submerchants` yazımı, platform alt üyesi yapılandırması, Sandbox'ta gerçek kayıt (ayrı onay) |
| **A4 PRE_AUTH sepeti** | `IyzicoMarketplaceBasketItem`, `assertMarketplaceBasketItem` | Standart sepetin bayt düzeyinde aynı kalması; platform alt üyesi ve `subMerchantPrice` ile sepet üretimi; standart `assertIyzicoOperationInput` henüz pazaryeri alanlarına bakmıyor, sepet üretiminde birleştirilecek |
| **A5 Atama, doğrulama, onay** | `itemUpdate`, `itemRetrieve`, `verifyMarketplaceItem`, `itemApprove` kapısı, parmak izi, komisyon yardımcısı | D5 ve D6 migration'ı (deftere kayıt, claim kapıları); ek ücretin %100 kuralı için DB değişikliği; kuyruk ve yürütücü; 24 saatin gerçek takibi; DB bayrağı ile ortam bayrağının birleştirilmesi |
| **A6** | Kısmi tahsilat için `expectedPayoutMinor` arayüzü | Kısmi tahsilat payout formülü; iade engelleri |
| **A7** | — | Gerçek Sandbox koşusu; gerçek yanıtla HMAC eşitliği |

## 10. Değişen dosyalar (commit edilmedi)

```
M  apps/customer/src/lib/finance/provider-contract.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-types.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-transport.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-client.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-operation-fingerprint.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-sanitizer.ts
M  apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts
?? tests/t154-marketplace-provider.test.mjs
?? T154_A2_SAGLAYICI_KATMANI_SONUC_RAPORU.md
```

A2 yerel geliştirmesi burada durduruldu. Commit veya bir sonraki aşama için ayrı onay bekleniyor.
