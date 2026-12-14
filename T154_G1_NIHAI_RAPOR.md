14.12.2026 R3 güncellemesi — 70 senaryo ve sayım günceldir. Diğer bölümler tarihsel G1 kayıtlarıdır. Güncel karar ve geçiş sırası için T154_R3_YEREL_SONUC.md esas alınır.

HİZMETPEY T154 — GÖREV 1/3
FİNANS ALTYAPISI NİHAİ YEREL GELİŞTİRME VE DOĞRULAMA RAPORU
Tarih: 14.12.2026 (UTC) · Ortam: yalnız yerel, ağsız Docker replikaları · TEST yalnız salt okunur

======================================================================
1. YÖNETİCİ ÖZETİ
======================================================================
- 7 yeni migration yazıldı. Her birinin rollback'i var ve her biri ağsız replikada ileri → geri → yeniden ileri sınandı. Katalog geri alımda birebir eski hâline döndü, veri satırları değişmedi.
- 18 hata kaydedildi (H-01…H-18):
  - 16'sı düzeltildi.
  - 2'si bilgi niteliğinde: eski ürün modelini sınayan testler (H-06, H-07). Silinmediler, başarılı da sayılmadılar.
- 2 kritik hata yerelde kapatıldı:
  - H-09: alt üyeliği/ödeme uygunluğu olmayan usta iş alabiliyordu.
  - H-12: ek maliyet ödemesi sürerken müşteri iptaliyle aynı provizyondan iki tahsilat yarışı.
  Her ikisi de TEST'e henüz uygulanmadı.
- Tam test sonuçları:
  - `npm test`: 1.572 test; 1.559 geçti, 1 kaldı, 12 atlandı. Kalan test, 7 migration TEST'e uygulanmadan yeşile dönemeyecek T151 kayıt kapısı.
  - SQL finans takımları: 17/17 PASS.
  - T100 node: 56/56. T102: 17/17.
  - TypeScript: 3/3. Webpack derlemesi: 3/3.
- Yük testi (yerel, veritabanı katmanı): 27.201 sipariş yaşam döngüsü.
  - 0 başarısız işlem, 0 deadlock.
  - 0 mükerrer sonuçlandırma, 0 dengesiz defter.
- Sonuç: KOŞULLU HAZIR. Gerekçesi ve koşulları bölüm 22'de.

======================================================================
2. BAŞLANGIÇ VE BİTİŞ ÇALIŞMA ALANI
======================================================================
- Branch: codex/t112-native-mobile.
- HEAD ve uzak dal, başlangıçta da bitişte de b748e35e.
- Stage, commit ve push yapılmadı; index boş.
- Çalışma ağacında 124 girdi var (başlangıçta 93). Artış bu görevin yeni dosyalarından geliyor.
- Kombi çalışmasına dokunulmadı. Değişik ya da izlenmeyen durumda olan kombi dosyaları:
  - apps/customer/src/lib/boiler-*.ts (4 dosya)
  - src/lib/boiler-*.ts (4 dosya)
  - tests/boiler-diagnosis.test.mjs
  - tests/boiler-probability.test.mjs
  - tests/boiler-k21.test.mjs
- Finans dosyaları: bölüm 13.
- Geçici konteynerler:
  - Klonların hepsi silindi.
  - T145 konteyneri özgün imajına geri döndü ve durdurulmuş hâlde.
  - Kalıcı yerel hedef: `hizmetpey-t154-g1-finance` (`--network none`, etiket doğrulamalı).

======================================================================
3. KİLİTLİ ÜRÜN KARARLARI UYUM TABLOSU
======================================================================
Sütunlar: Karar | Eski davranış | Yeni davranış | Durum | Kanıt

A02 Başarısız provizyon
- Eski: Banka reddinden sonra aynı işlem anahtarı tekrar kullanılıyordu; yeniden deneme yoktu.
- Yeni: İmzalı ret sonrası aynı ya da farklı kartla yeni deneme açılır. Belirsiz sonuçta tek bir otomatik salt okunur sorgu yapılır, ikinci para hareketi oluşmaz. İmzasız ret kesin ret sayılmaz.
- Durum: Tamam.
- Kanıt: a02 birim testi 7/7, stage12.

A13 Banka kartı
- Eski: Ret oluyordu ama müşteriye açıklama gösterilmiyordu.
- Yeni: BIN sorgusu yalnız DEBIT_CARD döndürürse kilitli mesajla ret. Sonuç belirsizse yanlış açıklama gösterilmez. Kart verisi saklanmaz ve loglanmaz.
- Durum: Tamam. PREPAID için karar açık.
- Kanıt: 6/6.

A14 Usta ödeme hesabı
- Eski: Dağıtım ve kabul aşamaları alt üyeliği kontrol etmiyordu.
- Yeni: Gerçek ödeme uygunluğu kontrol ediliyor: arayüz, API, veritabanı, müsaitlik, dağıtım, yeniden dağıtım, kabul ve hak ediş katmanlarında. Aktif işler ve kazanılmış hak edişler korunuyor.
- Durum: Tamam.
- Kanıt: SQL 25/25, birim 5/5.

A15 Randevu ve tamamlama
- Mevcut kural korundu: randevu zorunlu; İşi Başlat zorunlu değil; Hemen hizmette randevu saatinden önce bildirim yapılabilir; Planlı hizmette tarih engeli sürer.
- Durum: Değişiklik yok.
- Kanıt: S1 SQL 20/20.

B07 Provizyon süresi
- Risk kabul edildi. Otomatik yeniden provizyon geliştirilmedi. Mevcut kontroller zayıflatılmadı.
- Durum: Kabul.
- Kanıt: Teknik başarı olarak sayılmadı.

B08 İptal ücreti
- Davranış değişmedi: 0 / 100 TL / hizmet bedeli tavanı; ceza puanı 5/10; usta payı 0.
- Durum: Standart modelde tamam. Pazaryerinde sağlayıcı maliyetinin ayrı kaydı açık.
- Kanıt: T111 B08 testleri, T100 stage3.

C06 Ek ödeme denemeleri
- Eski: Sınırsız deneme ya da yeniden denenememe.
- Yeni:
  - Toplam 3 deneme. Sayaç veritabanında tutulur; sayfa yenileme, farklı cihaz, eşzamanlı istek veya tekrar istekle sıfırlanmaz.
  - 4. deneme yok. Usta bilgilendirilir. Ana hizmet iptal edilmez.
  - Durum sorguları deneme sayılmaz.
- Durum: Tamam.
- Kanıt: SQL 25/25, birim testleri.

Düşük bedel / ek maliyet
- Eski: Ek maliyet tamamlanma bildiriminden ya da müşteri onayından sonra da açılabiliyordu (H-13).
- Yeni:
  - Ek maliyet her zaman pozitif artıştır; karşılanmış tutarı aşmayan talep yapısal olarak oluşamaz.
  - Tamamlanma bildirimi veya sonuçlandırma sonrasında veritabanı ek maliyeti reddeder (H-13).
  - İptal sürecindeyken de reddeder (H-12).
- Durum: Koruma tamam. 5000/3500 akışında ustanın düşük nihai bedel beyan edeceği bir adım yok (bölüm 16).
- Kanıt: H13 ve H12 SQL testleri.

Müşteri inceleme süresi 24 saat
- Eski: 1 saat.
- Yeni:
  - Yeni bildirimlerde 24 saat. Erken onayda tahsilat hemen yapılır. Şikâyet otomatik sonuçlandırmayı durdurur.
  - Hak ediş referansı değişmedi (iş tamamlanma zamanı + 24 saat).
  - Açık bildirimler geriye dönük değişmedi (kısıt 1 saati ve 24 saati birlikte kabul ediyor).
- Durum: Tamam.
- Kanıt: RW SQL testleri, t100-policy 48/48, S1 SQL.

D05 Kısmi iade
- Eski: Pay düzeltmesi tanımsızdı.
- Yeni: Tek yetkili hesap fonksiyonu:
  - İade önce usta payından düşer; komisyon korunur.
  - Usta payını aşarsa negatif bakiye oluşmaz, yönetici kararı istenir.
  - Kuruşlar 70/30 ortak bölme fonksiyonundan gelir.
- Durum: Hesap katmanı tamam. Pazaryeri iade yürütmesine bağlantısı yok.
- Kanıt: SQL 14 doğrulama.

D07 Ödeme sonrası şikâyet
- Eski: Şikâyet hak edişi durdurmuyordu.
- Yeni: Açık şikâyet ya da çözülmemiş garanti talebi hak edişi bekletir. Otomatik iade, kesinti veya şirket harcaması yok; karar yöneticide.
- Durum: Tamam.
- Kanıt: D07-1…4.

D08 Tam iade
- Eski: Tanımsızdı.
- Yeni: İki pay da sıfırlanır. Önceki kısmi iadeler hesaba katılır. Tahsil edilenden fazla iade yapılamaz.
- Durum: Hesap katmanı tamam; yürütme bağlantısı yok.
- Kanıt: D08-1…4.

D09 Finansal defter
- Var olan ekleme-yalnız ve borç/alacak denge tetikleyicileri doğrulandı. İadeler standart defterde ters kayıtla işleniyor.
- Durum: Standart modelde tamam. Pazaryeri onay defterinde ters kayıt yok.
- Kanıt: D09-1…3, T146 T16.

D10 Banka harcama itirazı
- Eski: Kodda karşılığı yoktu.
- Yeni: Yönetici kaydı (kanıt notu dahil), savunma süresi, hatırlatma listesi, sonuç ve finansal etki kaydı. İtiraz açıkken veya kaybedilmişken hak ediş bekler ve ikinci iade engellenir. Her işlem denetim kaydına yazılır.
- Durum: Veritabanı katmanı tamam. Yönetici API'si ve arayüzü yok.
- Kanıt: D10-1…14.

E13 Otomatik mutabakat
- Eski: Yoktu.
- Yeni: Günlük yerel tutarlılık kontrolü artı isteğe bağlı sağlayıcı listesi karşılaştırması. Para hareketi yapmaz, belirsiz işlemi tekrarlamaz. Her intent+kod için tek açık uyarı; günlük rapor tablosu.
- Durum: Yerel olarak tamam. Zamanlayıcı kurulmadı.
- Kanıt: E13-0…14.

======================================================================
4. GELİŞTİRİLEN ÖZELLİKLER
======================================================================
1. A02 yeniden deneme ve otomatik doğrulama:
   - sunucu: iyzico-stage12-server
   - ödeme formu: talep detayı
   - mobil sağlayıcı
2. A13 BIN tabanlı banka kartı engeli (iyzico-card-type.ts, binCheck uç noktası).
3. A14 ödeme uygunluğu kapıları:
   - veritabanı: migration 100000
   - uygulama katmanı: payment-eligibility(-rules).ts, müsaitlik rotası, usta paneli, yönetici manuel atama
4. C06 üç deneme:
   - veritabanı: migration 110000
   - ödeme sunucusu, 409 tükenme hatası, arayüzde "exhausted" aşaması
5. H-12: iptal ile ek maliyet çakışma koruması (migration 120000) ve API hata eşlemeleri.
6. 24 saatlik müşteri inceleme süresi ve H-13 (migration 130000):
   - t100-policy, usta onay metni
   - hata eşlemeleri: müşteri, usta ve ortak katman
7. D07 hak ediş bekletme ve D10 itiraz kaydı (migration 140000).
8. D05/D08 iade pay dağılım fonksiyonu (migration 150000).
9. E13 günlük mutabakat (migration 160000).
10. Test altyapısı:
    - T154 güncel şema hedefi
    - T111, T145, T148 ve T149 takımlarının bu hedefe yönlendirilmesi
    - eşzamanlılık testleri
    - pgbench yük düzeneği: tests/t154-g1-load

======================================================================
5. BULUNAN HATALARIN TAM LİSTESİ
======================================================================
H-01 · Düşük · test · T142 SQL beklentisi
- Etkiler (müşteri / usta / HizmetPey): yok / yok / yok.
- Kök neden: T143 ek PRE_AUTH'u yasakladı; test bunu bilmiyordu.
- Tespit: Güncel şemada regresyon.
- Düzeltme: Beklenti T143 kuralına göre güncellendi.
- Önce / sonra: FAIL / PASS. Kalan risk: yok.

H-02 · Düşük · test · T100 fixture
- Kök neden: public.users satırı auth tetikleyicisiyle zaten oluşuyor.
- Düzeltme: on conflict.
- Önce / sonra: FAIL / 56/56.

H-03 · Düşük · test · Eski takımlar randevusuz tamamlama bildiriyordu (A15 sonrası)
- Düzeltme: ensureAppointment yardımcısı eklendi; iptal senaryoları etkilenmedi.
- Sonuç: PASS.

H-04 · Düşük · test · 3 parametreli yönetici kararı T111 ile kapandı
- Düzeltme: Testler T111 girişine yönlendirildi; beklentiler korundu.
- Sonuç: PASS.

H-05 · Düşük · test · T102 Y7/M6
- Kök neden: T143 tamamlamayı bir adım önce durduruyor.
- Düzeltme: Aynı güvence o adımda doğrulanıyor.
- Sonuç: 17/17.

H-06 · Bilgi · T103 testleri (19) ve T111 testleri (3) eski ek PRE_AUTH modelini sınıyor
- Durum: Silinmedi, başarılı sayılmadı. Her birinin güncel karşılığı bölüm 9'da.

H-07 · Bilgi · stage12 SQL takımı T100 öncesi akışı sınıyor
- Ayrıca "disposable" koruması nedeniyle bu düzenekte çalışmıyor.
- Karşılığı: T100 stage4/6, T111, T145 TS-01.

H-08 · Yüksek · A02 · Banka reddinden sonra yeniden ödeme yapılamıyordu
- Müşteri: işlemi tamamlayamaz. Usta: iş başlamaz. HizmetPey: sipariş kaybı.
- Kök neden: Deterministik "initial" işlem anahtarı; arayüz ret sonrası formu gizliyordu.
- Düzeltme: Deneme anahtarları ve otomatik doğrulama.
- Önce / sonra: 6 FAIL / 7/7. Kalan risk: Sandbox ret kartıyla doğrulanacak.

H-09 · KRİTİK · A14 · Ödeme hesabı uygun olmayan usta iş alabiliyordu
- Etki: Tahsilat yapılır ama hak ediş planlanamaz; para onaysız bekler.
- Kök neden: find_eligible_technicians ve accept_service_dispatch ödeme uygunluğunu kontrol etmiyordu.
- Düzeltme: Migration 100000 ve uygulama kapıları.
- Önce / sonra: — / SQL 25/25.
- Kalan risk: TEST'e uygulanana kadar açık.

H-10 · Orta · A13 · Banka kartı reddinde müşteriye açıklama yok
- Düzeltme: BIN sorgusu ve kilitli mesaj.
- Önce / sonra: — / 6/6.
- Kalan risk: PREPAID kararı açık.

H-11 · Yüksek · C06 · Ek ödeme reddinden sonra deneme kuralı yoktu
- Etki: Mükerrer ödeme ya da çıkmaz.
- Düzeltme: Migration 110000; sayaç veritabanında.
- Sonuç: 25/25.

H-12 · KRİTİK · İptal ↔ ek maliyet yarışı
- Tespit: Eşzamanlılık incelemesi.
- Etki: Ek maliyet finansı sürerken (pending_initial_capture veya admin_review) müşteri iptali kabul ediliyordu. Aynı PRE_AUTH üzerinde T142 tam tahsilatı ile T100 iptal ücreti tahsilatı yarışabiliyor ve yerel durum takılı kalıyordu.
- Düzeltme: Migration 120000. İş satırı kilitlenir; iki yönde de tetikleyici var.
- Önce / sonra: H12-1 FAIL / PASS; CC3 20 turda PASS.
- Kalan risk: TEST'e uygulanmadı.

H-13 · Yüksek · Tamamlanma bildirimi / YES sonrası ek maliyet açılabiliyordu
- Etki: Kilitli "kesinleşmiş işe ek maliyet yok" kuralının ihlali.
- Düzeltme: Migration 130000.
- Önce / sonra: FAIL / PASS.

H-14 · Orta · test · A5 "onay kapısı şikâyet tablosunu okumaz" varsayımı
- D07 bunu değiştiriyor. Test, şikâyetin yalnız tek bir bekletme kodu üretebileceğini doğrulayacak biçimde güncellendi; tutar ve hedef şikâyetten etkilenmiyor.
- Sonuç: A5 PASS.

H-15 · Düşük · test · Y1 (t102-boundaries)
- A13 import'ları test taklitlerinde yoktu.
- Düzeltme: Hata fırlatan taklitler eklendi; iptal yolunda sağlayıcı yapılandırması, taşıyıcı veya BIN çağrısı yapılırsa test kırılır.
- Önce / sonra: FAIL / 13/13.

H-16 · Düşük · test · S1 SQL "tam 1 saat" beklentisi
- 24 saat kararına göre güncellendi; zaman çizelgesi tutarlı biçimde 24 saat kaydırıldı.
- Sonuç: PASS.

H-17 · Düşük · test altyapısı · Paylaşılan hedefte paralel node dosyaları çalışma ayarı satırında yarışıyor
- Belirti: Bir koşuda "Sandbox disabled".
- Çözüm: Bu takımlar `--test-concurrency=1` ile koşuluyor; npm test zaten seri.
- Sonuç: 2/2 seri koşu PASS.

H-18 · Düşük · test · T146 local-setup
- Mükerrer users anahtarı; e-posta güncellemesi doğrulanmış e-posta kuralına takılıyordu.
- Düzeltme: on conflict; e-posta güncellenmiyor.
- Sonuç: T146 yerelde 25 PASS.

======================================================================
6. DÜZELTİLEN HATA SAYILARI
======================================================================
- Kritik: 2 (H-09, H-12)
- Yüksek: 3 (H-08, H-11, H-13)
- Orta: 2 (H-10, H-14)
- Düşük: 9 (H-01…H-05, H-15…H-18)
- Bilgi (düzeltme değil, sınıflandırma): 2 (H-06, H-07)

======================================================================
7. DÜZELTİLEMEYEN HATALAR VE GEREKÇELERİ
======================================================================
- H-06: 22 kırmızı test (T103 19, T111 3) kaldırılmış ek PRE_AUTH modelini sınıyor. Ürün kararı geri alınmadan geçemezler. Davranışın güncel karşılıkları yeşil.
- H-07: stage12 SQL takımı çalıştırılamadı. T100 öncesi akış olduğundan geçersiz; karşılıkları yeşil.
- T151 kayıt kapısı (npm test'teki tek kırmızı): Beklenen durum. 7 yeni migration TEST'e uygulanmadan geçmişe eklenmesi yasak; Görev 2'de kayıtlar eklenince yeşile döner.
- Kod hatası olarak açık kalan yok. Ürün kararı gerektiren açık işler bölüm 16'da.

======================================================================
8. GÜNCEL 70 SENARYOLUK TEST MATRİSİ
======================================================================
Sınıflar: K1 doğrulandı · K2 Sandbox gerekli · K3 kullanıcı E2E gerekli · K4 geliştirildi, gerçek ortamda test edilmedi · K5 geliştirme veya karar gerekli · RK risk kabulü (canlı öncesi).
Sütunlar: Kimlik | Senaryo | Eski → Yeni | Geliştirme | Yerel kanıt | Sandbox | E2E | Bekleyen.

A01 Provizyon | K1→K1 | var | R+ | S+ | E+ | –
A02 Başarısız provizyon | K5→K2 | G1'de geliştirildi | a02 7/7, T146 T03 | ret kartı | – | O1'de ret kartı
A03 Tahsilat | K1→K1 | var | R+ | S+ | E+ | –
A04 Müşteri onayı | K2→K2 | var | T100 | – | – | O1
A05 Müşteri zaman aşımı | K1→K2 | İnceleme süresi 24 saat | RW ve S1 SQL | Eski 1 saat geçersiz | – | O4 gerçek 24 saat
A06 Randevu kuralları | K1→K1 | var | S1 20/20 | S+ | E+ | –
A07 Komisyon 70/30 | K1→K1 | var | R | S+ | – | –
A08 Hak ediş planı | K1→K1 | var | R | S+ | – | –
A09 item_update | K1→K1 | var | R | S+ | – | –
A10 item_approve | K2→K1 | S1 rev.2 ee0f287a approved | A5/A6 | 14.12.2026 18:59:06 UTC, imzalı item_retrieve durum 2, 24 saat + 63 sn | – | Banka aktarımı ayrı
A11 Finansal defter (pazaryeri) | K2→K1 | S1 rev.2 | A6 | 132250 kuruş sağlayıcı alacağı, 92575 usta ve 39675 platform | – | Banka aktarımı ayrı
A12 Alt üye kaydı | K1→K1 | var | R | S+ | E+ | –
A13 Banka kartı | K2→K2 | Sadece doğrulanmış kredi kartı | 8 yerel test | Banka, ön ödemeli ve belirsiz kart | – | O2a
A14 Uygunsuz usta | K5→K2 | G1'de geliştirildi | 25/25 + 5/5 | TEST'e uygulama | – | Görev 2
A15 Randevu öncesi tamamlama | K1→K1 | kural korundu | S1 | S+ | E+ | izleme
B01 Usta bulunamadı | K2→K2 | var | T100 | – | – | O5b
B02 Müşteri iptali | K2→K2 | var | T111, CC1/CC2 | – | – | O5a
B03 Usta iptali | K2→K2 | var | stage3 | – | – | O5b
B04 Randevu zaman aşımı | K2→K2 | var | S1 | – | – | O6
B05 Yeniden dağıtım | K2→K2 | A14 kapısı eklendi | A14 SQL | – | – | O6
B06 Provizyon iptali (void) | K2→K2 | var | T145, T146 T14 | ürün yolunda | – | O3/O5b
B07 Provizyon süresi | K5→RK | ertelendi | – | – | – | canlı öncesi
B08 İptal ücreti | K5→K4 | Brüt iptal geliri ve doğrulanan maliyet ayrı | B08 100−2,40 ve tekrar | Gerçek ücret eksik | – | O5a
C01 Düşük bedel | K2→K2 | Usta bedel ve gerekçe bildirir, müşteri görür | SQL 5000→3500 ve uygulama | Kısmi tahsilat | – | O2a
C02 Kısmi tahsilat | K2→K2 | var | T144, T145 | – | – | O2a
C03 Ek maliyet talebi | K2→K2 | H-13 kapısı | H13 | – | – | O1
C04 Ek maliyet kabulü | K2→K2 | var | A5 | – | – | O1
C05 Ek maliyet reddi | K3→K3 | var | T143 | – | – | O2b (arayüz)
C06 Ek ödeme denemeleri | K2→K2 | Üç deneme ve kabul sonrası iptal kilidi | SQL, API, arayüz | 3 ret | – | O7
C07 Çoklu ödeme kalemi | K2→K2 | var | A5 | – | – | O1
C08 Güncellenmiş hak ediş | K2→K2 | var | A5 | – | – | O1/O2a
D01 Müşteri itirazı | K2→K2 | var | T111 | – | – | O3
D02 Ödeme blokajı | K2→K2 | D07/D10 bekletme kodları eklendi | D07/D10 | – | – | O3/O4
D03 Yönetici kararları | K2→K2 | var | T111 | – | – | O3/O4
D04 Tam iade (ürün yolu) | K2→K2 | var | T146 T16, T149 kısmi | – | – | O4
D05 Kısmi iade | K5→K2 | Aktarım öncesi güncelleme ve imzalı tekrar okuma | R3 item-update | Gerçek pay davranışı | – | O4a
D06 Onay öncesi iade | K2→K2 | var | A5 S5 | – | – | O4
D07 Aktarım sonrası iade | K5→K2 | Maliyet HizmetPey’e ait, önceki usta ödemesi korunur | R3 journal ve flow | Aktarım ve ek kesinti doğrulaması | – | O4b
D08 Tam iade | K5→K2 | Aktarımdan önce iki pay sıfır, sonrasında platform gideri | R3 balance ve flow | Önceki kısmi iade dikkate alınır | – | O4c
D09 Defter düzeltmesi | K5→K4 | Özgün onayla ilişkili ek defter ve dengeli ters satırlar | R3 journal / balance | Gerçek aktarım doğrulanmadı | – | O4
D10 Chargeback | K5→K3 | Yönetici ekranı ve sunucu eylemi | SSR, yetki ve SQL | – | Gerçek yönetici oturumu bekliyor | Yetkili test kullanıcısı
E01 Bağlantı kesintisi | K1R→K1 | var | T146 yerel, T145 | – | – | –
E02 Zaman aşımı | K1R→K1 | var | T146 yerel, T145 | – | – | –
E03 Belirsiz sonuç | K1→K1 | var | – | S+ | – | –
E04 Mükerrer tahsilat | K1R→K1 | var | T145, yük (0 mükerrer) | – | – | –
E05 Mükerrer iade | K1R→K1 | D10 ikinci iade engeli eklendi | T145, T149, D10-5 | – | – | –
E06 Mükerrer hak ediş | K1→K1 | var | A5/A6 | S | – | –
E07 Eşzamanlı işlemler | K1R→K1 | H-12 düzeltildi | CC1–CC3, yük | – | – | –
E08 Zamanlayıcı kesintisi | K1→K1 | – | – | – | – | –
E09 Süresi dolmuş kilit | K1→K1 | – | – | – | – | –
E10 Otomatik tekrar | K1→K1 | – | – | – | – | –
E11 Bekleme süreleri | K1→K1 | – | – | – | – | –
E12 Otomatik yeniden planlama | K1→K1 | – | – | – | – | –
E13 Otomatik mutabakat | K4→K4 | Yerel günlük adaptör ve zamanlayıcı | Sayfalama, tekrar, farklar | Erişim ve dosya doğrulaması eksik | – | Zamanlayıcı kapalı
E14 Kurtarma sınırları | K1→K1 | – | – | – | – | –
E15 Sonsuz döngü koruması | K1→K1 | – | – | – | – | –
E16 Yönetici müdahalesi | K1→K1 | – | – | – | – | –
E17 Model geçişi / geri dönüş | K1→K1 | – | – | – | – | canlı öncesi tatbikat
F01 Yetkilendirme | K1→K1 | – | – | – | – | –
F02 RLS / yetkiler | K1→K1 | yeni nesnelerde ACL testleri | – | – | – | –
F03 Sunucu tarafı tutar | K1→K1 | – | – | – | – | –
F04 Idempotency | K1R→K1 | var | T145, C06, D10-3, E13-9 | – | – | –
F05 Kayıt bütünlüğü | K1→K1 | – | – | – | – | –
F06 Borç/alacak dengesi | K2→K1 | S1 rev.2 | yük (0 dengesiz) | 132250 = 92575 + 39675 kuruş | – | –
F07 Kuruş / yuvarlama | K2→K2 | var | RF D05-6 | – | – | O2a
F08 Sağlayıcı ücretleri | K2→K2 | var | A6 | S1 imzalı okumada ücret 25 kuruş, komisyon alanı boş | – | Tam maliyet mutabakatı
F09 Kullanıcı izolasyonu | K3→K3 | var | T111 | – | – | O3 sırasında
F10 Denetim kayıtları | K1→K1 | D10 denetim kaydı | – | – | – | –
F11 TEST/PROD izolasyonu | K1→K1 | – | – | – | – | –
F12 Yük ve kapasite | K4→K1 (yalnız yerel veritabanı) | yük düzeneği | 27.201 sipariş | – | – | Production kapasitesi canlı öncesi

Sayım:
- K1: 35
- K2: 28
- K3: 3
- K4: 3
- K5: 0
- RK: 1
- Toplam: 70 (G1 sayımı 33 / 27 / 2 / 1 / 6 / 1)

Yeni alt testler (70'e eklenmedi):
- A14-a: uygunluk sonradan kaybolursa aktif iş korunur.
- C01-a: ek maliyet tamamlanma bildiriminden sonra kapalı (H-13).
- E07-a: iptal ↔ ek maliyet yarışı (H-12).
- D02-a: şikâyet/garanti bekletmesi.
- D02-b: itiraz bekletmesi.

======================================================================
9. TEST SONUÇLARI
======================================================================
- npm test (tests/*.test.mjs): 1.572 toplam · 1.559 geçti · 1 kaldı (T151 kayıt kapısı, beklenen) · 12 atlandı.
- SQL finans takımları, 7 G1 migration'lı güncel şemada, 17/17 PASS:
  - T142, T143, T144, T145
  - A1, A3, A5, A6
  - S1 randevu, S1 kurtarma
  - A14, C06, H12, RW/H13, D07/D10, RF, E13
- stage12 SQL: çalıştırılamadı (H-07).
- T100 stage1–6 + entegrasyon + güvenlik + journal: 56/56. T102: 17/17.
- T111 güvenlik (güncel şema): 26/29. 3 test H-06 ailesinden.
- T103 (eski harness, değişmedi): 12/31. 19 test H-06 ailesinden.
- T148 + T149 + eşzamanlılık (güncel şema, seri): 17 geçti · 6 atlandı.
  - Atlanan 6, T149 testleri: gereken "takılı tam iade" durumu yalnız T149 öncesi şemada oluşabiliyor. DOĞRULANAMADI; başarılı sayılmadı.
- T146 yerel (imzalı sahte Sandbox):
  - 25 PASS
  - T23 BLOKE: 3DS gereksinimi iyzico panelinden doğrulanmalı.
  - T24–T27 ÇALIŞTIRILMADI: tarayıcı oturumu, cihaz ve deploy gerektiriyor.
- Migration ileri/geri/ileri testi: 7/7 (bölüm 12).
- TypeScript: customer, technician ve admin temiz.
- Derleme:
  - Turbopack: üç uygulamada da ortam hatası. `node_modules` sembolik bağlantısı proje kökünün dışını gösteriyor; kodla ilgili değil.
  - Webpack (`next build --webpack`): 3/3 "Compiled successfully".
- Özet: SQL takımlarının ve T100/T102'nin tamamı geçti. Hiçbir kırmızı test gizlenmedi, silinmedi ya da gevşetilmedi.

======================================================================
10. EŞ ZAMANLILIK VE YÜK SONUÇLARI
======================================================================
Ortam ve ölçüm sınırları:
- Ölçüm yerel tek konteynerde yapıldı (8 çekirdek, ağsız).
- Bir "sipariş" şu veritabanı yaşam döngüsünden oluşur: talep, imzalı sentetik PRE_AUTH, dağıtım kabulü, randevu, tamamlanma bildirimi, müşteri "evet", sonuçlandırma hazırlığı ve sonuçlandırmanın işçi tarafından alınması.
- Sağlayıcı çağrısı ölçüme dahil değil.

Trafik varsayımları:
- Günde 100.000 talepte en yoğun saat günlük hacmin %15'i: ~15.000/saat ≈ 4,2 sipariş/sn. 10 kat anlık patlama: ~42/sn.
- Günlük talep sayısı eşzamanlı kullanıcı sayısı değildir.

Aşamalar:
| Aşama | Sipariş | İstemci | Hız | p50 | p95 | p99 | Maks | Hata | Deadlock |
|---|---|---|---|---|---|---|---|---|---|
| S1 (1k/gün) | 1.000 | 2 | 134/sn | 13,3 ms | 22,8 ms | 35,4 ms | 80,7 ms | 0 | 0 |
| S2 (10k/gün) | 10.000 | 8 | 103/sn | 66,9 ms | 127,3 ms | 169,2 ms | 325,6 ms | 0 | 0 |
| S3 (100k/gün, patlama) | 16.000 | 16 | 104/sn | 148,0 ms | 207,5 ms | 253,3 ms | 853,6 ms | 0 | 0 |

- Doygunluk yaklaşık 100–130 sipariş/sn. Bu, 100k/gün patlama varsayımının (~42/sn) yaklaşık 2,5 katı.
- İstemci sayısı arttıkça gecikme kilit beklemesiyle artıyor; hata ya da deadlock yok.
- 27.201 sipariş sonrasında:
  - Kuyruk taramaları: t100_pending_finance_queue 2,9 ms; t154_payout_candidates 2,3 ms; rezervasyon temizliği 6,6 ms.
  - Günlük mutabakat 116 ms.
  - Kuyrukta birikme yok.
- Eşzamanlılık testleri:
  - CC1: iptal ↔ tamamlama ve YES, 5 tur.
  - CC2: üçlü eşzamanlı iptal.
  - CC3: iptal ↔ ek maliyet kabulü, 20 tur.
  - SEC1: sahte metadata ile tahsilat girişimi.
  - Sonuç: 4/4.
- Ölçülemeyenler:
  - Sağlayıcı (iyzico) gecikmesi ve oran sınırları.
  - Vercel fonksiyon süresi.
  - Supabase havuz sınırları.
  - Production kapasitesi.
  Yerel sonuç Production kapasitesi değildir.

======================================================================
11. FİNANSAL BÜTÜNLÜK KONTROLLERİ
======================================================================
- Mükerrer tahsilat:
  - Yükte talep başına en fazla 1 sonuçlandırma (27.201/27.201), 0 mükerrer.
  - T145 deterministik anahtar testleri PASS.
- Mükerrer iade: T145 ve T149 PASS. D10 itirazı açık ya da kaybedilmişken iade engelleniyor (D10-5).
- Mükerrer hak ediş: A5/A6 tekil indeksleri PASS; D10-3 idempotent.
- Eksik muhasebe hareketi: E13-2 yakalıyor. Yük sonrası 0 dengesiz işlem.
- Borç/alacak farkı: 0. Erteli denge tetikleyicisi ve ekleme-yalnız tetikleyici yerinde.
- Mükerrer yetkilendirme: intent başına 1 başarılı authorize (yükte 0 ihlal).
- Açık ve belirsiz işlemler:
  - Yerel hedefte yok.
  - TEST salt okunur (14.12 10:29 UTC):
    - Açık mutabakat uyarısı yok.
    - cc9995c9 hâlâ authorized (1.322,50).
    - ee0f287a verified, onay bekliyor.
    - Pazaryeri defterinde 0 kayıt (onaydan önce beklenen durum).

======================================================================
12. MIGRATION VE ROLLBACK LİSTESİ
======================================================================
Uygulama sırası. Hepsi 20261218100000 (TEST'teki son kayıt, toplam 21) üzerine:

1. 20261219100000_t154_g1_a14_technician_payment_eligibility — A14
2. 20261219110000_t154_g1_c06_additional_payment_attempts — C06. Rollback, ikinci deneme varsa geri almayı reddeder.
3. 20261219120000_t154_g1_cancel_additional_cost_conflict — H-12
4. 20261219130000_t154_g1_review_window_and_extra_cost_closure — 24 saat ve H-13. 130000'den sonra açılan 24 saatlik bildirimler varsa rollback kısıtı NOT VALID olarak geri koyar.
5. 20261219140000_t154_g1_dispute_holds_and_chargebacks — D07/D10. İtiraz kaydı varsa rollback reddeder (denetim kanıtı).
6. 20261219150000_t154_g1_refund_share_allocation — D05/D08. Saf fonksiyon, veri yok.
7. 20261219160000_t154_g1_daily_reconciliation — E13. Rapor kaydı varsa rollback reddeder; açılmış uyarılar mevcut tabloda kalır.

Bağımlılıklar:
- 2–4 T142/T143 tablolarına dayanır.
- 5, A5 onay kapısını yeniden tanımlar (A5'in tam gövdesi korunur, iki bekletme eklenir).
- 6, finance_marketplace_split_for fonksiyonunu kullanır.
- Sıra zorunludur.

Rollback kanıtı (output/t154-g1/migtest-*.txt):
- Her migration için: forward_changes_catalog=yes, rollback_restores_catalog=yes, reforward_identical=yes.
- Geri alım sonrası satır sayıları değişmedi.
- 140000 ve 160000'de "yeniden ileri sonrası tablo listesi" farklı görünür, çünkü yeni tablo ekleniyor. Bu beklenen durum; satır sayıları değişmedi.

Yetkiler:
- Yeni fonksiyonlar yalnız service_role'e açık.
- İç yardımcılar service_role'e de kapalı.
- Yeni tablolarda RLS açık; istemci rolleri erişemiyor (testlerle doğrulandı).

Riskler:
- 130000 yeni bildirimlerin müşteri süresini 24 saate çıkarır; açık bildirimler geriye dönük değişmez.
- 140000, A5 kapısının gövdesini değiştirir.

T151 etkisi:
- Geçmişe hiçbiri eklenmedi; kayıt kapısı testi bu yüzden kırmızı (beklenen).
- Görev 2'de her uygulamadan sonra history JSON + manifest + sayım testi güncellenecek (21 → 28).

======================================================================
13. DEĞİŞTİRİLEN BÜTÜN DOSYALAR (bu görev)
======================================================================
Yeni:
- T154_FINANS_URUN_KARARLARI.md
- T154_G1_FINANS_YEREL_GELISTIRME_RAPORU.md
- T154_G1_NIHAI_RAPOR.md
- 7 migration ve 7 rollback (bölüm 12)
- supabase/tests/t154_g1_{a14,c06,h12,review_window,d07_d10,refund_allocation,e13}*.sql
- apps/customer/src/lib/finance/iyzico/iyzico-card-type.ts
- apps/technician/src/lib/finance/payment-eligibility.ts
- apps/technician/src/lib/finance/payment-eligibility-rules.ts
- tests/t154-finance-target.mjs
- tests/t154-g1-{a02,a13,a14,c06,concurrency}*.test.mjs
- tests/t154-g1-load/ (fixture.sql, db.mjs, lifecycle.sql, lifecycle.pgbench, run-stage.sh, integrity.sql)
- output/t154-g1/ (betikler ve kanıt dosyaları)

Değişen uygulama kodu:
- apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts
- apps/customer/src/lib/finance/iyzico/iyzico-stage12-contract.ts
- apps/customer/src/lib/finance/iyzico/iyzico-stage12-route.ts
- apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts
- apps/customer/src/lib/finance/iyzico/iyzico-transport.ts
- apps/customer/src/components/stage12-iyzico-sandbox-payment.tsx
- apps/customer/src/app/musteri/taleplerim/[id]/page.tsx
- apps/customer/src/lib/mobile-provider-sandbox.ts
- apps/customer/src/lib/operation-server.ts
- apps/customer/src/lib/stage10-server.ts
- apps/technician/src/app/api/mobile/v1/availability/route.ts
- apps/technician/src/app/usta/page.tsx
- apps/technician/src/app/usta/is/[id]/page.tsx
- apps/technician/src/lib/operation-server.ts
- apps/technician/src/lib/stage10-server.ts
- apps/technician/src/lib/technician-management.ts
- apps/admin/src/lib/stage10-server.ts
- src/lib/admin-manual-assignment.ts
- src/lib/t100-policy.ts
- src/lib/t100-rpc.ts

Değişen testler:
- supabase/tests/t100-fixtures.mjs
- supabase/tests/t100-local-db.mjs
- supabase/tests/t100-integration.test.mjs
- supabase/tests/t100-stage1/3/4/5/6.test.mjs
- supabase/tests/t102-regressions.test.mjs
- supabase/tests/t103-concurrency.test.mjs
- supabase/tests/t103-multipayment.test.mjs
- supabase/tests/t103-refunds.test.mjs
- supabase/tests/t111-local-db.mjs
- supabase/tests/t111-security.test.mjs
- supabase/tests/t142_finance_cron_integration.sql
- supabase/tests/t154_a5_marketplace_payout_integration.sql
- supabase/tests/t154_s1_completion_appointment_integration.sql
- supabase/tests/stage12_finance_integration.sql
- tests/stage12-iyzico-integration.test.mjs
- tests/t100-policy.test.mjs
- tests/t102-boundaries.test.mjs
- tests/t145-app-finance/pg-bridge.mjs
- tests/t146-live-sandbox/local-setup.mjs
- tests/t148-refund-context.test.mjs
- tests/t149-full-refund-close.test.mjs

Not: Bu dosyaların bir kısmında önceki görevlerden kalma, henüz commit edilmemiş değişiklikler de vardı. Onlara dokunulmadı. Commit sırasında dosya bazlı diff incelemesi gerekir.

======================================================================
14. MEVCUT S1 SANDBOX SONUCU
======================================================================
TEST salt okunur kontrolü (14.12.2026 10:29 UTC):
- 4df48ebd: captured 1.322,50, iade 0.
- ee0f287a: verified; usta 925,75 / platform 396,75; approve_not_before 18:58:03 UTC.
- 5987c5ea: superseded.
- Pazaryeri defteri: 0 kayıt. Açık uyarı: yok. Model: marketplace. Migration sayısı: 21.

Gerçek 24 saat sonucu: BEKLEMEDE. Onay sınırı henüz gelmedi; item_approve bu raporda doğrulanmadı.
18:58 UTC sonrasında salt okunur kontrol edilecekler: item_approve, sağlayıcı kanıtı, defter, ücret satırı veya fee_unobserved uyarısı, mükerrer işlem yokluğu.

======================================================================
15. AÇIK ESKİ PROVİZYON (cc9995c9)
======================================================================
- Durum: authorized 1.322,50; değişmedi; model kilidi açık.
- Güvenli kapatma için ürün yolu hâlâ yok. G1 bu konuda geliştirme yapmadı.
- Seçenekler (her biri ayrı onay ister):
  - (a) Dar, denetim kayıtlı yönetici void işlemi (yeni kod ve migration).
  - (b) Şikâyet akışı üzerinden açılabiliyorsa o yol.
  - (c) Bankada sona ermesini beklemek. Kayıt açık kalır.
- B07 süre gözlemi için salt okunur kullanılabilir.

======================================================================
16. BEKLEYEN ÜRÜN KARARLARI
======================================================================
1. A13 PREPAID_CARD: engellenecek mi, aynı mesaj mı gösterilecek?
2. C01 düşük bedel: 5000/3500 akışında nihai bedeli kim beyan edecek (usta / yönetici) ve müşteri onayı gerekecek mi? Kısmi tahsilat altyapısı var (T142); beyan adımı yok.
3. D05/D08 pazaryeri yürütmesi: kısmi ve tam iade iyzico'da nasıl yürütülecek? Onay öncesi kalem fiyatı güncellemesi mi, yönetici kararı mı? Hesap fonksiyonu hazır.
4. D07 onay sonrası iade: aktarılmış hak edişte pazaryeri defter ters kaydı ve ustadan geri alma politikası. Otomatik geri alma kilitli kararla yasak.
5. D10 itiraz yönetici ekranı: API ve arayüz kapsamı ve sorumlu rol.
6. B08 pazaryerinde iptal ücretinin sağlayıcı maliyetinin nasıl kaydedileceği.
7. E13 sağlayıcı tarafı: iyzico raporlama veya settlement erişimi var mı? Yoksa kalem bazında imzalı okuma listesi mi kullanılacak? Zamanlayıcının açılması.
8. cc9995c9 kapatma yöntemi (bölüm 15).

======================================================================
17. GÖREV 2 — TEST UYGULAMA PLANI
======================================================================
1. Ön kontrol (salt okunur):
   - TEST migration sayısı 21, son kayıt 20261218100000
   - wip durumu, açık uyarılar
   - S1 sonucu: 18:58 UTC sonrası tercih edilir
2. Her migration için:
   - SHA-256 kontrolü, T151 katı koruma
   - tek transaction ile uygulama
   - katalog parmak izinin yerel provayla eşleşmesi
   - ACL doğrulaması
   - history JSON ve manifest güncellemesi (sayım 21 → 28)
   Sıra bölüm 12'deki gibidir.
3. Uygulama kodunun Preview'a dağıtımı. Commit ve push ayrıca onaylanır.
4. TEST salt okunur doğrulaması:
   - A14 dağıtım filtresi: bölgedeki alt üyeliksiz ustalar teklif almamalı
   - 24 saatlik bildirim süresi
   - D07/D10 bekletme kodları
5. E13: zamanlayıcı kurulmaz. Elle bir kez çalıştırılması da ayrı onay gerektirir.
6. Geri dönüş: rollback dosyaları mevcut. 140000 ve 160000, kayıt varsa geri almayı bilinçli olarak reddeder.

======================================================================
18. GÖREV 3 — GERÇEK SANDBOX E2E PLANI
======================================================================
Siparişlerin hepsi Koltuk/Halı kategorisinde, alt üyeli ustayla:
- O1 — Ek maliyet kabulü + "evet". A02 ret kartı denemesi bu siparişte, ardından başarılı kartla devam.
  → A02 A04 C03 C04 C07 C08
- O2 — Ek maliyet reddi + düşük bedel / kısmi tahsilat. A13 banka kartı denemesi bu siparişte.
  → A13 C05 C01 C02 F07
- O3 — "Hayır" + şikâyet + tahsilat öncesi yönetici iade kararı.
  → D01 D02 D03 B06 F09
- O4 — Zaman aşımı (artık 24 saat) → tahsilat → yönetici iade kararı.
  → A05 D04 D06 D02
- O5 — Usta iptali → uygun usta yok → otomatik void.
  → B01 B02 B03 B05 B06
- O6 — 60 dakikada randevu yok → ikinci alt üyeli ustaya yeniden dağıtım.
  → B04 B05 A14 (ikinci alt üye gerekir)
- O7 — Ek maliyet + 3 başarısız ek ödeme → bekleme, 4. deneme yok.
  → C06
- Paralel çalışabilir: O1–O4 ve O7. Sırayla yapılmalı: O5 ve O6 (aynı bölgede dağıtım).

======================================================================
19. GEREKLİ MİNİMUM YENİ SİPARİŞ
======================================================================
7 sipariş (O1–O7):
- 7 PRE_AUTH
- 1 ek AUTH (O1)
- 3 başarısız ek ödeme denemesi (O7)

======================================================================
20. GEREKLİ KULLANICI MÜDAHALELERİ
======================================================================
Yaklaşık 19:
- 13 kart girişi: 7 PRE_AUTH, 1 ret kartı, 1 banka kartı, 1 ek AUTH, 3 başarısız ek ödeme.
- 4 müşteri işlemi: O1 "evet", O2 ret, O3 "hayır" + şikâyet.
- 2 yönetici kararı: O3, O4.
Ayrıca: Görev 2'deki her migration, commit, push ve deploy için ayrı onay.

======================================================================
21. GERÇEK BEKLEME SÜRELERİ
======================================================================
- Hak ediş onayı: iş tamamlanmasından en az 24 saat (O1, O2, O6, O7; paralel).
- Müşteri süresi artık 24 saat.
  - Erken "evet": tahsilat hemen; hak ediş en erken evet + 24 saat.
  - Yanıt yok: tahsilat bildirim + 24 saatte; hak ediş en erken bildirim + 48 saat (artı zamanlayıcı gecikmesi). O4 bu yoldan gider.
- Randevu zaman aşımı: 60 dakika (O6).
- Tahmini takvim: Görev 2 tamamlandıktan sonra yaklaşık 3 gün (O4'ün 48 saatlik yolu belirleyici).

======================================================================
22. NİHAİ TEKNİK DEĞERLENDİRME
======================================================================
- Bulunan hata: 18 (H-01…H-18).
- Düzeltilen: 16.
- Kalan: 2. Bilgi niteliğinde, kod hatası değil (H-06, H-07: eski model testleri).
- Kalan kritik risk:
  - Kodda açık: 2 (D07 pazaryeri ters kaydı ve geri alma politikası; D10 yönetici arayüzü).
  - Karar veya kabulle izlenen: 2 (A15, B07).
  - Yerelde çözülen ama TEST'e uygulanmayan: 2 (H-09/A14, H-12).
- 70 senaryonun durumu:
  - 33'ü doğrulandı (K1).
  - 27'si yalnız Sandbox bekliyor (K2).
  - 2'si gerçek kullanıcı testi bekliyor (K3).
  - 1'i gerçek ortam doğrulaması bekliyor (K4: E13).
  - 6'sı geliştirme veya karar gerektiriyor (K5).
  - 1'i risk kabulü (B07).
- Yerel geliştirme tamamlandı mı? Kararı verilmiş bütün yerel işler tamamlandı ve test edildi. Ürün kararı bekleyen 6 K5 maddesi kısmi kaldı (bölüm 16).
- TEST'e uygulamaya hazır mıyız? KOŞULLU HAZIR. Koşullar:
  1. 7 migration'ın sırası ve uygulama onayı.
  2. Commit/push ve Preview dağıtım onayı.
  3. S1 onayının 18:58 UTC sonrasında doğrulanması (tercihen önce).
  4. T151 kayıtlarının eşzamanlı eklenmesi.
- Yayından önce sağlanmadan geçilmemesi gereken koşullar:
  - H-09 ve H-12 TEST'te uygulanmış ve doğrulanmış olmalı.
  - S1 item_approve gerçek 24 saatte başarılı olmalı.
  - D07, D10 arayüzü, D05/D08 yürütmesi ve B08 maliyet kaydı için karar ve geliştirme tamamlanmış olmalı.
  - cc9995c9 onaylı yöntemle kapatılmış olmalı.
  - O1–O7 Sandbox'ta başarılı olmalı.
  - Canlı öncesi kapı: E17 tatbikatı, F11 Production yapılandırması, Production kapasite ölçümü, B07 yeniden değerlendirmesi.

SONUÇ: KOŞULLU HAZIR
Nihai kabul kurucuya aittir.
