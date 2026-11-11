import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { Icon, c } from './design';

// Supplementary account icons only; shared icons and brand assets are untouched.
const paths: Record<string, string> = {
  phone: 'm4 3 4-1 3 6-3 2c1 3 3 5 6 6l2-3 6 3-1 4c-1 5-8 1-13-4S0 4 4 3Z',
  briefcase: 'M8 7V3h8v4M3 7h18v14H3zM3 11c5 4 13 4 18 0M10 12h4v4h-4z',
  tag: 'M3 3h8l10 10-8 8L3 11ZM7 7h.01',
};
export function SupportIcon({ name, size = 30, color = c.copper }: { name: string; size?: number; color?: string }) {
  if (!paths[name]) return <Icon name={name} size={size} color={color} />;
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}><Path d={paths[name]} /></Svg>;
}
