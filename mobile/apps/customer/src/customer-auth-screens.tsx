import React, { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCustomer } from './context';
import { go, Icon } from './design';
import { AuthButton, AuthField, AuthLink, AuthNotice, AuthShell, authStyles } from './auth-ui';
import { AuthArtwork } from './auth-artwork';
import { authEmail, authOutcome, loginError, newPasswordError, passwordRules, registrationError, type RegistrationFields } from './auth-policy';
import type { FlowScreen } from './model';
import { loginEntry } from './onboarding-state';

const art = (kind: 'mail' | 'lock' | 'shield', size?: number) => <View style={authStyles.center}><AuthArtwork kind={kind} size={size} /></View>;

export function CustomerLoginScreen() {
  const data = useCustomer();
  const { inspectAuth } = useLocalSearchParams<{ inspectAuth?: string | string[] }>();
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  if (loginEntry(data.state === 'ready', data.preview, inspectAuth) === 'home') return <Redirect href="/anasayfa" />;
  async function submit() {
    if (submitting.current || data.state === 'loading') return;
    const invalid = loginError(email, password); setError(invalid); setNotice('');
    if (invalid) return;
    if (data.preview || !data.enabled) { setNotice(data.preview ? 'Önizleme modunda giriş yapılmaz; bilgileriniz gönderilmedi.' : 'Güvenli müşteri giriş bağlantısı henüz etkin değil. Bilgileriniz gönderilmedi.'); return; }
    submitting.current = true; setBusy(true);
    try { await data.login(authEmail(email)!, password); }
    catch { setError('Giriş tamamlanamadı. Daha sonra tekrar deneyin.'); }
    finally { setPassword(''); submitting.current = false; setBusy(false); }
    // A resolved call is not proof of a customer session. Only the existing ready state redirects.
  }
  return <AuthShell title="Hesabınıza Giriş Yapın" description="HizmetPey'in ayrıcalıklı hizmetlerine hızlıca erişin." headerTitle>
    <AuthField label="E-posta adresiniz" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
    <AuthField label="Şifreniz" password value={password} onChangeText={setPassword} autoComplete="current-password" onSubmitEditing={() => void submit()} returnKeyType="go" />
    <View style={[authStyles.row, { justifyContent: 'space-between' }]}>
      <View accessible accessibilityRole="checkbox" aria-checked={true} aria-disabled={true} accessibilityLabel="Beni hatırla" accessibilityHint="Mevcut sürüm oturumu cihazda korur. Bu seçenek bağımsız değiştirilemiyor." accessibilityState={{ checked: true, disabled: true }} style={authStyles.row}><View style={styles.checked}><Icon name="check" color="white" size={17} /></View><Text style={styles.small}>Beni hatırla</Text></View>
      <AuthLink label="Şifremi Unuttum" onPress={() => go('recover')} />
    </View>
    {error || data.error ? <AuthNotice warning>{error || data.error}</AuthNotice> : null}
    <AuthButton label={busy || data.state === 'loading' ? 'Doğrulanıyor…' : 'Giriş Yap'} disabled={busy || data.state === 'loading'} onPress={() => void submit()} />
    <View style={styles.divider}><View style={styles.line} /><Text style={styles.small}>veya</Text><View style={styles.line} /></View>
    <Pressable accessibilityRole="button" accessibilityLabel="Apple ile Devam Et" onPress={() => setNotice('Apple ile giriş henüz etkin değil. Lütfen e-posta ve şifrenizle giriş yapın.')} style={[styles.social, { backgroundColor: '#000' }]}><Image testID="auth-apple-logo" source={require('../assets/auth-t119/apple-logo-white.png')} contentFit="contain" accessible={false} pointerEvents="none" style={{ position: 'absolute', left: 8, top: '50%', width: 44, height: 44, transform: [{ translateY: -22 }] }} /><Text style={[styles.socialLabel, { color: 'white' }]}>Apple ile Devam Et</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Google ile Devam Et" onPress={() => setNotice('Google ile giriş henüz etkin değil. Lütfen e-posta ve şifrenizle giriş yapın.')} style={styles.social}><Image testID="auth-google-logo" source={require('../assets/auth-t119/google-g.png')} contentFit="contain" accessible={false} pointerEvents="none" style={{ position: 'absolute', left: 20, top: '50%', width: 20, height: 20, transform: [{ translateY: -10 }] }} /><Text style={styles.socialLabel}>Google ile Devam Et</Text></Pressable>
    <Text style={styles.caption}>Apple ve Google ile giriş henüz etkin değil.</Text>
    {notice ? <AuthNotice warning>{notice}</AuthNotice> : null}
    <View style={[authStyles.row, { justifyContent: 'center', flexWrap: 'wrap' }]}><Text style={styles.small}>Hesabınız yok mu?</Text><AuthLink label="Kayıt Ol" onPress={() => go('register')} /></View>
  </AuthShell>;
}

export function CustomerAuthFlow({ screen }: { screen: FlowScreen }) {
  const [fields, setFields] = useState<RegistrationFields>({ firstName: '', lastName: '', email: '', phone: '', password: '', confirmation: '' });
  const [email, setEmail] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [document, setDocument] = useState<string | null>(null);
  const update = (key: keyof RegistrationFields) => (value: string) => setFields(old => ({ ...old, [key]: value }));
  function register() {
    const invalid = registrationError(fields); setError(invalid); setNotice('');
    if (!invalid) setNotice('Form bilgileri kontrol edildi. Güvenli mobil kayıt akışı ve güncel hukuki metinler henüz bağlı değil; hesap oluşturulmadı.');
  }
  const feedback = <>{error ? <AuthNotice warning>{error}</AuthNotice> : null}{notice ? <AuthNotice warning>{notice}</AuthNotice> : null}</>;
  if (screen === 'register') return <AuthShell heroTheme="register" compact headerTitle title="Kayıt Ol" description="HizmetPey'e katılın, eviniz için ihtiyacınız olan tüm hizmetlere kolayca ulaşın.">
    <AuthField compact icon="user" label="Adınız" value={fields.firstName} onChangeText={update('firstName')} autoComplete="given-name" autoCapitalize="words" maxLength={200} />
    <AuthField compact icon="user" label="Soyadınız" value={fields.lastName} onChangeText={update('lastName')} autoComplete="family-name" autoCapitalize="words" maxLength={200} />
    <AuthField compact label="E-posta adresiniz" value={fields.email} onChangeText={update('email')} keyboardType="email-address" autoComplete="email" />
    <View style={authStyles.row}><Text style={styles.phoneCode}>+90</Text><View style={{ flex: 1 }}><AuthField compact icon="phone" label="Telefon numaranız" value={fields.phone} onChangeText={update('phone')} keyboardType="phone-pad" autoComplete="tel-national" maxLength={20} /></View></View>
    <AuthField compact label="Şifreniz" password value={fields.password} onChangeText={update('password')} autoComplete="new-password" />
    <AuthField compact label="Şifreniz (Tekrar)" password value={fields.confirmation} onChangeText={update('confirmation')} autoComplete="new-password" />
    <View accessible accessibilityRole="checkbox" aria-checked={false} aria-disabled={true} accessibilityLabel="Kullanım Koşulları kabulü" accessibilityHint="Güncel metin bağlanana kadar onay alınmaz." accessibilityState={{ checked: false, disabled: true }} style={[authStyles.row, { minHeight: 32 }]}><View style={styles.unchecked} /><Text style={[styles.small, { flex: 1 }]}>Kullanım Koşulları'nı kabul ediyorum.</Text></View>
    <View style={[authStyles.row, { justifyContent: 'space-between' }]}><AuthLink label="Kullanım Koşulları" onPress={() => setDocument('Kullanım Koşulları')} /><AuthLink label="Aydınlatma Metni" onPress={() => setDocument('Aydınlatma Metni')} /></View>
    {feedback}
    <AuthButton label="Kayıt Ol" onPress={register} />
    <Text style={styles.caption}>Mobil kayıt henüz etkin değil. Bilgileriniz gönderilmez.</Text>
    <View style={[authStyles.row, { justifyContent: 'center' }]}><Text style={styles.small}>Zaten hesabınız var mı?</Text><AuthLink label="Giriş Yap" onPress={() => router.replace('/login')} /></View>
    <Modal visible={document !== null} transparent animationType="fade" onRequestClose={() => setDocument(null)}><View style={styles.scrim}><View accessibilityViewIsModal style={styles.document}><Text accessibilityRole="header" style={authStyles.title}>{document}</Text><Text style={authStyles.body}>Bu uygulama için doğrulanmış güncel metin henüz bağlanmadı. Eksik hukuki içerik yerine geçecek bir metin sunulmuyor.</Text>{document === 'Aydınlatma Metni' && <Text style={authStyles.body}>Aydınlatma metni bilgilendirme içindir; burada ayrı bir açık rıza onayı alınmaz.</Text>}<AuthButton label="Kapat" onPress={() => setDocument(null)} /></View></View></Modal>
  </AuthShell>;
  if (screen === 'verify') return <AuthShell heroTheme="verify" title="E-posta Doğrulama" description="Hesabınızı etkinleştirmek için kayıt akışından gelen doğrulanmış e-posta bilgisi ve bağlantı gereklidir." illustration={art('mail')}>
    <AuthNotice>Doğrulanmış kayıt oturumu bulunmuyor. E-posta adresi veya gönderim sonucu alınamadı.</AuthNotice>
    <AuthButton label="E-postamı Kontrol Ettim" outline onPress={() => setNotice('Doğrulama durumu kontrol edilemiyor. Mobil kayıt ve doğrulama bağlantısı henüz etkin değil.')} />
    <AuthLink label="Tekrar Gönder" onPress={() => setNotice('Doğrulanmış bir kayıt isteği olmadığı için e-posta gönderilemez.')} />
    {feedback}<AuthNotice>Bir doğrulama iletisi aldıysanız spam (gereksiz) klasörünü de kontrol edin.</AuthNotice>
    <AuthLink label="Giriş Yap'a Dön" onPress={() => router.replace('/login')} />
  </AuthShell>;
  if (screen === 'recover') return <AuthShell heroTheme="recover" title="Şifremi Unuttum" description="Şifrenizi sıfırlamak için e-posta adresinizi girin. Uygun bir hesap varsa güvenli yenileme bağlantısı gerekir.">
    <View style={{ height: 12 }} /><AuthField label="E-posta adresiniz" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
    {feedback}<AuthButton label="Şifre Yenileme Bağlantısı Gönder" onPress={() => { const invalid = !authEmail(email); setError(invalid ? 'Geçerli bir e-posta adresi girin.' : ''); setNotice(invalid ? '' : 'Mobil şifre yenileme bağlantısı henüz etkin değil. E-posta gönderilmedi.'); }} />
    {art('lock', 150)}<AuthNotice>Hesabın kayıtlı olup olmadığı açıklanmaz. Bu ekranda gerçek e-posta gönderimi henüz etkin değil.</AuthNotice>
    <AuthLink label="Giriş Yap'a Dön" onPress={() => router.replace('/login')} />
  </AuthShell>;
  if (screen === 'new-password') return <AuthShell heroTheme="new-password" title="Yeni Şifre Belirle" description="Hesabınız için yeni ve güçlü bir şifre belirleyin." illustration={art('lock', 112)}>
    <AuthField label="Yeni şifre" password value={fields.password} onChangeText={update('password')} autoComplete="new-password" />
    <AuthField label="Yeni şifre (Tekrar)" password value={fields.confirmation} onChangeText={update('confirmation')} autoComplete="new-password" />
    <View style={styles.rules}>{passwordRules(fields.password).map(rule => <View key={rule.label} style={authStyles.row}><Icon name={rule.ok ? 'check' : 'info'} color={rule.ok ? '#AA5927' : '#6A7A87'} size={16} /><Text style={styles.small}>{rule.label}</Text></View>)}</View>
    <AuthNotice warning>Geçerli bir yenileme bağlantısı doğrulanmadı. Bu rotadan doğrudan şifre değiştirilemez.</AuthNotice>
    {feedback}<AuthButton label="Şifremi Güncelle" onPress={() => { setError(newPasswordError(fields.password, fields.confirmation)); setNotice('Şifre güncellemek için doğrulanmış yenileme yetkisi gerekiyor. Şifreniz değiştirilmedi.'); }} />
    <AuthLink label="Yeni yenileme bağlantısı iste" onPress={() => go('recover')} />
  </AuthShell>;
  const outcome = authOutcome(screen === 'email-sent' ? 'email-sent' : 'password-changed');
  return <AuthShell heroTheme={screen === 'email-sent' ? 'email-sent' : 'password-changed'} title={outcome.title} description={outcome.description} illustration={art(screen === 'email-sent' ? 'mail' : 'shield', 140)}>
    <AuthNotice warning>Bu rota tek başına işlem sonucu değildir. Doğrulanmış sunucu yanıtı olmadan başarı gösterilmez.</AuthNotice>
    <AuthNotice>{screen === 'email-sent' ? 'E-posta ve spam klasörü bilgileri, yalnız gerçek istek sonucu geldiğinde gösterilecek.' : 'Yeni bir yenileme bağlantısı isteyebilir veya mevcut giriş ekranına dönebilirsiniz.'}</AuthNotice>
    <AuthButton label={screen === 'email-sent' ? "Giriş Yap'a Dön" : 'Giriş Yap'} outline onPress={() => router.replace('/login')} />
    <AuthLink label="Şifremi Unuttum" onPress={() => go('recover')} />
  </AuthShell>;
}
const styles = StyleSheet.create({
  small: { color: '#22394C', fontSize: 13, lineHeight: 18 }, caption: { color: '#64717D', fontSize: 11, lineHeight: 15, textAlign: 'center' }, checked: { width: 22, height: 22, backgroundColor: '#CC7333', borderRadius: 5, alignItems: 'center', justifyContent: 'center' }, unchecked: { width: 22, height: 22, borderRadius: 5, borderWidth: 1, borderColor: '#AAB5BF', backgroundColor: '#F2F4F6' }, divider: { flexDirection: 'row', alignItems: 'center', gap: 12 }, line: { height: 1, backgroundColor: '#DDE2E7', flex: 1 }, social: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: '#D9E0E5', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: '#FAFBFC' }, socialLabel: { color: '#12283E', fontSize: 17, fontWeight: '500' }, phoneCode: { color: '#243E53', fontSize: 15, paddingLeft: 8 }, rules: { backgroundColor: '#F3F5F7', padding: 12, gap: 5, borderRadius: 14 }, scrim: { flex: 1, backgroundColor: '#001A2B80', alignItems: 'center', justifyContent: 'center', padding: 24 }, document: { backgroundColor: 'white', borderRadius: 24, padding: 20, width: '100%', maxWidth: 480, gap: 16 },
});
