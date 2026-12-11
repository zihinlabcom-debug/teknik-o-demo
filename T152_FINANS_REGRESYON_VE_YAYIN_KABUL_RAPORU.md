# T152 — Finans Regresyonu ve Yayın Kabul Raporu

Tarih: 11 Aralık 2026.

> **Önemli:** Bu rapordaki tüm finans sonuçları **yereldir**: izole PostgreSQL 17 replikası ve sahte (fake) iyzico sunucusu kullanıldı. **Gerçek iyzico Sandbox çağrısı yapılmadı.** Bu sonuçlar Sandbox başarısı olarak okunmamalıdır.

## 1. Finans regresyonu (§10)

T147–T149 kodu ve migration'ları değiştirilmedi. T152 değişikliklerinin finansla temas noktaları şunlardır:
- kombi kabul edilen fiyatı (`acceptedMaximumPrice` → `create_iyzico_payment_pending_service_request_v3`)
- güvenlik migration'ı (yetki daraltma)

| Senaryo | Kanıt | Sonuç (yerel) |
|---|---|---|
| PRE_AUTH (ilk ödeme) | T143 A01 "initial PRE_AUTH was not authorization-only" | PASS |
| POST_AUTH | T143 ve T144 takımları; T146 harness öz testi | PASS |
| Ek maliyette PRE_AUTH yasağı (yeni davranış) | T143 A03 | PASS |
| CANCEL / void | T144 ve T145 takımları | PASS |
| REFUND, kısmi iade, tam iade ile kapanış | T145 takımı; T147–T149 `npm test` kapsamı | PASS |
| Ek maliyet tahsilatı ve iadesi | T143 A01–A16, T144 F1/F2 | PASS |
| Idempotency | T143, T144 ve T145 tekrar oynatma kontrolleri; mobil `request_selection_changed` ve `price_changed` | PASS |
| İşlem ↔ hizmet durumu tutarlılığı | T145 P1-A/P1-B/P1-C | PASS |
| Mutabakat | T145 manuel inceleme değişmezi | PASS |
| İmzasız veya bozuk sağlayıcı yanıtı | T146 öz testi (32/32), sahte Sandbox | PASS (yerel) |
| Kombi maksimum fiyatı ↔ ödeme tutarı | `t152-boiler-maximum-price.test.mjs`: kurcalanmış tutar, kapsam, para birimi, yönlendirme izni | PASS |

Çalıştırma ortamı: `hizmetpey-t151-t152int-20261211`. Bu yeni replikaya T152 güvenlik migration'ı uygulandı; önce `finance-prereq.sql`, ardından şu takımlar çalıştırıldı:
- `t143_direct_charge_integration.sql` → `T143_A01_A16_SQL_PASS`
- `t144_direct_charge_settlement_integration.sql` → `T144_A01_A16_F1_F2_SQL_PASS`
- `t145_finance_reconciliation_integration.sql` → `T145_SQL_REGRESSION_PASS`

T142 takımı (`t142_finance_cron_integration.sql`) **beklendiği gibi başarısız**: `T143 additional PRE_AUTH is forbidden`. Takım, T143'ün kaldırdığı eski davranışı bekliyor. Test gevşetilmedi; yeni davranış T143 A03 ile doğrulanıyor.

## 2. Tüm test sonuçları (yalnız yerel)

| Kontrol | Sonuç |
|---|---|
| `npm test` (kök, tüm `tests/*.test.mjs`) | **1372/1372** |
| TypeScript: kök, customer, admin, technician, mobile | 0 hata |
| Mobil `npm test` | 341/341 |
| Customer, Admin, Technician build (`next build --webpack`) | **Üçü de başarılı** |
| T146 harness öz testi | 32/32 |
| T143 / T144 / T145 finans SQL | PASS / PASS / PASS |
| Kombi katalog bütünlüğü (T151 senaryosu, güvenlik migration'lı replika) | PASS |
| Kombi AI teşhis ve maksimum fiyat (`t152-boiler-maximum-price`, kombi test takımları) | PASS |
| Fiyat paketi senaryosu | PASS |
| İl/ilçe senaryosu | 14/14 |
| RLS ve yetki (izin kontrolü ve entegrasyon) | 12/12, PASS |
| Migration guard ve geçmiş (T151 + T152) | 29/29 |

Preview ve gerçek sağlayıcı sonuçları: **yok** (onay gerektiriyor; yapılmadı).

## 3. Yayın kabul özeti

| Konu | Mevcut sorun | Kök neden | Yapılan düzeltme | Test | Kalan risk | Yayını engelliyor mu | TEST paketi | Ayrı onay |
|---|---|---|---|---|---|---|---|---|
| Kombi fiyat kuralı | 0 kural; talep oluşmuyor | Fiyat verisi hiç girilmedi | Şablon, doğrulayıcı paket üretici, eksik kural raporu; uydurma fiyat yok | 13/13, senaryo PASS | Gerçek fiyat yok | **Evet** | `build-pricing.mjs` çıktısı | İşletme fiyat onayı ve TEST yazma |
| Teşhis → maksimum fiyat | Motor fiyatı hiç açmıyordu | OMF'den katalog motoruna geçişte köprü eksikti | `boiler-maximum-price.ts`; kabul kapısı | 13/13, kombi testleri | %5 ve %95 eşikleri ürün kararı | Hayır | — | — |
| Kombi kataloğu (TEST) | 7 tablo boş | T104 bootstrap referans veri içermiyor | T151 paketi; 3 kaynak md5 eşit | Senaryo PASS; **TEST'e yüklendi, parmak izi eşit** | — | Hayır (kapandı) | `t151_kombi_reference_data.sql` | TEST yazma |
| İl/ilçe (TEST) | Yalnız sentetik il | Aynı | T151 paketi; yeni yerel senaryo | 14/14; **TEST'e yüklendi, md5 eşit** | — | Hayır (kapandı) | `t151_turkey_locations.sql` | — |
| Yetki açıkları | 25+25 tabloda TRUNCATE vb.; PUBLIC EXECUTE | Varsayılan ACL | En dar revoke migration'ı ve geri alma dosyası | 12/12, finans PASS; **TEST'e uygulandı, sonrası doğrulama PASS** | supabase_admin varsayılanları platformda; kombi ve il/ilçe geri alma dosyaları artık TEST'te reddeder | Hayır (kapandı) | `20261211160000_t152_…sql` | TEST migration |
| Migration guard | Yetki kontrolü, uygulama sonrası doğrulama ve geri alma yoktu | T151 kapsamı | `--privileges`, `--verify-after`, geri alma şartı | 15/15 | — | Hayır | — | — |
| Teknisyen/admin görünürlüğü | Teşhis özeti yoktu | Talep kaydı adaysız | Ön teşhis özeti (web ve mobil teknisyen, admin) | Testler PASS, derlemeler başarılı | Görsel deneme yok | Hayır | — | Preview |
| Fiyatta il/ilçe farkı | Modellenmemiş | Şemada bölge yok | Öneri: ilk yayında tek tarife; gerekirse bölge sütunu | — | Ürün kararı | Hayır | — | Ürün kararı |
| T142 SQL takımı | Başarısız | T143 bilinçli davranış değişikliği | Belgelendi; T143 A03 yeni davranışı test ediyor | — | — | Hayır | — | — |
| Turbopack yerel build | Panik | `node_modules` junction'ı | webpack build ile doğrulandı | 3 build başarılı | Yalnız yerel ortam | Hayır | — | — |

**Karar:** Kritik sorun (kombi fiyat kuralı) kaldığı için **görev tamamlandı denemez.** Kod, test ve paketler hazır. Kalan adımların hepsi aşağıdaki ayrı onaylara bağlı.

## 4. Ayrı onay gerektiren işlemler (tek tek)

1. ~~TEST: kombi katalog paketini uygula~~ — **yapıldı** (kurucu `psql` ile uyguladı; doğrulama PASS).
2. ~~TEST: il/ilçe paketini uygula~~ — **yapıldı** (kurucu `psql` ile uyguladı; doğrulama PASS).
3. ~~TEST: güvenlik migration'ını uygula~~ — **yapıldı** (koruma betiği kuru çalıştırma ve `--verify-after` PASS).
4. İşletme: kombi fiyat tablosunu onayla; ardından TEST'e fiyat paketini uygula.
5. Git: T152 değişikliklerinin commit'i ve push'u.
6. Vercel Preview dağıtımı ve ekranların görsel denetimi.
7. Gerçek iyzico Sandbox ile kombi talebi uçtan uca denemesi.

Production ve eski Staging: hiçbir işlem önerilmiyor ve yapılmadı.
