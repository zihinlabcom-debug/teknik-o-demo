import {useRequestStatus} from './use-request-status';
import React, { useCallback } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, PreviewRibbon } from './design';
import { useCustomer } from './context';
import { T124HeroBackground } from './t124-hero';
import { heroPalette as p } from './t124-hero-presentation';
import { statusContent, statusDestination, statusRetryAvailable, type StatusRoute } from './status-presentation';

const illustrations: Record<StatusRoute, number> = {
  offline: require('../assets/status-t125-r1/offline.png'), unavailable: require('../assets/status-t125-r1/unavailable.png'),
  failed: require('../assets/status-t125-r1/failed.png'), expired: require('../assets/status-t125-r1/expired.png'),
  empty: require('../assets/status-t125-r1/empty.png'), 'no-provider': require('../assets/status-t125-r1/no-provider.png'),
  'no-results': require('../assets/status-t125-r1/no-results.png'), review: require('../assets/status-t125-r1/review.png'),
};
export function StatusScreen({ screen,id }: { screen: StatusRoute;id?:string }) {
  const data = useCustomer(), inset = useSafeAreaInsets(), { width } = useWindowDimensions(), verified=useRequestStatus(screen,id),content = {...statusContent[screen],...verified.override};
  const expired = screen === 'expired', artWidth = Math.min(width - 32, 360);
  useFocusEffect(useCallback(() => {
    const bar = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null;
    return () => { if (bar) StatusBar.popStackEntry(bar); };
  }, []));
  return <View testID={`status-screen-${screen}`} style={styles.screen}>
    <View testID="status-hero" style={[styles.hero, { paddingTop: inset.top + 8 }]}>
      <T124HeroBackground compact />
      <View style={styles.headerRow}><Pressable accessibilityRole="button" accessibilityLabel="Geri" onPress={() => router.canGoBack() ? router.back() : router.replace('/anasayfa')} style={styles.back}><Icon name="back" color="white" /></Pressable><Text testID="status-hero-title" accessibilityRole="header" style={[styles.headerTitle, { fontSize: width < 360 ? 18 : 21 }]}>{content.title}</Text></View>
      <Svg pointerEvents="none" width={width} height={29} viewBox="0 0 428 29" preserveAspectRatio="none" style={styles.wave} aria-hidden={true}><Path d="M0 8C125 65 285-31 428 3V29H0Z" fill={p.copperLight.value} /><Path d="M0 13C125 66 290-27 428 13V29H0Z" fill={p.copper.value} /><Path d="M0 17C125 65 292-20 428 21V29H0Z" fill="#F4F8FD" /></Svg>
    </View>
    {data.preview ? <PreviewRibbon /> : null}
    <ScrollView testID="status-scroll" contentInsetAdjustmentBehavior="never" contentContainerStyle={[styles.body, { paddingBottom: Math.max(28, inset.bottom + 16) }]}>
      <Image testID="status-body-illustration" source={illustrations[screen]} contentFit="contain" accessible={false} style={{ width: artWidth, height: Math.min(250, artWidth * .72), alignSelf: 'center' }} />
      <Text accessibilityRole="header" style={styles.title}>{content.title}</Text>
      <Text style={styles.detail}>{content.detail}</Text>
      <View style={styles.actions}>
        {verified.canRefresh?<><Pressable testID="status-read-refresh" accessibilityRole="button" accessibilityLabel="Güncel Durumu Sorgula" onPress={verified.refresh} style={[styles.button,styles.secondary]}><Text style={styles.buttonText}>Güncel Durumu Sorgula</Text></Pressable><Text style={styles.retryNote}>Yalnız mevcut kayıtlar okunur. Bekleyen işlemler yeniden gönderilmez.</Text></>:content.retry ? <><Pressable testID="status-retry" accessibilityRole="button" accessibilityLabel="Tekrar Dene" accessibilityState={{ disabled: !statusRetryAvailable }} disabled={!statusRetryAvailable} style={[styles.button, screen === 'offline' ? styles.outline : styles.disabled]}><Text style={[styles.buttonText, screen === 'offline' && styles.navyText]}>Tekrar Dene</Text></Pressable><Text style={styles.retryNote}>Güvenli tekrar deneme henüz kullanılamıyor. Bekleyen işlemler yeniden gönderilmez.</Text></> : null}
        <Pressable testID="status-destination" accessibilityRole="button" accessibilityLabel={expired ? 'Giriş Yap' : 'Kategorilere Dön'} onPress={() => router.navigate(statusDestination(screen))} style={[styles.button, content.retry && styles.secondary]}>
          {!content.retry ? <LinearGradient pointerEvents="none" colors={expired ? [p.copperLight.value, '#CF620D'] : [p.blue.value, p.deep.value]} style={[StyleSheet.absoluteFill, styles.buttonGradient]} /> : null}
          {!content.retry ? <Icon name={expired ? 'logout' : 'grid'} color="white" size={21} /> : null}<Text style={[styles.buttonText, content.retry && styles.navyText]}>{expired ? 'Giriş Yap' : 'Kategorilere Dön'}</Text>
        </Pressable>
      </View>
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F8FD' }, hero: { backgroundColor: '#12375D', paddingBottom: 30, overflow: 'hidden', flexShrink: 0 },
  headerRow: { minHeight: 76, flexDirection: 'row', gap: 4, paddingHorizontal: 16, alignItems: 'center' }, back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, headerTitle: { color: 'white', fontWeight: '700', flex: 1, minWidth: 0, paddingRight: 8 }, wave: { position: 'absolute', bottom: -1, left: 0 },
  body: { paddingTop: 24, paddingHorizontal: 24, flexGrow: 1, alignItems: 'stretch' }, title: { color: '#001F41', textAlign: 'center', fontSize: 25, lineHeight: 32, fontWeight: '800', marginTop: 20 }, detail: { color: '#344F70', textAlign: 'center', fontSize: 16, lineHeight: 24, marginTop: 18 },
  actions: { gap: 12, marginTop: 42, marginBottom: 24 }, button: { minHeight: 54, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 13, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, buttonGradient: { borderRadius: 18 }, buttonText: { fontWeight: '700', color: 'white', fontSize: 16, textAlign: 'center' }, navyText: { color: '#001F41' }, secondary: { backgroundColor: '#E7EEF6' }, outline: { backgroundColor: '#F9FBFF', borderWidth: 1, borderColor: '#AFC3DC', opacity: .65 }, disabled: { backgroundColor: '#526F8D', opacity: .65 }, retryNote: { fontSize: 12, lineHeight: 18, color: '#526781', textAlign: 'center' },
});
