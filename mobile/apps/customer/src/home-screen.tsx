import React, { memo, useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TextInput, Pressable, StyleSheet, useWindowDimensions, Platform, StatusBar } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Icon, Notice, Busy, c, go } from './design';
import { homePhotos, homeHeroScene, homeBrandSymbol, homeBrandWordmark } from './assets';
import { useCustomer } from './context';
import { screenMounted } from './performance';
import { homeTiles, homeDestination, homeGridMetrics, type HomeTile } from './home-presentation';

export function HomeScreen() {
  const data = useCustomer(), insets = useSafeAreaInsets(), { width, fontScale } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const heroScale = width / 390;
  const extraTextHeight = Math.max(0, fontScale - 1) * 60;
  const scenePixelScale = (width * 1312 / 1199 + extraTextHeight) / 1312;
  // The current session has no customer name. Never invent one or display a placeholder.
  const customerName = 'customerName' in data && typeof data.customerName === 'string'
    ? data.customerName.trim().split(/\s+/)[0] : '';
  const greeting = customerName ? `Merhaba ${customerName} 👋` : 'Merhaba 👋';
  const { tileWidth, tileHeight, labelSize, labelLineHeight } = homeGridMetrics(width, fontScale);
  const tiles = homeTiles.filter(tile => tile.label.replace('\n', ' ').toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')));
  const recent = data.requests[0];
  useEffect(() => { screenMounted('Ana Sayfa R2'); }, []);
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'ios') return;
    const entry = StatusBar.pushStackEntry({ barStyle: 'light-content' });
    return () => StatusBar.popStackEntry(entry);
  }, []));
  function openTile(tile: HomeTile) {
    const destination = homeDestination(tile, data.categories);
    go(destination, tile.category ? { category: tile.category } : {});
  }
  return <View style={styles.screen}>
    <ScrollView contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View testID="home-hero" style={[styles.hero, { height: insets.top + Math.round(325 * heroScale) + extraTextHeight }]}>
        {/* One continuous backdrop. Its extended top is cropped; original scene coordinates stay inset-aligned. */}
        <Image testID="home-backdrop" source={homeHeroScene} contentFit="fill" pointerEvents="none" accessible={false} style={{ position: 'absolute', left: 0, top: insets.top - 320 * scenePixelScale, width, height: 1632 * scenePixelScale }} />
        <View style={[styles.topRow, { top: insets.top + 48 * heroScale, left: 18 * heroScale, right: 18 * heroScale }]}>
          <View testID="home-brand" style={[styles.brand, { height: 39 * heroScale, gap: 6 * heroScale }]}>
            <Image testID="home-brand-symbol" source={homeBrandSymbol} contentFit="contain" accessibilityLabel="HizmetPey: lacivert çatı ve bakır el sıkışma" style={{ width: 68.75 * heroScale, height: 68.75 * heroScale }} />
            <Image testID="home-brand-wordmark" source={homeBrandWordmark} contentFit="contain" accessibilityLabel="HizmetPey" style={{ width: 150 * heroScale, height: 50 * heroScale }} />
          </View>
          <View style={[styles.headerActions, { gap: 10 * heroScale }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Bildirimler" hitSlop={8} onPress={() => go('notifications')} style={styles.bell}>
              <Icon name="bell" size={23 * heroScale} color="white" />
              <View style={[styles.notificationDot, { width: 6 * heroScale, height: 6 * heroScale }]} />
            </Pressable>
            <Pressable onPress={() => go('profile')} accessibilityRole="button" accessibilityLabel="Profilim" hitSlop={5} style={[styles.avatar, { width: 35 * heroScale, height: 35 * heroScale }]}><Icon name="user" color="#F0AB68" size={24 * heroScale} /></Pressable>
          </View>
        </View>
        <View style={[styles.greeting, { top: insets.top + 119 * heroScale, left: 22 * heroScale, width: 150 * heroScale }]}>
          <Text testID="home-greeting" accessibilityRole="header" style={[styles.greetingTitle, { fontSize: 13 * heroScale, lineHeight: 18 * heroScale }]}>{greeting}</Text>
          <LinearGradient colors={['#FFD199', '#A56D41']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.greetingRule, { width: 34 * heroScale }]} />
          <Text style={[styles.greetingBody, { fontSize: 12 * heroScale, lineHeight: 14.5 * heroScale }]}>{`İhtiyacın olan ev ve yaşam\nhizmetlerine HizmetPey\ngüvencesiyle ulaş.`}</Text>
        </View>
        {data.preview ? <Text accessibilityRole="alert" style={[styles.preview, { top: insets.top + 94 * heroScale }]}>UI ÖNİZLEME · SENTETİK VERİ · İŞLEM YOK</Text> : null}
      </View>
      <View style={styles.body}>
        <View testID="home-search" style={[styles.search, { marginTop: -Math.round(58 * heroScale), height: Math.round(41 * heroScale), borderRadius: 23 * heroScale, paddingHorizontal: 16 * heroScale }]}><Icon name="search" size={18 * heroScale} color="#3D5069" /><TextInput accessibilityLabel="Hizmet ara" placeholder="Hangi hizmete ihtiyacınız var?" placeholderTextColor="#4E5D70" value={query} onChangeText={setQuery} style={[styles.searchInput, { fontSize: 12.3 * heroScale }]} returnKeyType="search" /></View>
        {data.error ? <Notice warning>{data.error}</Notice> : null}
        <View testID="home-grid" style={styles.grid} accessibilityLabel="Hizmetler: iki sıra, dört sütun">
          {tiles.map(tile => {
            const available = homeDestination(tile, data.categories) !== 'soon';
            return <Pressable testID={`home-tile-${tile.key}`} key={tile.key} accessibilityRole="button" accessibilityLabel={`${tile.label.replace('\n', ' ')}${available ? '' : ', çok yakında'}`} onPress={() => openTile(tile)} style={[styles.tile, { width: tileWidth, height: tileHeight }]}>
              <Image source={homePhotos[tile.key]} contentFit="cover" style={styles.tilePhoto} cachePolicy="memory-disk" accessibilityLabel={`${tile.label.replace('\n', ' ')} hizmet sahnesi`} />
              <LinearGradient colors={['#061D3000', '#061D306B', '#061D30E6']} locations={[0, .45, 1]} style={styles.tileFade} />
              <Text numberOfLines={2} style={[styles.tileLabel, { fontSize: labelSize, lineHeight: labelLineHeight }]}>{tile.label}</Text>
              {!available ? <View style={styles.unavailable}><Icon name="clock" size={11} color="white" /></View> : null}
            </Pressable>;
          })}
          {tiles.length === 0 ? <Text style={styles.empty}>Arama sonucu bulunamadı.</Text> : null}
        </View>
        <TrustBanner />
        <View accessible={false} style={styles.dots}>{[0, 1, 2].map(dot => <View key={dot} style={[styles.dot, dot === 0 && { backgroundColor: c.copper }]} />)}</View>
        <View testID="home-recent-heading" style={styles.recentHeading}><Text accessibilityRole="header" style={styles.recentTitle}>Son Taleplerim</Text><Pressable accessibilityRole="button" accessibilityLabel="Tüm taleplerimi gör" hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }} onPress={() => router.navigate('/taleplerim')} style={styles.seeAll}><Text style={styles.seeAllText}>Tümünü Gör</Text><Icon name="arrow" color={c.copperText} size={16} /></Pressable></View>
        {data.loading ? <Busy /> : recent ? <Pressable testID="home-recent-card" accessibilityRole="button" accessibilityLabel={`${recent.title}, ${recent.label}`} onPress={() => go('request', { id: recent.id })} style={styles.recentCard}>
          <View style={styles.recentIcon}><Icon name="tool" color={c.copper} size={25} /></View><View style={styles.recentCopy}><Text style={styles.recentName} numberOfLines={1}>{recent.title}</Text><Text style={styles.recentDate} numberOfLines={1}>{data.preview ? 'Sentetik kayıt · gerçek işlem değil' : recent.date ?? 'Tarih bilgisi sağlanmadı'}</Text></View><Text style={[styles.recentStatus, recent.state === 'completed' || recent.state === 'assigned' ? { color: '#167346', backgroundColor: '#E6F5EB' } : recent.state === 'cancelled' ? { color: '#A72835', backgroundColor: '#FCEBED' } : null]}>{recent.label}</Text>
        </Pressable> : <View style={styles.emptyCard}><Text style={styles.empty}>Henüz talebiniz yok. Kategorilerden başlayabilirsiniz.</Text></View>}
      </View>
    </ScrollView>
  </View>;
}
const TrustBanner = memo(function TrustBanner() {
  const compact = useWindowDimensions().width < 360;
  const shieldSize = compact ? 76 : 88;
  return <LinearGradient testID="home-trust-banner" colors={['#032D4D', '#07324E', '#D6823B']} locations={[0, .47, 1]} start={{ x: 0, y: .5 }} end={{ x: 1, y: .3 }} style={styles.banner}>
    <Text style={[styles.bannerText, compact && { fontSize: 18, lineHeight: 21 }]}>{`Güvenilir ustalar,\nşeffaf fiyatlar,\ngüvenli hizmet.`}</Text>
    <Svg width="100%" height="100%" viewBox="0 0 360 96" style={StyleSheet.absoluteFill} aria-hidden={true}><Defs><RadialGradient id="homeWarmLight" cx="85%" cy="40%" rx="45%" ry="130%"><Stop offset="0" stopColor="#FFC187" stopOpacity=".32" /><Stop offset="1" stopColor="#FFC187" stopOpacity="0" /></RadialGradient></Defs><Rect width="360" height="96" fill="url(#homeWarmLight)" /></Svg>
    <View style={[styles.shield, compact && { right: 13, top: 10 }]} accessible={false}><Svg width={shieldSize} height={shieldSize} viewBox="0 0 88 88" fill="none"><Path d="M44 7 75 19v23c0 20-31 36-31 36S13 62 13 42V19Z" fill="#DE813A" fillOpacity=".32" stroke="#FFE9CB" strokeWidth={11} strokeOpacity=".07" /><Path d="M44 7 75 19v23c0 20-31 36-31 36S13 62 13 42V19Z" stroke="#FFE9CB" strokeWidth={5} /><Path d="m29 41 10 10 19-22" stroke="white" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" /></Svg></View>
  </LinearGradient>;
});
const homeType = { fontFamily: Platform.select({ ios: 'System', android: 'sans-serif', web: 'Arial' }) };
const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 5 }, brandMark: { width: 47, height: 39 }, wordmark: { ...homeType, color: 'white', fontWeight: '500', letterSpacing: -.6 }, wordmarkCopper: { color: '#E7A363' },
  screen: { flex: 1, backgroundColor: '#F6F7FA' }, hero: { backgroundColor: '#032442', overflow: 'hidden' }, topRow: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 2, minHeight: 40 }, headerActions: { flexDirection: 'row', alignItems: 'center' }, bell: { width: 28, height: 35, alignItems: 'center', justifyContent: 'center' }, notificationDot: { position: 'absolute', top: 5, right: 1, backgroundColor: '#F58B0B', borderRadius: 4 }, avatar: { borderRadius: 30, borderWidth: 1.4, borderColor: '#EFA666', alignItems: 'center', justifyContent: 'center' },
  greeting: { position: 'absolute', zIndex: 2 }, greetingTitle: { ...homeType, color: 'white', fontWeight: '400', letterSpacing: -.25 }, greetingRule: { height: 2, borderRadius: 2, marginTop: 6, marginBottom: 6 }, greetingBody: { ...homeType, color: 'white', fontWeight: '400', letterSpacing: -.2 }, preview: { ...homeType, position: 'absolute', left: 22, color: '#F5D5AB', fontWeight: '600', fontSize: 7, lineHeight: 10, zIndex: 3 },
  body: { paddingHorizontal: 16, paddingBottom: 8, gap: 0 }, search: { marginBottom: 20, backgroundColor: 'white', flexDirection: 'row', alignItems: 'center', gap: 10, boxShadow: '0px 10px 22px rgba(8,43,76,.28)' }, searchInput: { ...homeType, flex: 1, color: '#40556D', minWidth: 0, paddingVertical: 0 }, grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 8 }, tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#10273C' }, tilePhoto: { width: '100%', height: '100%', position: 'absolute', top: 0 }, tileFade: { position: 'absolute', top: '46%', left: 0, right: 0, bottom: 0 }, tileLabel: { ...homeType, position: 'absolute', left: 9, right: 3, bottom: 9, color: 'white', fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: -.35 }, allIcon: { position: 'absolute', left: 10, bottom: 47 }, unavailable: { position: 'absolute', top: 6, right: 5, width: 18, height: 18, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#082B4C99' }, banner: { height: 96, marginTop: 13, borderRadius: 17, overflow: 'hidden', paddingLeft: 27, justifyContent: 'center' }, bannerText: { ...homeType, fontSize: 20, lineHeight: 23, fontWeight: '700', color: 'white', letterSpacing: -.3, zIndex: 1 }, shield: { position: 'absolute', right: 22, top: 4 }, dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 9, paddingBottom: 7 }, dot: { width: 8, height: 8, backgroundColor: '#C6CBD3', borderRadius: 4 }, recentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28, marginBottom: 5 }, recentTitle: { ...homeType, fontSize: 17, lineHeight: 22, fontWeight: '700', color: '#14263A', letterSpacing: -.4 }, seeAll: { flexDirection: 'row', alignItems: 'center', height: 28 }, seeAllText: { ...homeType, fontSize: 12, fontWeight: '500', color: c.copperText }, recentCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', borderRadius: 14, minHeight: 57, paddingHorizontal: 10, gap: 9, boxShadow: '0px 3px 12px rgba(8,43,76,.03)' }, recentIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#FCF2E7', alignItems: 'center', justifyContent: 'center' }, recentCopy: { flex: 1, gap: 5 }, recentName: { ...homeType, color: '#14263A', fontWeight: '700', fontSize: 12 }, recentDate: { ...homeType, color: '#52637A', fontSize: 10 }, recentStatus: { ...homeType, color: '#1565A8', backgroundColor: '#E9F2FA', fontSize: 10, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, maxWidth: 95 }, empty: { ...homeType, color: c.muted, fontSize: 13, lineHeight: 20 }, emptyCard: { minHeight: 57, borderRadius: 14, backgroundColor: 'white', padding: 13 },
});
