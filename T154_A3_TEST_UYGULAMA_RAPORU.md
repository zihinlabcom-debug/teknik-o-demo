# T154 A3 — TEST Migration Uygulama Raporu

- **Tarih:** 2026-12-12
- **Hedef:** Hosted TEST `ysbaycbflopdmzwfhhnc`
- **Commit:** `622a616e`
- **Migration:** `20261213100000_t154_a3_submerchant_writers.sql`
- **Onay:** Kullanıcı, ön kontrol raporundan (`T154_A3_TEST_ON_KONTROL_RAPORU.md`, karar UYGULANABİLİR) sonra "Evet, uygula" dedi.

**Sonuç:** A3 TEST'e **tek işlemle uygulandı ve doğrulandı**.
- TEST geçmişi 16'dan **17** kayda çıktı.
- Kaydedilen ifade, commit'teki dosyayla bayt düzeyinde aynı.
- Oluşan nesneler, yerel replikada doğrulanan yapıyla birebir aynı.

**Yapılmayanlar:**
- Production (`dvrjwsbfircyngjggdxx`) ve eski Staging (`ygrvtndujbmeatexjdej`) projelerine bağlanılmadı.
- Veri yazılmadı: iki tablo da boş kaldı.
- `merchant_model=standard` değişmedi.
- Gerçek iyzico çağrısı, deploy ve push yapılmadı.

---

## 1. Uygulama yöntemi

A1 ve T152'nin onaylı yöntemi izlendi:
- Supabase MCP `execute_sql` ile **tek işlem**.
- Migration ve `schema_migrations` kaydı aynı işlemde yazıldı.
- `apply_migration` kullanılmadı, çünkü sürümü kendi zaman damgasıyla yazıyor.
- Kayıt deseni A1 ile aynı: `created_by` boş, `statements` tek eleman.

**Gönderilen metin:**
- Commit'teki dosyanın baytlarından otomatik üretildi (`output/t154-a3/build-apply.cjs`).
- Migration gövdesi, dosyanın kendi `begin;`/`commit;` satırları çıkarılarak dış işleme yerleştirildi. Geçmiş kaydına ise dosyanın tamamı aynen yazıldı.
- Boyut: 34.077 bayt; SHA-256 `5a8f0216357658a98deaba2783c2488bd31911339a41b09e9b50b4811bdc94d3`.

İşlemde, commit'ten önce çalışan üç güvenlik kapısı vardı. Herhangi biri başarısız olsaydı işlemin tamamı geri alınacaktı:

| Kapı | Koşul |
|---|---|
| Ön durum | Geçmiş tam 16 kayıt, son kayıt `20261212100000`, A3 kaydı yok |
| Kayıt eşleşmesi | Yazılan ifadenin md5 değeri = commit'teki dosyanın md5 değeri `684ec252ba13e25c74264f61c404df54`; uygulama sonrası kayıt sayısı 17 |
| Katalog parmak izi | `e8f1f59d51fbf8f34c8bd2ce983a8a60`. Kapsamı: A3'ün 13 fonksiyonu ve A1'in 3 fonksiyonu (sahip, gövde md5, `volatility`, `SECURITY DEFINER`, `search_path`, dönüş türü, yetkiler), iki tablodaki bütün tetikleyiciler ve etkinlik durumları, tablo yetkileri ve RLS, satır sayıları, `merchant_model` |

Migration'ın kendi öz denetimi de işlem içinde çalıştı: `merchant_model=standard` olmalı, yetki sapması olmamalı.

**Önce yerel replikada aynen denendi** (`hizmetpey-t151-t154a1-20261212`, ağ bağlantısı yok):

| Adım | Sonuç |
|---|---|
| Replikadaki A3 nesneleri geri alma betiğiyle kaldırıldı | 16 kayıt, A3 nesnesi 0 |
| Uygulama metni `postgres` rolüyle çalıştırıldı | Çıkış 0; 17 kayıt; md5 `684ec252…`; parmak izi `e8f1f59d…` |
| Aynı metin ikinci kez çalıştırıldı | **Reddedildi** ("not the expected 16-record state"), değişiklik yok |
| A1 ve A3 SQL entegrasyon testleri | `PASS / A1_PLUS_A3` ve `PASS` |

## 2. TEST'te uygulama sonrası durum (salt okunur doğrulama)

| Kontrol | Sonuç |
|---|---|
| Geçmiş | **17** kayıt. İlk 16 kayıt manifestle birebir aynı (değişmedi). Yeni kayıt: `20261213100000 t154_a3_submerchant_writers`, md5 `684ec252ba13e25c74264f61c404df54`, 1 ifade |
| Katalog parmak izi | `e8f1f59d51fbf8f34c8bd2ce983a8a60` (**replikayla aynı**) |
| A3 fonksiyonları | 13'ü de `SECURITY DEFINER` ve `search_path=""` |
| `anon` / `authenticated` EXECUTE | 13 fonksiyonun **hiçbirinde** yok |
| `service_role` EXECUTE | Yalnızca 9 RPC'de var (`reserve`, `mark_submitted`, `record_key`, `release`, `activate`, `set_status`, `get`, `eligibility`, `platform_submerchant_ready`). İki tetikleyici fonksiyonunda, `json` ve `runtime_check` fonksiyonlarında yok. |
| Tetikleyiciler | `finance_submerchants_guard` (A1), `finance_submerchants_status_guard` (A3), `finance_payout_assignments_guard` (A1), `finance_payout_assignments_target_eligible` (A3). Hepsi etkin (`O`). |
| `service_role` tablo yetkisi (`finance_submerchants`) | Yalnızca SELECT; INSERT ve UPDATE yok |
| Satırlar | `finance_submerchants` 0, `finance_payout_assignments` 0 |
| Çalışma zamanı | `provider=iyzico`, `environment=sandbox`, `gate_mode=test_only`, `merchant_model=standard` (değişmedi) |

**T152 yetki "sonra" görüntüsü:**

| Kontrol | Sonuç |
|---|---|
| Uygulayıcı | `postgres` |
| RLS'si kapalı tablo | 0 |
| `search_path`'siz SECURITY DEFINER fonksiyon | 0 |
| PUBLIC çalıştırma yetkisi olan fonksiyon | 0 |
| `anon`/`authenticated` rollerinde bakım yetkisi olan tablo | 0 |

## 3. Guard doğrulaması (`--verify-after`)

`output/t154-a3/verify-after.mjs`:
- `verifyAfter`: **`verified`**. 17 kayıt var ve uygulanan kayıt planlanan dosyayla eşleşiyor.
- Yetki kontrolü ("sonra" aşaması): **`checked`**.
- Güncellenmiş manifest ile canlı geçmiş karşılaştırması: **`allowed`**, son kayıt `20261213100000`, 17 kayıt, bekleyen 0.
- A3 dosyasının yeniden çalıştırılması: **reddedildi** (`T151_ALREADY_APPLIED`).

İlk denemede guard, manifest henüz güncellenmediği için `T151_HISTORY_DRIFT` (`unexpected 20261213100000`) verdi. Bu, manifest kaydı eklenmeden önce beklenen sonuçtur. Manifest güncellendikten sonra bütün adımlar geçti.

## 4. Depo güncellemeleri (commit edilmedi)

| Dosya | Değişiklik |
|---|---|
| `supabase/hosted-test/history-manifest.json` | `20261213100000 t154_a3_submerchant_writers` kaydı eklendi (1 ifade, md5 `684ec252…`) |
| `supabase/hosted-test/history/20261213100000_t154_a3_submerchant_writers.json` | Yeni. TEST'teki `statements` dizisi; commit'teki dosyanın tamamı, LF satır sonlu. Biçimi A1 dosyasıyla aynı. |
| `tests/t151-db-alignment.test.mjs` | Geçmiş 17 kayıt. A3 `PENDING_AFTER_HEAD` → `APPLIED_AFTER_T151`; son kayıt `20261213100000`. Bekleyen dosya kuralını sınayan örnek sürümler `2026121300000x` → `2026121400000x` olarak güncellendi; A1 kayıt commit'indeki (`e453d03a`) aynı emsal. |
| `tests/t154-submerchant.test.mjs` | Yeni test **A3-15**: uygulamadan önce guard A3'e katı kipte izin veriyordu; kayıt commit'teki dosyayla bayt düzeyinde aynı ve md5 eşleşiyor; yeniden çalıştırma `T151_ALREADY_APPLIED` ile reddediliyor. |
| `T154_A3_TEST_ON_KONTROL_RAPORU.md`, bu rapor | Yeni |

Kanıt dosyaları git tarafından yok sayılan `output/t154-a3/` klasöründe:
- `build-apply.cjs`
- `a3-test-apply.sql`
- `a3-catalog-fingerprint.sql`
- `replica-apply.txt`
- `manifest-before-apply.json`
- `test-history-snapshot.json`
- `test-history-after.json`
- `test-privileges-before.json`
- `test-privileges-after.json`
- `guard-dry-run.json`
- `verify-after.mjs`

## 5. Testler

| Kontrol | Sonuç |
|---|---|
| `t151-db-alignment`, `t152-migration-guard`, `t154-a1-marketplace-foundation`, `t154-submerchant` | **37/37 PASS** (A3-15 eklenmeden önce). A3-15 dahil `t154-submerchant` 15/15. |
| `npm test` | **1411/1411 PASS**, 0 fail (çıkış kodu 0); önceki 1410 + A3-15 |
| `eslint` (değişen test dosyaları) | 0 hata, 0 uyarı |

## 6. Etki ve sonraki adımlar

**Etki:**
- A3 RPC'leri TEST'te `service_role` ile çağrılabilir durumda; TEST'te `provider=iyzico/sandbox` olduğu için çalışma zamanı kontrolünden geçerler.
- Bunları çağıran teknisyen rotası (`/api/technician/odeme-hesabi`) TEST'e **deploy edilmedi**.
- Rota deploy edilse bile `IYZICO_MARKETPLACE_ENABLED` kapalıyken `marketplace_disabled` döner ve DB'ye yazmaz.
- Standart ödeme akışı etkilenmez.

**Geri alma** (ayrı onay gerekir):
- `rollback/20261213100000_…rollback.sql` yalnızca 2 tetikleyiciyi ve 13 fonksiyonu kaldırır; veri silmez.
- Ardından `supabase migration repair --status reverted 20261213100000` ve `--verify-after` gerekir.

**Bekleyen onaylar:**
- Bu kayıt değişikliklerinin commit ve push'u.
- Teknisyen rotasının TEST'e deploy'u ve gerçek Sandbox alt üye kaydı (A7/T29).
- A4.
