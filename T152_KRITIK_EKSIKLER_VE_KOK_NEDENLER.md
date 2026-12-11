# T152 — Yayın Öncesi Kritik Eksikler ve Kök Nedenler

Tarih: 11 Aralık 2026 · Dal: `codex/t112-native-mobile` (HEAD `e7adbe4a`, origin ile eşit) · Ortamlar: TEST `ysbaycbflopdmzwfhhnc`, eski Staging `ygrvtndujbmeatexjdej` (salt okunur), Production `dvrjwsbfircyngjggdxx` (dokunulmadı).

**Sonuç: Görev tamamlanmadı; yayını engelleyen bir kritik sorun kaldı: kombi fiyat kuralları (K1). K3 ve K4 kapandı.** Kod, test ve paketler hazır. Ancak TEST'e veri ve migration uygulanması ile işletmenin onaylayacağı gerçek kombi fiyat kuralları ayrı onay ve karar gerektiriyor. Bu adımlar tamamlanmadan kombi talebi uçtan uca oluşturulamaz.

Gerçek sistemlerde hiçbir yazma işlemi yapılmadı. TEST ve eski Staging'de yalnızca salt okunur sorgu çalıştırıldı. Commit, push, Preview ve iyzico Sandbox işlemi yapılmadı. Tüm testler yerel ve izole Docker konteynerlerinde (`--network none`) çalıştı.

## 1. Özet tablo

| # | Konu | Durum | Yayını engelliyor mu? |
|---|---|---|---|
| K1 | Kombi onarım fiyat kuralı yok (`boiler_repair_pricing` = 0 satır; TEST, eski Staging ve repo zincirinde) | Düzeltme yolu hazır; fiyatlar işletme kararı | **Evet** |
| K2 | Kombi teşhisi hiçbir zaman maksimum fiyat üretmiyordu (motor `isReadyForPrice:false` sabitliyordu) | **Düzeltildi**, test edildi | Hayır (kod) |
| K3 | TEST'te kombi kataloğu boş (7 tablo) | **Kapandı:** paket TEST'e yüklendi, parmak izi doğrulandı | Hayır |
| K4 | TEST'te gerçek il/ilçe yok (yalnız 1 sentetik T106 il) | **Kapandı:** paket TEST'e yüklendi; sayılar ve md5 doğrulandı | Hayır |
| K5 | anon ve authenticated rollerinde 25 tabloda TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; `set_updated_at()` herkese açık EXECUTE | **Kapandı:** migration TEST'e uygulandı; koruma betiği sonrası doğrulaması PASS | Hayır |
| K6 | Teknisyen teklifinde teşhis özeti yoktu; talep kaydında aday arızalar ve fiyat üst sınırı yoktu | **Düzeltildi** (web ve mobil teknisyen, admin) | Hayır |
| K7 | Migration guard'ında yetki kontrolü, uygulama sonrası doğrulama ve geri alma prosedürü eksikti | **Tamamlandı** | Hayır |
| K8 | T142 SQL takımı, T143'ün yasakladığı ek PRE_AUTH davranışını bekliyor | Belgelendi; yeni davranışı T143 A03 doğruluyor | Hayır |
| K9 | Yerel Turbopack derlemesi `node_modules` junction'ı nedeniyle çalışmıyor | Ortam sorunu; webpack derlemesi kullanıldı | Hayır |
| K10 | Fiyatlarda il/ilçe farkı modellenmemiş (`boiler_repair_pricing`'te bölge sütunu yok) | Eksik kural olarak tespit edildi; öneri hazır | Hayır (ilk yayın tek fiyat) — ürün kararı |

## 2. Konu bazında ayrıntı

### K1 — Kombi fiyat kuralı yok
- **Mevcut sorun:** `boiler_repair_pricing` üç kaynakta da boş: TEST, eski Staging ve repo migration zinciri. Bu yüzden her tamamlanan kombi teşhisi `pricing_missing` ya da `uncertain_price` ile bitiyor. Ödeme akışı da (`createCustomerServiceRequest`) onaylı maksimum fiyat olmadan talebi `pricing_unavailable` ile reddediyor.
- **Kök neden:** Katalog (arıza adayları) üreticinin hata kodu kaynaklarından üretildi. Ancak işçilik ve parça fiyatı hiçbir kaynakta yok ve hiç girilmedi. Yerel eksik kural raporuna göre 10.862 doğrulanmış adayın hiçbirinin tek ve güncel bir fiyat kuralı yok.
- **Yapılan düzeltme:** Fiyat uydurulmadı. Bunun yerine:
  - `supabase/reference-data/t152-boiler-pricing/pricing-template.csv`: işletmenin dolduracağı şablon
  - `build-pricing.mjs`: şablonu doğrulayıp hedef korumalı, yeniden çalıştırılabilir SQL paketi üretir. Bilinmeyen veya doğrulanmamış aday, çelişen kural, eksik onay notu ve negatif ya da ters aralık durumunda reddeder.
  - `pricing-gap-report.sql`: salt okunur eksik kural raporu
  - Motor, eksik kuralı oturum kaydına yazıyor (`confidence_basis.pricingGap`); admin bu kayıttan eksikleri görebiliyor.
- **Test:**
  - `tests/t152-boiler-maximum-price.test.mjs`, 13/13
  - `tests/t152-pricing/scenario.sh`, yerel replikada PASS. Bu testte sentetik test değerleri kullanıldı ve test sonunda silindi.
- **Kalan risk:** Gerçek fiyatlar girilmeden kombi talebi oluşturulamaz.
- **Ayrı onay gerektiren:** İşletmenin fiyatları onaylaması (ürün kararı), ardından paketin TEST'e uygulanması.

### K2 — Teşhisten maksimum fiyata bağ kopuktu
- **Mevcut sorun:** `boiler-diagnosis.ts` `result()` her zaman şunları dönüyordu: `isReadyForPrice:false`, `deterministicOMF:null`, `priceSource:null`. `acceptedMaximumPrice()` ise kombi için tam bu alanları istiyordu. Fiyat kaydı olsa bile maksimum tutar üretilemezdi.
- **Kök neden:** Eski OMF (parça fiyatı + sabit işçilik) yolu kapatılıp kapalı katalog motoru devreye alınırken, katalogdaki `boiler_repair_pricing` satırını kabul edilen fiyata çeviren bir köprü yazılmamıştı.
- **Yapılan düzeltme:** `src/lib/boiler-maximum-price.ts` eklendi; aynı kopya `apps/customer/src/lib` altında.
  - Maksimum, olası tüm adayların en pahalısıdır. Olası adaylar: %5 ve üstündeki tüm adaylar; toplam ağırlığın en az %95'i kapsanana kadar genişletilir.
  - Adaylardan biri fiyatsızsa veya yalnız yerinde fiyatlanabiliyorsa (`onsite_required`) tutar gösterilmez.
  - İmzalı durum içinde taşınan tutar, `validBoilerMaximumPrice` ile yeniden doğrulanır; kurcalanmış değer reddedilir.
- **Test:** Yeni testler 13/13. Mevcut testlerle birlikte kombi testleri 163/163.
- **Kalan risk:** Eşikler (%5 / %95) ürün kararıdır; rapor bunları açıkça belirtiyor.

### K3, K4 — TEST'te kombi kataloğu ve il/ilçe verisi yok

K4 **Tamamlandı (11.12.2026):** Kurucu paketi `psql` ile TEST'e uyguladı. Salt okunur doğrulama sonuçları:
- 81 il, 973 ilçe; sentetik T106 satırıyla birlikte 82 il ve 974 ilçe.
- Örnek ilçe sayıları resmî sayılarla aynı: İstanbul 39, Ankara 25, İzmir 30, Konya 31, Bursa 17, Antalya 19, Van 13, Hakkari 5, Kilis 4, Bayburt 3.
- 51 MERKEZ ilçe, birden fazla ilde geçen 25 ilçe adı, mükerrer il/ilçe çifti yok.
- İl–ilçe çiftlerinin md5 özeti `24763412…3965`; yerelde doğrulanmış replikayla birebir aynı.
- Migration geçmişi değişmedi: 14 kayıt, son kayıt `20261211150000`.

K3 **Tamamlandı (11.12.2026):** Kurucu paketi `psql` ile TEST'e uyguladı. Sonraki salt okunur doğrulama: parmak izi manifestteki `expected_fingerprint` ile birebir aynı (6.064 ham kayıt, 141 aile, 229 model, 392 takma ad, 10.862 aday, 15 soru, 8.445 etki). Migration geçmişi değişmedi: 14 kayıt, son kayıt `20261211150000`. `boiler_repair_pricing` hâlâ 0 satır.
- **Mevcut sorun:** TEST, T104 bootstrap ile kuruldu ve referans veri yüklenmedi.
- **Kök neden:** T151 raporunda ayrıntılı. Özetle, referans veriyi taşıyan 94 eski migration TEST'te hiç çalışmadı ve çalıştırılmamalı.
- **Yapılan düzeltme:** T151 paketleri doğrulandı:
  - Kombi kataloğu: eski Staging, GitHub SQL+CSV ve T151 paketi bağımsız üç kaynak. Yedi tablonun yedisinde de md5 aynı.
  - İl/ilçe: eski Staging ile birebir aynı (md5 `dd1d3bc9…`).
  - İl/ilçe paketi yerelde ilk kez uçtan uca test edildi: `tests/t152-locations/scenario.sh`, 14/14 PASS.
- **Ayrı onay gerektiren:** İki paketin TEST'e uygulanması. Ayrıntı: `T152_IL_ILCE_KONUM_ENTEGRASYONU.md` ve `T152_KOMBI_KATALOG_VE_AI_TESHIS_RAPORU.md`.

### K5 — Yetki açıkları
Ayrıntı: `T152_SUPABASE_GUVENLIK_VE_MIGRATION_RAPORU.md`.

### K6 — Teknisyen ve admin teşhis/fiyat görünürlüğü
Ayrıntı: `T152_WEB_MOBIL_UCTAN_UCA_TEST_RAPORU.md`.

### K8 — T142 SQL takımı
- **Sorun:** `t142_finance_cron_integration.sql`, ek maliyet için PRE_AUTH bekliyor. T143, ek maliyette PRE_AUTH'u bilinçli olarak yasakladı (`T143 additional PRE_AUTH is forbidden`).
- **Karar:** Eski test gevşetilmedi ve değiştirilmedi. Yeni davranışı `t143_direct_charge_integration.sql` A03 doğruluyor: "additional PRE_AUTH escaped" kontrolü. Bu takım, güvenlik migration'ı uygulanmış replikada PASS.

## 3. TEST'e uygulanacak paketler (her biri ayrı onay)

Önerilen sıra (gerekçe: kombi ve il/ilçe paketleri TEST geçmişinin tam 14 kayıt olmasını şart koşuyor):

1. `output/t151/t151_kombi_reference_data.sql` (sha256 `d3d14fe4…`): kombi kataloğu, yalnız veri
2. `output/t151/t151_turkey_locations.sql`: 81 il / 973 ilçe, yalnız ekleme ve güncelleme (upsert)
3. `supabase/migrations/20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql`: yetki düzeltmesi. Guard ile: `--privileges` ve dry-run, sonra `--verify-after`.
4. İşletme fiyatları onayladıktan sonra `build-pricing.mjs` çıktısı: kombi fiyat kuralları

Ayrıca ayrı onay gerekenler: commit ve push, Preview dağıtımı, gerçek iyzico Sandbox çağrısı. Production ve eski Staging'e hiçbir işlem önerilmiyor.
