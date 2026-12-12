# T154 A5 — TEST Uygulaması: Ön Kontrol ve Durdurma Raporu

**Tarih:** 2026-12-12
**Commit:** `5158deeb810838befbb2317e713dc63b5d1f2f7f` (HEAD = origin = ls-remote)
**TEST projesi:** `ysbaycbflopdmzwfhhnc` (`hizmetpey-ui-test`, eu-west-2, PG 17.11, ACTIVE_HEALTHY)

**Sonuç:** A5 migration'ı TEST'e **uygulanmadı**. Bütün ön kontroller ve yerel son doğrulama geçti. Ancak gönderim yöntemi denenirken TEST'te planlanmamış bir yan etki oluştu (§4). Bu nedenle işlem durduruldu ve karar kullanıcıya bırakıldı.

## 1. Uygulama öncesi kontroller (TEST, salt okunur)

| # | Kontrol | Sonuç |
|---|---|---|
| 1 | Git HEAD | `5158deeb…`; uzak dal da aynı |
| 2 | Çalışma alanı | Önceden var olan 22 girdi korundu; A5 dosyaları commit ile birebir aynı |
| 3 | Proje kimliği | `get_project`: `ysbaycbflopdmzwfhhnc` / `hizmetpey-ui-test` |
| 4 | `merchant_model` | `standard` |
| 5 | `finance_payment_items` / `finance_payout_assignments` | 0 / 0 |
| 6 | A1 / A3 nesneleri | Mevcut |
| 7 | A5 durumu | Kayıt yok; tablo, fonksiyon ve `purpose` kolonu yok |
| 8 | Migration geçmişi | 17 kayıt, son kayıt `20261213100000`; t151 guard katı kipte `allowed` (manifestle aynı, A5 tek bekleyen) |
| 8 | Fonksiyon kataloğu | md5 `83afe799054f0b7c151ba79e8b6bd4ca`, 606 kısıt; replikanın A5 öncesi durumuyla **aynı** |
| 8 | Finans kayıtları | 18 ödeme niyeti; 6 iyzico işlemi (6'sı `in_flight`/`unknown`); 10 sonuçlandırma; 5 uzlaştırma kaydı (5'i açık); 0 alt üye |
| 8 | Ödeme niyeti durumları | voided 4, captured 6, requires_review 5, authorization_failed 1, pending_authorization 2 |
| 8 | Yetki görüntüsü | RLS kapalı tablo yok; `search_path` tanımsız SECURITY DEFINER yok; herkese açık EXECUTE yok |
| 9 | Migration ve rollback incelemesi | Üst düzeyde yalnızca boş A1 tablolarında `alter table`, A1 kısıtının değiştirilmesi ve RLS açma var. `merchant_model` yazımı, cron veya veri silme yok. Rollback geçmiş kaydına dokunmuyor. |

## 2. Yerel son doğrulama (ağ bağlantısız replika)

| Adım | Sonuç |
|---|---|
| Rollback sonrası katalog | Başlangıçla birebir aynı (`83afe799…`, 606) |
| Kapılı uygulama metni (A3 yöntemi, iki kopya) | exit 0; 18 kayıt; kayıt md5 `1d41f69b…` = commit; parmak izi `4680bcec…` |
| Aynı metin ikinci kez | Reddedildi: `T154_A5_APPLY_REFUSED: … not the expected 17-record state` |
| Rollback + kayıt silme + yeniden uygulama | Katalog başlangıçla aynı; yeniden uygulama exit 0, aynı parmak izi |
| Tek kopyalı varyant (68 KB, aynı kapılar) | exit 0; aynı md5, parmak izi ve katalog; ikinci çalıştırma reddedildi |
| SQL paketleri | A5, A1 (`A1_PLUS_A3`), A3, T143, T144, T145: hepsi PASS |

**Hazır uygulama metinleri** (`output/t154-a5/`, git tarafından yoksayılıyor):

| Dosya | Boyut | SHA-256 |
|---|---|---|
| `a5-test-apply.sql` (A3 düzeni, iki kopya) | 131.683 bayt | `6045aac9838c33f167b8a95cd35e48ede653adc78566148200f8d7e03e87dc1f` |
| `a5-test-apply-single.sql` (tek kopya) | 68.219 bayt | `eb8182c1bf534d53e7d78d314b4751addae75ebd8de60767e97fe0dba2daa2fd` |

**Migration dosyası:** md5 `1d41f69bdebc75e04b815be587b42dd2`, SHA-256 `00ecbded49dd91c43fd2bd736e3dbb47fa16eb203892cf0f5d920bf13c4cf57e`.

**İşlemdeki güvenlik kapıları.** Herhangi biri başarısız olursa işlemin tamamı geri alınır:
1. Ön durum: tam 17 kayıt ve A5 kaydı yok.
2. Yazılan kayıt md5'i commit'teki dosyayla aynı.
3. Uygulama sonrası tam 18 kayıt.
4. Katalog parmak izi `4680bcecb7a387a4aa4b3ad0258ab70c`. Kapsam: `t154_*` ve `finance_marketplace_split*` fonksiyonları, ilgili 6 tablonun tetikleyicileri, kolonları, kısıtları, indeksleri ve yetkileri, satır sayıları ve `merchant_model`.

## 3. Gönderim sorunu

- A3'te uygulama metni MCP `execute_sql` ile tek parça gönderilmişti (34 KB).
- A5 metni 131 KB; tek kopyalı varyant bile 68 KB. MCP ile göndermek için metnin tamamını yeniden yazmak gerekiyor. Bu hem hataya açık hem de çalışma bağlamının sınırını aşıyor. Bozulma olursa md5 kapısı işlemi geri alırdı, yani veri riski yok; ama uygulama başarısız olurdu.
- Alternatif olarak yerel Supabase CLI (`v2.119.0`, TEST'e bağlı) denendi. `supabase db query --linked -f` dosyayı Management API üzerinden aracısız gönderebiliyor.

## 4. Planlanmamış yan etki (TEST)

Yalnızca okuma yapan tek bir CLI sorgusu çalıştırıldı:

```
supabase db query --linked --project-ref ysbaycbflopdmzwfhhnc "select … (yalnızca okuma)"
```

- CLI çıktısında `Initialising login role...` satırı göründü.
- Ardından TEST'te şu rol tespit edildi:
  - **Rol:** `cli_login_postgres`
  - **Giriş:** var, `postgres` rolünün üyesi
  - **Geçerlilik sonu:** `2026-12-12 04:39:52 UTC`
- Önceki raporlarda bu rol geçmiyor. Rol muhtemelen bu çağrıda oluşturuldu veya geçici parolası yenilendi.
- Bu, Supabase CLI'nin standart geçici giriş mekanizması. Parola geçerlilik süresi kısa. Uygulama tablolarına, finans kayıtlarına veya şemaya dokunmuyor.
- Yine de onaylanan kapsamın ("A5 migration'ı ve salt okunur doğrulama sorguları") **dışında** bir TEST değişikliği.
- Rol kaldırılmadı ve değiştirilmedi. Bu da ayrı bir değişiklik olurdu.

## 5. TEST'in şu anki durumu

| Alan | Durum |
|---|---|
| Migration geçmişi | 17 kayıt, son kayıt `20261213100000`; A5 kaydı yok |
| A5 nesneleri | Yok |
| `merchant_model` | `standard` |
| Finans verisi | Değişmedi |
| Bayraklar | `IYZICO_MARKETPLACE_ENABLED` değişmedi |
| Kuyruk / cron | Etkin değil |
| Rol | `cli_login_postgres` mevcut (bkz. §4) |

## 6. Gereken karar

1. **CLI ile devam:** Hazır ve replikada doğrulanmış `a5-test-apply.sql` dosyası (A3 düzeni) `supabase db query --linked --project-ref ysbaycbflopdmzwfhhnc -f` ile gönderilir. Bu yol aynı geçici giriş rolünü kullanır. Sonrasında doğrulama MCP üzerinden salt okunur yapılır.
2. **Yalnızca MCP:** Tek kopyalı 68 KB metin MCP `execute_sql` ile gönderilmeye çalışılır. md5 kapısı bozulmayı yakalar, ancak başarısızlık ihtimali yüksek.
3. **Dur:** Gönderim yöntemi ayrıca değerlendirilene kadar beklenir.

## 7. Bu aşamada gözlenen risk

TEST'te hâlâ şunlar var: 2 `pending_authorization`, 5 `requires_review` niyet, 6 çözülmemiş iyzico işlemi ve 5 açık uzlaştırma kaydı. A5 uygulandığında model kilidi `merchant_model` geçişini bu kayıtlar kapanana kadar reddedecek (`payment_in_progress`). Bu durum A5 raporundaki R2 riskini TEST verisiyle doğruluyor. Migration'ın kendisini engellemiyor.
