# T154 A3 — TEST Migration Ön Kontrol Raporu (salt okunur)

- **Tarih:** 2026-12-12
- **Hedef:** Hosted TEST `ysbaycbflopdmzwfhhnc`
- **Commit:** `622a616e`
- **Migration:** `20261213100000_t154_a3_submerchant_writers.sql`

**Kapsam:**
- TEST'e yalnızca `SELECT` sorguları gönderildi (3 sorgu: geçmiş, bağımlılık/güvenlik/oturum, guard görüntüsü).
- Hiçbir migration uygulanmadı; veri veya şema değişmedi.
- Production (`dvrjwsbfircyngjggdxx`) ve eski Staging (`ygrvtndujbmeatexjdej`) projelerine bağlanılmadı.
- Gerçek iyzico çağrısı yapılmadı. Gizli anahtar okunmadı.

---

## Karar: **UYGULANABİLİR**

Engel bulunmadı:
- geçmiş birebir eşleşiyor,
- bütün bağımlılıklar mevcut,
- ad çakışması yok,
- yetki durumu temiz,
- guard katı kipte `allowed`.

§6'daki notlar engel değil; uygulama onayı verilirken bilinmesi gerekenler.

---

## 1. HEAD ve dosya bütünlüğü

| Kontrol | Sonuç |
|---|---|
| Yerel `HEAD` | `622a616e1828ed82bfb617d7ebf5d759fbd047aa` |
| `origin/codex/t112-native-mobile` (fetch sonrası) | `622a616e1828ed82bfb617d7ebf5d759fbd047aa` — **aynı** |
| Migration: çalışma kopyası ile commit farkı | 0 satır |
| Migration SHA-256: çalışma kopyası, commit ve `origin` | `55ba4525191e1390e31b92b1d0526dadb246368047ffe8afbb263155b687b781` (üçünde aynı; guard da aynı değeri hesapladı) |
| Rollback: çalışma kopyası ile commit farkı | 0 satır |
| Rollback SHA-256 | `086f7f7267d4f7fdfae59507b0d70d10e1bea2a8f82c85f76c3cad94cba89fb9` |
| Geçmişe yazılacak ifadenin beklenen md5 değeri | `684ec252ba13e25c74264f61c404df54` (dosya LF satır sonlu, CR yok) |

## 2. TEST migration geçmişi

| Kontrol | Sonuç |
|---|---|
| Kayıt sayısı | Canlı **16** = manifest **16** (A1 dahil) |
| Sürüm, ad, ifade sayısı ve md5 | **16/16 birebir aynı**; fark 0 |
| Son kayıt | `20261212100000 t154_a1_marketplace_foundation` (md5 `17afd9de…`, commit'teki A1 dosyasının md5 değeriyle aynı) |
| A3 sürümü `20261213100000` | Geçmişte **yok**. Son kayıttan sonra geliyor; sürüm çakışması yok. |
| Rollback'in hedef kontrolü (`20261028113719 t104_hosted_bootstrap_t100_t103_v2`) | Mevcut |

Kanıt: `output/t154-a3/test-history-snapshot.json` (git tarafından yok sayılıyor).

## 3. Bağımlılıklar ve çakışmalar (TEST)

| Gereksinim | TEST'te |
|---|---|
| `finance_submerchants`, `finance_payout_assignments`, `finance_runtime_config` | Var; sahibi `postgres`; RLS açık |
| `t154_guard_submerchant()` (A1) | Var |
| `stage10_active_role(uuid,text)` | Var. `SECURITY DEFINER`, `search_path=''`; kontrol ettiği koşul: `users.role` eşleşmesi ve `is_active`. |
| `finance_runtime_config.merchant_model` | Var; değeri `standard` |
| A3'ün kullandığı sütunlar | `finance_submerchants` tablosunun 15 sütunu ve `finance_payout_assignments.state`/`target_submerchant_id` mevcut; türler uyumlu |
| A1'in atama durumları | `planned`, `updating`, `updated`, `verified`, `approving`, `approved` … A3'ün izlediği `updating` ve `approving` durumları A1 geçişlerinde var |
| A3 fonksiyon adı çakışması (13 ad) | **Yok** |
| A3 tetikleyici adı çakışması (2 ad) | **Yok** |
| Mevcut tetikleyiciler | Yalnızca A1'inkiler: `finance_submerchants_guard` ve `finance_payout_assignments_guard` |
| Satır sayıları | `finance_submerchants` **0**, `finance_payout_assignments` **0** |
| Çalışma zamanı (`id=1`) | `provider=iyzico`, `environment=sandbox`, `gate_mode=test_only`, `merchant_model=standard` |
| Ön kontrol bloğu (`requires the T154 A1 foundation` / `already exist`) | İki koşul da TEST'te geçer |
| Öz denetim (`merchant_model=standard`, `service_role` yazma yetkisi yok) | TEST'te sağlanıyor: `service_role` tabloda yalnızca SELECT yetkisine sahip |
| PostgreSQL | 17.11 (yerel replikayla aynı) |

**Replikadan tek fark:** TEST'te `provider='iyzico'`, replikada `fake`. Migration bu değere bağlı değil. Ancak RPC'ler (`runtime_check`) TEST'te **çalışır durumda** olacak, replikada ise yalnızca test sırasında geçici olarak açılıyordu. §6.4'e bakın.

## 4. `SECURITY DEFINER` güvenlik değerlendirmesi

13 fonksiyonun hepsi `postgres` sahipliğinde ve `SECURITY DEFINER` olacak; bu nedenle RLS'yi atlıyorlar. Risk değerlendirmesi:

| Risk | Değerlendirme | Sonuç |
|---|---|---|
| **Yetki yükseltme (anon/authenticated)** | TEST'te `postgres` için **varsayılan fonksiyon yetkisi `anon`, `authenticated` ve `service_role` rollerine EXECUTE veriyor**. A3, 13 fonksiyonun her birinde `public`, `anon` ve `authenticated` yetkilerini açıkça geri alıyor. Öz denetim de `anon`/`authenticated` için `reserve` yetkisini doğruluyor ve sapma varsa migration'ı geri alıyor. Replikada aynı varsayılan yetkilerle doğrulandı (A3 SQL testi S6). | Risk kapatılmış |
| **İç fonksiyonlar** | `t154_submerchant_json`, `runtime_check` ve iki tetikleyici fonksiyonunun yetkisi `service_role` dahil herkesten geri alınıyor; bunlar yalnızca diğer definer fonksiyonları içinden çağrılabiliyor. | Risk kapatılmış |
| **`search_path` ele geçirme** | Tüm fonksiyonlar `search_path=''` ile tanımlı ve bütün nesne adları `public.` önekiyle tam nitelikli. Yalnızca `pg_catalog` yerleşikleri nitelemesiz (`jsonb_build_object`, `clock_timestamp`, `coalesce`). | Risk kapatılmış |
| **Dinamik SQL / enjeksiyon** | `EXECUTE` ve `format` kullanılmıyor; bütün parametreler bağlı değer. | Yok |
| **Yetkisiz kayıt değişikliği** | Yazan RPC'ler yalnızca `service_role` ile çalışıyor. Her yazma işlemi `id` + `revision` + izin verilen önceki durum koşuluyla güncelliyor. A1 tetikleyicisi kimlik ve anahtar değişmezliğini, A3 tetikleyicisi geçerli durum geçişlerini zorluyor. Silme A1 tarafından yasak. Tabloda doğrudan INSERT veya UPDATE yetkisi verilmiyor. | Kabul edilebilir |
| **Kullanıcılar arası erişim** | RPC'ler `p_user_id` parametresini çağıranın verdiği değer olarak kabul ediyor; yetki sınırı uygulamada. Teknisyen rotası kimliği yalnızca oturumdan (`requireRole('technician')` → `account.id`) alıyor; gövdede `userId` alanı reddediliyor (A3-1/A3-14 testleri). | **Kalan risk:** `service_role` anahtarına sahip her sunucu kodu her kullanıcı adına işlem yapabilir. Bu, mevcut T143–T145 mimarisiyle aynı güven modeli. |
| **Hassas veri** | DB'ye yalnızca son 4 hane yazılıyor (A1 kısıtları tam 4 rakam istiyor). Ham TCKN, IBAN ve VKN sütunu yok. | Kabul edilebilir |
| **Anahtarın açığa çıkması** | `t154_submerchant_json` sağlayıcı anahtarını yalnızca `service_role` çağrılarına döndürüyor. İstemci görünümü anahtarı ayıklıyor (A3-2/A3-3 testleri). | Kabul edilebilir |
| **`set_status`** | Ortam kontrolü yapmıyor, satır kimliği ve revizyonla çalışıyor. Geçişleri A3 tetikleyicisi sınırlıyor; yalnızca `rejected`, `needs_update` ve `disabled` değerlerini kabul ediyor. Platform satırını da etkileyebilir. Bunun yalnızca admin/operatör işlemi olarak çağrılması bekleniyor; A3'te bunu çağıran bir rota yok. | Not edildi (A5/admin UI) |
| **`activate` kanıtı** | DB, sağlayıcı yanıtının gerçekten eşleştiğini doğrulayamıyor; bu doğrulama servis katmanında yapılıyor (§A3 raporu, risk 1: imzasız yanıt). | Bilinen, raporlanmış risk |

## 5. A1 ↔ A3 uyumluluğu

| Konu | Sonuç |
|---|---|
| Tetikleyici sırası (PostgreSQL'de aynı zamanlı tetikleyiciler ada göre sıralanır) | `finance_submerchants_guard` (A1: değişmezlik ve `revision+1`) önce, ardından `finance_submerchants_status_guard` (A3) çalışıyor. Atamalarda `finance_payout_assignments_guard` önce, ardından `…_target_eligible`. Replikadaki sırayla aynı. |
| A1 kuralları | Değiştirilmiyor; A3 yalnızca ek kısıtlama getiriyor. |
| Bilinçli sıkılaştırma | `needs_update` → `active` doğrudan geçişi A3 ile yasak. A1 SQL testi iki durumu da doğruluyor (`A1_ONLY` / `A1_PLUS_A3`, commit `622a616e`). |
| INSERT | A3 durum tetikleyicisi yalnızca UPDATE'te çalışıyor. INSERT sırasında durum serbest, ancak `service_role` doğrudan INSERT yapamıyor; `reserve` her zaman `draft` ile ekliyor. Yalnızca `postgres` rolüyle doğrudan `active` eklenebilir. A1 `active_check` kısıtı (anahtar ve doğrulama zamanı zorunlu) yine geçerli. |
| Mevcut veri | TEST'te iki tabloda da 0 satır var. Uygulama anında mevcut satırlarla uyuşmazlık riski yok. |
| Replika kanıtı | Aynı A1 + A3 durumunda A1, A3, T143, T144 ve T145 SQL paketleri PASS. T142 önceden bilinen nedenle FAIL (A3 raporu §5.5). |

## 6. T151/T152 korumaları ve uygulama yöntemi

| Kural | Sonuç |
|---|---|
| Uygulayıcı rol | `postgres`; `public` şemasında oluşturma yetkisi var |
| RLS'si kapalı `public` tablosu | 0 |
| `search_path`'siz SECURITY DEFINER fonksiyon | 0 |
| PUBLIC çalıştırma yetkisi olan fonksiyon | 0 |
| `anon`/`authenticated` rollerinde bakım yetkisi olan tablo | 0 |
| Guard dry-run, katı kip (`--privileges`) | **`allowed`**, çıkış 0. Bekleyen tek dosya `20261213100000`; SHA-256 eşleşiyor; incelenmiş rollback bulundu; yetki kontrolü `checked`. |
| Aynı plan Production ve eski Staging referanslarıyla | **Reddedildi** (ikisi de çıkış 2) |
| Referans veri ekleme | Yok (A3 hiçbir referans tabloya yazmıyor) |

Kanıt dosyaları:
- `output/t154-a3/guard-dry-run.json`
- `output/t154-a3/test-privileges-before.json`
- `output/t154-a3/test-history-snapshot.json`

**Uygulama yöntemi önerisi (A1 ve T152 emsali):**
- Supabase MCP `execute_sql` ile **tek işlem** kullanılır. İşlemde şunlar olur:
  - **Ön durum kapısı:** 16 kayıt, son kayıt `20261212100000`, A3 kaydı yok.
  - Commit'teki dosya baytlarından üretilmiş migration gövdesi.
  - `schema_migrations` kaydı: sürüm `20261213100000`, ad `t154_a3_submerchant_writers`, ifade md5 `684ec252…`.
  - Commit öncesi katalog parmak izi kontrolü.
- `apply_migration` **kullanılmamalı**; sürümü kendi zaman damgasıyla yazıyor ve manifestle uyuşmuyor.

**Dikkat:** A3 dosyası kendi `begin;`/`commit;` satırlarını içeriyor. A1'de olduğu gibi, gönderilecek metin bu satırlar dış işlemle çakışmayacak şekilde hazırlanmalı ve önce replikada aynen denenmeli.

### 6.4 Uygulama sonrası etki

- **Uygulama yüzeyi:** TEST'te `provider=iyzico`/`sandbox` olduğu için A3 RPC'leri uygulamadan hemen sonra çağrılabilir durumda olur.
  - Fiilen çağıracak kod (teknisyen rotası) TEST'e deploy edilmedi.
  - Rota deploy edilse bile `IYZICO_MARKETPLACE_ENABLED` kapalıyken `marketplace_disabled` döner ve DB'ye yazmaz.
  - Vercel ortam değerleri bu ön kontrolde okunmadı.
- **Standart ödeme akışı:** etkilenmez. A3, ödeme, tahsilat ve iade tablolarına veya fonksiyonlarına dokunmuyor.

## 7. Kilit, işlem kesintisi ve geri alma riskleri

| Konu | Değerlendirme |
|---|---|
| Alınan kilitler | `CREATE TRIGGER`, `finance_submerchants` ve `finance_payout_assignments` tablolarında kısa süreli `SHARE ROW EXCLUSIVE` kilit alır: okumaları engellemez, yazmaları işlem bitene kadar bekletir. `CREATE FUNCTION` yalnızca katalog değişikliğidir. Tablo yeniden yazılmaz, veri taşınmaz. |
| Okuma anındaki durum | 5 istemci oturumu var (`postgres_exporter`, `PostgREST` ×2, `pgbouncer`, `supabase_admin`), hepsi `idle`. Açık işlem yok. Hedef tablolarda başka oturumun kilidi **0**. İki tablo da boş ve uygulamada henüz yazanı yok. |
| Süre | Replikada uygulama milisaniyeler sürdü. Beklenen kesinti: pratikte yok. |
| Başarısızlık | Tek işlem olduğu için herhangi bir hata (ön kapı, öz denetim, yetki sapması, parmak izi) işlemin tamamını geri alır; kısmi nesne kalmaz. Replikada ikinci uygulama "already exist" ile reddedildi. |
| Geri alma | `rollback/20261213100000_…rollback.sql`: yalnızca 2 tetikleyiciyi ve 13 fonksiyonu kaldırır; **veri silmez**. Şu durumlarda çalışmayı reddeder: T104 kaydı yoksa, A3 nesneleri yoksa, `merchant_model≠standard` ise, atama satırı varsa. Replikada döngü kanıtlandı: uygula → geri al (kalıntı 0) → yeniden uygula. Ardından `supabase migration repair --status reverted 20261213100000` ve `--verify-after` gerekir. Rollback ayrı onay ister. |
| Geri alma sınırı | A3 RPC'leri ile yazılmış `finance_submerchants` satırları geri almada kalır. A1 bunların silinmesini zaten yasaklıyor; bu bilinçli bir tasarım. |

## 8. Uygulama onayı verilirse aynı kapsamda yapılacaklar

1. Gönderilecek metni commit'teki dosyadan üretip önce yerel replikada aynen denemek.
2. TEST'te tek işlemle uygulamak (§6'daki kapılarla).
3. Yetki "sonra" görüntüsünü almak ve guard'ı `--verify-after` ile çalıştırmak.
4. Salt okunur katalog doğrulaması: 13 fonksiyon, 2 tetikleyici, yetkiler, `search_path`.
5. Tek değişiklikte güncelleme:
   - `history-manifest.json`,
   - `history/20261213100000_*.json`,
   - `t151` testindeki `PENDING_AFTER_HEAD` → `APPLIED_AFTER_T151`.
6. `npm test`.

## 9. Bilinen ve ilgisiz durum

T142 SQL paketi, T143'ün ek PRE_AUTH yasağı nedeniyle yerel replikada başarısız oluyor. Bu hata A1 ve A3'ten bağımsız; önceki raporlarda belgeli.

---

Bu ön kontrolde TEST'e hiçbir değişiklik yapılmadı. Migration uygulaması ayrı ve açık onay gerektirir. A4'e başlanmadı.
