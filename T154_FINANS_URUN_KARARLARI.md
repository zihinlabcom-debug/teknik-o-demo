# T154 — Finans Ürün Kararları (kilitli)

## 14 Aralık 2026 — Kurucu talimatı, Revizyon 3

Bu bölüm aynı konudaki önceki hükümleri günceller.

- C06 için müşteri ek maliyeti kabul edince doğrudan iptal kapanır. Ödeme sonucu ve deneme sayısı bunu değiştirmez. Sorun bildirimi ve yönetici incelemesi açık kalır.
- A13 ön provizyonu yalnız doğrulanmış CREDIT_CARD ile başlatır. DEBIT_CARD ve PREPAID_CARD reddedilir. Mesaj “Bu hizmet için yalnızca kredi kartı kullanılabilir. Lütfen kredi kartınızla devam edin.” Belirsiz türde işlem başlatılmaz ve yeniden doğrulama sunulur.
- C01 için usta işi tamamlarken düşük bedeli gerekçeyle bildirir. Müşteri yeni tutarı görür. Ayrı fiyat onayı aranmaz. Normal 24 saatlik inceleme korunur. Artan blokenin serbest bırakıldığı doğrulama olmadan beyan edilmez.
- İadeyi yalnızca yetkili yönetici, müşteri şikâyetini inceleyip gerekçeli karar verdikten sonra başlatabilir. İade veya ret sonucu müşteriye bildirilir. İade orijinal ödeme kalemine yapılır. IBAN ve başka alıcı kullanılmaz.
- Ödeme onayı banka aktarımı değildir. Aktarım belirsizse işlem bekler. İade edilmiş ödeme kalemine Payment Item Update gönderilmez. Aktarım öncesi ilk kısmi iadede hedef pay önceden doğrulanır. Sağlayıcının payları otomatik ayarladığı varsayılmaz.
- Ustaya fiilen aktarılmış ödeme korunur. Sonraki kısmi veya tam iadeyi HizmetPey gider olarak karşılar. Usta borcu, mahsup, taksit veya sonraki hak edişten kesinti yoktur. İade imzası ve satıcıya ayrıca kesinti yapılmadığı doğrulanmadan finansal sonuç kesinleşmez.
- B08 için sağlayıcı maliyeti tahmin edilmez. E13 günlük rapor ve mutabakat dosyaları birlikte incelenir. Gerçek zamanlayıcı kapalı kalır.

Kaynak: Kurucu onayı, "HİZMETPEY — T154 Finans Altyapısı Nihai Geliştirme, Görev 1/3" talimatı (14 Aralık 2026).
Bu belge yalnızca finans kapsamındaki kilitli kararları kayıt altına alır. Kararlar kod tarafından yorumlanarak değiştirilmez;
uyum durumu ve test kanıtı `T154_G1_FINANS_YEREL_GELISTIRME_RAPORU.md` içinde izlenir.

## Değişmeyen temel kurallar
- Ana hizmet: %70 usta, %30 HizmetPey. Onaylı ek maliyet: %100 usta. Ödeme kuruluşu ücretleri HizmetPey'e aittir.
- Usta hak edişi her koşulda en az 24 saat bekletilir; erken müşteri onayı bu süreyi kısaltmaz.
  Hak edişin 24 saatlik başlangıç referansı mevcut koddaki gibidir (değiştirilmez; yeni karar üretilmez).
- Belirsiz sağlayıcı sonucunda doğrulama olmadan ikinci para hareketi yapılmaz; imza ve güvenlik kontrolleri korunur.

## A02 — Başarısız provizyon
- Kesin banka reddinde: müşteriye anlaşılır açıklama, yeniden deneme ve farklı kart hakkı; gereksiz yönetici müdahalesi yok.
- Belirsiz sonuçta: otomatik durum doğrulaması; doğrulanmadan ikinci para hareketi yok; mükerrer provizyon engellenir.
- İmzasız/doğrulanamamış yanıt yalnızca hata koduna dayanarak kesin başarısız sayılmaz.

## A13 — Banka kartı
- Ön provizyon gerektiren hizmetlerde banka kartı engellenir; kart türü güvenilir ve desteklenen yöntemle belirlenir.
- Mesaj: "Bu hizmet için yalnızca kredi kartı kullanılabilir. Lütfen kredi kartınızla devam edin."
- Kart türü belirlenemiyorsa bu açıklama gösterilmez. Hassas kart bilgisi saklanmaz/loglanmaz.

## A14 — Usta ödeme hesabı
- Ödeme almaya uygun olmayan usta: kayıt, profil, belge, ödeme hesabı tanımlama yapabilir;
  müsait olamaz, yeni iş alamaz, teklif kabul edemez, yeniden dağıtımdan iş alamaz.
- Uygunluk sonradan kaybolursa yeni iş engellenir; mevcut aktif işler ve kazanılmış hak edişler korunur.
- Kontrol seviyeleri: arayüz, API, veritabanı, müsaitlik, dağıtım, yeniden dağıtım, iş kabulü, hak ediş uygunluğu.
- Alt üyelik kaydının varlığı yeterli değildir; gerçek ödeme uygunluğu doğrulanır.

## A15 — Randevu ve tamamlama
- Aktif randevu zorunlu; "İşi Başlat" zorunlu değil.
- Hemen hizmette randevu saatinden önce tamamlama bildirimi serbest; Planlı hizmette hizmet tarihi gelmeden tamamlama engeli korunur.
- 60 dk randevu oluşturma, Hemen'de 24 saat randevu sınırı, Planlı'da 7 gün üst sınır ve mevcut saat kuralları değişmez.

## B07 — Provizyon süresi
- Risk kurucu tarafından kabul edildi: provizyon sipariş anında alınır, 7 gün randevu sınırı korunur,
  otomatik yeniden provizyon ertelendi, kapalı test kapanışını tek başına engellemez, canlı öncesi yeniden değerlendirilir.
- 25 gün garanti kabul edilmez; geçerliliğini yitirmiş güvence başarılı tahsilat sayılmaz; güvenlik kontrolleri zayıflatılmaz.
- Risk kabulü teknik test başarısı sayılmaz.

## B08 — İptal ücreti
- Randevusuz müşteri iptali ücretsiz. Randevu oluştuktan sonra, saatinden önce: en fazla 100 TL (hizmet bedelini aşamaz).
- Randevu saati veya sonrası: mevcut inceleme süreci.
- Usta iptali: randevu öncesi/randevusuz 5 ceza puanı; randevu saati veya sonrası 10 ceza puanı.
- İptal ücreti dağılımı: HizmetPey %100, usta %0; normal komisyon dağılımı uygulanmaz; ödeme kuruluşu maliyeti ayrıca kaydedilir.
- Pazaryeri modeliyle uyumlu, desteklenen tahsilat ve kayıt mekanizması; desteklenmeyen sağlayıcı davranışı üretilmez.

## C06 — Ek ödeme denemeleri
- Aynı ek maliyet talebi için toplam 3 ödeme denemesi (ilki dahil); aynı veya farklı kart; ana provizyon korunur.
- Belirsiz sonuç doğrulanmadan yeni ödeme yok; durum sorguları deneme sayılmaz; mükerrer tahsilat engellenir;
  ek ödeme kesinleşmeden ek işe başlanmaz.
- 3 başarısız denemeden sonra: ana hizmet iptal edilmez, ek ödeme beklemeye alınır, usta bilgilendirilir, 4. deneme yok.
- Sayaç sayfa yenileme, farklı cihaz, eşzamanlı işlem veya tekrar istekle sıfırlanmaz. Yeni hak açma kuralı yok.

## Düşük bedel ve ek maliyet
- Yeni toplam bedel karşılanmış tutara eşit veya düşükse ek maliyet yasak; yalnız karşılanmamış pozitif fark istenebilir.
- 5.000 provizyon / 3.500 hizmet → ek maliyet yasak, 3.500 tahsil, kalan bloke serbest.
  5.000 / 5.000 → ek maliyet yasak. 5.000 / 6.500 → en fazla 1.500 ek maliyet.
- Önceden tahsil edilmiş ek ödeme ikinci kez istenemez; müşteri onayı olmadan ek tahsilat yok;
  düşük bedelle kesinleşmiş işe sonradan ek maliyet açılamaz. Arayüz, API ve veritabanında korunur.

## Müşteri inceleme süresi
- 1 saatten 24 saate çıkarılır. Erken onayda tahsilat yapılabilir; yanıt yoksa 24 saat sonunda otomatik sonuçlandırma;
  şikâyet varsa otomatik sonuçlandırma güvenle durur. Açık işlemler ve S1 testinin süreleri geriye dönük değiştirilmez.

## D05 — Kısmi iade
- Aktarım öncesinde kısmi iadenin tamamı ustanın payından düşer; HizmetPey komisyonu korunur (10.000 / 7.000 / 3.000, iade 2.000 → usta 5.000, HizmetPey 3.000).
- Kalan usta hak edişini aşan iade otomatik negatif bakiye/borç oluşturmaz; aktarılmış hak edişten kendiliğinden kesinti yapılmaz.

## D07 — Ödeme sonrası şikâyet
- Şikâyet otomatik iade oluşturmaz; yönetici incelemesi zorunlu (beyanlar, kanıtlar, ücretsiz düzeltme/zarar karşılama talebi,
  yönetim kararı, gerekirse şirket bütçesinden başka usta). Karar gerekçesi müşteriye bildirilir.
- Otomatik şirket harcaması, usta kesintisi veya ücret iadesi yok. Bekleyen ilgili hak ediş şikâyet süresince korunur.
  Müşterinin yasal hakları saklıdır.

## D08 — Tam iade
- Aktarım öncesinde usta ve HizmetPey kendi paylarından vazgeçer (10.000 → usta 0, HizmetPey 0, müşteriye 10.000).
- Geçmiş kısmi iadeler dikkate alınır; tahsil edilenden fazla iade yok; aktarım sonrasında önceki hak ediş korunur ve iade giderini HizmetPey karşılar.

## D09 — Finansal defter
- Orijinal kayıtlar silinmez/değiştirilmez; iadeler ters kayıtla, orijinal işlemle ilişkili işlenir;
  mükerrer kayıt engellenir; borç/alacak dengesi ve denetim geçmişi korunur.

## D10 — Banka harcama itirazı (chargeback), kapalı test asgarisi
- Gerekli hizmet kanıtları; yönetici itiraz kaydı açar; ilgili bekleyen hak ediş durdurulur; mükerrer iade engellenir;
  savunma süresi takip edilir; yöneticiye hatırlatma; yönetici incelemesi; sonuç ve finansal etki kaydı.
- Gelişmiş itiraz otomasyonu ertelendi.

## E13 — Otomatik finansal mutabakat
- Günlük otomatik mutabakat: provizyon, tahsilat, iptal, tam/kısmi iade, usta hak edişleri, komisyon, ödeme kuruluşu ücretleri, ödeme onayları.
- Doğrulanmış eksik yerel kayıtlar güvenle tamamlanabilir; belirsiz para hareketi otomatik tekrarlanmaz;
  açıklanamayan farklar yöneticiye bildirilir; günlük rapor üretilir.
- Sağlayıcının desteklemediği servis/davranış varsayılmaz; gerçek erişim gerektiren bölümler yerel simülasyon ve sözleşme testleriyle hazırlanır.
- Bu turda gerçek zamanlayıcılar değiştirilmez veya etkinleştirilmez.
