# T154 — A1 Veritabanı Temeli: Sonuç Raporu

Tarih: 2026-12-12 · Dal: `codex/t112-native-mobile` · Plan: `T154_A1_VERITABANI_TEMELI_HAZIRLIK_RAPORU.md`

**Onay:** Kullanıcı A1 geliştirmesini başlattı ve kuruş yuvarlama kuralını onayladı ("yarım yukarı, teknisyen lehine", K1).

**Yapılmayanlar:**
- TEST, Staging veya Production veritabanına bağlanılmadı ve yazılmadı.
- `history-manifest.json` değişmedi.
- Sandbox çağrısı yapılmadı.
- Commit, push veya deploy yapılmadı.
- Uygulama kodu (`apps/**`, `src/**`, `mobile/**`) değişmedi.

---

## 1. Dosyalar (yalnızca izin listesindeki 5 dosya)

| Dosya | Durum |
|---|---|
| `supabase/migrations/20261212100000_t154_a1_marketplace_foundation.sql` | Yeni |
| `supabase/hosted-test/rollback/20261212100000_t154_a1_marketplace_foundation.rollback.sql` | Yeni |
| `supabase/tests/t154_a1_marketplace_foundation_integration.sql` | Yeni |
| `tests/t154-a1-marketplace-foundation.test.mjs` | Yeni |
| `tests/t151-db-alignment.test.mjs` | Dar değişiklik: `PENDING_AFTER_HEAD` listesine A1 dosyası eklendi ve test başlığı güncellendi (+3/−2 satır) |

Ek: Bu rapor. Kanıt dosyası `output/t154-a1/replica-after-privileges.json` git tarafından yok sayılıyor.

## 2. Planla uygulama arasındaki farklar

| Fark | Gerekçe |
|---|---|
| `finance_submerchants` tablosuna `role_external_check` eklendi (platform satırı `hp-platform-*`, teknisyen satırı `hp-tech-*` ön ekiyle) | Rol ile dış kimlik karışmasın. |
| Hak ediş ataması tetikleyicisi tutarları da doğruluyor: ödeme tahsil edilmiş olmalı, `paid_minor` tahsil edilen tutara eşit olmalı, teknisyen ve platform payı merkezi `finance_marketplace_split` sonucuna birebir eşit olmalı | "Yanlış tutarda onay kesin engellenir" kararı artık veritabanı seviyesinde de uygulanıyor. |
| Geri alma betiği, hedefin TEST hattı olduğunu doğruluyor (T104 kaydı) | T152 geri alma deseniyle aynı. |
| Komisyon kararı satırının referansı `…-70-30-half-up` | K1 kararı kayda geçti. |

## 3. Test sonuçları

### 3.1 Tek kullanımlık replika

Ortam:
- Konteyner `hizmetpey-t151-t154a1-20261212`, ağ bağlantısı yok (`--network none`).
- Depodaki 15 TEST geçmiş kaydından `build-replica.sh` ile kuruldu.
- Hiçbir barındırılan projeye bağlanılmadı.

| Kontrol | Sonuç |
|---|---|
| Migration uygulama (`postgres` rolüyle, tek işlem) | **PASS**. İç öz denetim de geçti. |
| Migration'ı ikinci kez çalıştırma | **Reddedildi**: `T154 A1: already applied` (beklenen) |
| Entegrasyon testi T-S2 … T-S8 | **PASS** (`T154_A1_INTEGRATION\|PASS`). T-S3: 1…100.000 kuruşun hepsinde merkezi bölüşüm = T100 `round(x*0.70)` ve toplam her zaman tam. |
| T-S1: mevcut `finance_*` ve `t1*` tablolarının satır sayıları ve içerik özeti | A1 öncesi = A1 sonrası = geri alma sonrası (`d86425b8…`) |
| T-S9: veri varken geri alma | **Reddedildi**: `T154_A1_ROLLBACK_REFUSED` (tablolar yerinde kaldı) |
| T-S9: boşken geri alma | **PASS**. Katalog parmak izi (tablolar, sütunlar, kısıtlar, fonksiyonlar, tetikleyiciler, yetkiler) A1 öncesiyle birebir aynı (`6d7df344…`). |
| Geri alma sonrası yeniden uygulama | **PASS** |
| T152 yetki denetimi (`privilege-snapshot.sql`, A1 sonrası) | RLS kapalı tablo 0; `search_path`'siz SECURITY DEFINER fonksiyon 0; PUBLIC çalıştırma yetkisi 0; uygulama rollerinde bakım yetkisi 0 |
| Mevcut finans SQL paketleri (A1 uygulanmışken) | T143 **PASS**, T144 **PASS**, T145 **PASS** |
| T142 paketi | Hata: `T143 additional PRE_AUTH is forbidden`. **A1 ile ilgisi yok.** A1 geri alınınca da aynı hata çıkıyor. T151 ve T152 raporlarında bilinen durum olarak kayıtlı: T143 ek ücret için PRE_AUTH'u bilinçli olarak yasakladı. |

**Not:** Entegrasyon testi, `-v t154_disposable=network-none-replica` verilmeden çalıştırılırsa ilk satırda durur. Ayrıca yalnızca uzak bağlantısı olmayan ve T104 kaydı bulunan bir replikada çalışır.

### 3.2 Çevrimdışı (`npm test`)

| Kontrol | Sonuç |
|---|---|
| T-O1 … T-O7 (yeni test) | 7/7 PASS |
| `t151-db-alignment` (106 dosya muhasebesi) ve `t147-finance-regressions` (B1 dahil) | PASS |
| Tam `npm test` | **1379/1379 PASS**, 0 başarısız (çıkış kodu 0). Yeni T154 testi ve güncellenmiş t151 testi dahil. Çalıştırmadan sonra yalnızca entegrasyon SQL'indeki örnek değer değişti (npm test bu dosyayı çalıştırmaz; replikada yeniden geçti). |

### 3.3 Diğer
- Gizli veri ve kişisel veri taraması: 4 yeni dosyada 0 eşleşme.
- Entegrasyon testindeki IBAN biçimli negatif örnek, açıkça sentetik bir değerle (`TR00-SYNTHETIC-NOT-AN-IBAN`) değiştirildi.

## 4. Durum ve sınırlar
- A1 **çalışan sisteme davranış olarak etki etmez**: `merchant_model='standard'`, yeni tablolar boş, yazıcı RPC yok.
- **Kayan nokta uyarısı:** JS `Math.round(t*0.7)` 1.000.000 değerin 18.724'ünde yanlış kuruş veriyor. Uygulama kodunda (A2/A5) komisyon yalnızca `finance_marketplace_split` ile veya BigInt ile hesaplanmalı.
- **Sandbox ve gerçek ödeme ayrımı:** A1 hiçbir ödeme veya hak ediş üretmez. Sandbox'ta onaylanan bir kalem, gerçek banka ödemesi kanıtı değildir.

## 5. Ayrı onay gerektiren sonraki adımlar
1. **Commit:** Yalnızca §1'deki 5 dosya ve iki T154 raporu, tek tek eklenir.
2. **TEST'e uygulama:**
   - koruma betiği katı kipte, yetki anlık görüntüsüyle çalışır;
   - migration `postgres` rolüyle, tek işlemde uygulanır;
   - ardından aynı değişiklikte `history-manifest.json` ve `history/*.json` güncellenir, `PENDING_AFTER_HEAD` `APPLIED_AFTER_T151` listesine taşınır;
   - son olarak `--verify-after` çalıştırılır.
3. **A2 (sağlayıcı katmanı):** A1 sonrasında başlar. A2'den önce açık ürün kararlarından K4 ve K5 netleşmeli.
