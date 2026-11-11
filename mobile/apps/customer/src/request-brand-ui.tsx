import React, { useCallback, useEffect, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { useCustomer } from './context';
import { Card, CircleButton, Icon, PreviewRibbon, c, go, s } from './design';
import { states, type RequestItem } from './model';
import { screenMounted } from './performance';
import { SupportHero } from './support-hero';
import { CompactHero } from './compact-hero';
import { compactHeroKind } from './compact-hero-presentation';
import { T124HeroBackground, HeroIllustration } from './t124-hero';
import { heroForTitle, heroTitleFont, type T124HeroKind } from './t124-hero-presentation';

// Legacy request/cancel render stays intact; only named T124 heroes opt in.
export function RequestBrandPage({ title, subtitle, compact = false, scroll = true, children, heroKind = heroForTitle(title) ?? compactHeroKind(title) }: { heroKind?: T124HeroKind; title: string; subtitle?: string; compact?: boolean; scroll?: boolean; children: ReactNode }) {
  const data = useCustomer(), inset = useSafeAreaInsets(), { width } = useWindowDimensions(), scale = Math.min(width / 390, 1.1);
  useEffect(() => { screenMounted(title); }, [title]);
  useFocusEffect(useCallback(() => { const bar = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null; return () => { if (bar) StatusBar.popStackEntry(bar); }; }, []));
  return <View testID="request-brand-page" style={s.page}>
    <View testID="request-brand-hero"><CompactHero title={title} subtitle={subtitle} kind={heroKind} onBack={compact ? () => router.canGoBack() ? router.back() : router.replace('/anasayfa') : undefined} onBell={!compact ? () => go('notifications') : undefined} /></View>
    {data.preview && <PreviewRibbon />}
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>{scroll ? <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="never">{children}<View style={{ height: 12 }} /></ScrollView> : <View style={[s.flex, { paddingTop: 18 }]}>{children}</View>}</KeyboardAvoidingView>
  </View>;
}
export function cancellationStatus(request?: RequestItem) { return request ? states[request.state]?.label ?? states.unknown.label : states.unknown.label; }
export function CancelRequestSummary({ request }: { request?: RequestItem }) {
  return <Card><View style={s.row}><View style={s.iconTile}><Icon name="tool" color={c.copperText} /></View><View style={s.flex}><Text style={s.menuLabel}>{request?.title ?? 'Hizmet bilgisi bekleniyor'}</Text><Text testID="cancel-status-label" style={s.caption}>{cancellationStatus(request)}</Text></View></View>{request?.date ? <Text style={s.caption}>{request.date}</Text> : null}</Card>;
}
const l = StyleSheet.create({ hero: { paddingHorizontal: 22, paddingBottom: 32, overflow: 'hidden', borderBottomLeftRadius: 30, borderBottomRightRadius: 30, minHeight: 208, backgroundColor: '#244C68' }, compact: { minHeight: 136, paddingBottom: 22, borderBottomLeftRadius: 25, borderBottomRightRadius: 25 }, row: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandSlot: { flex: 1 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 5 }, edge: { width: 44 }, compactTitle: { fontSize: 22, textAlign: 'center', marginTop: 16 } });
