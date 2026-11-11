import React, { useId, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Stop, Rect, Path } from 'react-native-svg';
import { heroPalette as p, illustrationMetrics, type T124HeroKind } from './t124-hero-presentation';

const art: Record<T124HeroKind, number> = {
  headset: require('../assets/hero-t124-r1/headset.png'), profile: require('../assets/hero-t124-r1/profile-v2.png'), addresses: require('../assets/hero-t124-r1/addresses.png'),
  cards: require('../assets/hero-t124-r1/cards.png'), bell: require('../assets/hero-t124-r1/bell.png'), 'bell-settings': require('../assets/hero-t124-r1/bell-settings.png'), security: require('../assets/hero-t124-r1/security.png'),
  'support-actions': require('../assets/hero-t124-r1/support-actions-v2.png'), complaints: require('../assets/hero-t124-r1/complaints-v2.png'), 'complaint-new': require('../assets/hero-t124-r1/complaint-new.png'), 'complaint-detail': require('../assets/hero-t124-r1/complaint-detail.png'),
  suggestion: require('../assets/hero-t124-r1/suggestion-v2.png'), contact: require('../assets/hero-t124-r1/contact.png'), write: require('../assets/hero-t124-r1/write.png'), 'message-result': require('../assets/hero-t124-r1/message-result-v2.png'),
  extra: require('../assets/hero-t124-r1/extra-v2.png'), 'extra-detail': require('../assets/hero-t124-r1/extra-detail-v2.png'), 'extra-approve': require('../assets/hero-t124-r1/extra-approve.png'), 'extra-reject': require('../assets/hero-t124-r1/extra-reject-v2.png'),
  rating: require('../assets/hero-t124-r1/rating-v2.png'), completion: require('../assets/hero-t124-r1/completion.png'), incomplete: require('../assets/hero-t124-r1/incomplete.png'),
};
export const heroArtwork = art;

export function T124HeroBackground({ compact = false }: { compact?: boolean }) {
  const id = 't124' + useId().replace(/[^a-zA-Z0-9]/g, ''), [size,setSize] = useState({width:0,height:0});
  const ref = (name: string) => `url(#${id}${name})`;
  return <View testID="t124-hero-surface" pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({nativeEvent:{layout:{width,height}}})=>setSize(current=>current.width===width&&current.height===height?current:{width,height})}>
    {size.width > 0 && size.height > 0 ? <Svg testID="t124-hero-art" width={size.width} height={size.height} viewBox="0 0 428 340" preserveAspectRatio="none" aria-hidden={true}>
      <Defs><LinearGradient id={id+'navy'} x1="0%" y1="0%" x2="100%" y2="0%"><Stop offset="0" stopColor={p.blue.value}/><Stop offset=".5" stopColor={p.lightNavy.value}/><Stop offset="1" stopColor={p.navy.value}/></LinearGradient>
        <LinearGradient id={id+'shade'} x1="0%" y1="0%" x2="0%" y2="100%"><Stop offset="0" stopColor={p.deep.value} stopOpacity="0"/><Stop offset=".45" stopColor={p.deep.value} stopOpacity=".15"/><Stop offset="1" stopColor={p.deep.value} stopOpacity=".95"/></LinearGradient>
        <LinearGradient id={id+'copper'} x1="0%" y1="100%" x2="100%" y2="0%"><Stop offset="0" stopColor={p.copper.value}/><Stop offset=".65" stopColor={p.copperLight.value}/><Stop offset="1" stopColor={p.copper.value}/></LinearGradient></Defs>
      <Rect width="428" height="340" fill={ref('navy')}/><Rect width="428" height="340" fill={ref('shade')}/>
      {!compact ? <><Path d="M-12 326C108 350 239 342 327 292S413 235 446 206V340H-12Z" fill={ref('copper')} opacity=".55"/><Path d="M-12 326C121 347 245 337 336 294S415 259 446 252" fill="none" stroke={ref('copper')} strokeWidth="11" strokeOpacity=".14"/><Path d="M-12 326C121 347 245 337 336 294S415 259 446 252" fill="none" stroke={ref('copper')} strokeWidth="1.5"/></> : <Path d="M-10 338C126 306 221 351 438 267" fill="none" stroke={ref('copper')} strokeWidth="1.8" opacity=".75"/>}
    </Svg> : null}
  </View>;
}
export function HeroIllustration({kind,compact=false,safeTop=0,brandHeight=0,titleOnly=false}:{kind:T124HeroKind;compact?:boolean;safeTop?:number;brandHeight?:number;titleOnly?:boolean}) {
  const {width}=useWindowDimensions(),[height,setHeight]=useState(0),m=illustrationMetrics(width,height,compact,safeTop,brandHeight,titleOnly);
  return <View testID="t124-illustration-slot" pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill} onLayout={({nativeEvent:{layout}})=>setHeight(current=>current===layout.height?current:layout.height)}>{m.size>0?<Image testID={'t124-illustration-'+kind} source={art[kind]} contentFit="contain" accessible={false} cachePolicy="disk" style={{position:'absolute',right:m.right,bottom:m.bottom,width:m.size,height:m.size}}/>:null}</View>;
}
