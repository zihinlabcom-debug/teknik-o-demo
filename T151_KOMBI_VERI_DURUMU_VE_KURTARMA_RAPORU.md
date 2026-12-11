# T151 — Kombi Veri Durumu ve Kurtarma Raporu

**Tarih:** 2026-12-11 · **Hedef ortam:** Supabase TEST `ysbaycbflopdmzwfhhnc` (yalnızca salt okunur inceleme yapıldı) · **TEST'e veri yüklenmedi.**

## 1. Özet

| Konu | Durum |
|---|---|
| Canlı TEST'teki kombi tabloları | 8 tablonun hepsi boş: `official_error_codes_raw` ve `boiler_*`. Teşhis oturumları da 0. |
| Repo zincirinde beklenen veri | Ham 6.064, aile 141, model 229, takma ad 392, aday 10.862, soru 15, etki 8.445 |
| Verinin TEST'te hiç olup olmadığı | **Hiç yüklenmediğine dair güçlü kanıt var** (§3). Silindiğine dair kanıt yok. Bu yüzden "silindi" denmiyor. |
| Kök neden | T104 hosted bootstrap yalnız şema, ACL ve politikaları taşıdı. 27 kombi veri dosyası ve 1.422 satırlık ön koşul ham verisi bu birleşime alınmadı. |
| Kurtarma | Kaynaklar doğrulandı. Tek işlemli, idempotent, hedefi doğrulayan ve geri alınabilir paket hazırlandı. Paket **yalnızca yerel replikada** test edildi: 20/20 senaryo kontrolü geçti. |
| TEST'e uygulama | **Yapılmadı.** Ayrı ve açık onay gerektiriyor (§8). |

## 2. Görevdeki 8 sorunun yanıtları

| # | Soru | Yanıt | Kanıt düzeyi |
|---:|---|---|---|
| 1 | Veri TEST'te hiç var oldu mu? | **Var olduğuna dair hiçbir iz yok; hiç yüklenmediğine dair güçlü kanıt var.** | Yüksek (§3). Kalan çekince §3'ün sonunda. |
| 2 | Varsa ne zaman, nasıl kaldırıldı? | Kaldırıldığına dair kanıt yok. Tablolar oluşturulduklarından beri yeniden yazılmamış ya da boşaltılmamış görünüyor. | Yüksek |
| 3 | TEST yeniden kuruldu ya da geri yüklendi mi? | TEST'in migration geçmişi 2026-10-28 tarihli T104 kaydıyla başlıyor. Kombi tablolarının `xmin` değeri T104 işlemine ait. Öncesine dair bir kayıt TEST'te yok. Projenin daha önce başka bir içerikle var olup olmadığı veritabanından görülemiyor; platform yedekleri ve proje olayları incelenmedi (yetki kapsamı dışında). | Orta: veritabanı içinden görülebildiği kadarıyla |
| 4 | T104 veriyi bilerek mi dışarıda bıraktı? | T104'ün 18 kaynağı arasında kombi ve il/ilçe veri dosyası yok. 4 `INSERT` ifadesinin hiçbiri kombi tablolarına değil. Kaynak listesi bilinçli bir seçimdir: kaynak 7–17 açıkça seçilmiş repo dosyaları. Bunun "bilinçli bir karar" mı yoksa "unutulma" mı olduğunu gösteren yazılı bir not bulunamadı. | Kapsam kesin; niyet belirsiz |
| 5 | Veri GitHub migration'larında eksiksiz mi? | **Hayır, tek başına değil.** 27 dosya kendi içinde tutarlı. Ancak ilk dosya (20260927000010) ve 11–13. dosyalar, orijinal projede migration'lardan **önce elle yüklenmiş 1.422 Vaillant ham satırına** dayanıyor. Bu satırlar hiçbir migration'da yok. | Kesin: dosya ön koşul kontrolleri ve `supabase/README.md` |
| 6 | GitHub dışı kaynak gerekiyor mu? | **Evet, bir tane:** 1.422 Vaillant satırı. Kaynak: `Desktop/Çalışma Klasörü/Vaillant_Ariza_Verileri_Supabase.csv` (2026-09-25). Bayt bayt aynı kopyası pakete eklendi. Doğruluğu §4'te gösterildi. | Yüksek |
| 7 | Yükleme müşteri veya finans kayıtlarını etkiler mi? | **Hayır.** Paket yalnız 7 kombi tablosuna yazıyor. Replikada kombi dışındaki 78 tablonun içeriği yüklemeden önce ve sonra bayt bayt aynı çıktı. Sentetik müşteri, talep ve ödeme niyeti kayıtlarıyla denendi. T143/T144/T145 finans SQL regresyonları kombi verisi yüklüyken geçti. | Kesin (yerel) |
| 8 | Orijinal ilişkiler korunabilir mi? | **Doğal anahtar düzeyinde evet.** İlişkiler, tohum dosyalarının içerik eşleştirmesiyle kuruluyor (marka/model/kod/açıklama). Parmak izi, UUID ve kimlikler hariç tüm içeriği ve ilişkileri kapsıyor ve repo zinciriyle **birebir aynı**. Fiziksel kimlikler (UUID, ham `id`) yeni üretilir; orijinal Production kimlikleriyle aynı olmaz. TEST'te bu kimliklere başvuran hiçbir uygulama kaydı yok: teşhis oturumu, aday, cevap, saha sonucu ve fiyat tablolarının hepsi 0. | Kesin |

## 3. "Hiç yüklenmedi" kanıtları (canlı TEST, salt okunur)

| Gösterge | Gözlem | Anlamı |
|---|---|---|
| Tablo boyutu | 8 kombi tablosunun hepsi 0 bayt veri | Hiç satır yazılmamış veya tamamen temizlenip boşaltılmış |
| `pg_class.oid = relfilenode` | Tüm kombi tablolarında eşit | Tablo hiç `TRUNCATE` edilmemiş, `VACUUM FULL` veya `CLUSTER` ile yeniden yazılmamış |
| `xmin` | Tablo kataloğu satırları T104 işlemine ait (ortak xmin) | Tablolar T104'te oluşturulmuş ve sonradan yeniden oluşturulmamış |
| `official_error_codes_raw_id_seq` | `last_value` NULL (`is_called = false`) | Bu kimlik sekansından **hiç değer alınmamış**, yani tabloya hiç satır eklenmemiş. Sekans sıfırlanırsa bu iz silinebilir; ancak migration geçmişinde böyle bir ifade yok. |
| Geçmiş kayıtları | T104 ve sonraki 13 kayıtta kombi `INSERT`'i yok | Migration yoluyla yükleme olmamış |
| `datfrozenxid` yaşı | ~4.033 işlem | Veritabanı genç ve az kullanılmış |
| İstatistik sayaçları | Güvenilmez: postmaster 2026-12-03'te yeniden başlamış. `cities` tablosunda 1 satır olduğu halde 0 insert gösteriyor. | Kanıt olarak **kullanılmadı** |

**Kalan çekince:** Birinin SQL Editor'dan elle satır ekleyip silmiş ve ardından vacuum çalıştırmış olması %100 dışlanamaz. Ancak sekansın hiç kullanılmamış olması, ham tabloya kimlik üreten bir ekleme yapılmadığını gösteriyor.

## 4. Kaynak bütünlüğü

**Ham CSV:** `supabase/reference-data/t151-kombi/source/vaillant_v1_raw_1422.csv`
- Masaüstündeki dosyayla bayt bayt aynı: sha256 `72a1274d0b81e0735d2f…`. LF'e normalize edilmiş içerik hash'i manifestte: `c68642c289b500a1…`.
- 1.422 satır, hepsi `Vaillant` ve `vaillant_v1`.
- (model, kod, açıklama) üçlüsü benzersiz.
- 1.078 satırda boş `official_action` var; bunlar COPY ile aynı anlamda NULL olarak yükleniyor.

**Orijinal Production ile eşdeğerlik:**
- `supabase/README.md`, 2026-09-26'daki ilk incelemede ham tabloda tam 1.422 satır olduğunu kaydediyor.
- Tohum dosyaları ham satırlara içerik eşleştirmesiyle bağlanıyor ve eşleşme bulunamazsa duruyor. Örnek kontroller: 1.163 Vaillant adayı, 1.563 backfill satırı.
- CSV ile kurulan repo zinciri bu kontrollerin **hepsinden** geçti: 104/104. Bu, CSV'nin başvurulan her satırda orijinal veriyle aynı olduğunu güçlü biçimde gösteriyor.
- Vaillant ham satırlarının 1.417'si en az bir adaya bağlı. Bağsız kalan 5 satır repo zincirinde de bağsız.

**27 tohum dosyası** (20260927000010 – 20260928000036):
- Her birinin sha256 değeri (LF) manifestte sabitlendi.
- Her dosyada tam bir `BEGIN;` ve bir `COMMIT;` satırı var.
- 32. dosyadaki `ADD COLUMN IF NOT EXISTS fuel_type` ve koşullu kısıt TEST'te zaten var; paket ön kontrolü bunu doğruluyor, böylece bu adım hiçbir şey değiştirmiyor.

**Beklenen sonuç (repo zinciri):**

| Tablo | Satır |
|---|---:|
| `official_error_codes_raw` | 6.064 |
| `boiler_model_families` | 141 |
| `boiler_official_models` | 229 |
| `boiler_model_aliases` | 392 |
| `boiler_fault_candidates` | 10.862 |
| `boiler_diagnostic_questions` | 15 |
| `boiler_question_effects` | 8.445 |

Ham satırların markaya göre dağılımı:

| Marka | Satır |
|---|---:|
| Alpha | 38 |
| Ariston | 760 |
| Baymak | 183 |
| Bosch | 126 |
| Buderus | 376 |
| COPA | 185 |
| DemirDöküm | 964 |
| E.C.A. | 322 |
| Immergas | 580 |
| Lambert | 256 |
| Vaillant | 1.422 |
| Viessmann | 444 |
| Warmhaus | 408 |

**Parmak izi:** `supabase/reference-data/t151-kombi/fingerprint.sql`. Her tablo için satır sayısı ve doğal anahtar içeriğinin md5 değeri hesaplanıyor. UUID, kimlik ve zaman damgaları hariç tutuluyor; ilişkiler doğal anahtarlarla ifade ediliyor. Repo zincirindeki değerler manifestte sabit (`expected_fingerprint`).

## 5. Kurtarma paketi

**Üretim:** `node supabase/reference-data/t151-kombi/build-package.mjs`

| Çıktı (`output/t151/`) | Boyut | sha256 |
|---|---:|---|
| `t151_kombi_reference_data.sql` | 15.789.733 bayt | `d3d14fe45222c993fcfb57a45bce491c75e53ead2e98a1427d88981c984c5e50` |
| `t151_kombi_reference_data_rollback.sql` | 11.800 bayt | `cdbe8e602925b334a84f3bedf7640936d13ad9e96fa27b1f41e0accd04fa23da` |
| `t151_turkey_locations.sql` (ayrı onaylanır) | 197.580 bayt | `d8d45b841e75818b7048954a70f2387bdcee91eb3761b360d36e2ab88f62738d` |

Paket deterministik: aynı kaynaklardan her seferinde aynı hash üretiliyor; birim testi bunu doğruluyor. Oluşturucu, CSV'nin veya herhangi bir tohum dosyasının hash'i manifestten farklıysa paketi **üretmiyor**.

**Paketin yapısı** (hepsi tek bir `begin … commit` içinde):
1. Yedi kombi tablosuna `EXCLUSIVE` kilit, `lock_timeout` 5 saniye.
2. **Ön kontrol (fail-closed):**
   - Hedefin migration geçmişi manifestteki 14 kayıtla birebir aynı olmalı. Sürüm, ad ve ifade md5 değeri kontrol ediliyor; eksik, değişmiş ya da fazladan kayıt varsa `T151_TARGET_REFUSED`. Production ve eski Staging T104 kaydını taşımadığı için bu kontrolde otomatik olarak reddedilir.
   - `fuel_type` şema sözleşmesi mevcut olmalı.
   - Parmak izi beklenen değere eşitse `T151_KOMBI_ALREADY_APPLIED` verilir; hiçbir şey değişmez.
   - Tablolar boş değilse ve beklenen içerikte de değilse `T151_KOMBI_PARTIAL_STATE`.
3. 1.422 Vaillant ham satırı `INSERT` ile ekleniyor (CSV'den üretilir).
4. 27 tohum dosyası **aynen** uygulanıyor. Yalnız iki mekanik değişiklik var:
   - Dosyaların kendi `BEGIN;`/`COMMIT;` satırları kaldırılıyor; tek bir dış işlem kullanılıyor.
   - Her dosyadan sonra o dosyanın geçici tabloları `drop table if exists pg_temp.…` ile siliniyor. Aynı ada sahip geçici tablolar tek işlemde çakışacağı için bu gerekli; örneğin `stage3_candidate_seed` 14 dosyada oluşturuluyor.
5. **Son kontrol:**
   - Parmak izi beklenen değere birebir eşit olmalı.
   - Aday ile ham satır arasında marka ve kod tutarlı olmalı.
   - Aksi halde `T151_KOMBI_POSTFLIGHT_MISMATCH` verilir ve her şey geri alınır.

**Paket şunları yapmaz:** şema, ACL veya migration geçmişini değiştirmez; kombi dışındaki tablolara yazmaz; hiçbir şey silmez.

**Geri alma paketi:**
- Yalnız parmak izi beklenen değere birebir eşitse çalışır. Yüklemeden sonra veri değiştirildiyse çalışmaz.
- Yalnız şu tablolar boşsa çalışır: `boiler_diagnosis_sessions`, `boiler_diagnosis_candidates`, `boiler_diagnosis_answers`, `boiler_field_results`, `boiler_field_parts`, `boiler_followups`, `boiler_repair_pricing`.
- Aynı hedef doğrulamasını yapar.
- Yalnız 7 kombi tablosunu FK sırasıyla siler ve sonunda tabloların boş olduğunu doğrular.
- Hiçbir şeyi `TRUNCATE` veya `DROP` etmez.

**İl/ilçe paketi:**
- `20260926000003_turkey_locations.sql` dosyası aynen kullanılıyor; sha256 manifestte sabit.
- Aynı hedef doğrulamasını yapar.
- `ON CONFLICT` sayesinde doğal olarak idempotent.
- TEST'teki sentetik `T106` il/ilçe satırı (`plate_code` boş; 1 adres ve 3 hizmet bölgesi bu satıra bağlı) **korunur**.

## 6. Yerel test sonuçları (izole replika, `--network none`)

**Replika:** TEST'in 14 geçmiş kaydı depodaki dosyalardan birebir uygulandı. Replikanın geçmiş md5 değerleri canlı TEST'le aynı.

**`tests/t151-db-alignment/scenario.sh` — 20/20 PASS:**
1. Yüklemeden önce kombi tabloları boş (TEST'teki durum). Geçmiş 14 kayıt. Sentetik müşteri, talep ve ödeme niyeti kayıtları oluşturuldu.
2. Paket tek işlemde yüklendi (yaklaşık 15 saniye).
3. Parmak izi tam repo zinciriyle aynı (7 tablo; sayı ve içerik).
4. Kombi dışındaki 78 tablo bayt bayt aynı kaldı: müşteri, finans ve geçmiş.
5. Şema, ACL ve fonksiyon kataloğu değişmedi (2.148 öğe).
6. Paket yeniden çalıştırıldığında `T151_KOMBI_ALREADY_APPLIED` verdi ve veri değişmedi: **mükerrer kayıt yok**.
7. Referans veri değiştirildikten sonra geri alma denendi: `T151_ROLLBACK_REFUSED`.
8. Bir uygulama satırı kombi verisine başvururken geri alma denendi (`boiler_repair_pricing`): `T151_ROLLBACK_REFUSED`.
9. Temiz geri alma tabloları boşalttı; kombi dışındaki tablolar bayt bayt aynı kaldı.
10. Boş tablolarda geri alma: `T151_ROLLBACK_REFUSED`.
11. Geri almadan sonra yeniden yükleme aynı parmak izini verdi.
12. Beklenmeyen bir geçmiş kaydı varken: `T151_TARGET_REFUSED`.
13. Değiştirilmiş bir geçmiş kaydı varken: `T151_TARGET_REFUSED`.
14. Eksik bir geçmiş kaydı varken: `T151_TARGET_REFUSED`.
15. Kısmen dolu tablolar varken: `T151_KOMBI_PARTIAL_STATE`.
16. Reddedilen çalıştırmalardan sonra tablolar hâlâ boş.

**Diğer kontroller:**
- **Geçmişi olmayan hedef** (repo zinciri konteyneri; Production'daki gibi T104 kaydı yok): paket `T151_TARGET_REFUSED` ile reddedildi.
- **Finans regresyonları** (kombi verisi yüklü replika):

  | Takım | Sonuç |
  |---|---|
  | `t143_direct_charge_integration.sql` | `T143_A01_A16_SQL_PASS` |
  | `t144_direct_charge_settlement_integration.sql` | `T144_A01_A16_F1_F2_SQL_PASS` |
  | `t145_finance_reconciliation_integration.sql` | `T145_SQL_REGRESSION_PASS` |

  - Bu takımlar, veritabanında onaylanmış bir teknisyenin önceden bulunduğunu varsayıyor; uzun ömürlü T145 konteyneri bunu eski fikstürlerden taşıyor. Replikada bu ön koşul `tests/t151-db-alignment/finance-prereq.sql` ile kuruldu: sentetik teknisyen, yönetici onayına eşdeğer güncelleme. Hiçbir kontrol gevşetilmedi.
  - `t142_finance_cron_integration.sql`, `T143 additional PRE_AUTH is forbidden` hatasıyla duruyor. Bu, T143'ün bilinçli olarak getirdiği kural. T142 takımı T143'ten beri geçersiz; yerini T143–T145 takımları alıyor. Bu durum kombi verisinden bağımsız.

**Sınırlamalar:**
- Replika, Supabase'in storage ve auth servislerinin yalnız gerekli kısımlarını taklit ediyor (`platform-stub.sql`).
- Gerçek iyzico Sandbox çağrısı yapılmadı.

## 7. Uygulama riskleri

| Risk | Önlem |
|---|---|
| Yanlış projeye uygulama | Geçmiş eşleşmesi zorunlu; ayrıca koruma betiği proje ref'ini denetliyor. |
| Yarım yükleme | Tek işlem, son kontrol, hata olursa tümü geri alınır. |
| Tekrar uygulama | `ALREADY_APPLIED`, veri değişmez. |
| Kilit süresi | Yükleme yaklaşık 15 saniye sürüyor. Kombi tabloları bu sürede yazmaya kapalı; TEST'te kombi uygulaması kullanılmadığı için etkisi yok. |
| Paket boyutu (15,8 MB) | MCP `execute_sql` sorgu sınırı (~2 MB) nedeniyle MCP üzerinden **tek işlemde uygulanamaz**. `psql --single-transaction` ile, doğrudan veritabanı bağlantısından uygulanmalı (bkz. Plan §5). |

## 8. Açık onay gerektiren işlemler (yapılmadı)

1. `t151_kombi_reference_data.sql` paketinin Supabase TEST'e (`ysbaycbflopdmzwfhhnc`) uygulanması.
2. Ayrı olarak, istenirse `t151_turkey_locations.sql` paketinin TEST'e uygulanması.
3. Gerekirse geri alma paketinin çalıştırılması.
