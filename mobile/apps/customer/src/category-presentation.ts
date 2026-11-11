import type { Category, CategoryId } from './model';
import { homeDestination, homeTiles, type HomeTile } from './home-presentation';

export type CategorySort = 'catalog' | 'az' | 'za';
export type CategoryPhotoKey = HomeTile['key'] | 'electrical' | 'plumbing' | 'climate' | 'furniture';
type Definition = { key: string; name: string; categoryId?: CategoryId; homeKey?: HomeTile['key']; photo?: CategoryPhotoKey };
// Display-only planned entries from the approved reference. No API/category IDs are invented.
export const categoryDefinitions: readonly Definition[] = [
  { key: 'boiler', name: 'Kombi Servisi', categoryId: 'boiler', homeKey: 'boiler', photo: 'boiler' },
  { key: 'electrical', name: 'Elektrik', photo: 'electrical' },
  { key: 'plumbing', name: 'Su Tesisatı', photo: 'plumbing' },
  { key: 'cleaning', name: 'Temizlik', categoryId: 'cleaning', homeKey: 'cleaning', photo: 'cleaning' },
  { key: 'painting', name: 'Boya Badana', categoryId: 'painting', homeKey: 'painting', photo: 'painting' },
  { key: 'climate', name: 'Klima Servisi', photo: 'climate' },
  { key: 'sofa', name: 'Koltuk Yıkama', categoryId: 'sofa_cleaning', homeKey: 'sofa', photo: 'sofa' },
  { key: 'carpet', name: 'Halı Yıkama', categoryId: 'carpet_cleaning', homeKey: 'carpet', photo: 'carpet' },
  { key: 'moving', name: 'Nakliye Taşımacılık', categoryId: 'moving', homeKey: 'moving', photo: 'moving' },
  { key: 'furniture', name: 'Mobilya Montaj', photo: 'furniture' },
  { key: 'towing', name: 'Oto Kurtarıcı', homeKey: 'towing', photo: 'towing' },
  { key: 'tire', name: 'Oto Lastik', homeKey: 'tire', photo: 'tire' },
];
export type CategoryRow = Definition & { available: boolean; catalogOrder: number; referenceOrder: number; searchNames: string[] };
export const categoryFilterSupport = Object.freeze({ homeWorkplace: false, popularity: false });
export function categorySearchKey(value: string) { return value.trim().toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i'); }
export function categoryRows(categories: readonly Category[], query = '', sort: CategorySort = 'catalog'): CategoryRow[] {
  const search = categorySearchKey(query);
  return categoryDefinitions.map((definition, referenceOrder) => {
    const tile = homeTiles.find(tile => tile.key === definition.homeKey);
    const index = categories.findIndex(category => category.id === definition.categoryId);
    const source = index >= 0 ? categories[index] : undefined;
    return { ...definition, available: !!tile && homeDestination(tile, categories) === 'service', catalogOrder: index < 0 ? Number.MAX_SAFE_INTEGER : index, referenceOrder, searchNames: [definition.name, ...(source ? [source.name] : [])] };
  }).filter(row => row.searchNames.some(name => categorySearchKey(name).includes(search)))
    .sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1;
      if (sort !== 'catalog') return a.name.localeCompare(b.name, 'tr') * (sort === 'az' ? 1 : -1);
      return a.available ? a.catalogOrder - b.catalogOrder : a.referenceOrder - b.referenceOrder;
    });
}
export function categoryRoute(row: CategoryRow): { screen: 'service' | 'soon'; params: Record<string, string> } {
  const service = row.available && row.categoryId && row.categoryId !== 'moving';
  return { screen: service ? 'service' : 'soon', params: row.categoryId ? { category: row.categoryId } : {} };
}
