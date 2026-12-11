# T152 — Kombi Kataloğu, AI Teşhis ve Maksimum Fiyat Raporu

Tarih: 11 Aralık 2026. Kilitli karar: kombi teşhis sistemi ilk yayında aktif olacak; eksikliği nedeniyle devre dışı bırakılmadı.

## 1. Katalog kaynaklarının karşılaştırılması (§4)

İncelenen 7 tablo:
- `official_error_codes_raw`
- `boiler_model_families`
- `boiler_official_models`
- `boiler_model_aliases`
- `boiler_fault_candidates`
- `boiler_diagnostic_questions`
- `boiler_question_effects`

| Kaynak | Erişim | Sonuç |
|---|---|---|
| Eski Staging `ygrvtndujbmeatexjdej` | Salt okunur SQL | ham 6.064 · aile 141 · model 229 · alias 392 · aday 10.862 · soru 15 · etki 8.445 |
| GitHub SQL zinciri + yerel CSV (`vaillant_v1_raw_1422.csv`) | Yerel izole repo zinciri (`hizmetpey-t151-audit-20261211`) | Aynı sayılar |
| T151 paketi `output/t151/t151_kombi_reference_data.sql` | Yerel replika | Aynı sayılar |
| TEST `ysbaycbflopdmzwfhhnc` | Salt okunur | 7 tablo boş; şema, sütunlar ve ACL uyumlu |

**Parmak izi:** Satır sayısı ve doğal anahtar içeriği üzerinden md5 alındı (UUID ve zaman damgası hariç). Yedi tablonun yedisinde üç kaynak birebir aynı:
- alias `31ca004e…`
- aile `ea4807d7…`
- model `f5b3c511…`
- aday `d56a99ea…`
- etki `9cfa42ee…`
- ham `3262b58b…`
- soru `88d9f1f5…`

**Bütünlük (eski Staging):**
- 0 yetim ham referans
- 0 yinelenen `candidate_key`
- 0 yinelenen ham satır
- 0 pasif veya doğrulanmamış aday
- 1 güvenlik sorusu
- Arıza sınıfı dağılımı:
  - sensör 2.455
  - hidrolik 2.436
  - elektrik 1.932
  - elektronik 1.620
  - ateşleme 923
  - gaz besleme 856
  - yanma havası 385
  - mekanik 249
  - kurulum 6

**Kaynak önceliği ve kanonik katalog:**
- Doğrulanabilirlik açısından en güçlü kaynak GitHub SQL + CSV'dir: commit'li, sha256 ile sabitlenmiş ve yeniden üretilebilir.
- Eski Staging aynı veriyi bağımsız olarak doğruluyor.
- Sessiz birleştirme yapılmadı; üç kaynak zaten aynı.
- **Kanonik katalog: T151 paketi.** Bağımlılık sırasıyla yüklenir, yeniden çalıştırılabilir, yanlış hedefi reddeder ve yalnız gerekli 7 tabloyu içerir.
- Eski Staging'in tamamı kopyalanmadı.
- Yerel doğrulama: T152 güvenlik migration'ı uygulanmış yeni replikada T151 senaryosu baştan sona PASS (`tests/t152-security/integration.sh`). Kapsananlar: yükleme, yeniden çalıştırma, geri alma, yanlış hedef ve kısmi durum retleri.

**Kalan risk:** Katalog yalnız Vaillant v1 kaynağını içeriyor. Diğer markalar için teşhis "fiyat belirsiz, usta yönlendirmesi" ile güvenli biçimde bitiyor; uydurma aday üretilmiyor.

## 2. AI teşhis mimarisi (§5) — doğrulanan davranış

Karar motoru deterministik ve katalog bağlıdır: `boiler-diagnosis.ts` ve `boiler-probability.ts`. AI katmanı (`boiler-ai.ts`, gpt-4o-mini, katı JSON şeması) yalnızca şunları yapar:
- kimlik (marka, model, kod) çıkarma
- cevap sınıflandırma
- gözlem çıkarma
- izinli sorular arasından seçim

Şema enum'ları katalog kimlikleriyle sınırlı. AI yeni aday, kod veya parça ekleyemez; bunu mevcut testler doğruluyor ("AI cannot attach an invented customer quote…").

| Gereksinim | Karşılığı |
|---|---|
| Girdi: marka, model, isteğe bağlı kod, belirtiler, takip cevapları | `diagnoseBoiler` durum belirteci (HMAC imzalı) |
| Olası nedenler | `candidateProbabilities` ve teknik gruplar; yalnız doğrulanmış katalog adayları |
| Belirsizliği azaltan takip soruları | `questionDiscrimination`; en çok 12 soru |
| Eksik veya çelişkili bilgi | Çelişen kimlik yeni oturum açar; belirsiz yanıt nötr kalır; düzeltme eski etkiyi geri alır |
| Güvenilir teşhis yoksa açıkça belirtme | `uncertain_price` ("Olası arızalar güvenilir biçimde yeterince ayrılamadı…") |
| Gaz kaçağı, CO, duman, yanık kokusu, elektrik çarpması | `safety_stop`: katalog ve fiyat erişiminden önce durur ve yönlendirme metni verir. T152 testi 3 ifadeyle doğruladı; fiyat çağrısı 0 |
| Riskli müşteri işlemi istememe | `safeQuestion`: multimetre, gaz basıncı, kapak açma vb. soruları eler |
| Kesin teşhis gibi sunmama | T152: fiyatlı sonuç "Ön teşhis… Bu kesin teşhis değildir; arıza yerinde doğrulanır" der. Talep kaydında `preliminary:true` |
| Hizmet kategorisi | `service_categories.code='boiler'` |
| Fiyata uygun yapılandırılmış sonuç | T152: `maximumPrice` (sürüm 1; kapsanan adaylar, belirleyici fiyat satırı, kapsanan olasılık) |

**Bilinen sınır:** Ağırlıklar kalibre edilmemiş göreli değerlerdir (`calibrated:false`) ve müşteriye "göreli ağırlık" olarak gösterilir, gerçek olasılık olarak sunulmaz.

## 3. Maksimum fiyat (§6)

### 3.1 Bulunan sorun

İki ayrı kopukluk vardı:
- Fiyat verisi yoktu.
- Motor, fiyat satırını kabul edilen fiyata hiç bağlamıyordu. `isReadyForPrice` hep `false` idi, `acceptedMaximumPrice` ise `deterministicOMF` istiyordu.

### 3.2 Uygulanan kural

`src/lib/boiler-maximum-price.ts`:

1. **Kapsam:** Göreli ağırlığı ≥%5 olan tüm adaylar. Kapsanan toplam ağırlık %95'e ulaşana kadar sırayla genişletilir.
2. **Her aday için:** Tek ve güncel bir `boiler_repair_pricing` satırı gerekir (`getPricing` zaten 0 veya >1 satırda `null` döner).
   - Kullanılan değerler: işçilik üst değeri, parça üst değeri (parça gerekiyorsa zorunlu) ve hizmet bedeli.
   - Para birimi yalnız TRY.
   - Fiyat modu `fixed`, `range` veya `scenario_range` olmalı.
3. **Maksimum** = kapsanan adayların en pahalısı. Tek arıza onarılacağı için en kötü olası durum ziyaret üst sınırını belirler.
4. **Fiyat gösterilmeyen durumlar:**
   - Kapsamdaki tek bir aday bile fiyatsızsa: `pricing_missing`, eksik aday kimlikleri oturuma yazılır.
   - Bir aday `onsite_required` ise: "fiyat yalnızca yerinde belirlenebilir", tutar yok.
   - Aile konsensüsü (tam model bilinmiyor): `uncertain_price`. Mevcut kural korundu.
5. **Kabul kapısı:** `acceptedMaximumPrice` yalnız şu koşullarla tutar üretir:
   - `priced_candidate`
   - `isReadyForPrice`
   - `canRouteTechnician`
   - geçerli `maximumPrice`

   Toplam = ara toplam + ücret tutarlılığı, belirleyici adayın kapsamda olması ve %95 kapsam yeniden doğrulanır.
6. **Müşteri ödeme öncesi görür:** "Maksimum servis tutarı" kartı. Satırlar: İşçilik (en fazla), Parça (en fazla), Hizmet bedeli ve "Usta bu tutarı onayınız olmadan aşamaz" notu. Web (`/teshis`, `/dashboard`) ve mobil (`assessmentProjection`) aynı `servicePricePresentation` fonksiyonunu kullanır.

### 3.3 §6 kontrol listesi

| Kontrol | Durum |
|---|---|
| Aday ↔ fiyat kuralı ilişkisi | `boiler_repair_pricing.candidate_id` FK; aday başına tek güncel kural (paket çelişkiyi reddeder) |
| İşçilik ve parça | Üst değerler; parça gerekiyorsa parça fiyatı zorunlu |
| Birden çok aday | En pahalı olası aday (test: %80 + %20 → 2.000 TL, belirleyici c1) |
| İl/ilçe fiyat farkı | **Modellenmemiş.** Tabloda bölge sütunu yok. Öneri: ilk yayında ülke geneli tek tarife. Bölge farkı gerekiyorsa `boiler_repair_pricing`'e `city_id`/`district_id` (null = genel) ve "en özel kural" seçimi eklenmeli. Bu, ürün kararı gerektiren bir şema değişikliği |
| Belirsiz teşhis | `uncertain_price`: tutar yok, usta yönlendirmesi |
| Ek maliyet onayı | T143–T149 akışı korunuyor (doğrudan tahsilat, müşteri onayı). T143/T144/T145 SQL takımları PASS |
| Ödeme öncesi maksimum gösterimi | Var. Mobil `acceptedTotalMinor` eşleşmesi yoksa `price_changed` |
| Teknisyen değişikliğinde sınır | Teklif tutarı talebe bağlı (`service_quotes`). Değişen usta aynı kabul edilmiş teklifi görür; T152 teknisyen ekranı "müşterinin onayladığı üst sınır" uyarısını gösterir |
| İade ve iptal | T147–T149 korunuyor; finans regresyon raporuna bakın |

### 3.4 Davranış değişikliği ve test güncellemesi

`tests/boiler-diagnosis.test.mjs` "customer-supported leader…" testi eskiden yalnız lider adayın fiyatının okunmasını (`['c0']`) bekliyordu. Yeni kural olası tüm adayları kapsadığı için beklenti `['c0','c1']` oldu. Test gevşetilmedi; aksine `isReadyForPrice`, `maximumPrice.totalAmount` ve `governingPricingId` kontrolleri eklendi.

## 4. Değişen ve eklenen dosyalar

- `src/lib/boiler-maximum-price.ts` (yeni) ve `apps/customer/src/lib/boiler-maximum-price.ts` (birebir kopya)
- `src/lib/boiler-diagnosis.ts` ve kopyası: çok adaylı fiyat okuma, `maximumPrice`, `pricingGap`, ön teşhis metni
- `src/lib/boiler-supabase.ts` ve kopyası: `part_required` alanı
- `src/lib/service-presentation.ts` ve kopyası: maksimum servis tutarı kartı
- `src/lib/service-request-accepted-price.ts` ve kopyası: `boiler_maximum_price` kaynağı
- `src/lib/service-request-assessment.ts` ve kopyası: talep kaydına aday ve fiyat üst sınırı
- `supabase/reference-data/t152-boiler-pricing/`: şablon, paket üretici, eksik kural raporu
- Testler:
  - `tests/t152-boiler-maximum-price.test.mjs` (13 test)
  - `tests/t152-pricing/scenario.sh`
  - `tests/boiler-diagnosis.test.mjs` (güncellendi)

Web ve müşteri uygulaması kopyalarının bayt düzeyinde aynı kaldığını bir test doğruluyor.

## 5. Test sonuçları (yalnız yerel)

| Test | Sonuç |
|---|---|
| `t152-boiler-maximum-price.test.mjs` | 13/13 |
| Kombi testleri (`tests/boiler-*.test.mjs`), kabul edilen fiyat ve servis arayüzü testleri | 163/163 |
| `tests/t152-pricing/scenario.sh` (replika; sentetik test fiyatları; sonda silindi) | PASS: ekleme, no-op yeniden çalıştırma, çelişki reddi, bilinmeyen anahtar reddi, eksik kural raporu |
| T151 kombi senaryosu (güvenlik migration'lı replika) | PASS |

Hiçbir test gerçek OpenAI, Supabase veya iyzico çağrısı yapmadı.

## 6. Yayın etkisi ve onaylar

- **Yayını engelliyor:** Gerçek fiyat kuralları olmadan kombi talebi oluşturulamaz. Teşhis çalışır ve güvenli biçimde "fiyat belirsiz" der; ancak ödeme akışı fiyat ister.
- **Ayrı onay gerekenler:**
  1. Kombi katalog paketinin TEST'e yüklenmesi
  2. İşletmenin fiyat tablosunu onaylaması
  3. Fiyat paketinin TEST'e yüklenmesi

## TEST yüklemesi

**Tamamlandı (11.12.2026):** Kurucu paketi `psql` ile TEST'e uyguladı. Sonraki salt okunur doğrulama: parmak izi manifestteki `expected_fingerprint` ile birebir aynı (6.064 ham kayıt, 141 aile, 229 model, 392 takma ad, 10.862 aday, 15 soru, 8.445 etki). Migration geçmişi değişmedi: 14 kayıt, son kayıt `20261211150000`. `boiler_repair_pricing` hâlâ 0 satır.
