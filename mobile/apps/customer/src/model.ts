// Presentation contracts only. Pricing, cancellation deadlines and ownership stay on the server.
export const tabs = [
  { name: 'anasayfa', label: 'Ana Sayfa', icon: 'home' },
  { name: 'kategori', label: 'Kategori', icon: 'grid' },
  { name: 'taleplerim', label: 'Taleplerim', icon: 'clipboard' },
  { name: 'destek', label: 'Destek', icon: 'headphones' },
] as const;
export const supportMenu = ['Profilim', 'Şikâyetlerim', 'Garanti İşlemleri', 'İletişim'] as const;
export const profileMenu = ['Kişisel Bilgilerim', 'Adreslerim', 'Ödeme Yöntemlerim', 'Bildirim Ayarları', 'Güvenlik', 'Uygulama Hakkında', 'Çıkış Yap'] as const;
export const contactTopics = ['Öneri', 'Şikâyet', 'İK'] as const;
export const hours = 'Pazartesi–Cuma, 09.00–17.30';
export const capability = Object.freeze({ mutations: false, prices: false, diagnosis: false, push: false, uploads: false, cards: false });
export const catalog = [
  { id: 'boiler', name: 'Kombi', photo: 'boiler', description: 'Bakım ve onarım' },
  { id: 'painting', name: 'Boya', photo: 'painting', description: 'Yaşam alanlarını yenile' },
  { id: 'cleaning', name: 'Temizlik', photo: 'cleaning', description: 'Evin için özenli hizmet' },
  { id: 'sofa_cleaning', name: 'Koltuk Yıkama', photo: 'sofa', description: 'Koltuklarına tazelik kat' },
  { id: 'carpet_cleaning', name: 'Halı Yıkama', photo: 'carpet', description: 'Halıların için bakım' },
  { id: 'moving', name: 'Nakliye', photo: 'moving', description: 'Çok yakında' },
] as const;
export type CategoryId = typeof catalog[number]['id'];
export type Category = { id: CategoryId; name: string; available: boolean };
export type RequestState = 'searching' | 'assigned' | 'in_progress' | 'completed' | 'cancelled' | 'unknown';
export type RequestItem = {
  id: string; title: string; category: CategoryId | null; state: RequestState; label: string;
  date: string | null; location: string | null; cancellation: { allowed: boolean; verified: boolean };
};
export const states: Record<RequestState, { label: string; color: 'blue' | 'green' | 'red' | 'neutral'; icon: string }> = {
  searching: { label: 'Usta Aranıyor', color: 'blue', icon: 'search' },
  assigned: { label: 'Usta Atandı', color: 'green', icon: 'user' },
  in_progress: { label: 'Hizmet Devam Ediyor', color: 'blue', icon: 'tool' },
  completed: { label: 'Hizmet Tamamlandı', color: 'green', icon: 'check' },
  cancelled: { label: 'İptal Edildi', color: 'red', icon: 'close' },
  unknown: { label: 'Durum doğrulanmadı', color: 'neutral', icon: 'info' },
};
// A release/export cannot enter the gallery even if someone leaves the public flag set.
export function previewAllowed(development: boolean, flag: string | undefined) { return development && flag === 'true'; }
export function canCancel(item: RequestItem) { return item.state !== 'completed' && item.state !== 'cancelled' && item.cancellation.verified && item.cancellation.allowed; }
export function parseCategories(value: unknown): Category[] {
  if (!Array.isArray(value) || value.length > 30) throw Error('invalid_categories');
  const available = new Set<string>();
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') throw Error('invalid_category');
    // The server is authoritative; mobile never enables moving by itself.
    if (catalog.some(c => c.id === item.id) && item.id !== 'moving') available.add(item.id);
  }
  return catalog.map(c => ({ id: c.id, name: c.name, available: available.has(c.id) }));
}
export function parseRequests(value: unknown): RequestItem[] {
  if (!Array.isArray(value) || value.length > 50) throw Error('invalid_requests');
  return value.map(item => {
    if (!item || typeof item.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(item.id)) throw Error('invalid_request');
    // Only the server's explicit operation code is a lifecycle projection.
    // Raw service_requests.status and human labels never confer cancellation rights.
    const code=typeof item.operation?.code==='string'?item.operation.code:'';
    const state=requestState(code);
    return { id: item.id, title: typeof item.category === 'string' ? item.category : 'Hizmet talebi', category: null,
      state, label: typeof item.label === 'string' ? item.label : states.unknown.label,
      date: typeof item.createdAt==='string'&&Number.isFinite(Date.parse(item.createdAt))?new Date(item.createdAt).toLocaleDateString('tr-TR',{timeZone:'Europe/Istanbul'}):null, location: null, cancellation: { allowed: false, verified: false } };
  });
}
export function requestState(code:unknown):RequestState{
  switch(code){case 'distributing':case 'redistributing':return 'searching';case 'assigned':return 'assigned';case 'in_progress':return 'in_progress';case 'completed':return 'completed';case 'cancelled':return 'cancelled';default:return 'unknown';}
}
export function previewRequests(): RequestItem[] {
  return (['searching', 'assigned', 'in_progress', 'completed', 'cancelled'] as const).map((state, i) => ({
    id: `ui-preview-${state}`, title: ['Kombi Servisi', 'Ev Temizliği', 'Duvar Boyama', 'Koltuk Yıkama', 'Halı Yıkama'][i],
    category: (['boiler', 'cleaning', 'painting', 'sofa_cleaning', 'carpet_cleaning'] as const)[i], state,
    label: states[state].label, date: 'Sentetik tarih • gerçek randevu değil', location: 'Önizleme konumu',
    cancellation: { allowed: state === 'searching' || state === 'assigned', verified: true },
  }));
}
export const flowScreens = [
  'support-actions', 'profile', 'personal', 'addresses', 'payment-methods', 'notification-settings', 'security', 'about',
  'notifications', 'notification', 'complaints', 'complaint-new', 'complaint-detail', 'warranty', 'warranty-new', 'warranty-list', 'warranty-detail',
  'contact', 'write', 'message-received', 'service', 'assessment', 'diagnosis', 'price', 'schedule', 'created', 'request', 'cancel',
  'completion', 'rating', 'incomplete', 'feedback-received', 'extra', 'extra-detail', 'extra-result', 'soon',
  'onboarding', 'register', 'address', 'verify', 'account-created', 'recover', 'email-sent', 'new-password', 'password-changed',
  'offline', 'unavailable', 'failed', 'expired', 'empty', 'no-provider', 'no-results', 'review', 'gallery',
] as const;
export type FlowScreen = typeof flowScreens[number];
export function isFlowScreen(value: string): value is FlowScreen { return (flowScreens as readonly string[]).includes(value); }
// Future writes must include these concurrency references; no mobile write transport is exposed.
export type CompletionCommand = { requestId: string; jobId: string; noticeVersion: string; answer: 'yes' | 'no'; idempotencyKey: string };
export type ExtraCostCommand = { requestId: string; proposalId: string; version: string; accept: boolean; idempotencyKey: string };
export type AddressDraft = { fullName: string; phone: string; cityId: number | null; districtId: number | null; neighborhoodId: number | null; addressLine: string };
