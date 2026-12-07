import {LegalDocument,type LegalDocumentKind} from '../../../packages/ui/src/legal-document';
import {useNotificationPreferences} from '../../../packages/ui/src/use-notification-preferences';
import React, { useCallback, useState, useEffect, useRef, type ReactNode } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Switch, Modal, Platform, StatusBar, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { useCustomer } from './context';
import { profileWrite, defaultFirst } from './profile-policy';
import type { Locations } from '@hizmetpey/contracts';
import { Button, Field, Icon, c, go } from './design';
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
      <View style={l.identity}><View testID="profile-photo-area">{!preview&&data.profile?.avatarUrl?<Image source={{uri:data.profile.avatarUrl}} style={l.avatar} contentFit="cover" accessibilityLabel="Profil fotoğrafınız"/>:<LinearGradient colors={['#7C9BAE', '#20445F', '#12324B']} style={l.avatar}><Icon name="user" color="white" size={55} /></LinearGradient>}<Pressable accessibilityRole="button" accessibilityLabel="Profil Fotoğrafı Ekle veya Değiştir" accessibilityState={{ disabled: !!preview }} disabled={!!preview} onPress={()=>router.push('/profile/photo')} style={{ position: 'absolute', right: -3, bottom: -3, width: 44, height: 44, borderRadius: 22, backgroundColor: '#EAD3C0', alignItems: 'center', justifyContent: 'center' }}><Icon name="camera" color={c.copperText} size={21} /></Pressable></View><View style={l.identityCopy}><Text style={l.name}>{preview?.name ?? data.profile?.name ?? 'Hesabım'}</Text><Text style={l.account}>Müşteri Hesabı</Text></View></View>
      <Text style={{ color: '#E4EDF3', fontSize: 11, lineHeight: 17, marginTop: 12 }}>Fotoğrafınız yalnız hesabınıza kaydedilir.</Text>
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
  const [legal,setLegal]=useState<LegalDocumentKind|null>(null);
  const [preferences, setPreferences] = useState(initialNotificationPreferences);
  const [editor,setEditor]=useState<number|'name'|'new'|null>(null),[remove,setRemove]=useState<{owner:string;id:string}|null>(null),[dialogOwner,setDialogOwner]=useState<string|null>(null),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
  const pending=useRef(false);
  const data = useCustomer(), preview = supportPreview(__DEV__, data.preview);
  const notification=useNotificationPreferences(!data.preview&&screen==='notification-settings');
  const title = supportSections.find(item => item.screen === screen)!.label;
  function openEditor(kind:number|'name'|'new'){setDialogOwner(data.accountId);setEditor(kind)}
  async function changeAddresses(index:number,deleting:boolean){
    if(pending.current||!data.profile||data.preview)return;
    const rows=data.addresses??[];if(!rows[index]||deleting&&(remove?.owner!==data.accountId||remove.id!==rows[index].id))return;
    pending.current=true;setSaving(true);setSaveError('');
    try{await data.saveProfile(profileWrite(data.profile.name,deleting?rows.filter((_,i)=>i!==index):defaultFirst(rows,index)));setRemove(null);}
    catch{setRemove(null);setSaveError('İşlem sonucu doğrulanamadı. Güncel bilgileri yenileyin.');data.reloadProfile();}
    finally{pending.current=false;setSaving(false);}
  }
  return <Shell title={title} heroKind={supportHeroKind(screen)} fallback={screen === 'personal' || screen === 'addresses' ? 'profile' : 'support'}>
    {!data.preview && (screen === 'personal' || screen === 'addresses') && <>{data.profileError ? <Text accessibilityRole="alert" style={l.error}>{data.profileError}</Text> : null}{data.profileLoading ? <Info>Bilgiler yükleniyor…</Info> : null}<Action label="Bilgileri Yenile" outline onPress={data.reloadProfile} />{screen==='addresses' && !data.profileLoading && !data.profileError && !data.addresses?.length ? <Info>Kayıtlı adresiniz bulunmuyor.</Info> : null}</>}
    {saveError?<Text accessibilityRole="alert" style={l.error}>{saveError}</Text>:null}
    {screen==='personal'&&<><View style={l.group}>{(preview?[['Ad Soyad','user'],['Telefon','phone'],['E-posta','mail'],['Doğum Tarihi','calendar']]:[['Ad Soyad','user'],['Telefon','phone'],['E-posta','mail']]).map(([label,icon],index)=><Row key={label} label={label} icon={icon} detail={preview?.personal[index]??(index===0?data.profile?.name:index===1?data.profile?.phone:index===2?data.profile?.email:undefined)??(data.profileLoading?'Yükleniyor…':'Bilgi henüz sağlanmadı')} onPress={!preview&&data.profile?index===0?()=>openEditor('name'):index===1?()=>router.push('/profile/phone'):index===2?()=>router.push('/profile/security'):undefined:undefined} trailing={<Icon name="arrow" color="#8A98A5" size={20}/>}/>)}</View><View style={l.bottom}><Action label="Bilgileri Güncelle" disabled={!!preview||!data.profile||data.profileLoading} onPress={()=>openEditor('name')}/><Info>Telefon ayrı doğrulama akışından güncellenir. E-posta satırı yalnız mevcut doğrulama durumunu açar. E-posta değiştirme mevcut profil sözleşmesinde desteklenmediği için bu ekrandan kaydedilemez.</Info></View></>}
    {screen==='addresses'&&<><View style={l.group}>{preview?preview.addresses.map(item=><Row key={item.label} label={item.label} icon={item.icon} detail={item.address} badge={item.default?'Varsayılan':undefined} trailing={<Icon name="arrow" color="#8A98A5" size={20}/>}/>):(data.addresses??[]).map((item,index)=><View key={item.id} style={{gap:8}}><Row label={item.label} icon="pin" detail={[item.addressLine,item.district,item.city].join(', ')} badge={item.isDefault?'Varsayılan':undefined} onPress={()=>openEditor(index)}/><View style={{gap:8}}>{!item.isDefault?<Action label={item.label+' adresini varsayılan yap'} outline disabled={saving} onPress={()=>void changeAddresses(index,false)}/>:null}<Action label={item.label+' adresini sil'} outline disabled={saving} onPress={()=>{if(data.accountId)setRemove({owner:data.accountId,id:item.id})}}/></View></View>)}</View><View style={l.bottom}><Action label="Yeni Adres Ekle" icon="plus" outline disabled={!!preview||!data.profile||data.profileLoading||(data.addresses?.length??0)>=3} onPress={()=>openEditor('new')}/><Info>En fazla üç adres saklanır. İlk adres varsayılandır.</Info></View></>}
    {editor!==null&&dialogOwner===data.accountId&&!data.preview&&data.profile?<ProfileEditor key={data.accountId+':'+String(editor)} kind={editor} onClose={()=>setEditor(null)}/>:null}
    <Modal visible={remove!==null&&remove.owner===data.accountId} transparent animationType="fade" onRequestClose={()=>{if(!saving)setRemove(null)}}><View style={l.scrim}><View accessibilityViewIsModal style={l.dialog}><Text style={l.label}>Adres silinsin mi?</Text><Info>Adres profilinizden kaldırılır. Mevcut hizmet kayıtları bu işlemle silinmez.</Info>{saveError?<Text accessibilityRole="alert" style={l.error}>{saveError}</Text>:null}<Action label={saving?'Kaydediliyor…':'Adresi Sil'} disabled={saving} onPress={()=>{if(remove!==null&&remove.owner===data.accountId){const index=(data.addresses??[]).findIndex(row=>row.id===remove.id);if(index>=0)void changeAddresses(index,true)}}}/><Action label="Vazgeç" outline disabled={saving} onPress={()=>setRemove(null)}/></View></View></Modal>
    {screen === 'payment-methods' && <><Row label="Kayıtlı Kartlar" icon="card" detail="Henüz kullanıma açık değil" /><View style={l.paymentAction}><Action label="Yeni Kart Ekle" icon="plus" outline disabled /></View></>}
    {screen === 'notification-settings' && <><View style={l.group}>{notificationOptions.filter(item=>item.key!=='campaigns').map(item => <Row key={item.key} label={item.label} detail={item.detail} icon={item.key === 'system' ? 'info' : item.icon} trailing={<View style={l.switchTouch}><Switch accessibilityLabel={item.label} value={data.preview?preferences[item.key]:notification.values[item.key]} disabled={!data.preview&&(!notification.ready||notification.busy)} onValueChange={value => data.preview?setPreferences(current => ({ ...current, [item.key]: value })):notification.change(item.key,value)} trackColor={{ false: '#B0BDCA', true: '#167346' }} thumbColor="#FFFFFF" /></View>} />)}</View>{!data.preview&&notification.error?<Info>{notification.error}</Info>:null}{!data.preview&&notification.message?<Info>{notification.message}</Info>:null}{!data.preview?<Action label="Tercihleri Yenile" outline onPress={notification.reload}/>:null}{!data.preview?<Action label="Tercihleri Kaydet" disabled={!notification.ready||notification.busy} onPress={()=>void notification.save()}/>:null}</>}
    {screen === 'security' && <><View style={l.group}><Row label="Şifre Değiştir" detail="Şifre yenileme" icon="lock" onPress={() => go('recover')} /><Row label="İki Aşamalı Doğrulama" detail="Henüz kullanılamıyor" icon="shield" trailing={<View style={l.switchTouch}><Switch accessibilityLabel="İki Aşamalı Doğrulama" disabled value={false} /></View>} /><Row label="Telefon Doğrulaması" detail="Durumu görüntüle" icon="phone" onPress={!preview?()=>router.push('/profile/phone'):undefined} /><Row label="E-posta Doğrulaması" detail="Durumu görüntüle" icon="mail" onPress={!preview?()=>router.push('/profile/security'):undefined} /></View></>}
    {screen === 'about' && <><View style={l.aboutBrand}><Brand stacked /><Text style={l.aboutDescription}>Müşteri Uygulaması</Text><Text style={l.version}>Sürüm {Constants.expoConfig?.version ?? '0.0.1'}</Text></View><View style={l.group}>{([['Kullanım Koşulları','clipboard','terms'],['Gizlilik Politikası','shield','privacy'],['Açık Kaynak Lisansları','info','licenses']] as const).map(([label,icon,kind])=><Row key={kind} label={label} icon={icon} detail={kind==='licenses'?'Kilitli bağımlılık lisans kimlikleri':'Sunucudaki güncel sürümü aç'} onPress={()=>setLegal(kind)}/>)}</View></>}
    {legal?<LegalDocument key={(data.accountId??'anonymous')+':'+legal} kind={legal} enabled={!data.preview} onClose={()=>setLegal(null)}/>:null}
  </Shell>;
}
function ProfileEditor({kind,onClose}:{kind:number|'name'|'new';onClose:()=>void}){
 const data=useCustomer(),[snapshot]=useState(()=>({profile:data.profile!,addresses:data.addresses??[]}));
 const existing=typeof kind==='number'?snapshot.addresses[kind]:undefined;
 const [name,setName]=useState(snapshot.profile.name),[label,setLabel]=useState(existing?.label??''),[city,setCity]=useState(existing?.cityId??0),[district,setDistrict]=useState(existing?.districtId??0),[line,setLine]=useState(existing?.addressLine??''),[makeDefault,setMakeDefault]=useState(existing?.isDefault??false);
 const [locations,setLocations]=useState<Locations|null>(null),[failure,setFailure]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0);
 const controller=useRef(new AbortController()),submitting=useRef(false);
 useEffect(()=>()=>controller.current.abort(),[]);
 useEffect(()=>{if(kind==='name')return;const abort=new AbortController();setFailure('');data.loadLocations(abort.signal).then(value=>{if(!abort.signal.aborted)setLocations(value)}).catch(()=>{if(!abort.signal.aborted)setFailure('İl ve ilçe bilgileri yüklenemedi.');});return()=>abort.abort()},[kind,data.loadLocations,retry]);
 async function submit(){
  if(submitting.current||controller.current.signal.aborted)return;setFailure('');
  if(data.preview||data.profile?.id!==snapshot.profile.id){setFailure('Hesabınız değişti. Formu yeniden açın.');return;}
  if(kind==='name'&&(name.trim().length<2||name.trim().length>200)){setFailure('Ad ve soyad 2–200 karakter olmalı.');return;}
  let addresses=profileWrite(snapshot.profile.name,snapshot.addresses).addresses;
  if(kind!=='name'){
   if(!locations||!locations.cities.some(row=>row.id===city)||!locations.districts.some(row=>row.id===district&&row.cityId===city)||label.trim().length<1||label.trim().length>40||line.trim().length<10||line.trim().length>500){setFailure('Başlık, il, ilçe ve açık adres alanlarını kontrol edin.');return;}
   const row={label:label.trim(),cityId:city,districtId:district,addressLine:line.trim()};
   if(kind==='new'){if(addresses.length>=3){setFailure('En fazla üç adres saklanabilir.');return;}addresses=[...addresses,row];if(makeDefault)addresses=defaultFirst(addresses,addresses.length-1);}
   else{if(!addresses[kind]){setFailure('Adres bulunamadı.');return;}addresses=addresses.map((old,i)=>i===kind?row:old);if(makeDefault)addresses=defaultFirst(addresses,kind);}
  }
  submitting.current=true;setBusy(true);
  try{await data.saveProfile({name:kind==='name'?name.trim():snapshot.profile.name,addresses},controller.current.signal);if(!controller.current.signal.aborted)onClose();}
  catch{if(!controller.current.signal.aborted){setFailure('Kayıt sonucu doğrulanamadı. Güncel bilgileri yenileyip tekrar kontrol edin.');}}
  finally{if(!controller.current.signal.aborted)setBusy(false);submitting.current=false;}
 }
  return <Modal visible transparent animationType="slide" onRequestClose={()=>{if(!busy)onClose()}}><View style={l.scrim}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={l.dialog} accessibilityViewIsModal><Text style={l.label}>{kind==='name'?'Kişisel Bilgilerim':kind==='new'?'Yeni Adres':'Adresi Düzenle'}</Text>{kind==='name'?<Field label="Ad ve Soyad" value={name} onChangeText={setName} maxLength={200} editable={!busy}/>:<><Field label="Adres Başlığı" value={label} onChangeText={setLabel} maxLength={40} editable={!busy}/>{locations?<><LocationChoice title="İl" rows={locations.cities} value={city} disabled={busy} onSelect={value=>{setCity(value);setDistrict(0)}}/><LocationChoice title="İlçe" rows={locations.districts.filter(row=>row.cityId===city)} value={district} disabled={busy||!city} onSelect={setDistrict}/></>:<><Info>İl ve ilçe bilgileri yükleniyor.</Info><Action label="Konumları yeniden yükle" outline onPress={()=>setRetry(old=>old+1)}/></>}<Field label="Mahalle ve Açık Adres" multiline value={line} onChangeText={setLine} maxLength={500} editable={!busy}/><Action label={makeDefault?'Varsayılan adres olarak kaydet':'Varsayılan yap'} outline disabled={busy||snapshot.addresses.length===0||existing?.isDefault===true} onPress={()=>setMakeDefault(old=>!old)}/></>}{failure?<><Text accessibilityRole="alert" style={l.error}>{failure}</Text><Action label="Güncel bilgileri yükle" outline disabled={busy} onPress={()=>{onClose();data.reloadProfile()}}/></>:null}<Info>Kaydettiğiniz değişiklikler profilinizdeki adresleri günceller.</Info><Action label={busy?'Kaydediliyor…':'Kaydet'} disabled={busy||kind!=='name'&&!locations} onPress={()=>void submit()}/><Action label="Vazgeç" outline disabled={busy} onPress={onClose}/></ScrollView></View></Modal>;
}
function LocationChoice({title,rows,value,onSelect,disabled}:{title:string;rows:{id:number;name:string}[];value:number;onSelect:(id:number)=>void;disabled:boolean}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState('');const selected=rows.find(row=>row.id===value),filtered=rows.filter(row=>row.name.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')));
 return <View style={{gap:8}}><Action label={title+': '+(selected?.name??'Seçin')} outline disabled={disabled} onPress={()=>setOpen(old=>!old)}/>{open&&!disabled?<><Field label={title+' ara'} value={query} onChangeText={setQuery}/>{filtered.slice(0,20).map(row=><Row key={row.id} compact label={row.name} icon="pin" onPress={()=>{onSelect(row.id);setOpen(false);setQuery('')}}/>)}{filtered.length>20?<Info>Daha fazla sonuç için aramayı daraltın.</Info>:filtered.length===0?<Info>Sonuç bulunamadı.</Info>:null}</>:null}</View>;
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
