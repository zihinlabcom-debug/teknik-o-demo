export function onboardingLayout(width: number, height: number, top: number, bottom: number, fontScale: number, step: number) {
  const scale = Math.min(width / 390, 1.15);
  const available = height - top - bottom;
  const header = (10 + 46 * 1.7 + 166 * 1.2 / 3 + 6 + 30) * scale;
  const title = 2 * 34 * scale * fontScale + 14 * scale;
  // Budget one extra body line on small screens. Text still lays out naturally and can scroll at large font sizes.
  const bodyLines = width < 360 ? 4 : 3;
  const body = bodyLines * 24 * scale * fontScale + 10 * scale;
  const categories = step === 1 ? 64 * scale * Math.max(1, fontScale) : 0;
  const footer = step === 1 ? 50 : 2 * Math.max(48 * scale, 44) + 8;
  const reserved = header + title + body + categories + footer + 30 + 12;
  return {
    scale, available, symbol: 46 * 1.7 * scale, wordmarkWidth: 166 * 1.2 * scale,
    wordmarkHeight: 166 * 1.2 / 3 * scale,
    illustrationHeight: Math.max(100 * scale, Math.min(width * (step === 1 ? 2 / 3 : .73), available - reserved)),
  };
}
