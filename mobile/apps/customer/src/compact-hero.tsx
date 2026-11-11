import React, { useCallback, type ReactNode } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, StatusBar, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Icon } from './design';
import { T124HeroBackground, heroArtwork } from './t124-hero';
import { homePhotos } from './assets';
import { compactHeroKind, compactHeroMetrics, type HeroPhoto } from './compact-hero-presentation';
import type { T124HeroKind } from './t124-hero-presentation';

// Presentation only. Callers keep ownership of navigation and preview semantics.
// No brand imports, auth/session decisions, API transport or persistent writes.
export function CompactHero({title,subtitle,kind=compactHeroKind(title),photo,artSource,onBack,onBell,notice,bottomSpace=0,showIllustration=true}:{
  title:string;subtitle?:string;kind?:T124HeroKind;photo?:HeroPhoto;artSource?:number;onBack?:()=>void;onBell?:()=>void;notice?:ReactNode;bottomSpace?:number;showIllustration?:boolean;
}) {
  const inset=useSafeAreaInsets(),{width}=useWindowDimensions(),m=compactHeroMetrics(width,title);
  useFocusEffect(useCallback(()=>{const bar=Platform.OS==='ios'?StatusBar.pushStackEntry({barStyle:'light-content'}):null;return()=>{if(bar)StatusBar.popStackEntry(bar)}},[]));
  return <View testID="compact-hero" style={[l.hero,{paddingTop:inset.top+8,paddingBottom:16+bottomSpace,paddingHorizontal:m.padding}]}>
    <T124HeroBackground compact />
    <View testID="compact-hero-content" style={[l.row,{minHeight:m.rowMinHeight,gap:m.gap}]}>
      {onBack?<Pressable testID="compact-hero-back" accessibilityRole="button" accessibilityLabel="Geri" onPress={onBack} style={l.control}><Icon name="back" color="white" /></Pressable>:null}
      <View style={l.copy}><Text testID="compact-hero-title" accessibilityRole="header" style={[l.title,{fontSize:m.titleSize,lineHeight:m.titleLine}]}>{title}</Text>{subtitle?<Text style={l.subtitle}>{subtitle}</Text>:null}</View>
      {showIllustration ? <Image testID="compact-hero-illustration" source={artSource ?? (photo?homePhotos[photo]:heroArtwork[kind])} contentFit="contain" accessible={false} cachePolicy="disk" style={{width:m.artwork,height:m.artwork,flexShrink:0}} /> : null}
      {onBell?<Pressable testID="compact-hero-bell" accessibilityRole="button" accessibilityLabel="Bildirimler" onPress={onBell} style={l.control}><Icon name="bell" color="white" size={24}/></Pressable>:null}
    </View>
    {notice?<View testID="compact-hero-notice" style={{marginTop:4}}>{notice}</View>:null}
  </View>;
}
const l=StyleSheet.create({hero:{position:'relative',overflow:'hidden',backgroundColor:'#12375D',borderBottomLeftRadius:24,borderBottomRightRadius:24,flexShrink:0},row:{flexDirection:'row',alignItems:'center'},copy:{flex:1,minWidth:0,gap:4},title:{fontWeight:'700',letterSpacing:-.5,color:'white'},subtitle:{fontSize:12,lineHeight:17,color:'#EDF3F7'},control:{width:44,height:44,flexShrink:0,alignItems:'center',justifyContent:'center'}});
