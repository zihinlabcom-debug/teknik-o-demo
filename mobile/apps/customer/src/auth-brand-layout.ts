export function authBrandLayout(width: number, compact: boolean) {
  const scale = Math.min(width / 390, 1.1);
  const slot = (compact ? 48 : 58) * scale;
  return { scale, slot, symbol: slot * 1.5, left: -slot * .25, top: -9 * scale, wordmarkWidth: 180 * scale, wordmarkHeight: 60 * scale };
}
