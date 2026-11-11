import type { T124HeroKind } from './t124-hero-presentation';

export type HeroPhoto = 'boiler' | 'painting' | 'cleaning' | 'sofa' | 'carpet';
export function compactHeroMetrics(width: number, title: string) {
  const narrow = width < 360;
  return { artwork: narrow ? 68 : 80, rowMinHeight: narrow ? 72 : 84,
    titleSize: narrow && title === 'Hizmet Kategorileri' ? 18 : title.length > 22 ? narrow ? 18 : 20 : narrow ? 22 : 24,
    titleLine: 28, padding: 16, gap: 6, control: 44 };
}
export function compactHeroKind(title: string): T124HeroKind {
  const exact: Record<string,T124HeroKind> = {
    'Taleplerim':'complaint-new','Talep Detayı':'complaint-new','İptal İşlemi':'extra-reject',
    'Destek':'headset','Profilim':'profile','Kişisel Bilgilerim':'profile','Adreslerim':'addresses','Adres Bilgileri':'addresses',
    'Ödeme Yöntemlerim':'cards','Kart Bilgileri':'cards','Bildirim Ayarları':'bell-settings','Bildirimler':'bell','Bildirim Detayı':'bell',
    'Güvenlik':'security','Uygulama Hakkında':'profile','Hizmet Kategorileri':'addresses',
    'Şikâyet ve Öneri İşlemleri':'support-actions','Şikâyetlerim':'complaints','Yeni Şikâyet Oluştur':'complaint-new','Şikâyet Detayı':'complaint-detail',
    'İletişim':'contact','Bize Yazın':'write','Fiyat Özeti':'extra-detail','Randevu Seçimi':'complaint-new',
    'Hizmeti Değerlendir':'rating','Hizmet Tamamlanma Onayı':'completion','Hizmet Neden Tamamlanmadı?':'incomplete',
    'Garanti İşlemleri':'security','Garanti Talebi Oluştur':'complaint-new','Garanti Taleplerim':'complaints','Garanti Talep Detayı':'complaint-detail',
    'Hesap Oluşturuldu':'profile','İşlem doğrulanmadı':'complaint-detail','Sonuç Tasarımı':'completion','Yakında Hizmetinizde':'write',
    'İnternet bağlantısı yok':'contact','Sistem geçici olarak kullanılamıyor':'incomplete','İşlem gerçekleştirilemedi':'extra-reject',
    'Oturum süresi doldu':'security','Henüz talebiniz yok':'complaints','Uygun hizmet veren bulunamadı':'profile','Arama sonucu bulunamadı':'complaint-detail',
    'Talep incelemede':'complaint-detail','T115 Ekran Kataloğu':'complaints','Sayfa bulunamadı':'complaint-detail',
  };
  return exact[title] ?? 'complaint-new';
}
export function serviceHeroPhoto(title: string): HeroPhoto | undefined {
  if (/Kombi/i.test(title)) return 'boiler';
  if (/Boya|Boyama/i.test(title)) return 'painting';
  if (/Temizli/i.test(title)) return 'cleaning';
  if (/Koltuk/i.test(title)) return 'sofa';
  if (/Halı/i.test(title)) return 'carpet';
  return undefined;
}
