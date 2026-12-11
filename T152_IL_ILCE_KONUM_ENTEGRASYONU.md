# T152 — İl/İlçe ve Konum Entegrasyonu

Tarih: 11 Aralık 2026.

## 1. Kaynak doğrulaması (§7)

| Kaynak | 81 il | İlçe | md5 (plaka, il, aktif, ilçe, aktif; plaka ve ilçe sırasıyla) |
|---|---|---|---|
| Eski Staging (salt okunur) | 81 (plaka 1–81 tekil) | 973 | `dd1d3bc99d1290214e26127350b876fb` |
| Repo zinciri `20260926000003_turkey_locations.sql` | 81 | 973 | `dd1d3bc99d1290214e26127350b876fb` |
| T151 paketi `output/t151/t151_turkey_locations.sql` (yerel replikada yüklendi) | 81 | 973 | `dd1d3bc99d1290214e26127350b876fb` |
| TEST | **yalnız 1 sentetik il** (T106, plaka NULL) ve 1 ilçe | 1 | — |

**Güvenilir kaynakla tutarlılık:** Türkiye'de 81 il ve 973 ilçe vardır (2014 büyükşehir düzenlemesinden beri). Örnek il kontrolleri:

| İl | İlçe sayısı |
|---|---|
| İstanbul | 39 |
| Ankara | 25 |
| İzmir | 30 |
| Konya | 31 |
| Bursa | 17 |
| Antalya | 19 |
| Van | 13 |
| Hakkari | 5 |
| Kilis | 4 |
| Bayburt | 3 |

30 büyükşehirde "Merkez" ilçe yok; diğer 51 ilin her birinde bir "MERKEZ" ilçesi var. Pasif ilçe yok.

**Kimlik ve bağ bütünlüğü (şema):**
- `cities`: `plate_code` ve `name` tekil
- `districts`: `(city_id, name)` tekil
- `customer_addresses`: `(city_id, district_id)` → `districts(city_id, id)` bileşik FK
- `technician_service_areas`: `(district_id, city_id)` → `districts(id, city_id)` bileşik FK

Aynı adlı 25 ilçe adı (ör. KEMER: Antalya/Burdur, AKSU: Antalya/Isparta, EREĞLİ: Konya/Zonguldak) id ile ayrışıyor ve şema düzeyinde karışamıyor.

## 2. Yerel uçtan uca senaryo

Betik: `tests/t152-locations/scenario.sh`. Yeni ve izole bir TEST replikası üzerinde çalışır; TEST'teki durum taklit edilir: sentetik il, 1 müşteri adresi ve 3 hizmet bölgesi.

Sonuç: **14/14 PASS.**
- Paket `postgres` rolüyle tek işlemde yüklendi.
- 81 il, 973 ilçe; md5 eski Staging ile aynı.
- Her ilin ilçesi var; örnek il ilçe sayıları doğru.
- **Sentetik T106 il, müşteri adresi ve 3 hizmet bölgesi bayt düzeyinde değişmedi.**
- Yeniden çalıştırma idempotent: 82/974 (81+1 sentetik / 973+1).
- İl içinde yinelenen ilçe yok; aynı adlı 25 ilçe ayrık.
- Adres FK'sı "BURDUR ili + ANTALYA/KEMER ilçesi" bileşimini reddediyor.
- Hizmet bölgesi FK'sı aynı karışık bileşimi reddediyor.
- **Bölge eşleştirmesi** (`find_eligible_technicians`, gerçek ödeme bekleyen talep RPC'si ile):
  - BURDUR/KEMER talebi yalnız BURDUR ustasına gidiyor.
  - ANTALYA/KEMER talebi yalnız ANTALYA/KEMER ustasına gidiyor.

Betiğin ilk sürümünde iki test hatası bulundu ve düzeltildi:
- Anlık görüntü sorgusu var olmayan bir sütunu kullanıyordu; boş değerler eşit sayıldığı için yanlış PASS veriyordu. Karşılaştırma artık boş değeri reddediyor.
- Ustanın kategori onayı bir tetikleyici tarafından `pending`'e çekiliyordu; onay, admin işlemi gibi açıkça yapıldı.

## 3. Kullanıcı akışları

| Yüzey | Akış | Durum |
|---|---|---|
| Müşteri | İl seç → ilçe yüklenir; adres ekle/güncelle | Mevcut: `apps/customer` profil/adres sunucusu, `mobile-registration`, `customer-onboarding`. Veri tarafı FK ile korunuyor |
| Müşteri | Talep → doğru hizmet bölgesi | Yerel senaryoda doğrulandı (yukarıda) |
| Usta | Hizmet il/ilçesi seç, bölge güncelle | Mevcut: `update_technician_profile`, `complete_technician_registration` (SECURITY DEFINER, search_path sabit) |
| Usta | Yalnız kendi bölgesindeki işleri görme | `find_eligible_technicians` ve `accept_service_dispatch` il ve ilçe kontrolü yapıyor; yanlış bölge eşleşmedi |
| Admin | İl/ilçe görme, bölge erişim denetimi | Mevcut: `admin/ustalar` ve `admin_manual_assignment_candidates` aynı bölge kuralını kullanıyor |

**Kalan risk:** TEST'te gerçek il/ilçe olmadığından bu akışlar TEST'te ancak paket yüklendikten sonra uçtan uca denenebilir. Bunu bu görevde yapmak mümkün değildi (TEST'e yazma onayı yok). Uygulama ekranlarının Preview üzerinde denenmesi de ayrı onay gerektiriyor.

## 4. TEST'e uygulanacak paket (ayrı onay)

- Dosya: `output/t151/t151_turkey_locations.sql`. Yalnız veri; upsert; mevcut satırları silmez.
- Hedef koruması: TEST geçmişi tam 14 kayıt olmalı. Bu yüzden T152 güvenlik migration'ından **önce** uygulanmalı.
- Beklenen sonuç: 82 il (81 + sentetik), 974 ilçe. Sentetik satır ve ona bağlı 1 adres ile 3 hizmet bölgesi aynen kalır.
- Uygulama sonrası doğrulama, yukarıdaki md5 sorgusunun `plate_code is not null` filtresiyle çalıştırılmasıdır. Beklenen değer: `dd1d3bc9…`.

**Yayını engelliyor mu:** Evet, paket TEST'e yüklenene kadar. Gerçek il/ilçe olmadan müşteri gerçek adres giremez.

## TEST yüklemesi

**Tamamlandı (11.12.2026):** Kurucu paketi `psql` ile TEST'e uyguladı. Salt okunur doğrulama sonuçları:
- 81 il, 973 ilçe; sentetik T106 satırıyla birlikte 82 il ve 974 ilçe.
- Örnek ilçe sayıları resmî sayılarla aynı: İstanbul 39, Ankara 25, İzmir 30, Konya 31, Bursa 17, Antalya 19, Van 13, Hakkari 5, Kilis 4, Bayburt 3.
- 51 MERKEZ ilçe, birden fazla ilde geçen 25 ilçe adı, mükerrer il/ilçe çifti yok.
- İl–ilçe çiftlerinin md5 özeti `24763412…3965`; yerelde doğrulanmış replikayla birebir aynı.
- Migration geçmişi değişmedi: 14 kayıt, son kayıt `20261211150000`.
