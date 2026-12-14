# HİZMETPEY T154 — GÖREV 1/3 — Finans yerel geliştirme çalışma raporu (sürekli güncellenir)

Kilitli kararlar: `T154_FINANS_URUN_KARARLARI.md`. Kanıt dosyaları: `output/t154-g1/` (git'e eklenmez).

## Başlangıç (2026-12-14 01:46 UTC)
- Branch `codex/t112-native-mobile`, HEAD = origin = `b748e35ee3ac5e0417a7454288deae917f8bf1d3`; TEST son migration `20261218100000` (21 kayıt).
- Paralel kombi çalışması (dokunulmadı): `apps/customer/src/lib/boiler-*.ts` (4), `src/lib/boiler-*.ts` (4),
  `tests/boiler-diagnosis.test.mjs`, `tests/boiler-probability.test.mjs`, `tests/copa-stage3.test.mjs`, `tests/boiler-k21.test.mjs`.
- Diğer önceden değişmiş dosyalar (dokunulmadı): T152 raporları, `mobile/apps/*/eas.json`, `tests/t146-live-sandbox/*` (6).
- Hash anlık görüntüsü: `output/t154-g1/start-file-hashes.txt`.

## Aşama durumu
| Aşama | Durum |
|---|---|
| 1–2 Envanter (önceki rapor) | Tamam |
| Güncel şemada regresyon | Tamam (aşağıda) |
| 3 İptal/provizyon | Devam ediyor |
| 4 Fiyat/ek maliyet | Bekliyor |
| 5 İtiraz/iade | Bekliyor |
| 6 Hata/kurtarma | Bekliyor |
| 7 Eşzamanlılık/yük | Bekliyor |
| 8 Defter/mutabakat | Bekliyor |
| 9 Nihai rapor | Bekliyor |

## Güncel şema regresyonu (21 migration'lık izole replika, `--network none`)
| Takım | Sonuç | Not |
|---|---|---|
| T143 SQL | PASS | |
| T144 SQL | PASS | |
| T145 SQL | PASS | |
| T142 SQL | PASS (düzeltme sonrası) | H-01 |
| T154 A1/A3/A5/A6 SQL | PASS | |
| T154 S1 randevu SQL | PASS | |
| T154 S1 kurtarma SQL | PASS | |
| T100 stage1–6 + integration + security + journal (node+PG) | 56/56 (düzeltme sonrası) | H-02, H-03, H-04 |
| T102 regresyon | 17/17 (düzeltme sonrası) | H-05 |
| T103 (31) | 12 geçti / 19 kaldı | Ek PRE_AUTH modeli T143 ile kaldırıldı (H-06) |
| T145 uygulama E2E (TypeScript + PG) | 21/21 | |
| T148/T149 DB | 13 geçti, 6 atlandı | T149 A–F, T146 T16 ön koşul verisi gerektiriyor |
| Node finans birim/sözleşme (stage12, T111, T142, T147–T149, T154) | 274 geçti, 12 atlandı (yukarıdaki DB) | |
| T146 öz test | PASS | |
| stage12 SQL | Geçersiz (H-07) | T100 öncesi "tamamlamada tahsilat" davranışı |
| T111 güvenlik (node) | Çalıştırılamadı | Altyapı belirli eski konteyner kimliğine sabit; T111 karar girişi T100/T145 takımlarında çalıştı |

## Hata envanteri (güncellenir)
- H-01 (Düşük, test) T142 SQL takımı ek PRE_AUTH bekliyordu; T143 (20261210113828) ek PRE_AUTH'u yasakladı → beklenti T143 kuralına göre güncellendi (yasak ve durum `awaiting_additional_payment`).
- H-02 (Düşük, test) T100 fixture'ı `public.users` satırını elle ekliyor; güncel şemada auth tetikleyicisi oluşturuyor → `on conflict`.
- H-03 (Düşük, test) Eski takımlar randevusuz tamamlama bildiriyor; A15 (20261217100000) → `ensureAppointment` yardımcı fonksiyonu (iptal/randevusuz senaryolar etkilenmedi).
- H-04 (Düşük, test) 3 parametreli `t100_admin_finance_decision` T111 ile bilinçli kapatıldı → testler T111 girişine (gerekçe + kanıt) yönlendirildi; beklentiler korunarak.
- H-05 (Düşük, test) T102 Y7/M6: T143 ödenmemiş kabul edilmiş ek maliyette tamamlama bildirimini daha erken durduruyor → aynı para güvencesi bir adım önce doğrulanıyor.
- H-06 (Bilgi) T103 ek PRE_AUTH testleri (19) T143 ürün değişikliğiyle geçersiz; yerini T143/T144/T145 takımları alıyor. Testler silinmedi, başarılı sayılmadı.
- H-07 (Bilgi) stage12 SQL takımı T100 öncesi akışı test ediyor; T100 stage4/6 kapsıyor. Değişiklik yapılmadı.
- Altyapı: T102/T103 takımları T100 fixture'ı ile farklı konteynere yazıyordu → `T100_FIXTURE_TARGET=t102|t103` seçeneği.

## Sonraki işlem
A14 usta ödeme uygunluğu kapıları.

## Ara durum — 14.12.2026 ~03:10 UTC (kullanım sınırı nedeniyle duraklatıldı)

Tamamlanan (yerel, test kanıtlı):
- A14 usta ödeme uygunluğu: migration 20261219100000 + rollback; SQL 25/25; ileri/geri/ileri katalog eşleşti, veri değişmedi; API/UI/admin hata eşlemeleri; birim 5/5. T144 ACL kuralı için t100_private yardımcıları service_role'e de kapatıldı.
- A02 başarısız provizyon (H-08 düzeltildi): imzalı red sonrası yeni deneme anahtarı (aynı/farklı kart), belirsiz sonuçta tek otomatik salt-okunur retrieve, belirsizken ikinci para hareketi yok; talep detayında ödeme formu (yenileme sonrası). Test 7/7 (düzeltme öncesi 6 başarısız). stage12 testi beklentisi A02 kararıyla güncellendi (çağrı sayısı), çekirdek değişmezler korunuyor.
- A13 banka kartı: iyzico POST /payment/bin/check (8 hane BIN, cardType); yalnız güvenilir DEBIT_CARD yanıtında kilitli mesajla ret; belirsizse devam; kart verisi saklanmıyor/loglanmıyor. Test 6/6. PREPAID_CARD için karar yok → bekleyen ürün kararı.
- C06 ek ödeme 3 deneme: migration 20261219110000 + rollback (ikinci deneme varsa geri alma reddeder); SQL 25/25; ileri/geri/ileri eşleşti; uygulama tarafı deneme anahtarları, 409 tükenme mesajı, UI. Birim testleri geçti.

Sıradaki işlem: Düşük bedel/ek maliyet DB korumaları → inceleme süresi 24 saat → B08 → D05/D07/D08/D09/D10 → E13 → hata simülasyonları ve yük → tam regresyon (A14+C06 migration'lı tüm SQL takımları yeniden) → nihai 22 bölümlük rapor. T145 konteyner takası hâlâ geri alınmadı (-orig yeniden adlandırılacak).

## Devam — 14.12.2026 (kaldığı yerden)

Altyapı:
- T145 konteyner takası geri alındı (`hizmetpey-t145-final-20261210` özgün imaj, durdurulmuş hâlde).
- Kalıcı güncel şema hedefi `hizmetpey-t154-g1-finance` (`--network none`, etiket doğrulamalı). T111/T145/T148/T149 node takımları `T154_FINANCE_TARGET=1` ile bu hedefe yönlenir; sabit konteyner bağımlılığı kaldırıldı.

Yeni migration'lar (hepsi yerel; her biri rollback'li ve ileri/geri/ileri test edildi):
| Sıra | Migration | Konu | SQL testi |
|---|---|---|---|
| 1 | 20261219100000 | A14 usta ödeme uygunluğu | 25/25 |
| 2 | 20261219110000 | C06 ek ödeme 3 deneme | 25/25 |
| 3 | 20261219120000 | H-12 iptal ↔ ek maliyet çakışması | H12 PASS (11) |
| 4 | 20261219130000 | 24 saat inceleme + H-13 tamamlama sonrası ek maliyet kapalı | RW/H13 PASS |
| 5 | 20261219140000 | D07 şikâyet/garanti hak ediş bekletme + D10 banka itirazı | D07/D10 PASS (18) |
| 6 | 20261219150000 | D05/D08 iade pay dağılımı | PASS (14) |
| 7 | 20261219160000 | E13 günlük mutabakat | PASS (15) |

Yeni hatalar:
- H-12 (Kritik) Ek maliyet finansı sürerken müşteri iptali kabul ediliyordu → aynı PRE_AUTH üzerinde iki tahsilat yarışı. Düzeltildi (iş satırı kilitli tetikleyici).
- H-13 (Yüksek) Tamamlanma bildirimi / YES sonrası ek maliyet açılabiliyordu. Düzeltildi.
- H-14 (Orta) A5 testi "onay kapısı şikâyet tablosunu hiç okumaz" varsayıyordu; D07 kilitli kararı şikâyetin hak edişi bekletmesini istiyor → test, şikâyetin yalnız tek bir bekletme kodu üretebileceği biçimde güncellendi (tutar/hedef kararı yine şikâyetten etkilenmiyor).

Ölçümler ve diğer sonuçlar: T111 güncel şemada 26/29 (3'ü eski ek PRE_AUTH modeli, H-06 ailesi); T148 13/13; T149 7 geçti/6 DOĞRULANAMADI; T146 yerel 22 PASS/1 BLOKE/4 çalıştırılmadı; eşzamanlılık 4/4. Yük ölçümleri `output/t154-g1/load-stages.txt`.

Sıradaki: yük sonuçları + bütünlük kontrolü → tam regresyon (7 migration'lı şema) → tsc/build/npm test → nihai rapor.

## Bitiş — 14.12.2026
Görev 1/3 yerel çalışmaları tamamlandı. Nihai 22 bölümlük rapor: `T154_G1_NIHAI_RAPOR.md`.
Sonuç: KOŞULLU HAZIR. Stage/commit/push/deploy yapılmadı; TEST yalnız salt okunur kullanıldı.

## Revizyon 2 — 14.12.2026

G1 ve ilk iki R2 migration dosyası korundu. Yerel kopya ve 214 dosyanın SHA-256 listesi output/t154-resume altında. Yeni 190000 migration dosyası ve rollback ağsız klonda sınandı. Güncel SQL regresyonunda 19 takım geçti. İade kararları ve ek defter için sentetik testler, yönetici ekranı için sunucu taraflı test tamamlandı. Gerçek hareketler kapalı. Güncel değerlendirme T154_R2_YEREL_SONUC.md dosyasında, güncel 70 satırlık matris T154_G1_NIHAI_RAPOR.md içindedir.

## Revizyon 3 — 14.12.2026

D07 kapsamı değişti. Aktarım sonrası doğrulanan müşteri iadesi HizmetPey gideridir. Ustanın geçmiş ve sonraki hak edişi korunur. İptal edilen özellikler senaryo başarısı sayılmadı. Onuncu yerel migration ve rollback güncellendi. İlk dokuzun içeriği korunuyor. İade kararı, özgün kalem, imza, sağlayıcı kesintisi ve muhasebe bağlantıları izole ortamda sınandı. Kanıtlar output/t154-r3 altında. Sonuç T154_R3_YEREL_SONUC.md dosyasındadır.
