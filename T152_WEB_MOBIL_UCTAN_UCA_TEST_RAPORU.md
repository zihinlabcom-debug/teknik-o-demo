# T152 — Web, Mobil ve Admin Uçtan Uca Test Raporu

Tarih: 11 Aralık 2026. Yerel, Preview ve gerçek sağlayıcı sonuçları ayrı tutulmuştur. **Bu görevde Preview dağıtımı yapılmadı ve gerçek sağlayıcı (OpenAI, Supabase yazma, iyzico) çağrısı yapılmadı.**

## 1. Yüzey envanteri (§11)

| Yüzey | Var olan | Eksikti → T152'de yapılan | Kalan uyumsuzluk |
|---|---|---|---|
| Müşteri web (`apps/customer`) | `/teshis` ve `/dashboard` kombi sohbeti; `servicePricePresentation`; `/api/operations/requests` ile ödeme bekleyen talep | Maksimum servis tutarı kartı (işçilik, parça, hizmet bedeli, "usta aşamaz" notu); kombi için kabul edilen maksimum fiyat (`boiler_maximum_price`) | Gerçek fiyat kuralı yok, bu yüzden TEST'te kombi talebi oluşmaz (K1) |
| Müşteri mobil (`mobile/apps/customer`) | `BoilerChatScreen` → `assessBoiler` → `parseAssessment` → fiyat aşaması; `createOwnMobileRequest`, `acceptedTotalMinor` eşleşmesi | Aynı sunucu fonksiyonlarını kullandığı için maksimum fiyat ve kabul otomatik geliyor; ek kod gerekmedi | Cihazda deneme yapılmadı (EAS veya simülatör kapsam dışı) |
| Teknisyen mobil (`mobile/apps/technician`) | Teklif ekranında tutar | **Ön teşhis özeti:** marka, model, kod, teşhis sonucu, olası arızalar ve göreli ağırlık, maksimum servis tutarı, üst sınırı belirleyen işlem, "kesin değildir" uyarısı. Kaynak sunucudaki `technicianOffers` → `readOwnOffer.diagnosisSummary`; `parseOwnOffer` sözleşmesi en çok 12 satırla ve uzunluk sınırıyla doğrular | — |
| Teknisyen web (`apps/technician/usta/yeni-isler`) | Teklif ücreti | Aynı ön teşhis özeti kartı | — |
| Admin (`apps/admin/admin/talepler/[id]`) | Değerlendirme satırları, fiyat ve teklifler, finans | Kombi için teşhis sonucu, olası arızalar, maksimum servis tutarı, belirleyici işlem, teşhis niteliği. Eksik fiyat kurallarını görmek için `pricing-gap-report.sql` | Eksik kural raporu için ayrı bir admin ekranı yok; şimdilik SQL raporu (risk düşük) |

**Aday kaydı kuralı:** Önceki bir tasarım kararı (`service-request-assessment.test.mjs`), geçici aday listesinin talebe yazılmamasını şart koşuyor. Bu karar korundu. Aday adları yalnız `priced_candidate` durumunda, kabul edilen maksimum fiyatın dayanağı olarak kaydedilir. Diğer durumlarda talep zaten oluşturulamıyor.

**Gizlilik:** Teknisyen özeti müşteri kimliği, adres veya iletişim bilgisi içermez; bunu test doğruluyor. Teklif aşamasında adres gösterilmemesi kuralı korundu.

## 2. Kombi raporu → fiyat → talep akışı

1. Müşteri sohbeti başlatır. Durum belirteci HMAC imzalıdır; istemci fiyatı değiştiremez.
2. Motor katalogdan aday ve soru seçer. Güvenlik ifadesinde `safety_stop` verir; fiyat ve katalog erişimi olmaz.
3. Olası tüm adaylar fiyatlıysa `priced_candidate` ve `maximumPrice` döner. Değilse `pricing_missing` ya da `uncertain_price` döner ve tutar gösterilmez.
4. Talep: `acceptedMaximumPrice` imzalı yanıttaki maksimum fiyatı yeniden doğrular. Sonra `create_iyzico_payment_pending_service_request_v3` (PRE_AUTH) çağrılır. Talebin `assessment_snapshot` alanına aday arızalar ve fiyat üst sınırı yazılır.
5. Dağıtım: `find_eligible_technicians` kategori, il ve ilçeye göre çalışır. Teknisyen teklif ekranında tutarı ve ön teşhis özetini görür.
6. Admin talep detayında arızayı, fiyatı, hizmeti ve finansı birlikte görür.

Yerelde doğrulanan halkalar:
- Adımlar 2–4 (kabul kapısına kadar): birim ve entegrasyon testleri
- Adım 4'ün veritabanı tarafı ve adım 5: il/ilçe senaryosunda gerçek RPC'lerle

Uygulama sunucusu, Supabase REST ve gerçek ödeme ile tam zincir **çalıştırılmadı**. Bunun için TEST verisi, fiyat kuralları ve Preview onayı gerekiyor.

## 3. Test sonuçları (yalnız yerel)

| Kontrol | Sonuç |
|---|---|
| `npm test` (kök; tüm `tests/*.test.mjs`) | **1372/1372** |
| TypeScript: kök, `apps/customer`, `apps/admin`, `apps/technician` | 0 hata |
| TypeScript: `mobile` (`npm run typecheck`) | 0 hata |
| Mobil testleri (`mobile`, `npm test`) | 341/341 |
| Customer build (`next build --webpack`) | Başarılı |
| Admin build (`next build --webpack`) | Başarılı |
| Technician build (`next build --webpack`) | Başarılı |
| Turbopack build (varsayılan `next build`) | **Ortam hatası:** `node_modules` başka bir çalışma ağacına giden Windows junction'ı; Turbopack bunu reddediyor. Aynı durum T150'de de belgelendi. Vercel'de temiz kurulumla sorun yok. Kod hatası değil |
| `t152-boiler-maximum-price.test.mjs` | 13/13 (talep kaydı, teknisyen özeti ve admin satırları dahil) |
| `tests/t152-locations/scenario.sh` | 14/14 |
| `tests/t152-security/integration.sh` | PASS |
| `tests/t152-pricing/scenario.sh` | PASS |

## 4. Değişen dosyalar (bu rapor kapsamı)

- `apps/technician/src/lib/operation-server.ts`: teklif sorgusu `assessment_snapshot`'ı okur, sunucuda kişisel veri içermeyen `diagnosisSummary`'ye çevirir; ham anlık görüntü teklif nesnesinden çıkarılır
- `apps/technician/src/lib/mobile-job.ts`: `diagnosisSummary` alanını DTO'ya aktarır (yeni bağımlılık yok)
- `apps/technician/src/app/usta/yeni-isler/page.tsx`: ön teşhis kartı
- `mobile/packages/contracts/src/index.ts`: `OwnOffer.diagnosisSummary` ayrıştırma
- `mobile/apps/technician/src/screens.tsx`: ön teşhis özeti
- `src/lib/service-request-assessment.ts` ve `service-request-assessment-display.ts`, ayrıca `apps/customer` kopyaları: kayıt ve gösterim

## 5. Kalan riskler ve onaylar

- Ekranlar Preview veya cihazda görsel olarak denenmedi. Preview dağıtımı ayrı onay gerektiriyor.
- Kombi talebinin TEST'te uçtan uca oluşması için şunlar gerekiyor: katalog paketi, il/ilçe paketi, gerçek fiyat kuralları ve Preview. Her biri ayrı onaylı adım.
- **Yayını engelliyor mu:** Kod tarafı hayır. Veri tarafı (K1, K3, K4) evet.
