import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import Svg, { Defs, LinearGradient as SvgGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import { homeBrandSymbol, homeBrandWordmark, onboardingPhotos } from './assets';
import { useCustomer } from './context';
import { Icon } from './design';
import { completeOnboarding, onboardingCompleted, onboardingEntry, onboardingKey, type OnboardingStorage } from './onboarding-state';
import { onboardingLayout } from './onboarding-layout';
import { OnboardingCategoryIcon, onboardingCategories } from './onboarding-icons';
import { heroPalette as heroColors } from './t124-hero-presentation';

const storage: OnboardingStorage = {
  read: async () => Platform.OS === 'web' ? globalThis.localStorage.getItem(onboardingKey) : SecureStore.getItemAsync(onboardingKey),
  write: async value => { if (Platform.OS === 'web') globalThis.localStorage.setItem(onboardingKey, value); else await SecureStore.setItemAsync(onboardingKey, value); },
};

export function WelcomeScreen() {
  const data = useCustomer(), [completed, setCompleted] = useState<boolean | null>(null);
  useEffect(() => { let live = true; void onboardingCompleted(storage).then(value => { if (live) setCompleted(value); }); return () => { live = false; }; }, []);
  const destination = onboardingEntry(data.state === 'ready', completed === true, data.preview);
  useEffect(() => {
    if (completed === null || data.state === 'loading') return;
    if (destination === 'home') router.replace('/anasayfa');
    else if (destination === 'login') router.replace('/login');
  }, [completed, data.state, destination]);
  return <OnboardingScreen checking={completed === null || data.state === 'loading' || destination !== 'onboarding'} />;
}

export function OnboardingScreen({ checking = false }: { checking?: boolean }) {
  const data = useCustomer(), insets = useSafeAreaInsets(), { width, height, fontScale } = useWindowDimensions();
  const [step, setStep] = useState(0), [saving, setSaving] = useState(false), [saveError, setSaveError] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [step]);
  const layout = onboardingLayout(width, height, insets.top, insets.bottom, fontScale, step);
  const { scale } = layout;
  const back = useCallback(() => { if (step === 0) return false; setStep(value => value - 1); return true; }, [step]);
  useFocusEffect(useCallback(() => {
    const bar = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null;
    const listener = Platform.OS === 'android' ? BackHandler.addEventListener('hardwareBackPress', back) : null;
    return () => { listener?.remove(); if (bar) StatusBar.popStackEntry(bar); };
  }, [back]));
  useEffect(() => { if (data.state === 'ready') router.replace('/anasayfa'); }, [data.state]);
  async function finish(destination: 'register' | 'login') {
    if (saving || checking) return;
    setSaving(true); setSaveError(false);
    if (!await completeOnboarding(storage)) { setSaveError(true); setSaving(false); return; }
    if (destination === 'register') router.replace({ pathname: '/flow/[screen]', params: { screen: 'register' } });
    else router.replace('/login');
  }
  const brand = (large = false) => <View style={styles.brand}>
    <Image testID="onboarding-symbol" source={homeBrandSymbol} contentFit="contain" accessibilityLabel="HizmetPey logo sembolü" style={{ width: large ? 94 * scale : layout.symbol, height: large ? 94 * scale : layout.symbol }} />
    <Image testID="onboarding-wordmark" source={homeBrandWordmark} contentFit="contain" accessibilityLabel="HizmetPey" style={{ width: large ? 270 * scale : layout.wordmarkWidth, height: large ? 90 * scale : layout.wordmarkHeight }} />
  </View>;
  const button = (label: string, action: () => void, outline = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={checking || saving} onPress={action} style={({ pressed }) => [styles.button, { minHeight: Math.max(48 * scale, 44) }, outline ? styles.outline : styles.primary, pressed && { opacity: .75 }]}>{!outline && <LinearGradient pointerEvents="none" colors={['#F58B25', '#DC600A']} style={[StyleSheet.absoluteFill, { borderRadius: 19 }]} />}<Text style={[styles.buttonLabel, outline && { color: '#061B30' }]}>{label}</Text></Pressable>;
  return <View testID={`onboarding-step-${step}`} style={[styles.screen, { backgroundColor: step === 0 ? '#03243B' : 'white', paddingBottom: insets.bottom }]}>
    {step === 0 && <><Image testID="onboarding-welcome-background" source={require('../assets/onboarding-t117/welcome-unified.png')} contentFit="cover" contentPosition="bottom" pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill} />
      <Svg testID="onboarding-corporate-tint" pointerEvents="none" width={width} height={Math.min(height * .52, 480)} style={{ position: 'absolute', top: 0, left: 0 }} aria-hidden={true}>
        <Defs><SvgGradient id="welcomeCorporateColor" x1="0%" y1="0%" x2="100%" y2="0%"><Stop offset={0} stopColor={heroColors.blue.value} /><Stop offset={.5} stopColor={heroColors.lightNavy.value} /><Stop offset={1} stopColor={heroColors.navy.value} /></SvgGradient><SvgGradient id="welcomeCorporateFade" x1="0%" y1="0%" x2="0%" y2="100%"><Stop offset={0} stopColor="white" stopOpacity={.9} /><Stop offset={.6} stopColor="white" stopOpacity={.75} /><Stop offset={1} stopColor="white" stopOpacity={0} /></SvgGradient><Mask id="welcomeCorporateMask"><Rect width="100%" height="100%" fill="url(#welcomeCorporateFade)" /></Mask></Defs>
        <Rect width="100%" height="100%" fill="url(#welcomeCorporateColor)" mask="url(#welcomeCorporateMask)" />
      </Svg></>}
    <ScrollView ref={scroll} testID="onboarding-scroll" contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
      <View style={{ minHeight: height - insets.bottom, paddingBottom: 12 }}>
        {step === 0 ? <>
          <View style={{ paddingTop: insets.top + 42 * scale, alignItems: 'center' }}>{brand(true)}</View>
          <Text accessibilityRole="header" style={[styles.welcomeTitle, { fontSize: 20 * scale, lineHeight: 28 * scale }]}>{'Ev ve Yaşam Hizmetlerinde\nGüvenilir Çözüm Ortağınız'}</Text>
          <View style={{ flex: 1, minHeight: width * .75 + 26 * scale }} />
          {checking ? <ActivityIndicator color="#EF8523" accessibilityLabel="Açılış durumu kontrol ediliyor" /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Tanıtıma devam et" disabled={checking} onPress={() => setStep(1)} style={styles.welcomeContinue}><Text style={styles.welcomeMessage}>{"HizmetPey'e Hoş Geldiniz..."}</Text>{!checking && <Icon name="arrow" color="#F58B25" size={22} />}</Pressable>
        </> : <>
          <LinearGradient colors={[heroColors.blue.value, heroColors.lightNavy.value, heroColors.deep.value]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: insets.top + 180 * scale, position: 'absolute', top: 0, left: 0, right: 0 }} />
          <View style={{ paddingTop: insets.top + 10 * scale, alignItems: 'center', paddingBottom: 6 * scale }}>{brand()}</View>
          <Pressable accessibilityRole="button" accessibilityLabel="Geç" disabled={saving} onPress={() => void finish('login')} style={[styles.skip, { top: insets.top + 18 }]}><Text style={styles.skipLabel}>Geç</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Önceki tanıtım ekranı" onPress={back} style={[styles.back, { top: insets.top + 18 }]}><Icon name="back" color="white" /></Pressable>
          <Svg width={width} height={30 * scale} viewBox="0 0 390 49" preserveAspectRatio="none" style={{ position: 'relative', marginBottom: -1 }} aria-hidden={true}><Path d="M0 49V38C60-12 132 0 203 14S319 6 390 0V49Z" fill="#EF8726" /><Path d="M0 49C49-7 109-3 177 8S286 32 345 25 380 33 390 45V49Z" fill="white" /></Svg>
          <View style={{ backgroundColor: 'white', flex: 1 }}>
            <Image testID="onboarding-photo" source={step === 1 ? onboardingPhotos.services : onboardingPhotos.trust} contentFit="contain" accessibilityLabel={step === 1 ? 'Temizlik, bakım ve onarım hizmet ekibi' : 'Net fiyat, güvenilir hizmet veren, güvence ve destek, kolay ödeme avantajları'} style={{ width, height: layout.illustrationHeight }} />
            {step === 1 && <View testID="onboarding-categories" accessibilityLabel="Hizmet çeşitleri; tanıtım amaçlıdır" style={styles.categories}>{onboardingCategories.map((title, index) => <View key={title} style={[styles.category, { minHeight: 64 * scale }]}><OnboardingCategoryIcon index={index} size={34 * scale} /><Text style={[styles.categoryLabel, { fontSize: 11 * scale }]}>{title}</Text></View>)}</View>}
            <Text accessibilityRole="header" style={[styles.title, { fontSize: 28 * scale, lineHeight: 34 * scale, marginTop: 14 * scale }]}>{step === 1 ? 'Tüm Ev Hizmetleri\nTek Platformda' : 'Güvenli, Şeffaf\nve Garantili Hizmet'}</Text>
            <Text style={[styles.description, { fontSize: 17 * scale, lineHeight: 24 * scale, marginTop: 10 * scale }]}>{step === 1 ? 'Temizlikten boyaya, kombiden nakliyeye ihtiyacın olan tüm hizmetlere kolayca ulaşın.' : 'Net fiyat, doğrulanmış hizmet verenler ve HizmetPey güvencesiyle içiniz her zaman rahat.'}</Text>
            <View style={{ flex: 1 }} />
            <View accessibilityLabel={`Tanıtım ${step + 1} / 3`} style={styles.dots}>{[0, 1, 2].map(index => <View key={`onboarding-step-${index + 1}`} style={[styles.dot, { backgroundColor: step === index ? '#F5821F' : '#CBCBCD' }]} />)}</View>
            {saveError && <Text accessibilityRole="alert" style={styles.error}>Tercihiniz cihazda kaydedilemedi. Lütfen tekrar deneyin.</Text>}
            <View style={styles.actions}>{step === 1 ? <Pressable accessibilityRole="button" accessibilityLabel="İleri" onPress={() => setStep(2)} style={styles.next}><Text style={styles.nextLabel}>İleri</Text><Icon name="arrow" color="#ED7E1C" /></Pressable> : <>{button('Hemen Başla', () => void finish('register'))}{button('Giriş Yap', () => void finish('login'), true)}</>}</View>
          </View>
        </>}
      </View>
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1 }, brand: { alignItems: 'center' }, welcomeTitle: { textAlign: 'center', color: 'white', marginTop: 18, paddingHorizontal: 20 }, welcomeContinue: { minHeight: 52, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }, welcomeMessage: { color: 'white', fontSize: 16 },
  skip: { position: 'absolute', right: 17, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, skipLabel: { color: 'white', fontSize: 16 }, back: { position: 'absolute', left: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  categories: { flexDirection: 'row', gap: 5, marginHorizontal: 16 }, category: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderRadius: 12, paddingVertical: 4, gap: 3, borderWidth: 1, borderColor: '#E9E5DF', boxShadow: '0px 4px 10px rgba(8,30,48,.07)' }, categoryLabel: { textAlign: 'center', color: '#061B30', fontWeight: '600' },
  title: { textAlign: 'center', color: '#061B30', fontWeight: '700', letterSpacing: -.8, paddingHorizontal: 18 }, description: { color: '#0C1A2D', textAlign: 'center', paddingHorizontal: 24 }, dots: { flexDirection: 'row', justifyContent: 'center', gap: 9, paddingVertical: 10 }, dot: { width: 10, height: 10, borderRadius: 5 },
  actions: { paddingHorizontal: 24, gap: 8 }, button: { borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 }, primary: { backgroundColor: '#EB7417', borderBottomWidth: 3, borderBottomColor: '#BD510C' }, outline: { borderWidth: 1, borderColor: '#ED7E1C', backgroundColor: 'white' }, buttonLabel: { color: 'white', fontSize: 20, fontWeight: '700' }, next: { minHeight: 50, alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 6 }, nextLabel: { color: '#B54C0D', fontSize: 20, fontWeight: '600' }, error: { color: '#A72835', paddingHorizontal: 24, textAlign: 'center' },
});
