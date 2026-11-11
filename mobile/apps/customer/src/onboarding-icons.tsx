import React from 'react';
import Svg, { Path, Rect, Circle } from 'react-native-svg';

export const onboardingCategories = ['Temizlik', 'Boya', 'Kombi', 'Nakliye', 'Ve Daha\nFazlası'];
const paths = [
  'm21 5-7 14M10 17l8 4-6 9-9-4zM7 24l7 3M10 21 7 28',
  'M5 5h18v10H5zM23 10h4v10H16v9h-4v-9',
  'M8 4h16v24H8zM11 8h10M13 25h6M16 12c0 4-5 4-4 8 1 4 8 3 8-1 0-3-3-4-4-7Z',
  'M3 8h17v15H3zM20 13h5l5 6v4H20M7 23a3 3 0 1 0 0 6 3 3 0 0 0 0-6M25 23a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
];
export function OnboardingCategoryIcon({ index, size }: { index: number; size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 40 40" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
    <Rect x={1} y={1} width={38} height={38} rx={11} fill="#F9EEE3" stroke="#EACBAE" strokeWidth={1} />
    {index < 4 ? <Path d={paths[index]} transform="translate(4 3)" stroke="#082B4C" strokeWidth={1.65} /> : <>{[12, 20, 28].map(x => <Circle key={x} cx={x} cy={20} r={2} fill="#082B4C" />)}</>}
    <Path d={index === 0 ? 'm27 7-5 10' : index === 1 ? 'M11 9h14v4H11' : index === 2 ? 'M20 17v6' : index === 3 ? 'M9 15h9' : 'M15 29h10'} stroke="#CA7335" strokeWidth={2.2} />
  </Svg>;
}
