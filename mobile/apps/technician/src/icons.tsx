import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { palette, visual } from './theme';

// One local outline family: 24-unit grid, 1.8-unit round stroke, no emoji,
// font glyphs, filled variants, raster icons or per-icon stroke overrides.
export const iconPaths = {
  home: 'm3 10 9-7 9 7M5 9v11a1 1 0 0 0 1 1h4v-7h4v7h4a1 1 0 0 0 1-1V9',
  offer: 'M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M9 2h6v4H9zM8 11h8M12 15v4M10 17h4',
  work: 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 7h18v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 11c5 3 13 3 18 0M10 12v3h4v-3',
  'work-check': 'M8 6V4h8v2M3 7h18v8M3 7v12a2 2 0 0 0 2 2h6M3 11c5 3 13 3 18 0m-7 8 3 3 5-6',
  calendar: 'M7 2v5M17 2v5M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 14h2M12 14h2M7 18h2M12 18h2',
  wallet: 'M20 8V5a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v11H6a3 3 0 0 1-3-3V6M20 12h-5v5h5M17 14.5h.01',
  payment: 'M3 8h18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 15h4M7 18h2',
  settings: 'm9.5 3 .5-1h4l.5 1 .5 2 2 1 2-.5 2 3.5-1.5 1.5v3L21 15l-2 3.5-2-.5-2 1-.5 2-.5 1h-4l-.5-1-.5-2-2-1-2 .5L3 15l1.5-1.5v-3L3 9l2-3.5 2 .5 2-1ZM15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  user: 'M16 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  bell: 'M18 8a6 6 0 0 0-12 0v5l-2 4h16l-2-4ZM10 21h4',
  document: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 12h8M8 16h5',
  expertise: 'M12 2 9 3 6 2 4 5 2 6l1 3-1 3 3 2 1 3 3-1 3 1 2-3 3-1-1-3 1-3-3-2-1-3-3 1ZM7 16l-1 6 5-3 5 3-1-6m-8-7 2 2 4-4',
  headset: 'M4 13v-1a8 8 0 0 1 16 0v1M4 12H3v7h4v-7ZM20 12h1v7h-4v-7ZM19 19c0 2-2 3-5 3h-2',
  message: 'M21 15a3 3 0 0 1-3 3H8l-5 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3ZM8 8h8M8 12h5',
  arrow: 'm9 5 7 7-7 7', back: 'm15 5-7 7 7 7',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  clock: 'M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0ZM12 7v5l3 2',
  star: 'm12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z',
  shield: 'm12 2 8 3v7c0 5-8 10-8 10S4 17 4 12V5Zm-4 10 3 3 5-6',
  tool: 'M14 3a7 7 0 0 0-8 8L2 17a3 3 0 0 0 5 5l6-6a7 7 0 0 0 8-8l-4 4-5-5Z',
  faucet: 'M4 13h16v5h-5v-2H9v4H4ZM8 13V9h8v4M12 9V4M8 4h8M19 21h.01',
  bolt: 'm13 2-9 12h7l-1 8 10-13h-8Z',
  water: 'M12 2c-2 4-7 9-7 13a7 7 0 0 0 14 0c0-4-5-9-7-13ZM9 15a3 3 0 0 0 3 3',
  check: 'm5 12 4 4L19 6', logout: 'M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M10 12h12l-5-5M22 12l-5 5',
  info: 'M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0ZM12 11v6M12 7h.01',
  alert: 'm12 3 10 18H2ZM12 9v5M12 18h.01',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v12H5ZM12 15v3',
  mail: 'M3 5h18v14H3ZM3 5l9 7 9-7',
  refresh: 'M20 8a8 8 0 0 0-14-3L3 8M3 3v5h5M4 16a8 8 0 0 0 14 3l3-3M21 21v-5h-5',
  hand: 'M8 12V5a1.5 1.5 0 0 1 3 0v7M11 11V3a1.5 1.5 0 0 1 3 0v9M14 11V5a1.5 1.5 0 0 1 3 0v8M17 12V9a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-4-6a1.5 1.5 0 0 1 2-2l2 2',
} as const;
export type IconName = keyof typeof iconPaths;
export function Icon({ name, size = visual.icon.normal, color = palette.navy }: { name: IconName; size?: number; color?: string }) {
  return <Svg testID={`corporate-icon-${name}`} width={size} height={size} viewBox={visual.icon.viewBox} fill="none" stroke={color} strokeWidth={visual.icon.stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}><Path d={iconPaths[name]} /></Svg>;
}
