# T154 — Usta bulunamadığında otomatik iptal ve provizyon çözülmesi

Durum: **Operasyonel otomatik iptal TEST'te doğrulandı; sağlayıcı kaynaklı provizyon çözülmesi kesinleştirilemedi.** 18.12.2026 TSİ.

## Başlangıç ve koruma

- Dal: `codex/t112-native-mobile`; başlangıç HEAD ve uzak dal: `74ffd006b69a5f5eead30adcc89301a09e65e46a`.
- İlgisiz yerel farklar: Kombi kaynakları/testleri, iki EAS yapılandırması, T152 raporları, `supabase/tests/stage12_finance_integration.sql` ve `tests/t146-live-sandbox/*`. Bu dosyalar stage edilmedi veya değiştirilmedi.
- Git DNS ilk `git ls-remote` denemesinde `Could not resolve host: github.com` döndürdü. GitHub bağlayıcısı depo/dalı doğruladı; yükseltilmiş normal `git push` daha sonra çalıştı.
- Depo dışı yedek: ilk geçici kopyada altı ilgili dosya `6/6`, ikinci kopyada dört dosya `4/4` SHA-256 eşleşti. Kalıcı yedek `C:\Users\ibetu\hizmetpey-backups\t154-auto-20261218-2258`: ilgili dokuz kaynak/SQL/rapor `9/9` SHA-256 eşleşti; `sha256.txt` var. Tüm izlenen yerel farkların `local.diff` hash değeri `609A30DD667A48B35CDA3AE297A38385C2DDD2ED5FCCD6F307AC1ABCFF1F80C1`.
- Son kaynak/SQL/TEST history/test/rapor yedeği `C:\Users\ibetu\hizmetpey-backups\t154-final-20261218-2330`: 12/12 SHA-256 eşleşti.
- TEST projesi: `ysbaycbflopdmzwfhhnc` (`hizmetpey-ui-test`). Başlangıç migration başı `20261223120000`, 52 kayıt. Başlangıç finans özeti: 61 intent, 98 iyzico operation, 109 transaction, 102 ledger entry, 44 finalization.
- Başlangıç üç Preview: `74ffd006` üzerinde READY (müşteri, usta, yönetici).

## Kök neden ve düzeltme

`t100_private.g8_round` üçüncü turu `exhausted` kapatıyordu; `g8_dispatch` ardından yalnız `g8_free_cancellation_review` inceleme kaydı açıyordu. Finans kuyruğu bir `t100_finalizations` kaydı olmadan provizyon iptali gönderemiyordu.

`20261223130000_t154_unavailable_auto_cancel.sql` TEST Sandbox’ta otomatik kaydedilmiş (`g10_auto`) test müşterisinin yetkilendirilmiş ilk provizyonu için son tur, aktif tur ve kabul edilmiş iş koşullarını aynı talep kilidi altında yeniden kontrol eder. Tek, 0 TL `technician_unavailable` iptal finalization’ı oluşturur; talebi operasyonel olarak `cancelled` durumuna geçirir. Finansal kayıt `pending` kalır ve mevcut T100 kuyruğu sağlayıcı iptalini yürütür. Eşzamanlı kabul/iptal için talep kilidi ve mevcut atama koruması kullanılır. Önceden manuel kapsamda olup otomatik koşulları karşılamayan taleplerin eski inceleme yolu korunur.

İmzasız `/payment/cancel` yanıtı kesin başarı sayılmaz. Yeni salt okunur izleme yolu yalnız bu görevdeki `unknown` iptalleri 15 dakika arayla imzalı `/payment/detail` üzerinden sorgular, kanıtı saklar ve iptali yeniden göndermez. `/payment/detail` `PRE_AUTH` gösterirse finansal kapanış yapılmaz. Mevcut sağlayıcı dokümanında `/payment/cancel` için doğrulanabilir yanıt imzası listelenmemiştir; raporlama yanıtı da iptal sonucunu imzalı olarak bağlamaz. Bu dış bağımlılık giderilmeden kesin provizyon çözülmesi iddia edilemez: [iptal](https://docs.iyzico.com/en/advanced/refund-and-cancel), [yanıt imzası](https://docs.iyzico.com/en/advanced/response-signature-validation), [raporlama](https://docs.iyzico.com/en/advanced/reporting-service).

## Yerel doğrulama

- Ağsız, ayrı PostgreSQL replikası 52 mevcut TEST migration kaydından kuruldu.
- Güncel migration uygulama → rollback → yeniden uygulama: başarılı. İlk ara denemede terminal guard yama kontrolü hata verdi; düzeltildi, temiz replika yeniden kuruldu. Başarısız deneme TEST’e uygulanmadı.
- Kök ve müşteri TypeScript denetimleri: 0 hata.
- Dağıtım ve iyzico odaklı mevcut testler başarılı; T100/yaşam döngüsü paketi 78/78 geçti, 0 atlandı.
- İlk tam `npm test` koşusu iki muhasebe/test yükleyici hatası verdi: T151 sabit migration sayısı yeni dosyayı tanımıyordu; T102 VM import taklidi yeni finans factory import'unu tanımıyordu. TEST manifesti ve bu iki test güncellendi. T102 13/13, T151 10/10 hedefli test geçti. Sonraki tam `npm test` koşusu çıkış kodu 0 ile tamamlandı.
- Terminal tetikleyici düzeltmesi ayrı PostgreSQL replikasında uygulama → rollback → yeniden uygulama ile doğrulandı; TEST'e yalnız başarılı sürüm uygulandı.

## Commit, TEST ve Preview

- `4f3e64e3` — ücretsiz iptal migration/rollback; normal push başarılı.
- `546c9a0b` — belirsiz iptalin salt okunur sorgusu ve TEST worker bağlantısı; normal push başarılı.
- `86bd6ac2` — TEST'e uygulanan migration SQL'inin history kaydı; ayrı commit ve normal push başarılı.
- `f60efa72` — TEST history manifesti ve ilgili test yükleyicisi/sayımı; normal push başarılı.
- `04f862f` — dar terminal tetikleyici düzeltmesi ve rollback; normal push başarılı.
- `21bcee91` — 54 kayıtlı TEST migration geçmişi ve guard testi; normal push başarılı.
- Supabase `apply_migration` başarı döndürdü. Araç önce `20261218193429` sürümünü oluşturdu; yalnız yeni migration kaydının sürümü/adı TEST’te `20261223130000` / `t154_unavailable_auto_cancel` olarak hizalandı. Uygulanan SQL metni MD5 `d9d38a762574f044fe7e989cdf9c95ce`; yerel history JSON içindeki tek SQL metniyle eşleşiyor. Fonksiyonlar ve kuyruk TEST’te mevcut.
- Uygulama sonrası finans özeti değişmedi: 61 / 98 / 109 / 102 / 44. TEST yeni iptal sorgusu boş liste döndürdü.
- Müşteri, usta ve yönetici Preview’ları `546c9a0b` üzerinde READY doğrulandı.
- Gerçek üçüncü tur bitişinde eski `settle_finance_on_request_terminal` tetikleyicisi `Verified iyzico cancellation required before terminal request` hatasıyla iptali geri aldı. `20261223140000_t154_unavailable_terminal_bridge.sql` yalnız `technician_unavailable` / sıfır ücretli finalization için bu eski terminal uzlaşma çağrısını atlar; diğer terminal durumları aynı kalır. TEST'e uygulandı, uygulanan SQL MD5 `8578ec4f9f0e7fe879dea181a11f0ce1`. Bu düzeltmeden sonra watcher çağrısı başarılı oldu.

## Yeni Sandbox senaryoları

| Senaryo | Durum | Yeni sipariş | Kanıt |
| --- | --- | --- | --- |
| A: usta yok, doğal tur sonu, ücretsiz iptal ve provizyon | Operasyonel iptal doğrulandı; provizyon açık | `a925c307-1fe4-438d-ba0c-b986d7602434` | Üç tur doğal bitti; `cancelled`, 0 TL finalization. İptal sonucu `unknown`; imzalı detay hâlâ `PRE_AUTH` |
| B: tekrar/eşzamanlı zamanlayıcı | DB düzeyi kısmi doğrulama | İlk sipariş | İki eşzamanlı `t154_test_watch()` çağrısı 0/0 döndü; 1 finalization, 1 cancel operation, 0 capture. Ayrı gerçek HTTP eşzamanlılığı doğrulanmadı |
| C: usta kabulü önce | Doğrulandı | `50d52271-cebe-4119-92a5-e0140813b518` | Dördüncü sipariş imzalı PRE_AUTH; 1. tur teklifi gerçek usta oturumunda kabul edildi. Döngü `accepted`, iş `assigned`; sonraki watcher'da 0 iptal ve 0 finalization |
| D: otomatik iptal önce | Onay adımı engellendi | İlk sipariş | İptal sonrası eski teklif usta UI'da göründü; kabul onayının gönderilmesi otomatik güvenlik incelemesince reddedildi. Aktif iş 0 |
| E: belirsiz iptal sonrası kilit/izleme | Güvenli açık durum doğrulandı | İlk sipariş | İmzasız cancel `unknown`; 20:13 ve 20:29 UTC imzalı detaylar `PRE_AUTH`; 1 cancel, 2 retrieve, 0 capture/aktif iş; finansal kapanış yok |

TEST veritabanı sorguları gerçek UI/API senaryolarından ayrı değerlendirilir. Eski O10 ve önceki finans kayıtları değiştirilmedi. Genel finans kapanışı bu raporun konusu değildir.

### TSİ zaman çizelgesi ve kanıt türü

- **Gerçek müşteri uygulaması:** üç talep normal Preview formundan oluşturuldu. Kart/PreAuth adımlarını kullanıcı gerçek TEST oturumunda tamamladı; agent kart verisine erişmedi.
- **TEST veritabanı / Sandbox:** A siparişi intent `bc3c49ab-a77a-4060-b85b-8202252e8ed0`, iyzico ödeme `39445026`, `authorize=succeeded`, `signature_verified=true`, `provider_phase=PRE_AUTH`, 2.645 TL. Tur 1 22:46:55 başladı, doğal bitiş 22:53:55; zamanlayıcı 22:54:02’de tur 2’yi açtı, sonraki bitiş 23:01:02. İlk turda bir aktif TEST adayı vardı, kabul yok.
- **TEST veritabanı:** A siparişinde gerçek zamanlayıcı 23:02:02 TSİ'de 3. turu açtı; sonraki doğal bitiş 23:09:02 TSİ. Usta Preview'ındaki Yeni İşler ekranında `a925c307` teklifi görünüyordu; kabul edilmedi.
- **TEST veritabanı / Sandbox:** ikinci sipariş intent `f592624f-ab72-4317-8380-18d7c8a708b2`, 1.322,50 TL, imzalı `PRE_AUTH`. Tur 1 başlangıcı 22:49:29, bitiş 22:56:29; ilk tur aday sayısı 0.
- **TEST veritabanı / Sandbox:** üçüncü sipariş `7b06205a-953c-4b00-a7fc-3ed8c86271c9`, 21.290,97 TL, imzalı `PRE_AUTH`. Tur 1 başlangıcı 22:53:25, bitiş 23:00:25; ilk tur aday sayısı 0.
- **Gerçek zamanlayıcı:** `cron.job` içindeki `hizmetpey-t100-finance-tick` dakikada bir ve aktif; `cron.job_run_details` 19:46–19:50 UTC koşularını `succeeded` gösterdi. Talep turlarının gerçek ilerlemesi ayrıca yukarıda kaydedildi. DB sayımları kullanıcı arayüzü testi olarak sunulmuyor.
- **TEST SQL hatası ve düzeltme:** 20:09:02 UTC doğal son süre geçtikten sonraki watcher çağrısı `Verified iyzico cancellation required before terminal request` hatası verdi. Dar tetikleyici migration'ı sonrası mevcut watcher 20:12:55 UTC'de turu `exhausted` ve talebi `cancelled` kapattı; finalization `a32a5ade-2a58-42f2-8f14-96494a31bad3`, tutar 0 TL, başlangıç `pending`.
- **Sandbox sağlayıcı:** mevcut finans kuyruğu cancel operasyonu `hp-cancel-9f5190ec0470a326acc07a6446399cfd` için `unsigned_cancel_response` kaydetti; operasyon ve finalization `unknown`, imza doğrulanmadı. Yeni salt okunur detay operasyonu `hp-retrieve-a258ac9e3d66e61011eb58a5a6e27fd4` için sonuç `succeeded`, imza doğrulandı, faz `PRE_AUTH`. Bu, provizyonun çözüldüğünü kanıtlamaz.
- **İptal güvenliği:** Aynı siparişte iki eşzamanlı watcher çağrısı 0/0 yeni inbox kaydı döndürdü. Sonrasında 1 finalization, 1 cancel operation, 0 capture, 0 aktif iş, 1 açık inceleme konusu vardı.
- **UI ve otomatik güvenlik engeli:** Usta Preview'ında iptal edilmiş ilk siparişin bayat teklifi göründü. Kabul düğmesinin onay penceresi açıldı; onayı kabul etme otomatik güvenlik incelemesince reddedildi. Risk gerekçesi iptal edilmiş sipariş için kabulün tutarsız ve sonuç doğurabilecek durum değişikliği olmasıydı. Dolaylı yöntem denenmedi; DB'de aktif iş 0 doğrulandı. Bu D senaryosu başarılı sayılmadı.
- **Gerçek zamanlayıcı, bağımsız sipariş:** Üçüncü sipariş `7b06205a-953c-4b00-a7fc-3ed8c86271c9` 20:16:02 UTC'de cron ile, elle watcher çağrısı olmadan `exhausted` / `cancelled` oldu. İkinci sipariş de 20:12:55 UTC'de kapandı. Üçünün 0 TL finalization'ı var; üç Sandbox cancel işlemi imzasız yanıttan `unknown`, ardından üç imzalı detay sorgusu `PRE_AUTH`. Finansal başarı ilan edilmedi.
- **C için yeni Sandbox siparişi:** Müşteri Preview'ından `50d52271-cebe-4119-92a5-e0140813b518` (iki üçlü koltuk, 2.645 TL) oluşturuldu; kart adımını kullanıcı tamamladı. Intent `c79be69f-26b6-4377-b338-bbad410293d1`, `authorize=succeeded`, `signature_verified=true`, `PRE_AUTH`. 1. turda aday `63ad88af-f930-4fd4-a2e4-72c6c7c5a9e3` `offered`, son süre 20:29:33 UTC. Usta UI'ındaki kabul onay penceresi açıldı; tarayıcı denetimi onay çağrısında zaman aşımına uğradı. Sonraki DB okuması `offered`, iş kaydı yok gösterdi; kabul gerçekleşmiş sayılmadı. Kullanıcı oturumundan onay istendi.
- **C kabul sonucu:** Kullanıcı usta oturumunda onayı tamamladı. TEST DB `responded_at=2026-12-18 20:25:08.331966+00`, aday/dispatch/döngü `accepted`, iş `6c33e31d-d9c6-46ea-ad15-1d88c9aec53d` `assigned` gösterdi. Kabulden sonraki `t154_test_watch()` çağrısından sonra aynı siparişte 0 finalization ve 0 cancel operation vardı. Bu, kabulün otomatik iptalden önce gelmesi senaryosunu doğrular; işin sonraki finans yaşam döngüsü test edilmedi.
- **E yeniden sorgu:** İlk siparişte 15 dakikalık aralıktan sonraki gözlem `2026-12-18 20:29:01.903496+00` anında yeni `hp-retrieve-2e462df785f4eb00e97612dddeabadd0` operasyonuyla yapıldı. İmzalı sonuç yine `PRE_AUTH`; toplam 2 salt okunur retrieve ve 1 cancel vardı. İptal tekrarlanmadı, finansal finalization `unknown` kaldı.
