import React, { useEffect, type ReactNode } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, type TextInputProps } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { useCustomer } from './context';
import { screenMounted } from './performance';
import { states, type RequestState, type FlowScreen } from './model';

export const c = { navy: '#082B4C', copper: '#C86B32', copperText: '#94451E', ink: '#142C43', muted: '#586A7C', canvas: '#F5F7FA', line: '#DFE5EC', pale: '#FBEFE6', blue: '#1565A8', green: '#167346', red: '#B62C36', white: '#FFFFFF' };
export function go(screen: FlowScreen, params: Record<string, string> = {}) { router.push({ pathname: '/flow/[screen]', params: { screen, ...params } }); }
const paths: Record<string, string> = {
  home: 'M3 11 12 3l9 8v10h-6v-7H9v7H3Z', grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  clipboard: 'M9 4H5v17h14V4h-4M9 3h6v4H9zM8 12h8M8 16h6', headphones: 'M4 14v-2a8 8 0 0 1 16 0v5h-3v-6h3M4 11h3v6H4zM20 17c0 4-3 4-6 4',
  bell: 'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 21h4', user: 'M4 21a8 8 0 0 1 16 0M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  search: 'M21 21l-6-6M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', arrow: 'M9 5l7 7-7 7', back: 'M14 5l-7 7 7 7',
  check: 'm5 12 5 5L20 6', close: 'm6 6 12 12M18 6 6 18', plus: 'M12 4v16M4 12h16', clock: 'M12 7v6l4 2',
  shield: 'm12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6zM8 12l3 3 5-6', mail: 'M3 5h18v14H3zM3 5l9 8 9-8',
  pin: 'M12 22s8-9 8-14a8 8 0 0 0-16 0c0 5 8 14 8 14ZM12 5v6', lock: 'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4',
  card: 'M2 5h20v14H2zM2 10h20M5 15h5', info: 'M12 10v7M12 6v1', tool: 'm14 4-3 5 4 4 5-3a7 7 0 0 1-8 8l-6 5-4-4 6-6a7 7 0 0 1 6-9Z',
  star: 'm12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z', send: 'm2 3 20 9-20 9 4-9Z M6 12h16',
  calendar: 'M3 5h18v16H3zM7 2v6M17 2v6M3 10h18', filter: 'M3 6h18M6 12h12M9 18h6', camera: 'M3 7h5l2-3h4l2 3h5v14H3z',
  logout: 'M10 3H3v18h7M10 12h12l-5-5M22 12l-5 5', spark: 'm12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z',
};
export function Icon({ name, size = 24, color = c.navy, filled = false }: { name: string; size?: number; color?: string; filled?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
    {['clock', 'info'].includes(name) && <Circle cx="12" cy="12" r="9" />}
    <Path d={paths[name] ?? paths.info} fill={filled && name === 'home' ? color : 'none'} />{name === 'camera' && <Circle cx="12" cy="13" r="4" />}
  </Svg>;
}
export function Brand({ large = false }: { large?: boolean }) {
  return <View style={[s.brand, large && { flexDirection: 'column', gap: 10 }]}>
    <Image source={homeBrandSymbol} contentFit="contain" accessibilityLabel="HizmetPey logo sembolü" style={{ width: large ? 78 : 42, height: large ? 78 : 42 }} />
    <Image source={homeBrandWordmark} contentFit="contain" accessibilityLabel="HizmetPey" style={{ width: large ? 210 : 112, height: large ? 70 : 38 }} />
  </View>;
}
export function CircleButton({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress} style={({ pressed }) => [s.circleButton, pressed && { opacity: .65 }]}><Icon name={icon} color="white" size={23} /></Pressable>;
}
export function Header({ title, subtitle, home = false, compact = false }: { title: string; subtitle?: string; home?: boolean; compact?: boolean }) {
  const inset = useSafeAreaInsets();
  return <LinearGradient colors={[c.navy, '#031C32']} style={[s.header, { paddingTop: inset.top + 8 }, compact && s.compact]}>
    <View style={s.copperArc} accessible={false} />
    <View style={s.headerRow}>
      {compact && <View style={s.back}><CircleButton icon="back" label="Geri" onPress={() => router.canGoBack() ? router.back() : router.replace('/anasayfa')} /></View>}
      <View style={compact ? { alignItems: 'center', flex: 1 } : { flex: 1 }}><Brand /></View>
      {!compact && <View style={s.row}><CircleButton icon="bell" label="Bildirimler" onPress={() => go('notifications')} />{home && <Pressable accessibilityRole="button" accessibilityLabel="Profilim" onPress={() => go('profile')} style={s.avatar}><Icon name="user" color={c.copper} size={23} /></Pressable>}</View>}
    </View>
    <Text accessibilityRole="header" style={[s.headerTitle, compact && { fontSize: 22, textAlign: 'center', marginTop: 16 }]}>{title}</Text>
    {subtitle ? <Text style={s.headerSubtitle}>{subtitle}</Text> : null}
  </LinearGradient>;
}
export function PreviewRibbon() {
  return <View style={s.preview}><Text style={s.previewText}>GELİŞTİRME ÖNİZLEMESİ · SENTETİK VERİ · İŞLEM YAPILMAZ</Text></View>;
}
export function Page({ title, subtitle, home, compact = false, children, scroll = true }: { title: string; subtitle?: string; home?: boolean; compact?: boolean; children: ReactNode; scroll?: boolean }) {
  const data = useCustomer();
  useEffect(() => { screenMounted(title); }, [title]);
  return <View style={s.page}>
    <Header title={title} subtitle={subtitle} home={home} compact={compact} />
    {data.preview && <PreviewRibbon />}
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {scroll ? <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="never">{children}<View style={{ height: 12 }} /></ScrollView> : <View style={[s.flex, { paddingTop: 18 }]}>{children}</View>}
    </KeyboardAvoidingView>
  </View>;
}
export function Card({ children, tint = false }: { children: ReactNode; tint?: boolean }) { return <View style={[s.card, tint && { backgroundColor: c.pale }]}>{children}</View>; }
export function Heading({ children }: { children: ReactNode }) { return <Text accessibilityRole="header" style={s.heading}>{children}</Text>; }
export function Body({ children, center = false }: { children: ReactNode; center?: boolean }) { return <Text style={[s.body, center && { textAlign: 'center' }]}>{children}</Text>; }
export function Button({ label, onPress, disabled = false, tone = 'copper', icon }: { label: string; onPress?: () => void; disabled?: boolean; tone?: 'copper' | 'outline' | 'green' | 'red'; icon?: string }) {
  const color = tone === 'outline' ? c.navy : 'white';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, { backgroundColor: tone === 'outline' ? 'white' : tone === 'green' ? c.green : tone === 'red' ? c.red : c.copperText, borderColor: tone === 'outline' ? c.line : 'transparent' }, disabled && s.disabled, pressed && { opacity: .8, transform: [{ scale: .99 }] }]}>{icon ? <Icon name={icon} color={color} size={21} /> : null}<Text style={[s.buttonText, { color }]}>{label}</Text></Pressable>;
}
export function MenuRow({ label, description, icon, onPress, danger = false }: { label: string; description?: string; icon: string; onPress: () => void; danger?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.menuRow, pressed && { backgroundColor: c.pale }]}>
    <View style={[s.iconTile, danger && { backgroundColor: '#FCECEE' }]}><Icon name={icon} color={danger ? c.red : c.copperText} /></View>
    <View style={s.flex}><Text style={[s.menuLabel, danger && { color: c.red }]}>{label}</Text>{description ? <Text style={s.caption}>{description}</Text> : null}</View><Icon name="arrow" size={19} color={c.muted} />
  </Pressable>;
}
export function Notice({ children, warning = false }: { children: ReactNode; warning?: boolean }) { return <View accessibilityRole="alert" style={[s.notice, warning && { backgroundColor: '#FFF1E8' }]}><Icon name="info" size={20} color={warning ? c.copperText : c.blue} /><Text style={[s.body, s.flex, { fontSize: 13 }]}>{children}</Text></View>; }
export function Blocked({ text = 'Bu işlem için güvenli mobil API henüz hazır değil. Herhangi bir kayıt veya finans işlemi yapılmaz.' }: { text?: string }) { return <Notice warning>{text}</Notice>; }
export function Field({ label, ...props }: TextInputProps & { label: string }) { return <View style={{ gap: 7 }}><Text style={s.fieldLabel}>{label}</Text><TextInput placeholderTextColor={c.muted} accessibilityLabel={label} style={[s.input, props.multiline && { minHeight: 116, textAlignVertical: 'top' }]} {...props} /></View>; }
export function Chips({ labels, selected, onSelect }: { labels: readonly string[]; selected: string; onSelect: (value: string) => void }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 3 }}>
    {labels.map(label => <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: selected === label }} onPress={() => onSelect(label)} style={[s.chip, selected === label && { backgroundColor: c.navy, borderColor: c.navy }]}><Text style={[s.chipText, selected === label && { color: 'white' }]}>{label}</Text></Pressable>)}
  </ScrollView>;
}
export function Badge({ state, label }: { state: RequestState; label?: string }) { const t = states[state], color = t.color === 'green' ? c.green : t.color === 'red' ? c.red : t.color === 'blue' ? c.blue : c.muted; return <View style={[s.badge, { backgroundColor: color + '12' }]}><Icon name={t.icon} color={color} size={16} /><Text style={{ color, fontSize: 12, fontWeight: '700', flexShrink: 1 }}>{label ?? t.label}</Text></View>; }
export function EmptyState({ title, detail, icon = 'clipboard' }: { title: string; detail: string; icon?: string }) { return <View style={s.empty}><View style={s.emptyIcon}><Icon name={icon} size={40} color={c.copperText} /></View><Heading>{title}</Heading><Body center>{detail}</Body></View>; }
export function Busy() { return <ActivityIndicator accessibilityLabel="Yükleniyor" color={c.copperText} style={{ padding: 24 }} />; }
export const s = StyleSheet.create({
  flex: { flex: 1 }, page: { flex: 1, backgroundColor: c.canvas }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  header: { paddingHorizontal: 22, paddingBottom: 32, overflow: 'hidden', borderBottomLeftRadius: 30, borderBottomRightRadius: 30, minHeight: 208 }, compact: { minHeight: 136, paddingBottom: 22, borderBottomLeftRadius: 25, borderBottomRightRadius: 25 },
  copperArc: { position: 'absolute', right: -80, bottom: -130, width: 240, height: 155, backgroundColor: c.copper, borderRadius: 100, transform: [{ rotate: '-23deg' }], opacity: .8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, wordmark: { fontSize: 21, color: 'white', fontWeight: '800', letterSpacing: -.8 },
  headerTitle: { color: 'white', fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -.7, marginTop: 21 }, headerSubtitle: { color: '#D9E6F1', fontSize: 14, lineHeight: 21, marginTop: 8, maxWidth: 300 },
  circleButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 }, avatar: { width: 44, height: 44, backgroundColor: '#FBEFE6', borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#EBC5AE' }, back: { position: 'absolute', left: -8, zIndex: 1 },
  content: { padding: 20, gap: 17, paddingBottom: 28 }, card: { padding: 18, borderRadius: 22, borderWidth: 1, borderColor: '#E9EDF2', backgroundColor: 'white', gap: 12, boxShadow: '0px 4px 16px rgba(8,43,76,0.035)' },
  heading: { color: c.ink, fontWeight: '800', fontSize: 21, lineHeight: 28, letterSpacing: -.4 }, body: { color: c.muted, fontSize: 15, lineHeight: 23 }, caption: { color: c.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  button: { minHeight: 54, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 9, borderWidth: 1 }, buttonText: { fontSize: 15, lineHeight: 21, fontWeight: '700', textAlign: 'center', flexShrink: 1 }, disabled: { opacity: .5 },
  menuRow: { minHeight: 78, borderRadius: 20, borderWidth: 1, borderColor: '#E8ECF1', backgroundColor: 'white', padding: 14, flexDirection: 'row', alignItems: 'center', gap: 13, boxShadow: '0px 4px 12px rgba(8,43,76,0.035)' },
  iconTile: { width: 46, height: 46, borderRadius: 15, backgroundColor: c.pale, alignItems: 'center', justifyContent: 'center' }, menuLabel: { color: c.ink, fontSize: 16, lineHeight: 22, fontWeight: '700' }, notice: { padding: 14, backgroundColor: '#EAF2F9', borderRadius: 15, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  fieldLabel: { color: c.ink, fontSize: 14, fontWeight: '600' }, input: { borderWidth: 1, borderColor: '#CAD4DF', borderRadius: 14, minHeight: 52, padding: 14, fontSize: 16, color: c.ink, backgroundColor: 'white' },
  chip: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.line, backgroundColor: 'white' }, chipText: { color: c.ink, fontSize: 13, fontWeight: '600' }, badge: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', alignSelf: 'flex-start' },
  preview: { backgroundColor: '#FFF2C9', paddingVertical: 5, paddingHorizontal: 12 }, previewText: { textAlign: 'center', fontSize: 9, lineHeight: 14, color: '#634900', fontWeight: '700', letterSpacing: .3 },
  empty: { padding: 24, alignItems: 'center', gap: 14 }, emptyIcon: { width: 86, height: 86, borderRadius: 30, backgroundColor: c.pale, alignItems: 'center', justifyContent: 'center' },
});
