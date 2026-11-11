// Presentation only: these routes do not infer or mutate an operation result.
export const statusContent = {
  offline: { title: 'İnternet bağlantısı yok', detail: 'Bağlantınızı kontrol edin. Bekleyen işlemler otomatik tekrar gönderilmez.', retry: true },
  unavailable: { title: 'Sistem geçici olarak kullanılamıyor', detail: 'Mevcut işlem sonucu güvenli biçimde doğrulanmadan yeni işlem başlatılmaz.', retry: true },
  failed: { title: 'İşlem gerçekleştirilemedi', detail: 'Sonuç belirsizse önce sunucudan mevcut durum sorgulanmalıdır.', retry: true },
  expired: { title: 'Oturum süresi doldu', detail: 'Korunan verilere erişmek için güvenli giriş yapın.', retry: false },
  empty: { title: 'Henüz talebiniz yok', detail: 'Hizmetleri Kategori bölümünden keşfedebilirsiniz.', retry: false },
  'no-provider': { title: 'Uygun hizmet veren bulunamadı', detail: 'Bu durum yalnızca dağıtımın sona erdiği sunucuda doğrulandığında gösterilmelidir.', retry: false },
  'no-results': { title: 'Arama sonucu bulunamadı', detail: 'Farklı bir hizmet adıyla aramayı deneyin.', retry: false },
  review: { title: 'Talep incelemede', detail: 'Hizmet durumu ile başvuru durumu ayrı değerlendirilir. Bu ekran otomatik iptal veya iade anlamına gelmez.', retry: false },
} as const;
export type StatusRoute = keyof typeof statusContent;
export function isStatusRoute(value: string): value is StatusRoute { return Object.hasOwn(statusContent, value); }
export function statusDestination(screen: StatusRoute): '/login' | '/kategori' { return screen === 'expired' ? '/login' : '/kategori'; }
// No generic retry contract exists. Never replay a payment, booking or service request.
export const statusRetryAvailable = false;
