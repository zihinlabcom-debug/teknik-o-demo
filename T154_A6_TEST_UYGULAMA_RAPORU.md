# T154 A6 — Supabase TEST Uygulama Raporu

- **Hedef:** Supabase TEST `ysbaycbflopdmzwfhhnc`
- **Tarih:** 2026-12-12, uygulama yaklaşık 19:45–19:50 UTC
- **Onay:** Kullanıcının "T154 A6 — TEST Kurulum Öncesi Kontrol ve Uygulama" talimatı. Aynı talimatla D7 hesap adları (`marketplace_provider_receivable`, `technician_payable`, `platform_commission_revenue`, `iyzico_fee_expense`) onaylandı.
- **Sonuç:** **Uygulandı ve doğrulandı.** TEST'te 19 migration kaydı var; kilit `null`, model `standard`, Marketplace kapalı.

## 1. Uygulanan dosya

| | Değer |
|---|---|
| Dosya | `supabase/migrations/20261216100000_t154_a6_payout_automation.sql` (değiştirilmedi) |
| SHA-256 | `49af2e52f648da4f766f5864d9b16809808d15bd77d373600be2f1f4267d39cc`, son düzeltme raporundaki değerle aynı |
| md5 | `c8c25624730c3433c0084f1b4e976042` |
| Boyut | 61.004 bayt, LF |
| Git durumu | **Commit edilmedi.** TEST'e çalışma alanındaki bu baytlar uygulandı. |

## 2. Uygulama öncesi kontroller (19:44 UTC, salt okunur)

| Kontrol | Beklenen | TEST |
|---|---|---|
| Migration kaydı | 18 | 18 |
| Son migration | `20261214100000` | `20261214100000` |
| A6 kaydı | yok | yok |
| `t154_finance_work_in_progress()` | `null` | `null` |
| `merchant_model` | `standard` | `standard` |
| `t154_payout_runtime_ready()` | `false` | `false` |
| A5 tabloları (items, assignments, operations, model history, submerchants) | boş | 0 / 0 / 0 / 0 / 0 |
| A6 nesneleri | yok | 0 |
| Katalog parmak izi | TEST/A6 öncesi | `6ec5cbed…/225`, `9bf44a98…/647`, `2b3c5027…/318`, `ba5d9b6c…/104`; replikayla aynı |
| Cron işleri | yalnızca T100 | `hizmetpey-t100-finance-tick` |
| Vault `hizmetpey_t154%` | 0 | 0 |

**T151 katı guard** (canlı geçmiş ve yetki anlık görüntüsüyle): `allowed`, baş `20261214100000`, 18 kayıt. Bekleyen **tek** migration `20261216100000` (sha256 `49af2e52…`). Rollback dosyası tanımlı, yetki kontrolü `checked`. Çıktı: `output/t154-a6/guard-dry-run.json`.

## 3. Uygulama yöntemi

A5'te kullanılan tek kopyalı kapılı yöntem uygulandı. Metin `output/t154-a6/build-apply.cjs` ile üretildi: `a6-test-apply.sql`, 64.872 bayt, SHA-256 `53acfa0d369c34abe1901ae128f720141c041e709140ec344c09faa2a2dec4aa`. Bütün adımlar tek bir transaction içinde çalıştı:

1. **Durum kapısı:** 18 kayıt, baş `20261214100000`, A6 kaydı yok, kilit `null`, model `standard`, Marketplace kapalı.
2. **Kayıt:** `schema_migrations` kaydı eklendi. İfade, migration dosyasının birebir baytları.
3. **md5 kapısı:** Kaydedilen ifadenin md5 değeri `c8c25624…` olmalı.
4. **Çalıştırma:** Migration kayıttan çalıştırıldı (yalnızca `begin;` ve `commit;` satırları çıkarılarak). Migration'ın kendi ön kontrolü ve öz denetimi de geçti.
5. **Sonraki kapı:**
   - 19 kayıt;
   - tüm `public` kataloğunun parmak izi yerel A6 provasıyla aynı;
   - A6 tabloları boş;
   - `hizmetpey-t154-payout-tick` cron işi yok;
   - model `standard`, Marketplace kapalı, kilit `null`.

Herhangi bir kapı başarısız olsaydı işlemin tamamı geri alınacaktı.

- **Gönderim:** Supabase MCP `execute_sql`. CLI kullanılmadı; `cli_login_postgres` rolüne dokunulmadı.
- **Replika provası:** Aynı metin önce ağ bağlantısız yerel replikada çalıştırıldı. Sonuç 19 kayıt ve beklenen parmak izi oldu; ikinci çalıştırma `T154_A6_APPLY_REFUSED` ile reddedildi. Ardından replika rollback ile A6 öncesine döndürüldü (parmak izi TEST ile aynı, 18 kayıt) ve konteyner durduruldu.
- **TEST sonucu:** `post_commit | migrations=19 | wip=null`.

## 4. Uygulama sonrası doğrulama (19:50 UTC, salt okunur)

| Kontrol | Sonuç |
|---|---|
| Migration kaydı | **19**, baş `20261216100000` |
| A6 kaydı | ad `t154_a6_payout_automation`, tek ifade, md5 `c8c25624730c3433c0084f1b4e976042`, `created_by` boş |
| Eski 18 kayıt | Toplu özet `2dfb996cb08ddae1d621d40923240fce`, ön kontrol anlık görüntüsüyle aynı; değişmedi |
| T151 `--verify-after` | `verified`, 19 kayıt, yetki aşaması `after` kontrol edildi (`output/t154-a6/guard-verify-after.json`) |
| Katalog parmak izi | fn `15a482ea…/239`, con `12135363…/683`, rel `f09dd32b…/331`, trg `a3243437…/108`; **yerel A6 provasıyla birebir aynı** |
| Yetki anlık görüntüsü | Öncekiyle aynı: RLS kapalı tablo yok, `search_path` ayarı olmayan SECURITY DEFINER fonksiyon yok, herkese açık EXECUTE yok, uygulama rollerinde bakım yetkisi yok |
| A6 tabloları RLS | 3/3 açık |
| `anon` / `authenticated` | A6 tablolarına erişim 0; hiçbir `t154_*` fonksiyonunu çağıramıyor (0) |
| `service_role` | A6 tablolarında yalnızca SELECT (3 tablo), yazma 0; `t154_install_payout_cron` ve `t154_payout_post_ledger` çağrılamıyor |
| Eski `finalize_retrieve` imzası | Yok; yalnızca 17 parametreli sürüm var |

### Finans kayıtlarının korunması

| | Önce | Sonra |
|---|---|---|
| Ödeme niyeti / transaction / ledger | 11 / 22 / 12 | 11 / 22 / 12 |
| Uzlaştırma / iyzico işlemi / T100 finalization | 0 / 0 / 10 | 0 / 0 / 10 |
| Niyet, transaction, ledger ve finalization satırlarının toplu md5'i | `e86448238f0623b3543ef19787f39389` | `e86448238f0623b3543ef19787f39389` |
| A5 tabloları | 0 | 0 |
| A6 tabloları (tick runs / pazaryeri ledger / yönetici işlemleri) | yok | 0 / 0 / 0 |

### Zamanlayıcı, Marketplace ve iyzico

- **Zamanlayıcı:** Cron işleri yalnızca `hizmetpey-t100-finance-tick`. `hizmetpey-t154-payout-tick` **kurulmadı**; `t154_payout_health().cronInstalled=false`.
- **Vault:** `hizmetpey_t154%` adlı sır sayısı 0; Vault'a dokunulmadı.
- **Marketplace:** `merchant_model=standard`, `t154_payout_runtime_ready()=false`, runtime `sandbox / test_only`, değişmedi.
- **Tetikleme denetimi:** `t154_enqueue_payout_tick()` çağrıldı ve Marketplace kapalı olduğu için hiçbir şey yapmadan `null` döndü. Tick kaydı açılmadı (0 satır), pg_net isteği oluşmadı (`t154` içeren kuyruk isteği 0).
- **iyzico:** Hiçbir iyzico çağrısı yapılmadı. `finance_iyzico_operations` ve `finance_marketplace_operations` boş.

## 5. Dokunulmayanlar

- Staging, Production, Vercel (ortam değişkenleri ve deploy), Vault, cron kurulumu, Marketplace bayrakları.
- Eski finans kayıtları, A5 migration dosyası, eski 18 migration kaydı.
- `cli_login_postgres` rolü.
- Commit, push ve merge yapılmadı.

## 6. Kalan konular

1. **Repo manifesti:** `supabase/hosted-test/history-manifest.json` henüz A6'yı içermiyor. Bu yüzden t151 guard canlı TEST geçmişine karşı `T151_HISTORY_DRIFT` verecek. R2'deki gibi ayrı, onaylı bir kayıt değişikliği gerekiyor: `history/20261216100000_t154_a6_payout_automation.json`, manifestte 19. kayıt ve `tests/t151-db-alignment.test.mjs` güncellemesi.
2. **Commit edilmemiş A6 kodu:** TEST'teki şema artık commit edilmemiş A6 dosyalarına bağlı (migration, rollback, uygulama kodu, testler). Bunların commit edilmesi önerilir; ardından kayıt eşitlemesi (madde 1) yapılmalı.
3. **A5 SQL testi:** S7 yetki satırı imzadan bağımsız hale getirildi (yerel). TEST'e karşı yeniden çalıştırılmadı; yerel replikada A6 öncesi ve sonrası geçti.
4. **Sonraki adımlar ayrı onay gerektiriyor:** Vault girdileri, `t154_install_payout_cron()`, Vercel ortam değişkenleri ve Preview deploy, Marketplace model geçişi, gerçek Sandbox testi.
5. **Rollback:** `supabase/hosted-test/rollback/20261216100000_t154_a6_payout_automation.rollback.sql`, ayrı onayla. A6 tablolarında veri yokken çalışır; ardından migration kaydının `reverted` olarak işaretlenmesi gerekir.

## 7. Dosyalar (git dışı, `output/t154-a6/`)

`build-apply.cjs`, `a6-test-apply.sql`, `fp.sql`, `guard-dry-run.mjs`, `guard-dry-run.json`, `guard-verify-after.json`, `test-history-before.json`, `test-history-after.json`, `test-privileges-before.json`, `test-privileges-after.json`.

## 8. Git ve TEST geçmişi eşitlemesi (yerel, commit edilmedi)

- **Kayıt dosyası:** `supabase/hosted-test/history/20261216100000_t154_a6_payout_automation.json` (A5 biçiminde tek ifadeli sıkıştırılmış JSON dizisi, 61.800 bayt). İfade migration dosyasıyla bayt düzeyinde aynı; md5 `c8c25624730c3433c0084f1b4e976042`, SHA-256 `49af2e52…39cc`.
- **Manifest:** `history-manifest.json` dosyasına 19. kayıt eklendi (+8 satır). Eski 18 kayıt ve dosya biçimi değişmedi.
- **Testler:**
  - `tests/t151-db-alignment.test.mjs`: 19 kayıt; A6 uygulanmış sayılıyor, bekleyen dosya yok; guard başı `20261216100000`. Örnek bekleyen sürümler yeni başın ötesine (`20261217…`) taşındı.
  - `tests/t154-a6-payout-automation.test.mjs`: yeni **A6-18**. Uygulamadan önce A6'ya izin verildiğini, kaydın dosyayla bayt düzeyinde aynı olduğunu ve yeniden çalıştırmanın `T151_ALREADY_APPLIED` ile reddedildiğini doğruluyor.
- **TEST karşılaştırması (salt okunur):** Canlı 19 kayıt manifestle sürüm, ad ve md5 bazında birebir aynı. Guard canlı geçmişe karşı `allowed`, baş `20261216100000`, bekleyen dosya yok.
- **Testler:** `npm test` 1473/1473 geçti; T148/T149 dahil, atlanan yok.
