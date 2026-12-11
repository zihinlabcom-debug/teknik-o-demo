# T154 A1 — TEST Migration Ön Kontrol Raporu (salt okunur)

Tarih: 2026-12-12 · Hedef: Hosted TEST `ysbaycbflopdmzwfhhnc` · Commit: `235c3579`

**Kapsam:**
- TEST'e yalnızca `SELECT` sorguları gönderildi: 4 sorgu (geçmiş, bağımlılık, yetki, oturum).
- Hiçbir değişiklik uygulanmadı.
- Production (`dvrjwsbfircyngjggdxx`) ve eski Staging (`ygrvtndujbmeatexjdej`) projelerine bağlanılmadı.
- Gizli anahtar okunmadı veya yazılmadı.

---

## 0. Push

- `git push origin 235c3579…:refs/heads/codex/t112-native-mobile`: `eae23189..235c3579`, hızlı ileri sarma (fast-forward).
- Gönderim öncesinde dal uzak daldan yalnızca bu commit kadar ilerideydi ve uzak dalın gerisinde değildi.
- Başka dal veya commit gönderilmedi. Merge ve deploy yapılmadı.
- Gönderim sonrası `origin/codex/t112-native-mobile` = `235c35792645cd9c62a32a182feaebb27be3f9ac`.

## 1. Migration dosyası ile commit eşleşmesi

| Dosya | Çalışma kopyası | Commit `235c3579` | `origin` | Sonuç |
|---|---|---|---|---|
| `20261212100000_t154_a1_marketplace_foundation.sql` | `36938e7f…` | `36938e7f…` | `36938e7f…` | **Eşleşiyor** |
| `…rollback.sql` | `98cd15af…` | `98cd15af…` | `98cd15af…` | **Eşleşiyor** |

- Guard'ın kaydettiği SHA-256: `ca132c0fed44d5ea304db0f1482606a8e2b1a6488537e4e57210e56b5bd0e6e1`.
- `supabase/` ve iki T154 test dosyasında commit'e göre fark yok.

## 2. TEST migration geçmişi

| Kontrol | Sonuç |
|---|---|
| Kayıt sayısı | Canlı 15 = manifest 15 |
| Sürüm, ad ve ifade md5 değerleri | **Birebir aynı**; sapma yok |
| Son uygulanan kayıt | `20261211160000` (T152) |
| A1 sürümü `20261212100000` | Geçmişte yok ve son kayıttan sonra geliyor (sıralı) |
| Geri alma betiğinin hedef kontrolü (`20261028113719 t104_hosted_bootstrap_t100_t103_v2`) | Mevcut |

Kanıt: `output/t154-a1/test-history-snapshot.json` (git tarafından yok sayılıyor).

## 3. Şema bağımlılıkları

| Bağımlılık | TEST'te |
|---|---|
| Tablolar: `finance_runtime_config`, `finance_payment_intents`, `t100_finalizations`, `service_jobs`, `users` | Var |
| `finance_audit_rows_append_only()`, `stage10_active_role(uuid,text)`, `gen_random_uuid()` | Var |
| `finance_intents_id_request_key` (bileşik FK hedefi) | Var: `UNIQUE (id, service_request_id)` |
| FK hedeflerinin birincil anahtarları (`users`, `service_jobs`, `t100_finalizations`) | Var |
| Başvurulan sütunlar ve türleri (`provider`, `environment`, `service_request_id`, `technician_id`, `job_id` …) | Hepsi var; türler uyumlu (uuid/text) |
| Yeni ad çakışması: 4 tablo, 4 indeks, 5 fonksiyon, 2 kısıt | **Yok** |
| `merchant_model` sütunu | Yok (A1 uygulanmamış) |
| `finance_runtime_config` | 1 satır (`id=1`): `provider=iyzico`, `environment=sandbox`, `gate_mode=test_only` |
| PostgreSQL sürümü | 17.11 (replika görüntüsüyle aynı) |

**Replikadan fark:** TEST'te `provider='iyzico'`, replikada `fake`. A1 kısıtı (`merchant_model='standard' or provider='iyzico'`) iki durumda da sağlanır ve `merchant_model` varsayılan olarak `standard` kalır. Migration'ın kendi iç denetimi sağlayıcı değerine bağlı değildir.

## 4. T151/T152 güvenlik kuralları

| Kural | Sonuç |
|---|---|
| Uygulayıcı rol | `postgres`; `public` şemasında oluşturma yetkisi var |
| RLS'si kapalı `public` tablosu | 0 |
| `search_path`'siz SECURITY DEFINER fonksiyon | 0 |
| `anon`/`authenticated` rollerinde bakım yetkisi (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) olan tablo | 0 |
| PUBLIC çalıştırma yetkisi olan fonksiyon | 0 |
| Guard dry-run, katı kip (`--privileges` ile) | **`allowed`**, çıkış 0. Bekleyen tek dosya `20261212100000`; incelenmiş geri alma dosyası bulundu; yetki kontrolü `checked` |
| Aynı plan Production ve eski Staging referanslarıyla | **Reddedildi** (çıkış 2) |
| Referans veri ekleme kuralı | Geçti (tek ekleme: `finance_commission_policies` karar satırı) |
| Varsayılan yetkiler | TEST'te `postgres` tarafından oluşturulan tablo ve fonksiyonlara `anon`/`authenticated` için varsayılan yetki veriliyor. A1 her yeni nesnede bu yetkileri açıkça geri alıyor. Aynı geçmişten kurulan replikada A1 sonrası yetki görüntüsü temizdi. |

Kanıt: `output/t154-a1/test-privileges-before.json`, `output/t154-a1/guard-dry-run.json`.

## 5. Uygulama anı için notlar (karar değil, bilgi)

1. **Kendi işlem bloğu:** A1 dosyası kendi `begin;`/`commit;` satırlarını içeriyor. T143, T144 ve T145 de aynı biçimdeydi; TEST'e bu şekilde uygulandılar ve geçmişe tek ifade olarak kaydedildiler. Uygulama, bu emsale uygun olarak `psql -v ON_ERROR_STOP=1 -f` ile yapılmalı. `-1` veya `--single-transaction` ile iç içe işlem açılmamalı.
2. **Guard açıklaması ile kod arasında tutarsızlık:** Guard'ın başlık yorumu işlem kontrol satırlarını reddettiğini söylüyor, ancak `checkPending` bunu denetlemiyor. A1 için engel değil (emsal var). Guard'da ayrı bir düzeltme olarak ele alınabilir.
3. **Kilit:** `ALTER TABLE … ADD COLUMN … DEFAULT 'standard'` PostgreSQL 17'de yalnızca katalog değişikliğidir (tablo yeniden yazılmaz), ama kısa süreli bir `ACCESS EXCLUSIVE` kilit alır. Okuma anında TEST'te 6 istemci oturumu vardı: hiçbiri etkin değildi, işlem ortasında bekleyen oturum yoktu.
4. **Uygulama sonrası adımlar (aynı onay kapsamında):**
   - `privilege-snapshot.sql` ile "sonra" görüntüsünü almak,
   - guard'ı `--verify-after` ile çalıştırmak,
   - `history-manifest.json`, `history/20261212100000_*.json` ve `t151` testinde `PENDING_AFTER_HEAD` → `APPLIED_AFTER_T151` güncellemesini tek değişiklikte yapmak,
   - `npm test` çalıştırmak.
5. **Bilinen ve ilgisiz durum:** T142 SQL paketi T143 kuralı nedeniyle başarısız oluyor; A1'den bağımsız.

## 6. Sonuç

**TEST, A1 migration'ı için hazır görünüyor:**
- geçmiş birebir eşleşiyor,
- bütün bağımlılıklar mevcut,
- çakışma yok,
- yetki durumu temiz,
- guard katı kipte `allowed`.

Bu raporda TEST'e hiçbir değişiklik yapılmadı. Uygulama ayrı ve açık onay gerektirir.
