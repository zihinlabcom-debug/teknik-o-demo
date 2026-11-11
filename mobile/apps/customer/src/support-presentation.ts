export const supportSections = [
  { screen: 'personal', label: 'Kişisel Bilgilerim', icon: 'user' },
  { screen: 'addresses', label: 'Adreslerim', icon: 'pin' },
  { screen: 'payment-methods', label: 'Ödeme Yöntemlerim', icon: 'card' },
  { screen: 'notification-settings', label: 'Bildirim Ayarları', icon: 'bell' },
  { screen: 'security', label: 'Güvenlik', icon: 'shield' },
  { screen: 'about', label: 'Uygulama Hakkında', icon: 'info' },
] as const;
export type SupportSection = typeof supportSections[number]['screen'];
export function isSupportSection(value: string): value is SupportSection {
  return supportSections.some(section => section.screen === value);
}
export const notificationOptions = [
  { key: 'requests', label: 'Talep Durumu', detail: 'Gönderildi, atandı, tamamlandı', icon: 'bell' },
  { key: 'appointments', label: 'Randevu Hatırlatmaları', detail: 'Randevu öncesi bilgilendirme', icon: 'calendar' },
  { key: 'campaigns', label: 'Kampanya ve Duyurular', detail: 'Yeni hizmet ve duyurular', icon: 'star' },
  { key: 'system', label: 'Sistem Bildirimleri', detail: 'Uygulama güncellemeleri', icon: 'info' },
] as const;
export type NotificationPreferences = Record<typeof notificationOptions[number]['key'], boolean>;
// No saved preferences or operating-system permissions are implied by this draft.
export function initialNotificationPreferences(): NotificationPreferences {
  return { requests: false, appointments: false, campaigns: false, system: false };
}

// Display fixtures only. Both the development build and the existing guarded
// offline provider must opt in. These objects never enter an account/API model.
export function supportPreview(development: boolean, offlinePreview: boolean) {
  if (!development || !offlinePreview) return null;
  return {
    name: 'Örnek Müşteri',
    personal: ['Örnek Müşteri', '+90 ••• ••• •• ••', 'ornek@example.invalid', 'GG.AA.YYYY'],
    addresses: [
      { label: 'Ev Adresim', icon: 'home', address: 'Örnek Mahalle, Örnek İlçe', default: true },
      { label: 'İş Adresim', icon: 'briefcase', address: 'Örnek İş Merkezi, Örnek İlçe', default: false },
      { label: 'Diğer Adres', icon: 'pin', address: 'Örnek Sokak, Örnek İlçe', default: false },
    ],
    cards: [
      { brand: 'DEMO', lastFour: '0000', expiry: 'AA/YY', default: true },
      { brand: 'ÖRNEK', lastFour: '1111', expiry: 'AA/YY', default: false },
    ],
  };
}
