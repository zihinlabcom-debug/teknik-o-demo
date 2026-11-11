import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export function AuthArtwork({ kind, size = 124 }: { kind: 'mail' | 'lock' | 'shield'; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 140 140" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
    <Circle cx={70} cy={70} r={62} fill="#FCF1E5" />
    {kind === 'mail' ? <>
      <Rect x={24} y={40} width={92} height={64} rx={10} stroke="#D76A16" strokeWidth={5} fill="white" />
      <Path d="m27 45 43 32 43-32M20 67H9M19 80H5M45 25l-5-8M70 23V12M95 25l5-8" stroke="#ED8426" strokeWidth={5} />
    </> : kind === 'lock' ? <>
      <Path d="M44 61V42a26 26 0 0 1 52 0v19" stroke="#082B4C" strokeWidth={12} />
      <Rect x={31} y={57} width={78} height={61} rx={12} fill="#082B4C" />
      <Circle cx={70} cy={81} r={8} fill="white" /><Path d="M70 85v13" stroke="white" strokeWidth={7} />
      <Path d="M118 73a27 27 0 1 0 7 30M118 73v17h-17" stroke="#EF8420" strokeWidth={7} />
    </> : <>
      <Path d="m70 20 39 16v27c0 31-39 56-39 56S31 94 31 63V36Z" fill="#082B4C" stroke="#D18442" strokeWidth={4} />
      <Path d="M70 49v27M70 90v1" stroke="white" strokeWidth={7} />
    </>}
  </Svg>;
}
