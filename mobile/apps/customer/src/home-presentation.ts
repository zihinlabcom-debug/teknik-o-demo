import type { Category, CategoryId } from './model';

export type HomeTile = { key: 'boiler' | 'painting' | 'cleaning' | 'sofa' | 'carpet' | 'moving' | 'towing' | 'tire'; label: string; category?: CategoryId };
export const homeTiles: readonly HomeTile[] = [
  { key: 'boiler', label: 'Kombi', category: 'boiler' }, { key: 'painting', label: 'Boya-Badana', category: 'painting' },
  { key: 'cleaning', label: 'Temizlik', category: 'cleaning' }, { key: 'sofa', label: 'Koltuk\nYıkama', category: 'sofa_cleaning' },
  { key: 'carpet', label: 'Halı\nYıkama', category: 'carpet_cleaning' }, { key: 'moving', label: 'Nakliye', category: 'moving' },
  { key: 'towing', label: 'Oto\nKurtarıcı' }, { key: 'tire', label: 'Oto Lastik' },
];
// Navigation presentation only. Availability still comes exclusively from the existing server data.
export function homeDestination(tile: HomeTile, categories: readonly Category[]): 'service' | 'soon' {
  // Moving has no implemented online flow, even if a malformed catalog enables it.
  if (tile.category === 'moving') return 'soon';
  return tile.category && categories.some(category => category.id === tile.category && category.available) ? 'service' : 'soon';
}
export function homeGridMetrics(width: number, fontScale = 1) {
  if (!Number.isFinite(width) || width < 280 || !Number.isFinite(fontScale) || fontScale <= 0) throw Error('invalid_home_dimensions');
  const tileWidth = (width - 32 - 24) / 4;
  return { columns: 4, tileWidth, tileHeight: Math.round(tileWidth * 1.56 + Math.max(0, fontScale - 1) * 34), labelSize: width < 360 ? 11.5 : 13, labelLineHeight: width < 360 ? 15 : 17 };
}
