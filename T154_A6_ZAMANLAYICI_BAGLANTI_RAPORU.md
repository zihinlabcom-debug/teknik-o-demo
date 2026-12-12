# T154 A6 — Güvenli Zamanlayıcı Bağlantısı Raporu

- **Tarih:** 2026-12-12/13 (UTC 21:00–21:35)
- **Kapsam:** İki gizli anahtarın yapılandırılması ve customer Preview dağıtımının yenilenmesi. Gizli anahtarın değeri bu raporda yer almıyor.

## Yapılanlar

| Adım | Sonuç |
|---|---|
| Anahtar üretimi | Node `crypto.randomBytes(36)`, base64url, 48 karakter. Yerel ve erişimi kısıtlı bir geçici dosyaya yazıldı; ekrana yalnızca uzunluğu ve SHA-256 özeti (`cb8a556f…8c71`) basıldı. Yeni bir değer; `CRON_SECRET` kullanılmadı. |
| Vercel | `teknik-o-customer` projesinde `T154_PAYOUT_CRON_SECRET` oluşturuldu: **Secret (sensitive)**, yalnızca **Preview (`codex/t112-native-mobile`)**. Değer dosyadan stdin ile Vercel CLI'a verildi. Başka projelere ve Production'a dokunulmadı. |
| Supabase TEST Vault | `hizmetpey_t154_cron_secret`, `vault.create_secret` ile tek kayıt olarak eklendi. Vault'taki değerin SHA-256 özeti üretilen değerinkiyle aynı (`cb8a556f…8c71`, 48 karakter). `hizmetpey_t154_payout_tick_url` **eklenmedi**. |
| Preview yenileme | Mevcut customer dağıtımı (`teknik-o-customer-1uj87m7fk…`) `vercel redeploy --target preview` ile yeniden derlendi. Yeni dağıtım `dpl_G9chom9XEdtSN836Zws5LH9XYbkQ`: READY, target preview, commit `003e0572`. Dal takma adı `teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app` bu dağıtıma geçti. Production'a dağıtım yapılmadı. |
| Temizlik | Geçici anahtar dosyası silindi. Repo ve raporlarda değer araması yapıldı: bulunamadı. |

## Doğrulama

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Yanlış anahtar `403` ile reddediliyor | **BAŞARILI** | Hem yeni dağıtımda hem dal takma adında başlıksız, yanlış 48 karakterli, kısa ve `Basic` şemalı isteklerin hepsi `403 {"error":"Yetkisiz."}` döndü. Değişkenden önce bu istekler `503` alıyordu; artık anahtar yükleniyor ve sabit zamanlı karşılaştırma devrede. `GET` hâlâ `405`. |
| Doğru anahtar yalnızca yetkili erişime izin veriyor | **DOĞRULANAMADI (canlı)** | Talimat gereği doğru anahtarla istek gönderilmedi, çünkü bu tick'i çalıştırırdı. Dolaylı kanıt: Vercel'e ve Vault'a aynı dosyadaki değer yazıldı ve Vault özeti eşleşiyor. Vercel'deki Secret değeri geri okunamadığı için oradaki eşleşme kaynağın aynı olmasına dayanıyor. Canlı doğrulama ilk onaylı tick'te yapılabilir. |
| Zamanlayıcı kurulmadı | **BAŞARILI** | Cron işleri yalnızca `hizmetpey-t100-finance-tick`; `cronInstalled=false`. `t154_install_payout_cron()` çağrılmadı. |
| Marketplace kapalı | **BAŞARILI** | `merchant_model=standard`, `runtime_ready=false`, runtime `sandbox / test_only`, değişmedi. |
| Finans kayıtları değişmedi | **BAŞARILI** | Niyet, transaction, ledger, uzlaştırma, iyzico işlemi ve finalization sayıları 11/22/12/0/0/10. Toplu md5 `e86448238f0623b3543ef19787f39389`, uygulama öncesiyle aynı. A5 ve A6 tabloları 0 satır; tick kaydı 0, pg_net T154 isteği 0. Migration kaydı 19. |

## Not

- **Değerin görünürlüğü:** Vault'a yazmak için değer bir kez Supabase MCP sorgusunun içinde gönderildi, yani bu ajan oturumunun kaydında görünüyor. Rapora, git'e ve konsol çıktısına yazılmadı. Daha sıkı bir gereksinim varsa anahtar ileride Vercel'de ve Vault'ta birlikte yenilenebilir: yeni değer, `vault.update_secret` ve Preview'ın yeniden derlenmesi.
- **Eski dağıtım:** Önceki customer dağıtımı (`1uj87m7fk`) değişkeni almadığı için hâlâ `503` veriyor; dal takma adı yeni dağıtımı gösteriyor.
- **Sonraki adımlar ayrı onay gerektiriyor:** Vault'a `hizmetpey_t154_payout_tick_url` eklenmesi, `t154_install_payout_cron()` çağrısı ve Marketplace geçişi.

## Ek: TEST zamanlayıcı kurulumu (2026-12-12, 21:50–21:54 UTC)

### Ön kontroller (salt okunur, hepsi geçti)
- 19 migration, baş `20261216100000`; kilit `null`; `merchant_model=standard`; `runtime_ready=false`; runtime `sandbox / test_only`.
- Vault'ta yalnızca `hizmetpey_t154_cron_secret` vardı; SHA-256 özeti değişmemiş (`cb8a556f…`). Cron'da yalnızca T100 işi vardı.
- `t154_install_payout_cron()` yalnızca `postgres` tarafından çalıştırılabiliyor (`service_role` çalıştıramıyor). Oturum `postgres` olarak açıldı.
- Dal takma adı `teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app` → `dpl_G9chom9X…` (READY, target preview, commit `003e0572`). Rota yanlış anahtara `403` veriyor.

### Uygulama (tek transaction, kapılı)
- Kapılar: postgres oturumu, 19 migration, kilit `null`, model `standard`, Marketplace kapalı, adres kaydı ve T154 cron işi önceden yok, anahtar özeti aynı, adreste Production kalıbı yok.
- `vault.create_secret`: `hizmetpey_t154_payout_tick_url` = `https://teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app/api/internal/t154/payout-tick`. Production adresi kullanılmadı; fonksiyonun kendi kalıp kontrolü de yalnızca `teknik-o-customer-git-…-teknik-o.vercel.app` Preview adreslerini kabul ediyor.
- `t154_install_payout_cron()` → iş `hizmetpey-t154-payout-tick` (jobid 2), `* * * * *`, komut `select public.t154_enqueue_payout_tick();`.
- Sonradan kapılar: tek T154 işi, toplam 2 iş, model ve Marketplace değişmedi, anahtar özeti aynı. İşlem commit edildi.

### Doğrulama (21:53 UTC)
| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Zamanlayıcı çalışıyor | **BAŞARILI** | 21:51, 21:52, 21:53 çalışmaları `succeeded`. `cronInstalled=true`. |
| Yalnızca TEST/Preview adresi | **BAŞARILI** | Vault adresi onaylı Preview takma adıyla birebir aynı. |
| Güvenli kimlik doğrulaması | **BAŞARILI** | Tetikleyici, Vault'taki anahtarı `Authorization: Bearer` başlığıyla gönderecek şekilde tanımlı; anahtar değişmedi. Rota yanlış anahtara `403` veriyor. |
| Marketplace kapalıyken hiçbir şey başlatmıyor | **BAŞARILI** | `runtime_ready=false` olduğu için tetikleyici hemen dönüyor: T154 çalışma kaydı 0, pg_net kuyruğunda T154 isteği 0. Bu sürede gelen 3 pg_net yanıtının içeriği T100 finans tick'ine ait (`checked/verified/pending`). |
| Hata durumu | **BAŞARILI** | `failedRunsLastHour=0`, `staleEnqueued=0`; T100 işinde son 10 dakikada hata yok. |
| Finans verisi korunuyor | **BAŞARILI** | Sayılar 11/22/12/0/0/10, toplu md5 `e86448238f0623b3543ef19787f39389` (öncesiyle aynı). A5/A6 tabloları 0 satır. Migration 19. |
| Doğru anahtarla uçtan uca istek | **DOĞRULANAMADI** | Marketplace kapalı olduğu için tetikleyici HTTP isteği göndermiyor. Bu yol Marketplace açıldığında ilk çalışmada görülecek. |

### Geri dönüş
`select cron.unschedule('hizmetpey-t154-payout-tick');` işi kaldırır; gerekirse Vault'taki adres kaydı da silinebilir. İkisi de finans verisine dokunmaz.
