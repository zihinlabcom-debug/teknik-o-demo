import React, { useId } from 'react';
import { View, Text, Pressable, StyleSheet, Image, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Defs, LinearGradient, RadialGradient, Stop, Rect } from 'react-native-svg';
import { brandSymbol, brandWordmark } from './brand-assets';

export { palette as colors } from './theme';
import { palette as colors, visual } from './theme';
import { Icon, type IconName } from './icons';
export { Icon, type IconName } from './icons';

export const tabs = [
  { key: 'home', label: 'Ana Sayfa', icon: 'home' },
  { key: 'islerim', label: 'İşlerim', icon: 'work' },
  { key: 'randevularim', label: 'Randevularım', icon: 'calendar' },
  { key: 'kazanc', label: 'Kazanç', icon: 'wallet' },
  { key: 'ayarlar', label: 'Ayarlar', icon: 'settings' },
] as const;
export function HeroBackdrop() {
  const suffix = useId().replace(/[^a-zA-Z0-9]/g, '');
  const navyId = `navy${suffix}`, copperId = `copper${suffix}`;
  return <View style={StyleSheet.absoluteFill} pointerEvents="none"><Svg width="100%" height="100%" viewBox="0 0 428 330" preserveAspectRatio="none">
    <Defs><LinearGradient id={navyId} x1="0" y1="0" x2="1" y2="1"><Stop stopColor="#00162C" /><Stop offset={.65} stopColor="#07385B" /><Stop offset={1} stopColor="#12375D" /></LinearGradient><LinearGradient id={copperId} x1="0" y1="0" x2="1" y2="1"><Stop stopColor={colors.lightCopper} /><Stop offset={.6} stopColor={colors.copper} /><Stop offset={1} stopColor={colors.copperText} /></LinearGradient></Defs>
    <Rect width="428" height="330" fill={`url(#${navyId})`} /><Path d="M100 330C180 235 326 234 428 132V330Z" fill={`url(#${copperId})`} />
  </Svg></View>;
}
export function Brand({ stacked = false, light = false }: { stacked?: boolean; light?: boolean }) {
  const { width } = useWindowDimensions();
  const scale = Math.min(width / 428, 1);
  const glowId = 'brandLight' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const symbol = (stacked ? 78 : 64) * scale;
  const wordmark = (stacked ? 200 : 150) * scale;
  return <View testID="technician-brand" style={[s.brand, stacked && { flexDirection: 'column', height: 158 * scale, alignSelf: 'center', gap: 0 }]}>
    {!light ? <Svg pointerEvents="none" aria-hidden width={stacked ? 260 * scale : 260 * scale} height={stacked ? 180 * scale : 100 * scale} style={{ position: 'absolute', left: -20 * scale, top: stacked ? -12 * scale : -23 * scale }}>
      <Defs><RadialGradient id={glowId} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset={0} stopColor="#D4E6EE" stopOpacity={.9} /><Stop offset={.55} stopColor="#8AB2CA" stopOpacity={.65} /><Stop offset={1} stopColor="#2B5177" stopOpacity={0} /></RadialGradient></Defs><Rect width="100%" height="100%" fill={`url(#${glowId})`} />
    </Svg> : null}
    <Image testID="technician-brand-symbol" accessibilityLabel="HizmetPey onaylı logo sembolü" source={brandSymbol} style={{ width: symbol, height: symbol }} resizeMode="contain" />
    <View style={{ alignItems: stacked ? 'center' : 'flex-start' }}><Image testID="technician-brand-wordmark" accessibilityLabel="HizmetPey" source={brandWordmark} style={{ width: wordmark, height: wordmark / 3 }} resizeMode="contain" /><Text style={[s.brandSub, { color: light ? '#12375D' : '#F5F7FA' }]}>Hizmet Veren</Text></View>
  </View>;
}
export function Avatar() {
  return <View style={s.avatar} accessibilityLabel="Varsayılan profil avatarı"><Icon name="user" size={26} color={colors.mid} /></View>;
}
export function TabBar({ active, onSelect }: { active: string; onSelect: (name: string) => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return <View testID="technician-tab-bar" style={[s.tabBar, { paddingBottom: Math.max(12, insets.bottom) }]}>{tabs.map(tab => <Pressable key={tab.key} onPress={() => onSelect(tab.key)} accessibilityRole="tab" accessibilityLabel={tab.label} aria-selected={active === tab.key} accessibilityState={{ selected: active === tab.key }} style={s.tab}>
    <View style={[s.navIcon, active === tab.key && { backgroundColor: colors.pale }]}><Icon name={tab.icon} size={24} color={active === tab.key ? colors.copperText : colors.navy} /></View><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.75} style={[s.tabLabel, { fontSize: width < 360 ? 9 : 10, color: active === tab.key ? colors.copperText : colors.navy }]}>{tab.label}</Text>
  </Pressable>)}</View>;
}
export function Card({ children }: { children: React.ReactNode }) { return <View style={s.card}>{children}</View>; }
export function SectionTitle({ title, icon }: { title: string; icon: IconName }) { return <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><View style={s.sectionIcon}><Icon name={icon} size={20} color={colors.mid} /></View><Text style={[s.title, { flex: 1 }]}>{title}</Text></View>; }
export function Action({ title, onPress, secondary = false, icon = 'arrow' }: { title: string; onPress: () => void; secondary?: boolean; icon?: IconName }) {
  return <Pressable onPress={onPress} accessibilityRole="button" style={[s.action, secondary && { backgroundColor: colors.mid }]}><Text style={s.actionText}>{title}</Text><Icon name={icon} size={18} color="white" /></Pressable>;
}
export const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 52 }, brandSub: { fontSize: 11, marginTop: -6, fontWeight: '600' },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#EDF3F8', borderColor: '#E9B68E', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: 'white', borderRadius: visual.radius.card, padding: visual.space.card, gap: 14, borderWidth: 1, borderColor: '#E5EAF0', boxShadow: visual.shadow },
  tabBar: { flexDirection: 'row', paddingTop: 7, backgroundColor: 'white', borderTopWidth: 1, borderColor: colors.line },
  tab: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 }, tabLabel: { fontSize: 10, lineHeight: 14, fontWeight: '600', width: '100%', textAlign: 'center', paddingHorizontal: 1 },
  navIcon: { width: 44, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, sectionIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.bluePale, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: visual.type.title, lineHeight: visual.type.titleLine, fontWeight: '700', letterSpacing: -.4, color: colors.ink }, text: { fontSize: 14, lineHeight: 22, color: colors.muted },
  action: { minHeight: 54, padding: 14, borderRadius: visual.radius.control, backgroundColor: colors.copperText, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 }, actionText: { color: 'white', fontWeight: '700', fontSize: 14 },
  screen: { flex: 1, backgroundColor: colors.canvas, fontFamily: Platform.select({ ios: 'System', android: 'sans-serif', web: 'Arial' }) },
});
