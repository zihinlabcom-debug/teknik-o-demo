// Technician presentation tokens, aligned to the approved customer design.tsx
// and t124-hero-presentation.ts. No shared/customer source is modified.
// Interior samples from the canonical Pey wordmark; see R5 copper report.
export const brandCopper = { shadow: '#A24107', base: '#C4560D', light: '#EE791E' } as const;
export const palette = {
  navy: '#001F41', mid: '#12375D', lightNavy: '#2B5177', blue: '#207CC4',
  copper: brandCopper.base, lightCopper: brandCopper.light, copperText: brandCopper.shadow,
  ink: '#142C43', muted: '#586A7C', canvas: '#F5F7FA', line: '#DFE5EC',
  pale: '#FBEFE6', bluePale: '#EDF3F8', green: '#167346', red: '#B62C36', white: '#FFFFFF',
} as const;
export const visual = {
  radius: { card: 22, control: 16, tile: 14, hero: 24 },
  space: { section: 18, card: 18, row: 14, gap: 12 },
  type: { title: 20, titleLine: 28, body: 14, bodyLine: 22, label: 12, meta: 11 },
  shadow: '0px 4px 16px rgba(8,43,76,0.045)',
  icon: { stroke: 1.8, viewBox: '0 0 24 24', small: 16, normal: 24, navigation: 24, state: 30 },
} as const;
