# T146 — iyzico Sandbox / Supabase TEST otomatik finans testleri

Ürün kodunu değiştirmeden, ürünün gerçek sunucu fonksiyonlarını (ödeme aksiyonları, usta/admin/müşteri
sunucu katmanı, T100 tick/finalization) Node içinden çalıştırır. Üç mod vardır:

| Mod | Komut | Sağlayıcı | Veritabanı |
|---|---|---|---|
| **dry** (varsayılan) | `node tests/t146-live-sandbox/run.mjs --scenario T02` | Engelli | TEST'e yalnız okuma (service key varsa) |
| **local** | `node tests/t146-live-sandbox/run.mjs --scenario all --local` | Simüle (imzalı yerel sahte Sandbox) | İzole, ağsız Docker PG (`hizmetpey-t145-final-20261210`) |
| **live** | `node --env-file=<repo dışı>.env tests/t146-live-sandbox/run.mjs --scenario T02 --confirm-live` | Gerçek Sandbox, senaryo bütçesiyle sınırlı | Supabase TEST (yeni, izole kayıtlar) |

Öz testler: `node --test tests/t146-live-sandbox/selftest.mjs` (ağ, DB ve ürün kodu kullanmaz).

## Canlı mod için gerekenler (kullanıcı sağlar, repo dışında tutulur)

`%USERPROFILE%\.hizmetpey\t146-live.env` gibi repo dışı bir dosyada:

```
IYZICO_SANDBOX_API_KEY=sandbox-...
IYZICO_SANDBOX_SECRET_KEY=sandbox-...
SUPABASE_SERVICE_ROLE_KEY=<TEST projesi service_role>
T146_CUSTOMER_ID=<is_test müşteri; varsayılan adres + telefon + e-posta>
T146_CUSTOMER2_ID=<ikinci is_test müşteri (yetkisiz erişim testi)>
T146_TECHNICIAN_ID=<is_test, onaylı, boyama kategorisi, müşteri ili>
T146_ADMIN_ID=<is_test admin>
T146_LIVE_APPROVED_SCENARIOS=T02          # her canlı koşu için açıkça onaylanan senaryolar
# İsteğe bağlı: T146_AMOUNT=100.00  T146_ADDITIONAL_AMOUNT=50.00
# İsteğe bağlı koruma kanıtı: T146_PROTECTED_INTENTS=<id,...>  T146_PROTECTED_ISSUES=<id,...>
```

`--confirm-live` tek başına yetki değildir: koruma (guard) + `T146_LIVE_APPROVED_SCENARIOS` + DB parmak izi
(`finance_iyzico_integration_status` = test_only/iyzico/sandbox, aktörler aktif `is_test`) hepsi geçmelidir.
`--scenario all` canlı modda reddedilir.

## Güvenlik katmanları

1. **guard.mjs** – Production `dvrjwsbfircyngjggdxx` ve eski Staging `ygrvtndujbmeatexjdej` referansı ortamın
   herhangi bir değişkeninde görülürse ret; Supabase URL tam olarak TEST olmalı; iyzico host yalnız Sandbox;
   anahtarlar `sandbox-` biçiminde; service key TEST ref + service_role; ürün kapıları (fake finance kapalı,
   simulation-only kapalı, Vercel runtime yok).
2. **net.mjs** – `fetch` ürün kodu yüklenmeden değiştirilir. İzinli: Sandbox'ın 6 ödeme yolu (senaryo bütçesi
   bitince koşu iptal), TEST REST (dry-run'da yalnız okuma; `/auth`, `/storage`, `/functions` kapalı), Preview'a
   yalnız kimliksiz/geçersiz-Bearer negatif problar. Diğer her origin reddedilir. Loglarda gövde, başlık, anahtar,
   kart verisi yoktur; paymentId maskelenir.
3. **Kanıt** – `output/t146/<runId>/` (gitignore'da). Kimlikler maskelenir.

## Kimlik doğrulama notu

Senaryolar ürün sunucu fonksiyonlarını *kontrollü test aktörü* ile çağırır (`currentAccount` seam'i).
Bu, gerçek müşteri oturumu ile uçtan uca HTTP testi **değildir**; rapor seviyeleri buna göre etiketlenir
(`server`, `simulated`, `provider`). Gerçek oturumlu HTTP/UI testleri (T24–T27) ayrıca yapılmalıdır.

## Bilinen sınırlar

- `finance_iyzico_operations` service_role tarafından okunamaz (bilinçli). Operasyon kanıtı
  `finance_iyzico_get_operation` RPC'si ile, ürünün deterministik anahtarları üzerinden okunur;
  retrieve operasyonları listelenmez.
- Her usta en fazla 3 açık teklif tutar (`pre_t102_open_round`). Yalnız ödeme yapan senaryolar dağıtımı
  `broadcasting` bırakır; runner iş akışlı senaryoları önce çalıştırır.
- Canlı cron her dakika tick çalıştırır; runner finalizasyonu satır içinde işler, yarış ürün claim'leri ile
  tekilleştirilir ve T18/T20 ile ölçülür.
