import React, { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { heroPalette as p } from './t124-hero-presentation';

export type AuthHeroTheme = 'login' | 'register' | 'verify' | 'recover' | 'email-sent' | 'new-password' | 'password-changed';
export function AuthHero({ width, height, top, theme }: { width: number; height: number; top: number; theme: AuthHeroTheme }) {
  const prefix = 'authHero' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = (name: string) => `url(#${prefix}${name})`;
  const scale = Math.min(width / 390, 1.1), center = (width - 390 * scale) / 2;
  const wave = 'M-20 137C46 99 86 141 169 130S302 139 410 83';
  return <Svg testID={`auth-hero-${theme}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden={true}>
    <Defs>
      <LinearGradient id={prefix + 'navy'} x1="0%" y1="0%" x2="90%" y2="100%"><Stop offset="0" stopColor={p.blue.value} /><Stop offset=".52" stopColor={p.lightNavy.value} /><Stop offset="1" stopColor={p.deep.value} /></LinearGradient>
      <RadialGradient id={prefix + 'brandLight'} cx="45%" cy="70%" rx="57%" ry="54%"><Stop offset="0" stopColor={p.lightNavy.value} stopOpacity=".72" /><Stop offset=".48" stopColor={p.blue.value} stopOpacity=".4" /><Stop offset="1" stopColor={p.navy.value} stopOpacity="0" /></RadialGradient>
      <LinearGradient id={prefix + 'copper'} x1="0%" y1="0%" x2="100%" y2="0%"><Stop offset="0" stopColor={p.copper.value} /><Stop offset=".25" stopColor={p.copperLight.value} /><Stop offset=".48" stopColor="#FFF1D6" /><Stop offset=".65" stopColor={p.copper.value} /><Stop offset="1" stopColor={p.copperLight.value} /></LinearGradient>
      <LinearGradient id={prefix + 'metal'} x1="0%" y1="0%" x2="90%" y2="100%"><Stop offset="0" stopColor="#EEE5D6" /><Stop offset=".35" stopColor="#899FA9" /><Stop offset=".6" stopColor="#D7B28A" /><Stop offset="1" stopColor="#795C49" /></LinearGradient>
      <RadialGradient id={prefix + 'warm'}><Stop offset="0" stopColor="#E99A51" stopOpacity=".24" /><Stop offset="1" stopColor="#E99A51" stopOpacity="0" /></RadialGradient>
      <Pattern id={prefix + 'dots'} width={5} height={5} patternUnits="userSpaceOnUse"><Circle cx={1.5} cy={1.5} r={.55} fill="#A3C4D4" fillOpacity={.26} /></Pattern>
    </Defs>
    <Rect width={width} height={height} fill="white" />
    <Rect width={width} height={top + 385 * scale} fill={ref('navy')} />
    <G transform={`translate(${center} ${top}) scale(${scale})`}>
      <Rect x={0} y={-70} width={390} height={240} fill={ref('brandLight')} />
      <Path d="M-20-12C81-21 91 73 216 21S342-13 415 7V27C309 3 283 91 167 58S61 2-20 22Z" fill={ref('dots')} opacity={.7} />
      <Path d="M-20 116C63 84 107 159 225 143S331 86 414 94V121C308 114 303 186 178 168S46 116-20 146Z" fill={ref('dots')} opacity={.55} />
      <Path d="M-20 38C92 54 116-8 226-12M-20 100C91 42 130 57 211 18" stroke="#6E96AB" strokeWidth={.6} strokeOpacity={.13} fill="none" />
      <Path d={wave} fill="none" stroke="#F2A460" strokeWidth={20} strokeOpacity={.035} />
      <Path d={wave} fill="none" stroke="#F2A460" strokeWidth={7} strokeOpacity={.1} />
      <Path d={wave} fill="none" stroke={ref('copper')} strokeWidth={1.15} />
      <Path d="M-12 51C52 35 79 5 142-4" fill="none" stroke={ref('copper')} strokeWidth={.8} strokeOpacity={.7} />
      <Ellipse cx={321} cy={47} rx={73} ry={60} fill={ref('warm')} />
      <G transform="translate(268 2) scale(.85)" stroke={ref('metal')} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="#05283D" fillOpacity={.25}>
        {theme === 'register' ? <><Path d="m42 3 34 12v27c0 25-34 46-34 46S8 67 8 42V15Z" /><Path d="m42 7 30 11v24c0 21-30 42-30 42S12 63 12 42V18Z" strokeWidth={.7} opacity={.45} /><Circle cx={42} cy={33} r={10} /><Path d="M23 66V59c0-19 38-19 38 0v7Z" /></> : theme === 'verify' || theme === 'email-sent' ? <>
          <Rect x={2} y={9} width={76} height={50} rx={4} /><Path d="m5 13 35 26 35-26M5 56l24-20M75 56 51 36" />
          {theme === 'verify' ? <><Circle cx={70} cy={57} r={15} fill="#133347" fillOpacity={.9} /><Path d="m63 57 5 5 10-12" /></> : <><Path d="m70 42 17 6v13c0 12-17 22-17 22S53 73 53 61V48Z" fill="#133347" fillOpacity={.9} /><Path d="M70 53v12" /></>}
        </> : theme === 'password-changed' ? <><Circle cx={43} cy={43} r={41} strokeWidth={.5} opacity={.45} /><Path d="m43 5 30 12v26c0 24-30 43-30 43S13 67 13 43V17Z" /><Path d="M43 29v22M43 63v1" strokeWidth={3} /></> : theme === 'login' ? <>
          <Path d="M22 33V20a18 18 0 0 1 36 0v13M27 33V20a13 13 0 0 1 26 0v13" /><Rect x={14} y={32} width={52} height={43} rx={7} /><Path d="M40 46a5 5 0 0 0-3 9l-1 10h8l-1-10a5 5 0 0 0-3-9Z" />
        </> : <>
          <Path d="M38 30V16a13 13 0 0 1 26 0v14M42 30V16a9 9 0 0 1 18 0v14" />
          <Rect x={7} y={29} width={76} height={31} rx={9} fillOpacity={.55} />
          {[22, 39, 56, 73].map(x => <G key={x} strokeWidth={1.4}><Path d={`M${x} 38v12m-5-9 10 6m-10 0 10-6`} /></G>)}
          {theme === 'new-password' && <Path d="M16 69h55" opacity={.4} strokeWidth={.8} />}
        </>}
      </G>
    </G>
  </Svg>;
}
