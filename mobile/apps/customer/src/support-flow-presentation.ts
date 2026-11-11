import type { FlowScreen } from './model';

export const supportMenu: readonly { label: string; icon: string; screen: FlowScreen }[] = [
  { label: 'Profilim', icon: 'user', screen: 'profile' },
  { label: 'Kart Bilgileri', icon: 'card', screen: 'payment-methods' },
  { label: 'Bildirim Ayarları', icon: 'bell', screen: 'notification-settings' },
  { label: 'Güvenlik', icon: 'shield', screen: 'security' },
  { label: 'Şikâyet ve Öneri İşlemleri', icon: 'info', screen: 'support-actions' },
  { label: 'İletişim', icon: 'mail', screen: 'contact' },
];
export const t124Routes = ['support-actions', 'contact', 'write', 'message-received', 'feedback-received', 'extra', 'extra-detail', 'extra-result'] as const;
export function isT124Route(screen: string) { return (t124Routes as readonly string[]).includes(screen); }
export const updatedBrandScreens = new Set<string>(['notifications','notification','complaints','complaint-new','complaint-detail','feedback-received','completion','rating','incomplete']);
export const writeTopics = ['Öneri','Şikâyet','İK (İnsan Kaynakları)'] as const;
export function initialWriteTopic(value: unknown) { return value === 'suggestion' ? 'Öneri' : ''; }
export function messageErrors(topic: string, text: string): string[] { const errors:string[]=[];if(!(writeTopics as readonly string[]).includes(topic))errors.push('Lütfen bir konu seçin.');if(!text.trim())errors.push('Lütfen mesajınızı yazın.');if(text.length>500)errors.push('Mesajınız en fazla 500 karakter olabilir.');return errors; }
export function resultPreviewAllowed(development: boolean, preview: boolean, mode: unknown) { return development && preview && mode === 't124-preview'; }
export function extraPreview(development: boolean, preview: boolean) {
  if(!development||!preview)return null;
  return { service:'Kombi Arıza Onarımı', reference:'Örnek talep — gerçek numara yok', provider:'Örnek Hizmet Veren', reason:'Örnek gerekçe: planlanan kapsam dışında parça değişimi gerektiren bir durum.', operation:'Fan Motoru Değişimi · Örnek', current:1750, additional:1250, total:3000 };
}
export function money(value: number | null | undefined) { return value === null || value === undefined ? 'Doğrulanmadı' : new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:0}).format(value); }
// Company/contact values confirmed by the founder on 2026-11-09 from the existing web contact page.
// Working hours remain unverified and are intentionally not inferred from the mockup.
export const corporateInfo: readonly {label:string;icon:string;value:string}[] = [
  {label:'Şirket Adı',icon:'briefcase',value:'HizmetPey Teknoloji Limited Şirketi'},
  {label:'Adres',icon:'pin',value:'Kurtuluş Mahallesi, 16. Sokak (510), No: 73, Nilüfer / Bursa'},
  {label:'Telefon',icon:'phone',value:'+90 546 848 26 43'},
  {label:'E-posta',icon:'mail',value:'destek@hizmetpey.com'},
  {label:'Çalışma Saatlerimiz',icon:'clock',value:'Çalışma saatleri henüz doğrulanmadı'},
];
