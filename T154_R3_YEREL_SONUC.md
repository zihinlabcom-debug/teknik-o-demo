# HİZMETPEY T154 — Görev 1/3 · Revizyon 3 · 14 Aralık 2026

**KOŞULLU HAZIR** — Yerel iade ve defter akışı doğrulandı. TEST şema geçişi için T151 farkının açıklanması ve hedefin yeniden denetlenmesi gerekiyor. İade çalıştırıcısı dış ortamlarda kapalı kalacak. Nihai kabul kurucuya ait.

## Ürün kararı ve uygulama

- D07 kapsamında usta borcu, tahsilat, mahsup, taksit ve sonraki ödemeden kesinti kaldırıldı. Usta borç sayfası ve bağlantısı, yönetici borç takibi, ilgili yerel SQL, tip ve testler temizlendi. Yönetici artık aktarım belirsizliğini ve platform giderini izliyor. Ortak defter ve özgün kayıtlar korundu.
- Şikâyet para hareketi başlatmıyor. Yetkili yönetici gerekçeli ret veya iade kararı veriyor. Müşteri sonucu uygulamada görüyor. İade kararı sağlayıcı başarısından ayrı tutuluyor. IBAN veya başka hesaba ödeme yok.
- Aktarım öncesinde kısmi iade usta payını azaltıyor. 10.000 TL bedelde 2.000 TL iadeyle 5.000 TL usta, 3.000 TL platform, 8.000 TL net müşteri ödemesi kalıyor. Tam iadede iki pay sıfırlanıyor. Önceki kısmi iade varsa yalnız kalan tutar iade ediliyor.
- Gerçek aktarım doğrulanmışsa kısmi veya tam iadeyi HizmetPey karşılıyor. Ödeme onayı aktarım kanıtı sayılmıyor. Aktarım belirsizse işlem bekliyor. Satıcı kesintisi belirsiz veya pozitifse nihai kayıt duruyor. Belirsiz para hareketi otomatik tekrarlanmıyor.
- A02, A13, A14, A15, B07 kabul edilmiş risk, B08 iptal gelirinin tamamı ve ayrı maliyet, C01 ek onaysız düşük bedel, C06 üç deneme ve iptal kilidi, D09 ters kayıt, D10 banka itirazı, E13 günlük mutabakat, 24 saat müşteri incelemesi ve en az 24 saat hak ediş beklemesi korundu.

## Bağlantı ve kalan geliştirme

Yönetici kararı → yetki ve işlem kilidi → imzalı ödeme sorgusu → gerekiyorsa ilk iadeden önce kalem güncelleme ve yeniden sorgulama → özgün paymentTransactionId üzerinden /payment/refund → imza, kimlik, tutar ve satıcı payı kontrolü → ters kayıt ve platform gideri. Daha önce iade görmüş kalem güncellenmiyor. Tekrar güncelleme gerektiren durum incelemeye ayrılıyor.

Yerel çalıştırıcı açıkça çağrılıyor. Yönetici ekranı yalnız kararı kaydediyor. Gerçek aktarım ve satıcı kesintisini sağlayacak güvenilir veri kaynağı, kısıtlı veritabanı bağlantısı ve yetkili çalıştırma düzeni dış ortamda kurulmadı. Otomatik iş veya açık HTTP uç noktası yok. Bu bağlantılar kurulup doğrulanmadan para hareketi etkinleştirilmemeli.

## Yerel kanıt ve düzeltmeler

Tam npm testinde 1.587 testin 1.574'ü geçti, 12'si atlandı, yalnız T151 migration sayımı başarısız oldu. Test gevşetilmedi. Atlananlar başarı sayılmadı.

- 10 ileri migration ve 10 rollback var. İlk dokuz çiftin 18 dosyası başlangıç özetiyle aynı. Yalnız uygulanmamış 20261219190000 çifti revize edildi. Ağsız kopyada ileri → geri → ileri başarılı. Dolu defterde geri alma güvenle reddedildi.
- 19/19 SQL regresyonu ve 9/9 hedefli finans testi geçti. Aktarım öncesi ve sonrası kısmi ve tam iade, kısmi sonrası kalan tam iade, yetkisiz işlem, belirsiz aktarım, doğrulanamayan imza, kesinti belirsizliği, banka itirazı, ters kayıt ve denge sınandı. Eşzamanlı onay engellendi. Sekiz tekrar tek gider bıraktı.
- 100 TL aktarım sonrası iadede platform gideri 100 TL borç, sağlayıcı alacağı 100 TL alacak, ustaya yansıyan 0 TL. Sonraki 40 TL hak ediş 40 TL onaylandı. Banka ödemesi yapılmadı. Kaldırılan sistem başarı sayılmadı.
- İmzalı yerel taşıma benzetimi ve PostgreSQL ile önceki 20 TL iade sonrası 80 TL kalan iade uçtan uca geçti. Kalem güncelleme ve olumsuz yanıtların dört kontrolü geçti. D10 ve E13 kontrolleri geçti.
- İşlem başlangıç zamanı nedeniyle geçerli yanıtın karar öncesi görünmesi gerçek kayıt zamanı kullanılarak düzeltildi. Testte eksik teklif ilişkisi ve akşam saatlerinde geçersiz randevu verisi düzeltildi. Silinen sayfanın eski Next tipleri derlemede yenilendi. Müşteri, usta ve yönetici uygulamalarında son TypeScript ve build sonuçları başarılı.
- 70 senaryoda 32 K1 doğrulandı, 31 K2 Sandbox, 3 K3 kullanıcı E2E, 3 K4 ortam doğrulaması, 0 K5, 1 RK risk kabulü. D05, D07 ve D08 K2. Ayrıntı T154_G1_NIHAI_RAPOR.md içinde.

## Görev 2 ve Görev 3

1. TEST geçmişini ve şemayı salt okunur karşılaştır. R2 ölçümü 21 kayıt, son sürüm 20261218100000. Fark varsa dur. T151 kapsamındaki 111 dosya ile depodaki 121 dosya arasındaki farkı on yeni sürümle bire bir eşleştir.
2. Yedek ve geri dönüş koşullarını doğrula. Yetki kapsamında TEST'e 20261219100000–20261219190000 sırasıyla uygula. Her adımı kontrol et. Başlangıç değişmediyse 31 kayıt beklenir. Geri dönüşte ters sıra ve veri korumaları zorunlu.
3. Yalnız gerçekleşen geçmişle T151 JSON, manifest ve sayımları eşitle. Yetki, şema, finans regresyonu ve tam testi doğrula. Sadece finans dosyalarıyla yetkili GitHub ve Preview sürecine geç. Para hareketi kapalı kalsın.
4. Görev 3'te ilk iade öncesi hak ediş güncellemesi, yeniden okuma, kısmi iade ve sağlayıcının otomatik pay değişimini ölç. Tam ve birikimli iadeyi sonradan güncelleme yapmadan doğrula. Gerçek aktarım ve satıcı kesintisini bağımsız kanıtla kontrol et. Sonraki ödemenin tam tutarını, belirsiz sonuçları, 24 saat sınırlarını ve günlük mutabakatı karşılaştır.

Resmî dayanaklar [İade](https://docs.iyzico.com/ek-servisler/iptal-ve-iade), [Kalem güncelleme](https://docs.iyzico.com/urunler/pazaryeri/pazaryeri-entegrasyonu/alt-uye-olusturma/alt-uye-urun-guncelleme), [Onay](https://docs.iyzico.com/urunler/pazaryeri/pazaryeri-entegrasyonu/onay), [Raporlama](https://docs.iyzico.com/en/advanced/reporting-service) ve [Mutabakat](https://docs.iyzico.com/ek-servisler/mutabakat-dosyalari).

Kanıtlar output/t154-r3 altında. before.zip eski kapsamı içeren yerel yedektir ve yayına dahil edilmemelidir. Kombi dosyalarına müdahale edilmedi. TEST, PROD, gerçek iyzico, Git yazma ve dağıtım işlemi yapılmadı.
