# T151 — Hosted TEST Migration Planı

**Tarih:** 2026-12-11 · **Hedef:** Supabase TEST `ysbaycbflopdmzwfhhnc` · **Korunan:** Production `dvrjwsbfircyngjggdxx`, eski Staging `ygrvtndujbmeatexjdej`
**Durum:** Plan ve araçlar hazır. TEST'te hiçbir şey değiştirilmedi. Commit veya push yapılmadı.

## 1. Hosted TEST migration hattının tanımı

Hosted TEST'in **gerçek ve tek doğru geçmişi** `supabase/hosted-test/history-manifest.json` dosyasıdır. Bu dosya canlı geçmişten salt okunur olarak alındı ve md5 ile doğrulandı.

| Öğe | Nerede | Kural |
|---|---|---|
| T104 bootstrap (T100–T103 dahil) | `supabase/hosted-test/history/20261028113719_…json` | Birebir korunur. T100–T103 repo dosyaları TEST'e **asla ayrıca** uygulanmaz. |
| T111 ×2 | Geçmiş JSON + `supabase/migrations/` | Uygulanmış. |
| T137 ×3 (GitHub'da yoktu) | `supabase/hosted-test/history/` (JSON) ve `supabase/hosted-test/recovered-t137/*.sql` (ifadelerden birebir türetilmiş) | `supabase/migrations/` klasörüne **konmadı**. Konulsaydı CLI bu dosyaları bekleyen migration sanardı. |
| T142–T149 (8 dosya) | Geçmiş JSON + `supabase/migrations/` | Sırayla uygulanmış. |
| 94 eski dosya (T100–T103 dahil; şema T104 ile geldi; kombi ve il/ilçe verisi uygulanmadı) | `supabase/migrations/` (dokunulmadı) | **Eski (legacy).** Koruma betiği her birini `T151_LEGACY_MIGRATION` ile reddeder. Veri gerekiyorsa `supabase/reference-data/` paketleriyle yüklenir. |
| Yeni değişiklikler (T152+) | `supabase/migrations/<14 haneli sürüm>_<ad>.sql` | Sürüm, 20261211150000'den büyük olmalı. Dosya uygulandığı değişiklikte manifest de güncellenir. |

**Mevcut migration dosyaları yeniden adlandırılmadı, silinmedi, içerikleri değiştirilmedi.** T137 dosyaları kurtarıldı, ama `migrations/` klasörüne değil ayrı bir klasöre konuldu. Böylece uygulanmamış SQL'in uygulanmış gibi görünmesi de, uygulanmış SQL'in yeniden çalıştırılması da engellendi.

## 2. Tek dağıtım yöntemi

**`supabase db push` Hosted TEST için kullanılmayacak.** CLI, TEST'teki T104 ve T137 sürümlerini yerelde bulamaz. `--include-all` ya da `migration repair` ile zorlanırsa 94 eski dosyayı yeniden çalıştırmaya kalkar. Toplu "uygulandı" işaretlemesi de yasak: kanıt olmadan geçmişi değiştirmek anlamına gelir.

Her yeni şema değişikliği için aşağıdaki adımlar izlenir:

1. **Geçmiş anlık görüntüsü (salt okunur).** `supabase/hosted-test/history-snapshot.sql` TEST'te çalıştırılır ve JSON çıktı kaydedilir.
2. **Kuru çalıştırma (zorunlu):**
   ```
   node scripts/t151-migration-guard.mjs --project-ref ysbaycbflopdmzwfhhnc --history <snapshot.json> --pending supabase/migrations/<yeni>.sql
   ```
   Çıktı JSON bir plandır. Koruma betiği hiçbir şey uygulamaz. Çıkış kodu 0 izin, 2 ret anlamına gelir.
3. **Yerel prova.** `tests/t151-db-alignment/build-replica.sh` ile replika kurulur, yeni dosya uygulanır, `npm test` ve ilgili SQL takımları çalıştırılır.
4. **Şema farkı.** `supabase/hosted-test/catalog-fingerprint.sql` replika ve TEST üzerinde çalıştırılır, sonuçlar `tests/t151-db-alignment/catalog-diff.mjs` ile karşılaştırılır. Beklenmeyen fark varsa durulur.
5. **Kurucunun açık onayı** (dosya adı ve sha256 belirtilerek).
6. **Uygulama:** dosya başına tek işlem. Supabase MCP `apply_migration` ya da `psql --single-transaction` kullanılabilir. Geçmişe tek kayıt eklenir.
7. **Doğrulama:** anlık görüntü tekrar alınır, koruma betiği yeniden çalıştırılır. Yeni kayıt manifeste eklenir ve aynı değişiklikle commit edilir.

**Referans veri (seed) şemadan ayrıdır.** Koruma betiği, `supabase/migrations/` altındaki bir dosyada kombi veya il/ilçe tablolarına `INSERT` görürse `T151_SEED_IN_SCHEMA` ile reddeder. Veri `supabase/reference-data/` paketleriyle yüklenir. Bu paketler migration geçmişine yazmaz.

## 3. Güvenli dağıtım kontrolleri (Aşama F)

| Kontrol | Uygulama | Test |
|---|---|---|
| Proje ref doğrulaması | `--project-ref` zorunlu ve manifestteki ref ile aynı olmalı. CLI'nin bağlı olduğu proje farklıysa ret. | Birim testi |
| TEST/Prod ayrımı | Production ve eski Staging ref'leri her koşulda `T151_PROTECTED_TARGET` ile reddedilir. Bu ortamlar için ayrı bir manifest ve ayrı açık onay gerekir. | Birim testi; canlı geçmişle Production ref'i denendi, ret alındı |
| Geçmiş eşleşmesi | Sürüm, ad ve ifade md5 değeri birebir aynı olmalı. | Eksik, değişmiş, yeniden adlandırılmış, fazladan ve mükerrer kayıt testleri |
| Beklenmeyen migration'da dur | Fazladan geçmiş kaydı varsa `T151_HISTORY_DRIFT`. Sıra dışı veya eski bekleyen dosya varsa ret. | Birim testi |
| Eski dosyaların tekrar çalışması | 94 dosyanın **her biri** tek tek denendi; hepsi `T151_LEGACY_MIGRATION` ile reddedildi. 10 uygulanmış dosya `T151_ALREADY_APPLIED` ile reddedildi. | Birim testi |
| Şema farkı | `catalog-fingerprint.sql` ve `catalog-diff.mjs` | Senaryo: paket sonrası katalog değişmedi |
| Seed ve şema ayrımı | `T151_SEED_IN_SCHEMA` | Birim testi |
| Kuru çalıştırma zorunluluğu | Koruma betiği yalnız plan üretir; uygulama yeteneği yok. Veri paketleri de aynı hedef doğrulamasını kendi içinde yapar. | Senaryo |
| Production için ayrı onay | Bu araçla mümkün değil; tasarım gereği reddedilir. | Birim testi |
| CI salt okunur | `--ci` modu yalnız doğrular, çıkış koduyla sonuç bildirir. Gizli anahtar gerektirmez (girdi olarak anlık görüntü dosyası alır). | Birim testi |

**Canlı doğrulama (salt okunur, bugün yapıldı):**
- TEST geçmiş anlık görüntüsü manifestle birebir aynı. Koruma betiği: `allowed`, `history_head = 20261211150000`, bekleyen dosya yok.
- Aynı anlık görüntü Production ref'iyle verildiğinde koruma betiği `T151_PROTECTED_TARGET` ile reddetti.

## 4. Regresyon sonuçları (Aşama G)

| Kontrol | Sonuç |
|---|---|
| `npm test` | **1353/1353 geçti.** Yeni `tests/t151-db-alignment.test.mjs` (10 test) dahil. T147, T148 ve T149 test dosyaları da bu sayının içinde. |
| `tsc --noEmit` | Temiz (çıkış kodu 0) |
| T146 harness öz testleri | 32/32 geçti. Harness dosyalarına dokunulmadı. |
| T147/T148/T149 fonksiyonları | TEST geçmişindeki md5 değerleri manifestle aynı. Replikada birebir mevcut. Paket bunların hiçbirini değiştirmiyor (katalog değişmedi). |
| T149 kesin kapanış | `npm test` içinde geçti. Kombi paketi finans tablolarına yazmıyor. |
| RLS ve roller | Paket sonrası katalog (politikalar ve ACL'ler) değişmedi. |
| Kombi bütünlüğü | Parmak izi repo zinciriyle birebir aynı. FK ve ilişki son kontrolü geçti. |
| Geçmiş eşleşmesi | Canlı TEST = manifest = replika |
| Yanlış hedef testi | Koruma betiği (Production, eski Staging, bilinmeyen ref, CLI başka projeye bağlı) ve paket (geçmişi olmayan, fazladan, eksik ya da değişmiş geçmiş) reddedildi. |
| Tekrar uygulamada mükerrer kayıt | Yok: `ALREADY_APPLIED`, veri değişmedi. İl/ilçe paketi iki kez uygulandı, md5 aynı kaldı. |
| Finans SQL regresyonları (kombi yüklü replika) | T143, T144 ve T145 geçti. T142 takımı T143'ün PRE_AUTH yasağı nedeniyle geçersiz (kombiden bağımsız). |
| Gerçek iyzico Sandbox | **Çağrılmadı.** Tüm testler sahte veya yerel. |

## 5. TEST'e uygulama prosedürü (onaydan sonra; şu an yapılmadı)

**Kombi paketi**
- Boyutu 15,8 MB olduğu için MCP üzerinden tek işlemde gönderilemez.
- Gereken: TEST veritabanına doğrudan `psql` bağlantısı. Parola kurucu tarafından girilir; ajan parola girmez.
- Komut:
  ```
  psql "<TEST bağlantısı>" -X -v ON_ERROR_STOP=1 --single-transaction -f output/t151/t151_kombi_reference_data.sql
  ```
- Uygulamadan önce `.sha256` dosyası kontrol edilir; değer `d3d14fe4…5e50` olmalı.
- Uygulamadan sonra `fingerprint.sql` salt okunur olarak çalıştırılır; sonuç manifestteki `expected_fingerprint` ile karşılaştırılır.

**İl/ilçe paketi:** ayrı onay. 198 KB olduğu için MCP `execute_sql` ile tek çağrıda uygulanabilir (paketin içinde `begin`/`commit` var).

**T137:** TEST'te zaten uygulanmış. **TEST'te hiçbir işlem gerekmiyor.** Yalnız depoya eklenmesi (commit) onay bekliyor.

## 6. Nihai karar tablosu

| Sorun | Kök neden | Çözüm | Yerel test | TEST'e uygulama gerekir mi? | Kalan risk | Açık onay gerektiren işlem |
|---|---|---|---|---|---|---|
| TEST'te 104 yerine 14 migration kaydı var | TEST, 18 kaynaklı tek bir T104 hosted bootstrap ile kuruldu; sonrası tek tek uygulandı. | Geçmiş manifesti ve 94 eski dosyayı kalıcı olarak reddeden koruma betiği. Geçmiş değiştirilmedi. | Birim testleri: 104 dosyanın hepsi hesaba katıldı, 94 eski dosya reddedildi. | **Hayır** | Biri koruma betiğini atlayıp `supabase db push --include-all` çalıştırırsa eski dosyalar yeniden denenir. Prosedürle yasaklandı. | Dosyaların commit/push edilmesi |
| T137 ×3 GitHub'da yok (D) | Aday dosya olarak hazırlanıp TEST'e uygulandı ama commit edilmedi. | TEST geçmişinden birebir kurtarıldı (`hosted-test/history` ve `recovered-t137`). md5 doğrulandı. | Birim testi: SQL ifadelerden birebir türetiliyor. | **Hayır** (TEST'te zaten var) | Production'a ileride taşınacaksa ayrı inceleme gerekir. | Commit/push |
| Kombi verisi TEST'te yok | T104 kombi veri dosyalarını ve 1.422 satırlık elle yüklenmiş ham ön koşulu içermedi. Silindiğine dair kanıt yok. | Doğrulanmış CSV + 27 dosya aynen; tek işlem, idempotent, hedef doğrulamalı, geri alınabilir paket. | 20/20 senaryo kontrolü; finans regresyonları; mükerrer kayıt yok; geri alma test edildi. | **Evet** | Fiziksel kimlikler (UUID, ham id) Production'dakinden farklı olur. TEST'te bu kimliklere başvuran kayıt yok. | Kombi paketinin TEST'e uygulanması (doğrudan `psql` bağlantısı gerekir) |
| İl/ilçe verisi TEST'te yok (yalnız 1 sentetik T106 satırı) | Aynı neden: `turkey_locations` T104'e alınmadı. | Dosya aynen, hedef doğrulamalı paket; sentetik satır korunur. | 2 kez uygulandı: 82 il / 974 ilçe (sentetik dahil), md5 aynı; yanlış hedefte ret. | **Evet** (isteğe bağlı, kombiden bağımsız) | Sentetik T106 satırı ayrı bir il olarak kalır. Temizlenmesi ayrı bir karardır. | İl/ilçe paketinin TEST'e uygulanması |
| ACL modeli repo zincirinden daha sıkı | T104 erişim modeli (kaynak 5) hosted için yeniden yazıldı. | Değişiklik yapılmadı; fark raporlandı. TEST'teki model bilinçli olarak daha sıkı. | Katalog karşılaştırması | **Hayır** (karar bekliyor) | anon ve authenticated birçok tabloda `Dxtm` yetkilerini koruyor; `set_updated_at` PUBLIC EXECUTE. Düşük risk, sertleştirme fırsatı. | ACL sertleştirme migration'ı yazılması ve uygulanması (ayrı görev) |
| T104 garanti fonksiyonu ve tetikleyicisi repoda yok | `candidate-warranty-trigger.sql` yalnız T104'e eklendi. | Geçmiş JSON'unda korunuyor; repo dosyalarına dokunulmadı. | Replika = TEST | **Hayır** | Repo zinciriyle kurulan yeni bir ortamda bu koruma olmaz. | Repo tarafına taşınıp taşınmayacağı kararı |
| Finans SQL takımları kendi başına çalışmıyor | Onaylı teknisyenin önceden var olduğunu varsayıyorlar. T142 takımı T143 ile geçersiz kaldı. | Replika için `finance-prereq.sql`; kontroller gevşetilmedi. | T143, T144, T145 geçti. | **Hayır** | T142 SQL takımı güncel değil. | — |
| Yanlış projeye uygulama riski | CLI TEST'e bağlı, Production ref'i aynı depoda. | Koruma betiği ve paket içi geçmiş doğrulaması. | Yanlış hedef testleri geçti. | **Hayır** | Koruma, prosedüre uyulmasına bağlı. | — |

## 7. Açık onay gerektiren işlemler (ayrı ayrı; hiçbiri yapılmadı)

1. **Commit:** T151 dosyalarının (§8 listesi) `codex/t112-native-mobile` dalına commit edilmesi.
2. **Push:** bu commit'in GitHub'a gönderilmesi.
3. **TEST — kombi:** `output/t151/t151_kombi_reference_data.sql` paketinin `ysbaycbflopdmzwfhhnc` projesine `psql --single-transaction` ile uygulanması. Bağlantı ve parola kurucu tarafından sağlanır.
4. **TEST — il/ilçe (isteğe bağlı):** `output/t151/t151_turkey_locations.sql` paketinin uygulanması.
5. **TEST — ACL sertleştirme (isteğe bağlı, ayrı görev):** `Dxtm` ve PUBLIC EXECUTE yetkilerinin kaldırılması için yeni bir migration yazılması ve uygulanması.
6. **Production ve eski Staging:** bu görevde hiçbir işlem planlanmadı. Bu ortamlar için ayrı manifest, ayrı inceleme ve ayrı açık onay gerekir.

## 8. Değişen ve eklenen dosyalar (tam liste)

Mevcut dosyalardan **hiçbiri** değiştirilmedi. Kullanıcıya ait değişiklikler ve takip edilmeyen dosyalar (`mobile/apps/*/eas.json`, T142–T150 raporları vb.) olduğu gibi duruyor.

Eklenenler:

```
T151_MIGRATION_ENVANTER_VE_KOK_NEDEN_RAPORU.md
T151_KOMBI_VERI_DURUMU_VE_KURTARMA_RAPORU.md
T151_HOSTED_TEST_MIGRATION_PLANI.md
scripts/t151-migration-guard.mjs
supabase/hosted-test/.gitattributes
supabase/hosted-test/history-manifest.json
supabase/hosted-test/history-snapshot.sql
supabase/hosted-test/catalog-fingerprint.sql
supabase/hosted-test/history/ (14 × .json)
supabase/hosted-test/recovered-t137/ (3 × .sql)
supabase/reference-data/t151-kombi/.gitattributes
supabase/reference-data/t151-kombi/build-package.mjs
supabase/reference-data/t151-kombi/fingerprint.sql
supabase/reference-data/t151-kombi/manifest.json
supabase/reference-data/t151-kombi/source/vaillant_v1_raw_1422.csv
tests/t151-db-alignment.test.mjs
tests/t151-db-alignment/.gitignore
tests/t151-db-alignment/build-replica.sh
tests/t151-db-alignment/build-repo-chain.sh
tests/t151-db-alignment/scenario.sh
tests/t151-db-alignment/catalog-diff.mjs
tests/t151-db-alignment/finance-prereq.sql
tests/t151-db-alignment/nonkombi-snapshot.sql
tests/t151-db-alignment/platform-stub.sql
tests/t151-db-alignment/pre-baseline.sql
```

Git tarafından yok sayılan, yeniden üretilebilir çıktılar: `output/t151/*.sql` ve `*.sha256`.

Yerel Docker'da kendi oluşturduğum iki konteyner var: `hizmetpey-t151-replica-20261211` ve `hizmetpey-t151-audit-20261211`. Diğer konteynerlere dokunulmadı.
