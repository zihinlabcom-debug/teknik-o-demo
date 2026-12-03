import {useSessionWhen} from '@hizmetpey/ui';
import {useRegistrationForm} from '../../../packages/ui/src/use-registration-form';
import {RegistrationDetails} from '../../../packages/ui/src/registration-details';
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
  async function google() {
    if (submitting.current || data.state === 'loading') return;
    if (data.preview || !data.enabled) { setNotice('Güvenli giriş bağlantısı etkin değil. Bilgileriniz gönderilmedi.'); return; }
    submitting.current = true; setBusy(true); setNotice(''); setError('');
    try { await data.googleLogin(); } catch { setError('Google ile giriş tamamlanamadı.'); }
    finally { submitting.current = false; setBusy(false); }
  }
  async function apple(){if(submitting.current||data.state==='loading')return;if(data.preview||!data.enabled){setNotice('Apple ile giriş bu ortamda etkin değil.');return}submitting.current=true;setBusy(true);setNotice('');setError('');try{await data.appleLogin()}catch{setError('Apple ile giriş tamamlanamadı.')}finally{submitting.current=false;setBusy(false)}}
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
    <Pressable accessibilityRole="button" accessibilityLabel="Apple ile Devam Et" disabled={busy||data.state==='loading'} onPress={()=>void apple()} style={[styles.social, { backgroundColor: '#000' }]}><Image testID="auth-apple-logo" source={require('../assets/auth-t119/apple-logo-white.png')} contentFit="contain" accessible={false} pointerEvents="none" style={{ position: 'absolute', left: 8, top: '50%', width: 44, height: 44, transform: [{ translateY: -22 }] }} /><Text style={[styles.socialLabel, { color: 'white' }]}>Apple ile Devam Et</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Google ile Devam Et" disabled={busy || data.state==='loading'} onPress={() => void google()} style={styles.social}><Image testID="auth-google-logo" source={require('../assets/auth-t119/google-g.png')} contentFit="contain" accessible={false} pointerEvents="none" style={{ position: 'absolute', left: 20, top: '50%', width: 20, height: 20, transform: [{ translateY: -10 }] }} /><Text style={styles.socialLabel}>Google ile Devam Et</Text></Pressable>
    <Text style={styles.caption}>Sosyal giriş kullanılabilirliği sağlayıcı yapılandırmasına bağlıdır. Apple girişi iOS ve sağlayıcı/native yapılandırması gerektirir.</Text>
    {notice ? <AuthNotice warning>{notice}</AuthNotice> : null}
    <View style={[authStyles.row, { justifyContent: 'center', flexWrap: 'wrap' }]}><Text style={styles.small}>Hesabınız yok mu?</Text><AuthLink label="Kayıt Ol" onPress={() => go('register')} /></View>
  </AuthShell>;
}

export function CustomerAuthFlow({ screen }: { screen: FlowScreen }) {
  const data=useCustomer(),session=useSessionWhen(!data.preview),registration=useRegistrationForm(!data.preview&&(screen==='register'||screen==='verify'));
  const registrationDone=!data.preview&&!!session?.registrationCompleted();
  const recoveryRequested=!data.preview&&!!session?.recoveryRequestAccepted();
  const pending=useRef(false),[busy,setBusy]=useState(false);
  async function recover(){if(pending.current)return;const valid=authEmail(email);setError(valid?'':'Geçerli bir e-posta adresi girin.');if(!valid)return;
   if(data.preview||!data.enabled){setNotice('Güvenli bağlantı etkin değil. E-posta gönderilmedi.');return;}
   pending.current=true;setBusy(true);setNotice('');try{await data.requestPasswordRecovery(valid);setNotice('Hesabınız uygunsa şifre yenileme bağlantısı gönderilecektir.');go('email-sent');}catch{setError('Şifre yenileme isteği tamamlanamadı. Mobil dönüş adresi yapılandırması ve bağlantı kontrol edilmeli.');}finally{pending.current=false;setBusy(false);}
  }
  async function reset(){if(pending.current)return;const invalid=newPasswordError(fields.password,fields.confirmation);setError(invalid);if(invalid)return;
   if(data.preview||!data.recoveryAllowed){setError('Doğrulanmış yenileme bağlantısı gerekiyor.');return;}pending.current=true;setBusy(true);
   try{await data.resetPassword(fields.password);setFields(old=>({...old,password:'',confirmation:''}));go('password-changed');}catch{setError('İşlem sonucu doğrulanamadı. Yeniden giriş deneyin veya yeni bir yenileme bağlantısı isteyin.');}finally{pending.current=false;setBusy(false);}
  }

  const [fields, setFields] = useState<RegistrationFields>({ firstName: '', lastName: '', email: '', phone: '', password: '', confirmation: '' });
  const [email, setEmail] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [document, setDocument] = useState<string | null>(null);
  const update = (key: keyof RegistrationFields) => (value: string) => setFields(old => ({ ...old, [key]: value }));
  async function register(){const invalid=registrationError(fields);setError(invalid);setNotice('');if(invalid||data.preview)return;await registration.begin({email:authEmail(fields.email)!,fullName:(fields.firstName+' '+fields.lastName).trim(),phone:fields.phone},fields.password);setFields(old=>({...old,password:'',confirmation:''}));}
  const feedback = <>{error ? <AuthNotice warning>{error}</AuthNotice> : null}{notice ? <AuthNotice warning>{notice}</AuthNotice> : null}</>;
  if (screen === 'register') return <AuthShell heroTheme="register" compact headerTitle title="Kayıt Ol" description="HizmetPey'e katılın, eviniz için ihtiyacınız olan tüm hizmetlere kolayca ulaşın.">
    <AuthField compact icon="user" label="Adınız" value={fields.firstName} onChangeText={update('firstName')} autoComplete="given-name" autoCapitalize="words" maxLength={200} />
    <AuthField compact icon="user" label="Soyadınız" value={fields.lastName} onChangeText={update('lastName')} autoComplete="family-name" autoCapitalize="words" maxLength={200} />
    <AuthField compact label="E-posta adresiniz" value={fields.email} onChangeText={update('email')} keyboardType="email-address" autoComplete="email" />
    <View style={authStyles.row}><Text style={styles.phoneCode}>+90</Text><View style={{ flex: 1 }}><AuthField compact icon="phone" label="Telefon numaranız" value={fields.phone} onChangeText={update('phone')} keyboardType="phone-pad" autoComplete="tel-national" maxLength={20} /></View></View>
    <AuthField compact label="Şifreniz" password value={fields.password} onChangeText={update('password')} autoComplete="new-password" />
    <AuthField compact label="Şifreniz (Tekrar)" password value={fields.confirmation} onChangeText={update('confirmation')} autoComplete="new-password" />
    <RegistrationDetails state={registration}/>{!registration.pending&&!registration.completed?<><AuthButton label="Mevcut Google/Apple Oturumunun Profilini Tamamla" outline disabled={registration.busy||!registration.ready||data.preview||fields.firstName.trim().length+fields.lastName.trim().length<2||!fields.phone} onPress={()=>void registration.finishProfile({email:fields.email,fullName:(fields.firstName+' '+fields.lastName).trim(),phone:fields.phone})}/><Text style={styles.caption}>Bu seçenek yeni Auth kullanıcısı oluşturmaz. Önce sağlayıcıyla giriş yapmalısınız; e-posta mevcut doğrulanmış oturumdan alınır. Mevcut profilin rolü değiştirilmez.</Text></>:null}
    {registration.completed||registrationDone?<AuthLink label="Kayıt Sonucunu Gör" onPress={()=>go('account-created')}/>:null}{feedback}{registration.error?<AuthNotice warning>{registration.error}</AuthNotice>:null}{registration.message?<AuthNotice>{registration.message}</AuthNotice>:null}
    {registration.pending?<><AuthField label="6 haneli e-posta kodu" value={registration.code} onChangeText={registration.setCode} keyboardType="number-pad" maxLength={6}/><AuthButton label="E-posta Kodunu Doğrula" disabled={registration.busy||registration.code.length!==6} onPress={()=>void registration.verify()}/><AuthLink label="Yeni Kod İste" onPress={()=>void registration.resend()}/></>:!registration.completed?<AuthButton label={registration.busy?'Gönderiliyor…':'Kayıt Ol'} disabled={registration.busy||!registration.ready||data.preview} onPress={()=>void register()}/>:null}
    <View style={[authStyles.row, { justifyContent: 'center' }]}><Text style={styles.small}>Zaten hesabınız var mı?</Text><AuthLink label="Giriş Yap" onPress={() => router.replace('/login')} /></View>
    <Modal visible={document !== null} transparent animationType="fade" onRequestClose={() => setDocument(null)}><View style={styles.scrim}><View accessibilityViewIsModal style={styles.document}><Text accessibilityRole="header" style={authStyles.title}>{document}</Text><Text style={authStyles.body}>Bu uygulama için doğrulanmış güncel metin henüz bağlanmadı. Eksik hukuki içerik yerine geçecek bir metin sunulmuyor.</Text>{document === 'Aydınlatma Metni' && <Text style={authStyles.body}>Aydınlatma metni bilgilendirme içindir; burada ayrı bir açık rıza onayı alınmaz.</Text>}<AuthButton label="Kapat" onPress={() => setDocument(null)} /></View></View></Modal>
  </AuthShell>;
  if(screen==='account-created')return <AuthShell heroTheme="verify" title={registrationDone?'Kaydınız Tamamlandı':'Kayıt Tamamlanamadı'} description={registrationDone?'Hesabınızla giriş yapabilirsiniz.':'Kayıt işlemini tamamlamak için kayıt adımlarına geri dönün.'} illustration={art('shield',140)}><AuthButton label="Giriş Yap" onPress={()=>router.replace('/login')}/></AuthShell>;
  if(screen==='email-sent')return <AuthShell heroTheme="email-sent" title={recoveryRequested?'Yenileme İsteği Kabul Edildi':'İstek Sonucu Doğrulanmadı'} description={recoveryRequested?'Hesabınız uygunsa yenileme bağlantısı gönderilecektir. Bu yanıt hesabın varlığını veya e-posta teslimini doğrulamaz.':'Doğrulanmış bir yenileme isteği bulunmuyor.'} illustration={art('mail',140)}><AuthLink label="Yeni Yenileme Bağlantısı İste" onPress={()=>go('recover')}/><AuthButton label="Giriş Yap" onPress={()=>router.replace('/login')}/></AuthShell>;
  if (screen === 'verify') return <AuthShell heroTheme="verify" title="E-posta Doğrulama" description="Doğrulama mevcut kayıt isteğinizin e-posta adresine ve işlem niyetine bağlıdır." illustration={art('mail')}>
    {registration.completed?<AuthNotice>E-posta adresiniz doğrulandı ve kaydınız tamamlandı.</AuthNotice>:registration.pending?<><AuthField label="6 haneli e-posta kodu" value={registration.code} onChangeText={registration.setCode} keyboardType="number-pad" maxLength={6}/><AuthButton label="E-posta Kodunu Doğrula" disabled={registration.busy||registration.code.length!==6} onPress={()=>void registration.verify()}/>{!registration.busy?<AuthLink label="Tekrar Gönder" onPress={()=>void registration.resend()}/>:null}</>:<AuthNotice>Doğrulanmayı bekleyen bir kayıt bulunmuyor. Kayıt ekranından yeniden başlayabilirsiniz.</AuthNotice>}
    {registration.error?<AuthNotice warning>{registration.error}</AuthNotice>:null}{registration.message?<AuthNotice>{registration.message}</AuthNotice>:null}
    {registration.completed||registrationDone?<AuthLink label="Kayıt Sonucunu Gör" onPress={()=>go('account-created')}/>:null}<AuthLink label="Kayıt Akışına Dön" onPress={()=>go('register')}/><AuthLink label="Giriş Yap'a Dön" onPress={()=>router.replace('/login')} />
  </AuthShell>;
  if (screen === 'recover') return <AuthShell heroTheme="recover" title="Şifremi Unuttum" description="Şifrenizi sıfırlamak için e-posta adresinizi girin. Uygun bir hesap varsa güvenli yenileme bağlantısı gerekir.">
    <View style={{ height: 12 }} /><AuthField label="E-posta adresiniz" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
    {feedback}<AuthButton label="Şifre Yenileme Bağlantısı Gönder" disabled={busy} onPress={() => void recover()} />
    {art('lock', 150)}
    <AuthLink label="Giriş Yap'a Dön" onPress={() => router.replace('/login')} />
  </AuthShell>;
  if (screen === 'new-password') return <AuthShell heroTheme="new-password" title="Yeni Şifre Belirle" description="Hesabınız için yeni ve güçlü bir şifre belirleyin." illustration={art('lock', 112)}>
    <AuthField label="Yeni şifre" password value={fields.password} onChangeText={update('password')} autoComplete="new-password" />
    <AuthField label="Yeni şifre (Tekrar)" password value={fields.confirmation} onChangeText={update('confirmation')} autoComplete="new-password" />
    <View style={styles.rules}>{passwordRules(fields.password).map(rule => <View key={rule.label} style={authStyles.row}><Icon name={rule.ok ? 'check' : 'info'} color={rule.ok ? '#AA5927' : '#6A7A87'} size={16} /><Text style={styles.small}>{rule.label}</Text></View>)}</View>
    {!data.recoveryAllowed && <AuthNotice warning>Geçerli bir yenileme bağlantısı doğrulanmadı. Bu rotadan doğrudan şifre değiştirilemez.</AuthNotice>}
    {feedback}<AuthButton label="Şifremi Güncelle" disabled={busy || !data.recoveryAllowed} onPress={() => void reset()} />
    <AuthLink label="Yeni yenileme bağlantısı iste" onPress={() => go('recover')} />
  </AuthShell>;
  if(screen==='password-changed'&&data.passwordChanged)return <AuthShell heroTheme="password-changed" title="Şifreniz Güncellendi" description="Sunucu şifre değişikliğini doğruladı." illustration={art('shield',140)}><AuthNotice>{data.sessionsRevoked?'Önceki oturumların iptali doğrulandı.':'Şifre değişti; uzak oturumların iptali doğrulanamadı.'}</AuthNotice><AuthButton label="Giriş Yap" onPress={()=>router.replace('/login')}/></AuthShell>;
  const outcome = authOutcome('password-changed');
  return <AuthShell heroTheme={'password-changed'} title={outcome.title} description={outcome.description} illustration={art('shield', 140)}>
    <AuthNotice warning>Bu rota tek başına işlem sonucu değildir. Doğrulanmış sunucu yanıtı olmadan başarı gösterilmez.</AuthNotice>
    <AuthNotice>{'Yeni bir yenileme bağlantısı isteyebilir veya mevcut giriş ekranına dönebilirsiniz.'}</AuthNotice>
    <AuthButton label={'Giriş Yap'} outline onPress={() => router.replace('/login')} />
    <AuthLink label="Şifremi Unuttum" onPress={() => go('recover')} />
  </AuthShell>;
}
const styles = StyleSheet.create({
  small: { color: '#22394C', fontSize: 13, lineHeight: 18 }, caption: { color: '#64717D', fontSize: 11, lineHeight: 15, textAlign: 'center' }, checked: { width: 22, height: 22, backgroundColor: '#CC7333', borderRadius: 5, alignItems: 'center', justifyContent: 'center' }, unchecked: { width: 22, height: 22, borderRadius: 5, borderWidth: 1, borderColor: '#AAB5BF', backgroundColor: '#F2F4F6' }, divider: { flexDirection: 'row', alignItems: 'center', gap: 12 }, line: { height: 1, backgroundColor: '#DDE2E7', flex: 1 }, social: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: '#D9E0E5', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: '#FAFBFC' }, socialLabel: { color: '#12283E', fontSize: 17, fontWeight: '500' }, phoneCode: { color: '#243E53', fontSize: 15, paddingLeft: 8 }, rules: { backgroundColor: '#F3F5F7', padding: 12, gap: 5, borderRadius: 14 }, scrim: { flex: 1, backgroundColor: '#001A2B80', alignItems: 'center', justifyContent: 'center', padding: 24 }, document: { backgroundColor: 'white', borderRadius: 24, padding: 20, width: '100%', maxWidth: 480, gap: 16 },
});
