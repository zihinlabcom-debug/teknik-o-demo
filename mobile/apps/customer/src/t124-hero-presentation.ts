// Exact RGB samples from assets/home-unified/hero-scene.png (1199 x 1632).
// Sampling coordinates are part of the contract, not a newly selected palette.
export const heroPalette = {
  blue: { value: '#207CC4', xy: [50, 320] },
  lightNavy: { value: '#2B5177', xy: [600, 320] },
  navy: { value: '#12375D', xy: [1100, 320] },
  deep: { value: '#001F41', xy: [50, 850] },
  copper: { value: '#EB8C46', xy: [300, 1000] },
  copperLight: { value: '#FDB05F', xy: [200, 1030] },
} as const;
export type T124HeroKind = 'headset' | 'profile' | 'addresses' | 'cards' | 'bell' | 'bell-settings' | 'security' | 'support-actions' | 'complaints' | 'complaint-new' | 'complaint-detail' | 'suggestion' | 'contact' | 'write' | 'message-result' | 'extra' | 'extra-detail' | 'extra-approve' | 'extra-reject' | 'rating' | 'completion' | 'incomplete';
const titles: Readonly<Record<string, T124HeroKind>> = {
  'Destek': 'headset', 'Bildirimler': 'bell', 'Bildirim Detayı': 'bell',
  'Şikâyetlerim': 'complaints', 'Yeni Şikâyet Oluştur': 'complaint-new', 'Şikâyet Detayı': 'complaint-detail',
  'Hizmeti Değerlendir': 'rating', 'Hizmet Tamamlanma Onayı': 'completion', 'Hizmet Neden Tamamlanmadı?': 'incomplete',
};
export function heroForTitle(title: string): T124HeroKind | undefined { return titles[title]; }
// Keep the existing one-line hero height for the two long completion titles.
// At 320px their original two-line layout is retained.
export function heroTitleFont(kind: T124HeroKind, width: number) {
  if (kind === 'completion' && width >= 390 && width < 415) return 20;
  if (kind === 'incomplete' && width >= 390) return width >= 420 ? 20 : 18;
  return 22;
}
export function supportHeroKind(screen: string): T124HeroKind | undefined {
  return ({ personal: 'profile', addresses: 'addresses', 'payment-methods': 'cards', 'notification-settings': 'bell-settings', security: 'security' } as Readonly<Record<string,T124HeroKind>>)[screen];
}
export function flowHeroKind(screen: string, topic: string, decision: unknown, verifiedPreviewResult: boolean): T124HeroKind {
  if (screen === 'extra-result') return verifiedPreviewResult && decision === 'approve' ? 'extra-approve' : verifiedPreviewResult && decision === 'reject' ? 'extra-reject' : 'extra-detail';
  if (screen === 'message-received' || screen === 'feedback-received') return verifiedPreviewResult ? 'message-result' : 'write';
  if (screen === 'write') return topic === 'Öneri' ? 'suggestion' : 'write';
  return ({ 'support-actions':'support-actions', contact:'contact', extra:'extra', 'extra-detail':'extra-detail' } as Readonly<Record<string,T124HeroKind>>)[screen] ?? 'write';
}
// Keep artwork below the identity/navigation row. Shrink within the existing hero
// instead of increasing its height or overlapping a back/bell control.
export function illustrationMetrics(width: number, height: number, compact: boolean, safeTop: number, brandHeight: number, titleOnly = false) {
  const scale = Math.min(width / 390, 1.1), bottom = titleOnly ? 4 : 8, right = titleOnly ? 0 : 12;
  const available = titleOnly ? height - 8 : height - (safeTop + 8 + brandHeight + 6) - bottom;
  const size = Math.max(0, Math.min((compact ? 68 : 96) * scale, available));
  return { size, bottom, right };
}
