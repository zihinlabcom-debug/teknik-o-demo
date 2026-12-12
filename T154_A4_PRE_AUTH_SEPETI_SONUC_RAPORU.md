# T154 A4 — iyzico Pazaryeri PRE_AUTH Sepeti: Sonuç Raporu

- Tarih: 2026-12-12
- Branch: `codex/t112-native-mobile`; başlangıç ve şu anki HEAD: `a3857585` (origin ile aynı)
- Durum: **Yerel geliştirme tamamlandı ve kullanıcı tarafından kabul edildi (2026-12-12).** Tek commit olarak kaydedildi (§7). Push, merge ve deploy yapılmadı.
- Dokunulmayanlar: TEST, eski Staging ve Production veritabanları; gerçek iyzico Sandbox.
- Testlerin hepsi sahte sağlayıcı, sahte taşıma ve sahte Supabase istemcisiyle çalıştı. **Bu sonuçlar gerçek Sandbox başarısı değildir.**

## 1. Özet

Ödeme sırası değişmedi: maksimum fiyat → PRE_AUTH → dağıtım → usta belirlenir → hizmet tamamlanır → POST_AUTH. A4 bu sıraya yalnızca **sepet kalemini üreten** bir adım ekledi.

**Pazaryeri kipi kapalı.** Yalnızca iki bayrak birlikte açıksa devreye girer:
- Ortam bayrağı `IYZICO_MARKETPLACE_ENABLED`. Varsayılanı kapalı.
- DB bayrağı `finance_runtime_config.merchant_model='marketplace'`. TEST'te değeri `standard`.

Bayraklardan biri kapalıysa:
- Sepet kalemi **aynı nesne** olarak döner.
- iyzico isteği A3 sürümüyle **bayt düzeyinde aynıdır**; bu testle kanıtlandı.
- Ortam bayrağı kapalıyken ek bir veritabanı okuması da yapılmaz.

**Kip açıkken sepet kuralları:**

| Ödeme | Alt üye | `subMerchantPrice` | Dayanak |
|---|---|---|---|
| İlk PRE_AUTH | Platform alt üyesi | `0.00` | Kullanıcı kararı, 2026-12-12 |
| T143 ek ücret (doğrudan AUTH) | Ek ücreti talep eden ustanın doğrulanmış alt üyesi | Kalem fiyatının %100'ü | A2 `marketplaceTechnicianShareMinor` (ek ücret %100 usta) |

**Kapalı-güvenli davranış:** Aşağıdaki durumlarda ödeme, sağlayıcı çağrısından **önce** reddedilir:
- Platform alt üyesi hazır değil. Hazır olmak için şunların hepsi gerekir: `active`, anahtar var, `last_verified_at` dolu, rol `platform`, ortam `sandbox`.
- Usta uygun değil veya alt üyesi doğrulanmamış.
- Usta bilgisi tutarsız.
- Kip değeri okunamıyor.

## 2. Değişen ve eklenen dosyalar

| Dosya | Değişiklik | Plan izin listesinde mi? |
|---|---|---|
| `apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts` | +3 / −2. Sepet kalemi artık `resolveIyzicoStage12BasketItem` ile üretiliyor. Standart kalemin alanları ve değerleri aynı. | Evet (yalnızca sepet üretimi) |
| `apps/customer/src/lib/finance/iyzico/iyzico-stage12-repository.ts` | +38. Salt okunur `marketplaceBasketPorts(intentId)` eklendi (ayrıntılar aşağıda). Yazma yok. | Evet (kapsam okuma) |
| `apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory.ts` | +31. `resolveIyzicoStage12BasketItem` eklendi: bayrak çözümü ve hataların güvenli koda çevrilmesi. `createIyzicoStage12Server` değişmedi. | **Hayır**, gerekçe §2.1 |
| `apps/customer/src/lib/finance/iyzico/iyzico-marketplace-basket.ts` | **Yeni**, 119 satır. Saf karar modülü: G/Ç yok, günlük yok, `process.env` okumuyor. | **Hayır**, gerekçe §2.1 |
| `tests/t154-marketplace-basket.test.mjs` | **Yeni**, 18 test | Test dosyası |
| `T154_A4_PRE_AUTH_SEPETI_SONUC_RAPORU.md` | Bu rapor | — |

`marketplaceBasketPorts(intentId)` şunları okur:
- `finance_runtime_config.merchant_model`
- A3 RPC'leri `t154_submerchant_get` ve `t154_submerchant_eligibility`
- ek ücret için niyet → `service_additional_cost_requests` → `service_jobs` zinciri

**Değişmeyen dosyalar:**
- `iyzico-stage12-contract.ts`
- `iyzico-stage12-server.ts`
- `iyzico-adapter.ts`
- `iyzico-client.ts`
- `iyzico-operation-fingerprint.ts`
- `supabase/` altındaki hiçbir migration veya test dosyası

### 2.1 İzin listesi dışına çıkılan iki nokta

1. **`iyzico-stage12-factory.ts`**
   - Mevcut `tests/t102-boundaries.test.mjs` Y1 testi, `iyzico-stage12-actions.ts` dosyasını sabit bir modül listesiyle yüklüyor.
   - Eylem dosyasına yeni import eklemek bu testi kırdı (`Unexpected import ./iyzico-config-contract`).
   - Mevcut testi değiştirmemek için yeni bağımlılıklar, eylemin zaten içe aktardığı fabrika dosyasına taşındı.
   - Eylem dosyasındaki fark 3 satırda kaldı ve Y1 testi değişmeden geçiyor.
2. **Yeni `iyzico-marketplace-basket.ts`**
   - Karar mantığı saf bir modüle ayrıldı. Böylece DB veya ağ olmadan test edilebiliyor ve sunucu/adaptör dosyalarına dokunmak gerekmedi.

İki nokta da plan tablosundaki dosya listesini genişletiyor. **Kullanıcı onayı (2026-12-12):** iki dosya A4 izin listesine eklendi; A4 yerel geliştirmesi kabul edildi.

## 3. Güvenlik kuralları ve karşılığı

| Kural | Uygulama |
|---|---|
| Sepet değerleri yalnızca sunucudan gelir | Alt üye anahtarı ve fiyatı yalnızca DB satırlarından gelir. Ek ücretin ustası `finance_payment_intents.additional_cost_id` → `service_additional_cost_requests.technician_id/job_id` → `service_jobs` zincirinden okunur; istemci girdisi kullanılmaz. |
| Ek ücretin ustası tutarlı olmalı | Talep eden usta aktif işin (`assigned` veya `in_progress`) ustası olmalı. İş ve ek ücret aynı talebe bağlı olmalı. Aksi hâlde `marketplace_technician_mismatch` (409) döner. |
| Platform anahtarı istemciye gitmez | Kalem yalnızca sunucudaki sağlayıcı çağrısına girer. Eylem istemciye yalnızca sağlayıcı sonucunu döndürür (`settle`). Hata metinleri anahtar içermez; bu test edildi. |
| Platform satırı `active` değilse kapalı-güvenli | `marketplace_platform_unavailable` (503) döner ve usta okuması yapılmaz. |
| Ek ücrette uygun usta zorunlu | A3 `t154_submerchant_eligibility` ve `t154_submerchant_get` birlikte kullanılır. Kayıt kimlikleri eşleşmezse istek reddedilir. |
| Kalem doğrulaması | A2 `assertMarketplaceBasketItem` uygulanır: anahtar biçimi ve `0 ≤ subMerchantPrice ≤ price`. |
| Yalnızca `sandbox` ortamı | Başka bir ortam `marketplace_environment_not_approved` ile reddedilir. |
| Standart kip değişmez | Bayrak kapalıyken aynı nesne döner. Test A4-4, istek gövdesi JSON'unu ve operasyon parmak izini eski sabit değerle karşılaştırır. |
| Operasyon defteri, imza doğrulama, T145 çift tahsilat koruması | Dokunulmadı. Kalem, mevcut `IyzicoStage12Server` → `IyzicoOperationManager` yolundan geçer. |

## 4. Testler

**Yeni A4 testleri** (`tests/t154-marketplace-basket.test.mjs`): **18/18** geçti.

| No | Ne doğrulanıyor |
|---|---|
| A4-1 | Bayrak kapalıyken aynı nesne döner, okuma yapılmaz |
| A4-2 | `merchant_model=standard` ise standart sepet |
| A4-3 | Okunamayan kip değeri reddedilir |
| A4-4 | İstek gövdesi ve parmak izi bayt düzeyinde aynı |
| A4-5 | PRE_AUTH platform alt üyesi `0.00` |
| A4-6 | Standart adaptör doğrulaması ve istemci gövdesi |
| A4-7 | Platform hazır değil (10 varyant) |
| A4-8 | `live` ortamı reddedilir |
| A4-9 | Ek ücret: usta alt üyesi, %100 |
| A4-10 | Tutarsız usta, iş ve talep satırları |
| A4-11 | Uygunluk reddi ve güvenli neden kodu |
| A4-12 | Usta satırı doğrulanmamış veya farklı |
| A4-13 | Geçersiz amaç ve geçersiz kalem |
| A4-14 / A4-15 | Depo portları: yalnızca okuma RPC'leri, doğru argümanlar, hata yutulmuyor |
| A4-16 / A4-17 | Fabrika: bayrak kapalıyken depo hiç kurulmuyor; geçersiz bayrak, hata eşleme, anahtar sızmaması |
| A4-18 | Kaynak korumaları |

**Tüm kontroller:**

| Kontrol | Sonuç |
|---|---|
| `npm test` | **1429/1429** (önceki temel 1411 + 18 yeni) |
| tsc (customer) | 0 hata |
| tsc (technician) | 0 hata |
| eslint (`apps/customer/src`) | 0 hata, 8 uyarı. A4 dosyalarında yeni uyarı yok; eylem dosyasındaki `_ip` uyarısı mevcut. |
| eslint (yeni test dosyası) | 0 hata |

Çalıştırma sırasında mevcut T102 Y1 testi bir kez kırıldı; §2.1'deki taşıma ile düzeldi ve şu an geçiyor.

**Yapılmayanlar:**
- Gerçek Sandbox T02 ve T08 koşuları. Plan bunlar için ayrı onay istiyor.
- TEST veritabanında doğrulama.

## 5. Kararlar, açık konular ve A5 gereksinimleri

### 5.1 Kesinleşen finans kararları (kullanıcı onayı, 2026-12-12)

Bu iki konu açık karar listesinden çıkarıldı:

1. **Ek maliyet payı:** Ek maliyet taleplerinde %100 teknisyen, %0 HizmetPey. A4 kodu bu kuralı uyguluyor (`marketplaceTechnicianShareMinor(0, fiyat)`).
2. **iyzico işlem ücretleri:** Tamamını HizmetPey karşılar. Ücretler teknisyen payından düşülmez (A2 kuralıyla aynı).

### 5.2 A5 için kritik gereksinimler (kullanıcı tarafından kaydedildi)

1. **Operasyon parmak izi**, alt üye ve ödeme payı değişikliklerini güvenli biçimde ayırt etmeli.
   - Bugün `fingerprintIyzicoOperation` yalnızca kalem kimliği ve fiyatına bakıyor.
   - Kip, aynı operasyon kimliğinin denemeleri arasında standart ile pazaryeri arasında değişirse parmak izi bunu ayırt etmez.
   - A4'te bu dosyaya dokunulmadı.
2. **Ödeme modeli değişikliği** (`merchant_model` geçişi), devam eden finans işlemleri sırasında güvenli biçimde engellenmeli.
3. **%100 teknisyen payı**, ek maliyetler için veritabanında da desteklenmeli.
4. **24 saatlik hak ediş bekleme süresi**, kalıcı kontrollerle uygulanmalı.

### 5.3 Hâlâ açık konular ve notlar

1. **Ek ücretin POST_AUTH sonrası alt üye güncelleme davranışı.**
   - Sandbox'ta ölçülmedi (plan §6.1 risk #8).
   - Ek ücret doğrudan AUTH olduğu için kalem baştan ustaya bağlanıyor. Gerçek davranış Sandbox T08 ile doğrulanmalı (ayrı onay).
2. **Kip ve çalışma zamanı ayrı okunuyor.**
   - `merchant_model`, `finance_iyzico_integration_status` RPC'sinde olmadığı için `finance_runtime_config` tablosundan ayrıca okunuyor. Bu, `service_role` üzerinden salt okunur bir sorgu; migration gerekmedi.
   - İki okuma atomik değil. §5.2 madde 2 ile birlikte A5'te ele alınmalı.
3. **Kapsam dışı bırakılanlar (A5).**
   - İptal ücretinin platform alt üyesine yönlendirilmesi.
   - POST_AUTH sonrası kalemin ustaya taşınması (`item_update`).
   - Ödeme onayı.

## 6. Dokunulmayanlar

Aşağıdaki dosyalar değiştirilmedi ve commit'e alınmadı:
- `mobile/apps/*/eas.json`
- T152 raporları
- T142–T153 rapor ve ekleri
- `tests/t146-live-sandbox/*`

Gizli anahtar, JWT, kart verisi veya gerçek kişi verisi okunmadı ve rapora yazılmadı. Testlerde yalnızca sentetik kimlik ve anahtarlar kullanıldı.

## 7. Commit kapsamı

Kullanıcı onayıyla tek commit'e alınan 6 dosya (dosya bazında sahnelendi):

- `apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts`
- `apps/customer/src/lib/finance/iyzico/iyzico-stage12-repository.ts`
- `apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory.ts`
- `apps/customer/src/lib/finance/iyzico/iyzico-marketplace-basket.ts`
- `tests/t154-marketplace-basket.test.mjs`
- `T154_A4_PRE_AUTH_SEPETI_SONUC_RAPORU.md`

Push, merge, deploy, migration ve gerçek Sandbox çağrısı yapılmadı. A5'e başlanmadı. Sandbox T02 ve T08 ayrı onay bekliyor.
