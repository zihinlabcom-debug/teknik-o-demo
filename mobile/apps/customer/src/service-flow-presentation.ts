import type { Category, RequestItem } from './model';

// Presentation contracts sourced from the existing web configurators. No quote engine or transport.
export const serviceNames = { boiler: 'Kombi Servisi', painting: 'Boya Badana', cleaning: 'Temizlik', sofa_cleaning: 'Koltuk Yıkama', carpet_cleaning: 'Halı Yıkama' } as const;
export type ServiceId = keyof typeof serviceNames;
export function serviceId(value: unknown): ServiceId | null { return typeof value === 'string' && Object.hasOwn(serviceNames, value) ? value as ServiceId : null; }
export function serviceAvailable(value: unknown, categories: readonly Category[]) { const id = serviceId(value); return !!id && categories.some(c => c.id === id && c.available); }
export const serviceRoutes = ['service', 'assessment', 'diagnosis', 'price', 'schedule', 'created', 'request', 'soon'] as const;
export function isServiceRoute(value: string) { return (serviceRoutes as readonly string[]).includes(value); }
export type Choice = { value: string; label: string };
export type FormField = { key: string; label: string; options?: readonly Choice[]; min?: number; max?: number; integer?: boolean; hint?: string };
const options = (...labels: string[]): Choice[] => labels.map(label => ({ value: label, label }));
const yesNo = options('Evet', 'Hayır');
const number = (key: string, label: string, min: number, max: number, integer = false): FormField => ({ key, label, min, max, integer });
export const paintTypes: Record<string, readonly Choice[]> = {
  'Eski boyalı': options('Beyaz kireç badana', 'Silikonlu mat', 'Plastik mat', 'Silikonlu ipek mat', 'Silikonlu yarı mat', 'Antibakteriyel silikonlu mat', 'Antibakteriyel silikonlu ipek mat', 'Antibakteriyel plastik mat', 'Sentetik parlak', 'Sentetik mat'),
  'Yeni sıvalı': options('Silikonlu mat', 'Silikonlu soft mat', 'Plastik mat'),
  'Saten alçılı / alçıpan': options('Silikonlu soft mat', 'Plastik mat'),
};
export const homeExtras = ['Fırın', 'Buzdolabı', 'Mutfak dolabı', 'Oda dolabı', 'Koltuk / sandalye silme', 'Halı yüzeyi silme', 'Avize', 'Duvar silme', 'Yerleri elle silme', 'Cam silme'] as const;
export const upholsteryProducts = [
  { key: 'armchair', label: 'Berjer' }, { key: 'sofa_bed', label: 'Tek çekyat' }, { key: 'sofa_2', label: "2'li koltuk" }, { key: 'sofa_3', label: "3'lü koltuk" },
  { key: 'single_bed', label: 'Tek kişilik yatak' }, { key: 'double_bed', label: 'Çift kişilik yatak' }, { key: 'sofa_set', label: 'Koltuk takımı yıkama' },
  { key: 'cushioned_set', label: 'Minderli koltuk takımı' }, { key: 'leather_set', label: 'Deri koltuk takımı' },
] as const;
export const carpetProducts = [
  {key:'acrylic',label:'Akrilik Halı Yıkama',unit:'m2'}, {key:'machine',label:'Makina Halısı Yıkama',unit:'m2'}, {key:'mega',label:'Mega Halı Yıkama',unit:'m2'},
  {key:'fringed',label:'Saçaklı Halı Yıkama',unit:'m2'}, {key:'shaggy',label:'Shaggy Halı Yıkama',unit:'m2'}, {key:'machine_wool',label:'Makina Yünü Halı Yıkama',unit:'m2'},
  {key:'hand_wool',label:'El Yünü Halı Yıkama',unit:'m2'}, {key:'nepal',label:'Nepal Halı Yıkama',unit:'m2'}, {key:'silk',label:'İpek Halı Yıkama',unit:'m2'},
  {key:'non_slip',label:'Kaymaz Halı Yıkama',unit:'m2'}, {key:'roller_blind',label:'Stor Perde Yıkama',unit:'m2'}, {key:'zebra_blind',label:'Zebra Perde Yıkama',unit:'m2'},
  {key:'fiber_duvet',label:'Elyaf Yorgan Yıkama',unit:'adet'}, {key:'wool_duvet',label:'Yün Yorgan Yıkama',unit:'adet'}, {key:'blanket',label:'Battaniye Yıkama',unit:'adet'},
] as const;
export type Draft = Record<string, string>;
export function fieldsFor(id: ServiceId, draft: Draft, subtype = 'Ev Temizliği'): FormField[] {
  if (id === 'painting') {
    const fields: FormField[] = [
      { key: 'scope', label: 'Boyanacak alan', options: options('Komple ev', 'Belirli oda/odalar') },
      number('area', 'Net alan (m²)', Number.EPSILON, 100000), number('rooms', 'Boyanacak oda sayısı', 0, 500, true),
      { key: 'furnished', label: 'Alan eşyalı mı?', options: options('Eşyalı', 'Boş') },
      { key: 'heightMode', label: 'Tavan yüksekliği', options: options('Standart — 2,50 m', 'Farklı yükseklik') },
      ...(draft.heightMode === 'Farklı yükseklik' ? [number('height', 'Tavan yüksekliği (m)', 1.5, 30)] : []),
      { key: 'surfaces', label: 'Boyanacak yüzeyler', options: options('Yalnız duvarlar', 'Yalnız tavan', 'Duvarlar ve tavan') },
    ];
    if (draft.surfaces === 'Yalnız tavan' || !draft.surfaces) return fields;
    fields.push({ key: 'surface', label: 'Mevcut yüzey', options: options(...Object.keys(paintTypes)) },
      { key: 'repair', label: 'Onarım ihtiyacı', options: options('Yok', 'Geniş alan macun düzeltmesi var', 'Ciddi sıva / derin hasar var') });
    if (draft.repair === 'Ciddi sıva / derin hasar var') return fields;
    if (draft.repair === 'Geniş alan macun düzeltmesi var') fields.push(number('putty', 'Macun düzeltme alanı (m²)', Number.EPSILON, 100000));
    fields.push({ key: 'oldTone', label: 'Mevcut renk tonu', options: options('Açık', 'Koyu') }, { key: 'newTone', label: 'Yeni renk tonu', options: options('Açık', 'Koyu') },
      { key: 'paint', label: 'Boya türü', options: paintTypes[draft.surface] ?? [] },
      { key: 'brand', label: 'Boya markası', hint: 'Web akışındaki elle marka ve renk kodu seçimi' }, { key: 'color', label: 'Renk kodu' });
    return fields;
  }
  if (id !== 'cleaning') return [];
  if (subtype === 'Apartman Temizliği') return [number('floors', 'Kaç kat temizlenecek?', 1, 1000, true), number('apartments', 'Daire sayısı', 1, 100000, true),
    { key: 'glass', label: 'Her kattaki cam tipi', options: options('Cam yok', 'Normal cam', 'Full cam') },
    { key: 'elevator', label: 'Asansör temizlenecek mi?', options: yesNo }, { key: 'materials', label: 'Temizlik malzemeleri mevcut mu?', options: yesNo }];
  return [number('area', 'Eviniz kaç metrekare?', Number.EPSILON, Number.MAX_SAFE_INTEGER), number('rooms', 'Ev tipi oda sayısı (+1)', 1, 99, true),
    number('bathrooms', 'Banyo sayısı', 1, 100, true), number('balconies', 'Balkon sayısı', 0, 100, true),
    { key: 'extras', label: 'Ek işler', options: options('Yok', ...homeExtras), hint: 'Birden fazla seçim yapılabilir.' },
    ...(draft.extras?.split('|').includes('Oda dolabı') ? [number('closets', 'İçi temizlenecek oda dolabı sayısı', 1, 100, true)] : []),
    { key: 'pet', label: 'Evcil hayvan var mı?', options: yesNo }, { key: 'materials', label: 'Temizlik malzemeleri mevcut mu?', options: yesNo },
    { key: 'equipment', label: 'Elektrik süpürgesi ve temel ekipman mevcut mu?', options: yesNo },
    { key: 'duration', label: 'Tamamlanma süresi tercihi', options: options('Aynı gün', '2 gün', 'Süre önemli değil') }];
}
export function validNumber(value: string, min: number, max: number, integer = false) {
  if (!/^\d+(?:[.,]\d+)?$/.test(value.trim())) return false;
  const n = Number(value.replace(',', '.')); return Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isSafeInteger(n));
}
export function missingFields(fields: FormField[], draft: Draft) {
  return fields.filter(field => {
    const value = draft[field.key] ?? '';
    if (field.key === 'extras') { const values = value.split('|'); return !value || values.some(v => !field.options?.some(o => o.value === v)) || values.includes('Yok') && values.length > 1; }
    if (field.options) return !field.options.some(o => o.value === value);
    if (field.min !== undefined) return !validNumber(value, field.min, field.max!, field.integer);
    return !value.trim() || value.trim().length > 80;
  }).map(field => field.label);
}
export function quantitiesValid(id: 'sofa_cleaning' | 'carpet_cleaning', counts: Record<string, number>, draft: Draft) {
  const products = id === 'sofa_cleaning' ? upholsteryProducts : carpetProducts;
  if (Object.keys(counts).some(key => !products.some(p => p.key === key))) return false;
  const selected = products.filter(p => (counts[p.key] ?? 0) > 0);
  if (!selected.length || Object.values(counts).some(n => !Number.isInteger(n) || n < 0 || n > 100)) return false;
  return selected.every(p => !('unit' in p) || p.unit !== 'm2' || Array.from({ length: counts[p.key] }, (_, i) => draft[`${p.key}_${i}`] ?? '').every(v => validNumber(v, Number.EPSILON, Number.MAX_SAFE_INTEGER)));
}
export function toggleExtra(value: string, option: string) { if (option === 'Yok') return value === 'Yok' ? '' : 'Yok'; const values = value.split('|').filter(v => v && v !== 'Yok'); return (values.includes(option) ? values.filter(v => v !== option) : [...values, option]).join('|'); }
export function canSchedule(id: ServiceId) { return id !== 'boiler'; }
export function serviceDate(offset: number, now = new Date()) { const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now); const part = (key: string) => Number(today.find(p => p.type === key)!.value); return new Date(Date.UTC(part('year'), part('month') - 1, part('day') + offset)).toISOString().slice(0, 10); }
export function validSchedule(id: ServiceId, mode: string, date: string, now = new Date()) { if (mode === 'immediate') return date === ''; if (!canSchedule(id) || mode !== 'scheduled' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false; return date >= serviceDate(1, now) && date <= serviceDate(7, now) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date; }
export const requestStates = ['searching', 'assigned', 'in_progress', 'completed', 'cancelled'] as const;
export const statusLabels = { searching: 'Usta Aranıyor', assigned: 'Usta Atandı', in_progress: 'Hizmet Devam Ediyor', completed: 'Hizmet Tamamlandı', cancelled: 'İptal Edildi', unknown: 'Durum doğrulanmadı' } as const;
export function mayShowCancel(request: RequestItem) { return ['searching', 'assigned'].includes(request.state) && request.cancellation.verified && request.cancellation.allowed; }
export function previewRequest(preview: boolean, state: unknown, category: unknown): RequestItem | null { const id = serviceId(category); if (!preview || !id || typeof state !== 'string' || !(requestStates as readonly string[]).includes(state)) return null; const typed = state as typeof requestStates[number]; return { id: 't122-ui-' + typed, title: serviceNames[id], category: id, state: typed, label: statusLabels[typed], date: null, location: null, cancellation: { verified: true, allowed: ['searching', 'assigned'].includes(typed) } }; }
