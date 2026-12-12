# T154 A6 — Preview İşlevsel Doğrulama Raporu

- **Tarih:** 2026-12-13
- **Commit:** `003e0572` (dal `codex/t112-native-mobile`)
- **Yöntem:** Yalnızca okuma. Kimliksiz HTTP istekleri, Vercel API ve salt okunur TEST sorguları kullanıldı. Bu doğrulama sırasında tick çalıştırılmadı, veritabanına yazılmadı; deploy, cron, Vault ve Marketplace ayarları değiştirilmedi.

## Dağıtımlar

| Proje | Dağıtım | Durum |
|---|---|---|
| teknik-o-customer | `dpl_DbMm2LoFcvbLDFfWArBqfuf94vJZ` | READY |
| teknik-o-admin | `dpl_3aM31xNxyj4rQEDz3dPcPPwgDfWy` | READY |
| teknik-o-technician | `dpl_BddCMuiAV52y3bE4ByStLJ5b7Cir` | READY |
| teknik-o-demo | `dpl_Gxd3n9Bhta6YEAq3Cc42grojbPW3` | READY |
| hizmetpey-t112-native | `dpl_Ao5RHsdcjZUUQqmvWfXuwQ8u7GTd` | **ERROR**. Beşinci bir proje; A6 ile ilgisi bu çalışmada incelenmedi. |

## Sonuçlar

| # | Kontrol | Sonuç | Kanıt |
|---|---|---|---|
| 1a | `/api/internal/t154/payout-tick` dağıtımda var | **BAŞARILI** | `GET` isteği `405` döndü: rota var, yalnızca POST kabul ediyor. Rota olmasaydı `404` dönerdi. |
| 1b | Yetkisiz POST reddediliyor | **BAŞARILI** | Başlıksız ve sahte `Bearer` başlıklı POST'lar `503 {"error":"Hak ediş çalışanı yapılandırılmadı."}` ve `Cache-Control: no-store` döndü. İstek tick koduna ulaşmadı. |
| 1c | Gizli anahtar varken yanlış anahtarın `403` ile reddi | **DOĞRULANAMADI** | Preview'da `T154_PAYOUT_CRON_SECRET` tanımlı değil, bu yüzden rota ilk adımda `503` veriyor ve `403` yoluna hiç geçilmiyor. Bu yol yalnızca birim testleriyle doğrulandı. |
| 2a | `/admin/hak-edis` dağıtıldı ve oturum kontrolü çalışıyor | **BAŞARILI** | Oturumsuz istek `307` ile `/giris-admin` sayfasına yönlendirildi; giriş sayfası `200` döndü. |
| 2b | `/api/admin/t154/payouts` yetkisiz erişime kapalı | **BAŞARILI** | Oturumsuz POST, hem doğru hem yabancı `Origin` ile `401 {"error":"Bu işlem için yetkiniz yok."}` döndü. |
| 2c | Oturumlu yönetici sayfasının gerçekten görüntülenmesi | **DOĞRULANAMADI** | Yönetici oturumu açılmadı; parola girmek bu çalışmanın kapsamı dışında. |
| 3a | Panel veri modeli TEST'teki A6 nesneleriyle uyumlu | **BAŞARILI** | `t154_admin_payout_overview` bir yönetici kimliğiyle salt okunur işlemde çağrıldı. Üst alanlar (`actions, assignments, health, issues, ledger, operations, runs`) ile `health` ve `ledger` alanları sayfanın `PayoutOverview` tipiyle birebir aynı. Sayımlar tablolarla uyumlu: hepsi 0. Pazaryeri kapalı, zamanlayıcı kurulu değil. |
| 3b | Veritabanı yönetici olmayanı reddediyor | **BAŞARILI** | Yönetici olmayan ve boş kimlikle yapılan çağrılar `T100 forbidden` ile reddedildi. `authenticated` overview'ı, `anon` ise action fonksiyonunu çağıramıyor; `service_role` çağırabiliyor. |
| 4a | Customer Preview TEST'e bağlı | **BAŞARILI** | Dala özel `NEXT_PUBLIC_SUPABASE_URL` değeri (gizli değil) `https://ysbaycbflopdmzwfhhnc.supabase.co`. `hiddenProductionEnvCount=0`. İstemci paketinde Production adresi bulunmadı; Supabase adresi yalnızca sunucu tarafında. |
| 4b | Admin Preview TEST'e bağlı | **DOĞRULANAMADI (bu çalışmada)** | Dala özel `NEXT_PUBLIC_SUPABASE_URL` şifreli tutuluyor ve bilerek çözülmedi. Kullanıcının bağımsız doğrulaması TEST'i gösteriyor; bunu ayrıca tekrarlamadım. |

## Hata ve öneri

Kontrol edilen alanlarda hata yok.

- **Not:** 1c kontrolü ve gelecekte zamanlayıcının kurulması için Preview'a `T154_PAYOUT_CRON_SECRET` eklenmesi gerekiyor. Bu bir hata değil; ayrı onay gerektiren bir yapılandırma adımı. Aynı değer Vault'a da `hizmetpey_t154_cron_secret` olarak yazılmalı.

## Ek: Yönetici paneli son doğrulaması (2026-12-13)

Kullanıcı tarayıcı panelinde TEST yönetici hesabıyla kendisi giriş yaptı; kimlik bilgileri ajan tarafından görülmedi veya girilmedi. Sayfa yalnızca okundu, hiçbir düğmeye basılmadı.

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Yetkili oturumla `/admin/hak-edis` açılıyor | **BAŞARILI** | Sayfa yüklendi; başlıkta "TEST" ve "Yetkili yönetici" etiketleri var. Konsolda hata yok. |
| Durum özeti | **BAŞARILI** | "Pazaryeri: Kapalı · Zamanlayıcı: Kurulu değil · Son çalışma: —". TEST'teki `runtimeReady=false`, `cronInstalled=false` ve `lastWorkerRunAt=null` değerleriyle aynı. |
| Uyarılar | **BAŞARILI** | "Uyarı yok."; health sayaçlarının hepsi 0. |
| Muhasebe özeti | **BAŞARILI** | Usta alacağı, HizmetPey komisyonu ve iyzico işlem ücreti 0,00 TRY; kayıtlı onay 0. Pazaryeri ledger'ı 0 satır. |
| Hak edişler / uzlaştırma / iyzico işlemleri / çalışma kayıtları / müdahaleler | **BAŞARILI** | Beş bölüm de boş durum metnini gösteriyor; TEST'teki 0 satırla uyumlu. |
| Boş durumda yanıltıcı bilgi yok | **BAŞARILI** | Sahte tutar, tarih veya işlem düğmesi yok. Sayfadaki tek etkileşimli öğe menü düğmesi; müdahale düğmeleri yalnızca kayıt olduğunda gösteriliyor. |
| Yetkisiz erişim koruması | **BAŞARILI** | Oturumsuz ve sahte çerezli istekler `307 → /giris-admin`; API isteği `401`. |
| Kayıt içeren durumun görüntülenmesi | **DOĞRULANAMADI** | TEST'te pazaryeri kaydı yok; bu görünüm gerçek Sandbox testinde kontrol edilmeli. |
