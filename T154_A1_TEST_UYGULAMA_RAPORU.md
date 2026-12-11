# T154 A1 — TEST'e Uygulama Raporu

Tarih: 2026-12-12 · Hedef: Hosted TEST `ysbaycbflopdmzwfhhnc` · Migration: `20261212100000_t154_a1_marketplace_foundation` · Kaynak commit: `235c3579`

**Onay:** Kullanıcı "Evet, TEST'e uygula" dedi. Ön kontrol için bkz. `T154_A1_TEST_ON_KONTROL_RAPORU.md`.

**Yapılmayanlar:**
- Production ve eski Staging'e dokunulmadı.
- Sandbox çağrısı yapılmadı.
- Gizli anahtar okunmadı.
- Deploy yapılmadı.
- Bu rapordaki depo değişiklikleri henüz commit edilmedi.

---

## 1. Uygulama yöntemi

T152'deki onaylı yöntem izlendi:
- Supabase MCP `execute_sql` ile **tek işlem**.
- Migration ve `schema_migrations` kaydı aynı işlemde yazıldı.
- `apply_migration` kullanılmadı, çünkü sürümü kendi zaman damgasıyla yazıyor ve manifestle uyuşmuyor.
- Kayıt deseni T152 ile aynı: `created_by` boş.

İşlem içine, commit'ten önce çalışan üç güvenlik kapısı eklendi. Herhangi biri başarısız olsaydı işlemin tamamı geri alınacaktı:

| Kapı | Koşul |
|---|---|
| Ön durum | Geçmiş tam 15 kayıt, son kayıt `20261211160000`, A1 kaydı yok |
| Kayıt eşleşmesi | Yazılan ifadenin md5'i = commit'teki dosyanın md5'i `17afd9debf8e06fd6ef39241f52c2377` |
| Katalog parmak izi | TEST'te oluşan A1 nesneleri, yerel replikada doğrulanan yapıyla birebir aynı (`b03391395e0c1a50ee46d78a7b32dda5`): sütunlar, kısıtlar, indeksler, tetikleyiciler, fonksiyon gövdeleri ve yetkileri, tablo yetkileri, karar satırı, boş tablolar |

- Gönderilen metin, commit'teki dosyanın baytlarından otomatik üretildi. Migration gövdesi dosyayla birebir aynı.
- Aynı metin önce ağ bağlantısı olmayan replikada denendi:
  - uygulandı,
  - geçmiş 16 kayda çıktı,
  - md5 eşleşti,
  - ikinci çalıştırma reddedildi.
- Replikada ilk denemede, geçmiş tablosunun sahibi farklı olduğu için yazma reddedildi. İşlemin tamamı geri alındı ve geride hiçbir nesne kalmadı; bu durum atomikliği de doğruladı.

## 2. TEST'te uygulama sonrası durum (salt okunur doğrulama)

| Kontrol | Sonuç |
|---|---|
| Geçmiş | 16 kayıt. İlk 15 kayıt değişmedi (md5 aynı). Yeni kayıt `20261212100000 t154_a1_marketplace_foundation`, md5 `17afd9de…2377` |
| `finance_runtime_config` | `merchant_model=standard`; `provider=iyzico`, `environment=sandbox`, `gate_mode=test_only` değişmedi |
| Yeni tablolar | `finance_commission_policies` 1 satır (v1, 7000 bps); `finance_submerchants`, `finance_payment_items`, `finance_payout_assignments` boş |
| Merkezi bölüşüm | 100,00 TL → teknisyen 70,00 TL, platform 30,00 TL (politika v1) |
| Yeni tablo yetkileri | `anon` ve `authenticated` hiçbir işlem yapamıyor; `service_role` yalnızca okuyabiliyor, yazamıyor; politika yok (RLS tam ret) |
| T152 yetki denetimi (sonrası) | RLS kapalı tablo 0; `search_path`'siz SECURITY DEFINER fonksiyon 0; PUBLIC çalıştırma yetkisi 0; uygulama rollerinde bakım yetkisi 0 |
| Guard `verifyAfter` (uygulama öncesi manifest + planlanan dosya) | **`verified`**, 16 kayıt; yetki kontrolü (sonrası) geçti |
| Yeni manifest canlı geçmişe karşı | `allowed`, son kayıt `20261212100000`, bekleyen dosya 0 |
| A1'i tekrar çalıştırma | `T151_ALREADY_APPLIED` ile reddedildi |

**Çalışan sisteme etki:** Uygulama davranışı değişmedi. Pazaryeri kipi kapalı (`standard`), yeni tablolara yazan bir RPC yok, mevcut finans kayıtlarına dokunulmadı.

## 3. Depo değişiklikleri (commit edilmedi)

| Dosya | Değişiklik |
|---|---|
| `supabase/hosted-test/history-manifest.json` | A1 kaydı eklendi; `captured_at` → `2026-12-12` |
| `supabase/hosted-test/history/20261212100000_t154_a1_marketplace_foundation.json` | Yeni; TEST'teki kaydın baytlarıyla aynı (LF) |
| `tests/t151-db-alignment.test.mjs` | 16 kayıt; A1 artık "uygulandı" olarak sayılıyor (`PENDING_AFTER_HEAD=[]`); son kayıt `20261212100000`; sentetik örnek sürümler son kaydın ilerisine taşındı (`20261213…`) |
| `tests/t152-migration-guard.test.mjs` | "T152 uygulama anı" durumu, T152'ye kadar olan kayıtlara sabitlendi; doğrulamalar gevşetilmedi |
| `tests/t154-a1-marketplace-foundation.test.mjs` | T-O4: uygulama öncesi `allowed`, uygulama sonrası kaydın baytlarının birebir aynı olduğu ve tekrar çalıştırmanın reddedildiği doğrulanıyor |
| `T154_A1_TEST_ON_KONTROL_RAPORU.md`, bu rapor | Yeni |

## 4. Testler

| Test | Sonuç |
|---|---|
| t154 + t151 + t152 + t147 | 35/35 PASS |
| Tam `npm test` | **1379/1379 PASS**, 0 başarısız (çıkış kodu 0) |

## 5. Geri dönüş

- `supabase/hosted-test/rollback/20261212100000_t154_a1_marketplace_foundation.rollback.sql` hazır ve **ayrı onay gerektirir**.
- Betik yalnızca A1 tabloları boşsa ve kip `standard` ise çalışır.
- Ardından `supabase migration repair --status reverted 20261212100000` ve `--verify-after` gerekir.
- Pazaryeri verisi oluştuktan sonra geri alma yapılmaz; kip bayrakla kapatılır.

## 6. Sandbox ile gerçek ödeme ayrımı

A1 hiçbir ödeme, alt üye veya hak ediş üretmez. TEST ortamı iyzico Sandbox'a bağlıdır; Sandbox'taki hiçbir sonuç gerçek banka ödemesi kanıtı değildir.

## 7. Ayrı onay gerektiren sonraki adımlar
1. Bu rapordaki depo değişikliklerinin commit edilmesi ve push edilmesi.
2. A2 (sağlayıcı katmanı). Önce K4 (ek ücrete %70/%30) ve K5 (onay zamanı) kararları netleşmeli.
