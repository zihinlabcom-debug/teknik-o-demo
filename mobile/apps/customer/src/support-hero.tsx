import React, { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Stop, Rect, Path, Pattern, Circle } from 'react-native-svg';

// One continuous native SVG, including the status-bar region. Palette and
// lighting follow T117/T119; this is decorative artwork, never a logo redraw.
export function SupportHero({ compact = false }: { compact?: boolean }) {
  const id = 'support' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const ref = (name: string) => `url(#${id}${name})`;
  // Measure the complete host, including safe area and identity content. Native
  // SVG percentages on an auto-height absolute node can resolve to a partial frame.
  return <View testID="support-hero-surface" pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({ nativeEvent: { layout: { width, height } } }) => setSize(current => current.width === width && current.height === height ? current : { width, height })}>
    {size.width > 0 && size.height > 0 ? <Svg testID="support-hero-art" width={size.width} height={size.height} viewBox="0 0 428 340" preserveAspectRatio="none" pointerEvents="none" aria-hidden={true}>
    <Defs>
      <LinearGradient id={id + 'navy'} x1="0%" y1="0%" x2="80%" y2="100%"><Stop offset="0" stopColor="#3A607D" /><Stop offset=".46" stopColor="#244C68" /><Stop offset="1" stopColor="#052B43" /></LinearGradient>
      <RadialGradient id={id + 'light'} cx="38%" cy="18%" rx="66%" ry="52%"><Stop offset="0" stopColor="#B3C5D0" stopOpacity={compact ? .22 : .7} /><Stop offset=".5" stopColor="#8BA7B9" stopOpacity={compact ? .12 : .38} /><Stop offset="1" stopColor="#3A607D" stopOpacity="0" /></RadialGradient>
      <LinearGradient id={id + 'copper'} x1="0%" y1="100%" x2="100%" y2="0%"><Stop offset="0" stopColor="#8C5B39" /><Stop offset=".4" stopColor="#CA7940" /><Stop offset=".65" stopColor="#F4A65C" /><Stop offset=".81" stopColor="#FFF1D6" /><Stop offset="1" stopColor="#CA7940" /></LinearGradient>
      <RadialGradient id={id + 'warm'} cx="100%" cy="88%" rx="60%" ry="48%"><Stop offset="0" stopColor="#E99A51" stopOpacity=".37" /><Stop offset="1" stopColor="#E99A51" stopOpacity="0" /></RadialGradient>
      <Pattern id={id + 'dots'} width="6" height="6" patternUnits="userSpaceOnUse"><Circle cx="1" cy="1" r=".55" fill="#A3C4D4" fillOpacity=".25" /></Pattern>
    </Defs>
    <Rect width="428" height="340" fill={ref('navy')} />
    <Rect width="428" height="340" fill={ref('light')} />
    <Rect width="428" height="340" fill={ref('warm')} />
    <Path d="M-20 12C93-28 121 96 243 36S366 15 448-6V32C321 14 295 102 185 73S59 13-20 37Z" fill={ref('dots')} opacity=".48" />
    <Path d="M-20 130C78 83 173 185 272 133S380 73 448 110M-20 160C99 121 153 200 284 154" fill="none" stroke="#A3C4D4" strokeWidth=".6" strokeOpacity=".1" />
    {!compact && <>
      <Path d="M-12 326C108 350 239 342 327 292S413 235 446 206V340H-12Z" fill={ref('copper')} opacity=".65" />
      <Path d="M-12 326C121 347 245 337 336 294S415 259 446 252" fill="none" stroke={ref('copper')} strokeWidth="11" strokeOpacity=".14" />
      <Path d="M-12 326C121 347 245 337 336 294S415 259 446 252" fill="none" stroke={ref('copper')} strokeWidth="1.5" />
      <Path d="M149 338C259 333 322 312 366 275S420 208 446 181" fill="none" stroke={ref('copper')} strokeWidth=".65" strokeOpacity=".5" />
    </>}
    {compact && <Path d="M-10 338C126 306 221 351 438 267" fill="none" stroke={ref('copper')} strokeWidth="1.8" opacity=".75" />}
  </Svg> : null}</View>;
}
