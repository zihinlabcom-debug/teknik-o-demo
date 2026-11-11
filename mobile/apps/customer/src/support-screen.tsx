import React, { useCallback, useState, type ReactNode } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Switch, Modal, Platform, StatusBar, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import appConfig from '../app.config';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { useCustomer } from './context';
import { Button, Icon, c, go } from './design';
import { SupportHero } from './support-hero';
import { CompactHero } from './compact-hero';
import { T124HeroBackground, HeroIllustration } from './t124-hero';
import { supportHeroKind, type T124HeroKind } from './t124-hero-presentation';
import { SupportIcon } from './support-icons';
import { supportSections, notificationOptions, initialNotificationPreferences, supportPreview, type SupportSection } from './support-presentation';

function Brand({ stacked = false, compact = false }: { stacked?: boolean; compact?: boolean }) {
  const { width } = useWindowDimensions(), scale = Math.min(width / 390, 1.1);
  return <View style={[l.brand, stacked && l.stacked]}>
    <Image testID="support-symbol" source={homeBrandSymbol} contentFit="contain" accessibilityLabel="HizmetPey logo sembolü" style={{ width: (stacked ? 86 : compact ? 48 : 64) * scale, height: (stacked ? 86 : compact ? 48 : 64) * scale }} />
    <Image testID="support-wordmark" source={homeBrandWordmark} contentFit="contain" accessibilityLabel="HizmetPey" style={{ width: (stacked ? 208 : compact ? 146 : 180) * scale, height: (stacked ? 208 : compact ? 146 : 180) / 3 * scale }} />
  </View>;
}
function Info({ children }: { children: ReactNode }) { return <Text style={l.info}>{children}</Text>; }
function Row({ label, detail, icon, onPress, trailing, testID, compact = false, badge }: { label: string; detail?: string; icon: string; onPress?: () => void; trailing?: ReactNode; testID?: string; compact?: boolean; badge?: string }) {
  const content = <><SupportIcon name={icon} size={compact ? 33 : 30} /><View style={l.copy}><View style={l.labelRow}><Text style={[l.label, compact && l.menuLabel]}>{label}</Text>{badge && <Text style={l.badge}>{badge}</Text>}</View>{detail && <Text style={l.detail}>{detail}</Text>}</View>{trailing ?? (onPress ? <Icon name="arrow" size={22} color="#102638" /> : null)}</>;
  return onPress ? <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [l.row, compact && l.profileRow, pressed && l.pressed]}>{content}</Pressable> : <View testID={testID} style={l.row}>{content}</View>;
}
function PreviewNote({ hero = false }: { hero?: boolean }) {
  return <Text testID="support-preview-note" style={[l.preview, hero && l.previewHero]}>GELİŞTİRME ÖNİZLEMESİ · ÖRNEK VERİ · İŞLEM YOK</Text>;
}
function Action({ label, icon, outline = false, disabled = false, onPress }: { label: string; icon?: string; outline?: boolean; disabled?: boolean; onPress?: () => void }) {
  const color = outline ? c.copperText : 'white';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} accessibilityHint={disabled ? 'Bu işlem henüz kullanılamıyor.' : undefined} disabled={disabled} onPress={onPress} style={({ pressed }) => [l.action, outline && l.actionOutline, disabled && l.actionUnavailable, pressed && l.pressed]}>
    {!outline && <LinearGradient pointerEvents="none" colors={disabled ? ['#CB8C60', '#AC693C'] : ['#D98A46', '#B55B26']} style={[StyleSheet.absoluteFill, { borderRadius: 18 }]} />}
    {icon && <SupportIcon name={icon} color={color} size={26} />}<Text style={[l.actionLabel, { color }]}>{label}</Text>
  </Pressable>;
}
function useLightStatusBar() {
  useFocusEffect(useCallback(() => {
    const bar = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null;
    return () => { if (bar) StatusBar.popStackEntry(bar); };
  }, []));
}
function Back({ fallback = 'support' }: { fallback?: 'support' | 'profile' }) { return <Pressable accessibilityRole="button" accessibilityLabel="Geri" style={l.touch} onPress={() => router.canGoBack() ? router.back() : fallback === 'profile' ? router.replace({ pathname: '/flow/[screen]', params: { screen: 'profile' } }) : router.replace('/destek')}><Icon name="back" color="white" /></Pressable>; }
function Shell({ title, children, fallback = 'support', heroKind }: { title: string; children: ReactNode; fallback?: 'support' | 'profile'; heroKind?: T124HeroKind }) {
  const inset = useSafeAreaInsets(), data = useCustomer(), { width } = useWindowDimensions(), scale = Math.min(width / 390, 1.1);
  useLightStatusBar();
  return <View testID="support-detail" style={l.root}><CompactHero title={title} kind={heroKind} onBack={() => router.canGoBack() ? router.back() : fallback === 'profile' ? router.replace({ pathname: '/flow/[screen]', params: { screen: 'profile' } }) : router.replace('/destek')} />
    <ScrollView testID="support-detail-scroll" contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled" style={l.surface} contentContainerStyle={[l.inner, { paddingBottom: Math.max(24, inset.bottom + 16) }]}>{data.preview && <PreviewNote />}{children}</ScrollView>
  </View>;
}
export function SupportProfileScreen() {
  const data = useCustomer(), inset = useSafeAreaInsets(), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [help, setHelp] = useState(false), preview = supportPreview(__DEV__, data.preview);
  useLightStatusBar();
  async function logout() {
    if (data.preview) return;
    setBusy(true); setError('');
    try { await data.logout(); setConfirm(false); router.replace('/login'); }
    catch { setError('Çıkış yapılamadı. Lütfen tekrar deneyin.'); }
    finally { setBusy(false); }
  }
  return <View style={l.root}><ScrollView testID="support-profile-scroll" contentInsetAdjustmentBehavior="never" contentContainerStyle={l.profileContent}>
    <View testID="support-hero"><CompactHero title="Profilim" kind="profile" onBack={() => router.canGoBack() ? router.back() : router.replace('/destek')} onBell={() => go('notifications')} /></View>
    <View testID="profile-account" style={[l.hero, { marginHorizontal: 16, marginTop: 16, borderRadius: 22, paddingTop: 18, paddingBottom: 18 }]}>
      <T124HeroBackground />
      {preview && <PreviewNote hero />}
      <View style={l.identity}><View testID="profile-photo-area"><LinearGradient colors={['#7C9BAE', '#20445F', '#12324B']} style={l.avatar}><Icon name="user" color="white" size={55} /></LinearGradient><Pressable accessibilityRole="button" accessibilityLabel="Profil Fotoğrafı Ekle veya Değiştir" accessibilityState={{ disabled: true }} disabled style={{ position: 'absolute', right: -3, bottom: -3, width: 44, height: 44, borderRadius: 22, backgroundColor: '#EAD3C0', alignItems: 'center', justifyContent: 'center' }}><Icon name="camera" color={c.copperText} size={21} /></Pressable></View><View style={l.identityCopy}><Text style={l.name}>{preview?.name ?? 'Hesabım'}</Text><Text style={l.account}>Müşteri Hesabı</Text></View></View>
      <Text style={{ color: '#E4EDF3', fontSize: 11, lineHeight: 17, marginTop: 12 }}>Fotoğraf ekleme ve değiştirme henüz kullanılamıyor.</Text>
    </View>
    <View style={l.profileSurface}><View style={l.menu}>
      {supportSections.filter(item => item.screen === 'personal' || item.screen === 'addresses').map(item => <Row key={item.screen} compact testID={`support-${item.screen}`} label={item.label} icon={item.icon} onPress={() => go(item.screen)} />)}
      <View style={l.logout}><Action label="Çıkış Yap" icon="logout" outline onPress={() => setConfirm(true)} /></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Yardım ve Destek" onPress={() => router.navigate('/destek')} style={l.helpLink}><SupportIcon name="headphones" size={18} color={c.muted} /><Text style={l.helpText}>Yardım ve Destek</Text></Pressable>
    </View></View>
  </ScrollView>
  <Modal transparent visible={confirm} animationType="fade" onRequestClose={() => { if (!busy) setConfirm(false); }}><View style={l.scrim}><View accessibilityViewIsModal style={l.dialog}><Text style={l.label}>Çıkış yapmak istiyor musunuz?</Text><Info>{data.preview ? 'Önizleme modunda açık bir oturum bulunmuyor.' : 'Bu cihazdaki oturumunuz mevcut çıkış akışıyla temizlenir.'}</Info>{error ? <Text accessibilityRole="alert" style={l.error}>{error}</Text> : null}<Button label={busy ? 'Çıkış yapılıyor…' : 'Çıkış Yap'} disabled={busy || data.preview} onPress={() => void logout()} /><Button label="Vazgeç" tone="outline" disabled={busy} onPress={() => setConfirm(false)} /></View></View></Modal>
  <Modal transparent visible={help} animationType="slide" onRequestClose={() => setHelp(false)}><View style={l.scrim}><View accessibilityViewIsModal style={l.dialog}><Text accessibilityRole="header" style={l.label}>Yardım ve Destek</Text>{([{ label: 'Şikâyetlerim', icon: 'info', screen: 'complaints' }, { label: 'Garanti İşlemleri', icon: 'shield', screen: 'warranty' }, { label: 'İletişim', icon: 'mail', screen: 'contact' }] as const).map(item => <Row key={item.screen} label={item.label} icon={item.icon} onPress={() => { setHelp(false); go(item.screen); }} />)}<Button label="Kapat" tone="outline" onPress={() => setHelp(false)} /></View></View></Modal>
  </View>;
}
export function SupportDetailScreen({ screen }: { screen: SupportSection }) {
  const [preferences, setPreferences] = useState(initialNotificationPreferences);
  const data = useCustomer(), preview = supportPreview(__DEV__, data.preview);
  const title = supportSections.find(item => item.screen === screen)!.label;
  return <Shell title={title} heroKind={supportHeroKind(screen)} fallback={screen === 'personal' || screen === 'addresses' ? 'profile' : 'support'}>
    {screen === 'personal' && <><View style={l.group}>{[['Ad Soyad', 'user'], ['Telefon', 'phone'], ['E-posta', 'mail'], ['Doğum Tarihi', 'calendar']].map(([label, icon], index) => <Row key={label} label={label} icon={icon} detail={preview?.personal[index] ?? 'Bilgi henüz sağlanmadı'} trailing={<Icon name="arrow" color="#8A98A5" size={20} />} />)}</View><View style={l.bottom}><Action label="Bilgileri Güncelle" disabled /><Info>{preview ? 'Örnek alanlar düzenlenmez. Bilgi güncelleme henüz kullanılamıyor.' : 'Bilgi güncelleme henüz kullanılamıyor.'}</Info></View></>}
    {screen === 'addresses' && <><View style={l.group}>{(preview?.addresses ?? [{ label: 'Ev Adresim', icon: 'home', address: 'Adres bilgisi henüz sağlanmadı', default: false }, { label: 'İş Adresim', icon: 'briefcase', address: 'Adres bilgisi henüz sağlanmadı', default: false }, { label: 'Diğer Adres', icon: 'pin', address: 'Adres bilgisi henüz sağlanmadı', default: false }]).map(item => <Row key={item.label} label={item.label} icon={item.icon} detail={item.address} badge={item.default ? 'Varsayılan' : undefined} trailing={<Icon name="arrow" color="#8A98A5" size={20} />} />)}</View><View style={l.bottom}><Action label="Yeni Adres Ekle" icon="plus" outline disabled /><Info>Adres ekleme ve düzenleme henüz kullanılamıyor.</Info></View></>}
    {screen === 'payment-methods' && <>{preview ? <View style={l.group}>{preview.cards.map(card => <View key={card.lastFour} testID="support-demo-card" style={l.paymentCard}><View style={l.cardBrand}><SupportIcon name="card" size={27} color={c.navy} /><Text style={l.cardBrandLabel}>{card.brand}</Text></View><View style={l.copy}><Text style={l.cardNumber}>•••• {card.lastFour}</Text><Text style={l.detail}>Son Kullanma: {card.expiry}</Text></View><View accessibilityLabel={card.default ? 'Örnek varsayılan kart' : 'Örnek kart'} style={[l.selection, card.default && l.selected]}>{card.default && <Icon name="check" size={14} color="white" />}</View></View>)}</View> : <Row label="Kayıtlı Kartlar" icon="card" detail="Kart bilgileri henüz sağlanmadı" />}<View style={l.paymentAction}><Action label="Yeni Kart Ekle" icon="plus" outline disabled /></View><View style={l.securityNote}><Icon name="lock" size={25} /><View style={l.copy}><Text style={l.detail}>{preview ? 'Kartlar yalnız görsel örnektir. Kart bilgisi alınmaz ve saklanmaz.' : 'Bu sürümde kart eklenemez. Kart numarası veya güvenlik kodu istenmez.'}</Text></View></View></>}
    {screen === 'notification-settings' && <><View style={l.group}>{notificationOptions.map(item => <Row key={item.key} label={item.label} detail={item.detail} icon={item.key === 'campaigns' ? 'tag' : item.key === 'system' ? 'info' : item.icon} trailing={<View style={l.switchTouch}><Switch accessibilityLabel={item.label} value={preferences[item.key]} onValueChange={value => setPreferences(current => ({ ...current, [item.key]: value }))} trackColor={{ false: '#B0BDCA', true: '#167346' }} thumbColor="#FFFFFF" /></View>} />)}</View><Info>Tercihler bu ekrana özeldir; kaydedilmez ve cihaz bildirim iznini değiştirmez.</Info></>}
    {screen === 'security' && <><View style={l.group}><Row label="Şifre Değiştir" detail="Şifre yenileme" icon="lock" onPress={() => go('recover')} /><Row label="İki Aşamalı Doğrulama" detail="2FA · Henüz kullanılamıyor" icon="shield" trailing={<View style={l.switchTouch}><Switch accessibilityLabel="İki Aşamalı Doğrulama (2FA)" disabled value={false} /></View>} /><Row label="Telefon Doğrulaması" detail="Durum henüz sağlanmadı" icon="phone" /><Row label="E-posta Doğrulaması" detail="Durum henüz sağlanmadı" icon="mail" /></View><Info>Doğrulanmış hesap bilgisi olmadan doğrulama işareti gösterilmez.</Info></>}
    {screen === 'about' && <><View style={l.aboutBrand}><Brand stacked /><Text style={l.aboutDescription}>Müşteri Uygulaması</Text><Text style={l.version}>Sürüm {appConfig.expo.version}</Text></View><View style={l.group}>{[['Kullanım Koşulları', 'clipboard'], ['Gizlilik Politikası', 'shield'], ['Açık Kaynak Lisansları', 'info']].map(([label, icon]) => <Row key={label} label={label} icon={icon} detail="Henüz kullanılamıyor" />)}</View></>}
  </Shell>;
}
const type = { fontFamily: Platform.select({ ios: 'System', android: 'sans-serif', web: 'Arial' }) };
const l = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#244C68' }, profileContent: { flexGrow: 1, backgroundColor: '#F6F7FA' },
  hero: { paddingHorizontal: 23, paddingBottom: 35, overflow: 'hidden', backgroundColor: '#244C68' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 5 }, stacked: { flexDirection: 'column', gap: 4 },
  brandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, touch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  preview: { ...type, color: '#677888', fontSize: 9, lineHeight: 13, letterSpacing: .2, marginBottom: 4 }, previewHero: { color: '#E4DFD3', fontSize: 8, lineHeight: 11, marginTop: 2, marginBottom: 0 },
  title: { ...type, fontSize: 34, lineHeight: 42, fontWeight: '700', letterSpacing: -.8, color: 'white', marginTop: 12, marginBottom: 20 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 18 }, avatar: { width: 90, height: 90, borderRadius: 45, borderWidth: 2, borderColor: '#D3A17A', alignItems: 'center', justifyContent: 'center' }, identityCopy: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: '#9AB0BF', paddingLeft: 18, gap: 7 },
  name: { ...type, color: 'white', fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -.6 }, account: { ...type, color: '#E4EDF3', fontSize: 18, lineHeight: 25 },
  profileSurface: { flex: 1, marginTop: -18, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: '#F8F9FB' }, menu: { padding: 18, paddingTop: 17, gap: 5 },
  row: { minHeight: 108, paddingHorizontal: 17, paddingVertical: 18, flexDirection: 'row', alignItems: 'center', gap: 17, backgroundColor: '#FDFEFF', borderRadius: 20, borderWidth: 1, borderColor: '#E8ECF1', boxShadow: '0 4px 9px rgba(8,43,76,0.07)' },
  profileRow: { minHeight: 73, paddingVertical: 17, gap: 20 }, copy: { flex: 1, minWidth: 0, gap: 5 }, labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  label: { ...type, color: '#102638', fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -.35, flexShrink: 1 }, menuLabel: { fontSize: 20, lineHeight: 27, letterSpacing: -.5 }, detail: { ...type, color: '#384E60', fontSize: 16, lineHeight: 22, flexShrink: 1 },
  badge: { ...type, color: '#FFFFFF', backgroundColor: '#B86A32', fontSize: 10, lineHeight: 15, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9, overflow: 'hidden' }, pressed: { backgroundColor: '#FCF1E5' }, logout: { marginTop: 30, marginBottom: 0 },
  action: { minHeight: 58, borderRadius: 19, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#B55B26' }, actionOutline: { borderWidth: 1.3, borderColor: '#C86B32', backgroundColor: '#FFF5EB' }, actionUnavailable: { borderColor: '#B9835B' }, actionLabel: { ...type, fontSize: 19, lineHeight: 26, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  helpLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 }, helpText: { ...type, color: '#586A7C', fontSize: 13, lineHeight: 19 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 22, minHeight: 72 }, headerTitle: { ...type, flex: 1, color: 'white', fontSize: 22, lineHeight: 29, letterSpacing: -.5, textAlign: 'center', fontWeight: '700' },
  surface: { flex: 1, marginTop: -16, borderTopLeftRadius: 29, borderTopRightRadius: 29, backgroundColor: '#F8F9FB' }, inner: { flexGrow: 1, padding: 18, paddingTop: 24, gap: 18 }, group: { gap: 8 }, bottom: { marginTop: 'auto', paddingTop: 38, gap: 13 }, info: { ...type, fontSize: 13, lineHeight: 20, color: '#647585' },
  paymentCard: { minHeight: 112, paddingHorizontal: 17, paddingVertical: 20, gap: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: '#E8ECF1', boxShadow: '0 4px 9px rgba(8,43,76,0.07)' },
  cardBrand: { width: 58, alignItems: 'center', gap: 3 }, cardBrandLabel: { ...type, color: '#153F62', fontSize: 12, lineHeight: 17, fontWeight: '700', letterSpacing: .7 }, cardNumber: { ...type, color: '#102638', fontSize: 22, lineHeight: 28, fontWeight: '700' }, selection: { width: 21, height: 21, borderRadius: 11, borderWidth: 1.5, borderColor: '#9AA9B7', alignItems: 'center', justifyContent: 'center' }, selected: { backgroundColor: '#C86B32', borderColor: '#C86B32' }, paymentAction: { marginTop: 12 },
  securityNote: { marginTop: 6, backgroundColor: '#EAF0F5', padding: 19, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 15 }, switchTouch: { minWidth: 48, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  aboutBrand: { alignItems: 'center', paddingTop: 12, paddingBottom: 23, gap: 10 }, aboutDescription: { ...type, color: '#102638', fontSize: 18, lineHeight: 25 }, version: { ...type, color: '#263D51', fontSize: 14, lineHeight: 20, backgroundColor: '#E4E9EF', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, overflow: 'hidden' },
  scrim: { flex: 1, backgroundColor: '#00172CA6', justifyContent: 'center', padding: 20 }, dialog: { borderRadius: 25, backgroundColor: 'white', padding: 22, gap: 16 }, error: { ...type, color: c.red, fontSize: 14, lineHeight: 20 },
});