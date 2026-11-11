import React, { useCallback, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextInputProps } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop, Path } from 'react-native-svg';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { Icon } from './design';
import { AuthHero, type AuthHeroTheme } from './auth-hero';
import { authBrandLayout } from './auth-brand-layout';

export function AuthShell({ title, description, headerTitle = false, children, compact = false, illustration, heroTheme = 'login' }: { title: string; description: string; headerTitle?: boolean; children: ReactNode; compact?: boolean; illustration?: ReactNode; heroTheme?: AuthHeroTheme }) {
  const insets = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const scale = Math.min(width / 390, 1.1);
  const brand = authBrandLayout(width, compact);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useFocusEffect(useCallback(() => {
    const bar = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null;
    return () => { if (bar) StatusBar.popStackEntry(bar); };
  }, []));
  return <View testID="auth-shell" style={{ flex: 1, backgroundColor: 'white', paddingBottom: insets.bottom }}>
    <AuthHero width={width} height={height} top={insets.top} theme={heroTheme} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} testID="auth-scroll" keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ minHeight: height - insets.bottom }}>
          <View style={{ paddingTop: insets.top + 9 * scale, alignItems: 'center', paddingBottom: 12 * scale }}>
            <View style={{ width: brand.slot, height: brand.slot }}><Image source={homeBrandSymbol} testID="auth-symbol" contentFit="contain" accessibilityLabel="HizmetPey logo sembolü" style={{ position: 'absolute', width: brand.symbol, height: brand.symbol, left: brand.left, top: brand.top }} /></View>
            <Image source={homeBrandWordmark} testID="auth-wordmark" contentFit="contain" accessibilityLabel="HizmetPey" style={{ width: brand.wordmarkWidth, height: brand.wordmarkHeight }} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Geri" onPress={() => router.canGoBack() ? router.back() : router.replace('/login')} style={{ position: 'absolute', top: insets.top + 12, left: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="back" color="white" /></Pressable>
          {headerTitle && <View style={{ paddingHorizontal: 26, paddingBottom: compact ? 16 : 20 }}><Text accessibilityRole="header" style={[authStyles.title, { color: 'white', fontSize: 26 * scale, lineHeight: 32 * scale, textAlign: compact ? 'left' : 'center' }]}>{title}</Text><Text style={[authStyles.body, { color: 'white', marginTop: 7, textAlign: compact ? 'left' : 'center' }]}>{description}</Text></View>}
          <View testID="auth-form-panel" style={{ backgroundColor: 'white', borderTopLeftRadius: 38, borderTopRightRadius: 38, paddingHorizontal: 24, paddingTop: headerTitle ? 20 : 24, paddingBottom: 16, flex: 1, gap: compact ? 7 : 12 }}>
            {!headerTitle && <>{illustration}<Text accessibilityRole="header" style={authStyles.title}>{title}</Text><Text style={authStyles.body}>{description}</Text></>}
            {children}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    <Svg pointerEvents="none" aria-hidden={true} width={width} height={64 + insets.bottom} viewBox="0 0 390 98" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      <Defs><SvgGradient id="authFooter" x1="0%" y1="0%" x2="0%" y2="100%"><Stop offset="0" stopColor="#E99A51" stopOpacity=".2" /><Stop offset="1" stopColor="#E99A51" stopOpacity="0" /></SvgGradient></Defs>
      <Path d="M0 40c130-34 164 30 270-18S366 2 390 0v98H0Z" fill="url(#authFooter)" />
    </Svg>
  </View>;
}
export function AuthField({ label, icon, password = false, compact = false, ...props }: TextInputProps & { label: string; icon?: string; password?: boolean; compact?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <View style={[authStyles.field, { minHeight: compact ? 44 : 49 }]}>
    {icon === 'phone' ? <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#152C42" strokeWidth={1.7} strokeLinejoin="round" aria-hidden={true}><Path d="m4 3 4-1 3 6-3 2c1 3 3 5 6 6l2-3 6 3-1 4c-1 5-8 1-13-4S0 4 4 3Z" /></Svg> : <Icon name={icon ?? (password ? 'lock' : 'mail')} size={22} color="#152C42" />}
    <TextInput {...props} accessibilityLabel={label} placeholder={label} placeholderTextColor="#5B6A78" secureTextEntry={password && !visible} maxLength={password ? 128 : props.maxLength ?? 254} autoCapitalize={props.autoCapitalize ?? 'none'} autoCorrect={false} style={authStyles.input} />
    {password && <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${visible ? 'Şifreyi gizle' : 'Şifreyi göster'}`} onPress={() => setVisible(value => !value)} style={authStyles.eye}><Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#4C5A69" strokeWidth={1.7} strokeLinecap="round" aria-hidden={true}><Path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><Circle cx={12} cy={12} r={3} />{!visible && <Path d="M3 3 21 21" />}</Svg></Pressable>}
  </View>;
}
export function AuthButton({ label, onPress, outline = false, disabled = false }: { label: string; onPress: () => void; outline?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [authStyles.button, outline ? { borderWidth: 1, borderColor: '#D3742C' } : { borderBottomWidth: 3, borderBottomColor: '#B65311' }, pressed && { opacity: .75 }, disabled && { opacity: .55 }]}>
    {!outline && <LinearGradient colors={['#F38A23', '#E6670B']} style={[StyleSheet.absoluteFill, { borderRadius: 18 }]} pointerEvents="none" />}
    <Text style={{ color: outline ? '#10273D' : 'white', fontSize: 17, lineHeight: 22, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
  </Pressable>;
}
export function AuthNotice({ children, warning = false }: { children: ReactNode; warning?: boolean }) { return <Text accessibilityRole={warning ? 'alert' : 'text'} style={{ color: warning ? '#91401E' : '#586A78', backgroundColor: warning ? '#FFF2E8' : '#F3F5F7', padding: 10, borderRadius: 12, fontSize: 12, lineHeight: 17 }}>{children}</Text>; }
export function AuthLink({ label, onPress }: { label: string; onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: '#A84F1A', fontSize: 14, fontWeight: '600', textAlign: 'center' }}>{label}</Text></Pressable>; }
export const authStyles = StyleSheet.create({
  title: { color: '#0C2237', fontSize: 27, lineHeight: 33, fontWeight: '700', letterSpacing: -.6, textAlign: 'center' }, body: { color: '#233647', fontSize: 15, lineHeight: 21, textAlign: 'center' }, field: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 13, paddingRight: 5, borderRadius: 16, borderWidth: 1, borderColor: '#D6DEE5', backgroundColor: '#FCFDFE' }, input: { flex: 1, minWidth: 0, color: '#162D43', fontSize: 15, paddingVertical: 9 }, eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, button: { minHeight: 48, borderRadius: 19, paddingVertical: 10, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, row: { flexDirection: 'row', alignItems: 'center', gap: 8 }, center: { alignItems: 'center' },
});
