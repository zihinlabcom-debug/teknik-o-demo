import React,{useEffect,useRef,useState} from 'react';
import {View,Text,TextInput,Pressable} from 'react-native';
import {useSession} from './index';

type Contact={phone:string|null;authPhoneVerified:boolean;available:boolean};
export function parsePhoneContact(value:unknown,owner:string):Contact{
 if(!value||typeof value!=='object'||!('ownerId'in value)||value.ownerId!==owner||!('phone'in value)||(value.phone!==null&&typeof value.phone!=='string')||!('authPhoneVerified'in value)||typeof value.authPhoneVerified!=='boolean'||!('available'in value)||typeof value.available!=='boolean'||!('smsLoginEnabled'in value)||value.smsLoginEnabled!==false)throw Error('invalid_phone_contact');
 return {phone:value.phone,authPhoneVerified:value.authPhoneVerified,available:value.available};
}
const field={padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12};
export function PhoneContactForm(){
 const session=useSession(),owner=session.account?.id??'',current=useRef(owner);current.current=owner;
 const [contact,setContact]=useState<Contact|null>(null),[phone,setPhone]=useState(''),[password,setPassword]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[pending,setPending]=useState(session.pendingPhoneContact);
 const controller=useRef(new AbortController()),working=useRef(false);
 useEffect(()=>{const abort=new AbortController();controller.current=abort;
  void session.readPhoneContact(abort.signal).then(raw=>{const own=parsePhoneContact(raw,owner);if(!abort.signal.aborted&&current.current===owner){setContact(own);setPhone(session.pendingPhoneContact()?.phone??own.phone??'');setPending(session.pendingPhoneContact())}}).catch(()=>{if(!abort.signal.aborted&&current.current===owner)setError('Telefon bilgisi doğrulanamadı.')});
  return()=>abort.abort();
 },[owner,session.readPhoneContact,session.pendingPhoneContact]);
 const available=contact?.available&&process.env.EXPO_PUBLIC_PHONE_CONTACT_ENABLED==='true';
 async function run(action:'begin'|'verify'|'reconcile'){
  const abort=controller.current;if(!available||!owner||session.state!=='ready'||working.current||abort.signal.aborted)return;
  working.current=true;setBusy(true);setError('');setSaved(false);const secret=password,otp=code;setPassword('');setCode('');
  try{
   const result=action==='begin'?await session.beginPhoneContact(phone,secret,abort.signal):action==='verify'?await session.verifyPhoneContact(otp,abort.signal):await session.reconcilePhoneContact(abort.signal);
   if(abort.signal.aborted||current.current!==owner)return;
   setPending(session.pendingPhoneContact());
   if('profileSaved'in result&&result.profileSaved===true){setSaved(true);setPhone(result.phone);setContact({phone:result.phone,authPhoneVerified:true,available:true})}
  }catch{if(!abort.signal.aborted&&current.current===owner){setPending(session.pendingPhoneContact());setError('İşlem sonucu doğrulanamadı. Profil değişikliği tamamlandı kabul edilmez. Bekleyen işlem varsa yeni SMS istemeden mevcut doğrulamayı kontrol edin.')}}
  finally{if(!abort.signal.aborted&&current.current===owner){working.current=false;setBusy(false)}}
 }
 const button=(title:string,disabled:boolean,action:()=>void)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={action} style={[field,{opacity:disabled?.5:1}]}><Text>{title}</Text></Pressable>;
 return <View style={{gap:14}}><Text style={{fontSize:22,fontWeight:'700'}}>Telefon Doğrulaması</Text><Text>Bu işlem hesabınızın iletişim numarasını doğrular. SMS ile giriş özelliğini açmaz. Numaranız yalnız doğrulama tamamlandığında güncellenir.</Text>{contact?<Text>Mevcut numara: {contact.phone??'Kayıt yok'} · {contact.authPhoneVerified?'Doğrulandı':'Henüz doğrulanmadı'}</Text>:null}{!available?<Text>SMS sağlayıcısı ve gerekli güvenlik hazırlıkları tamamlanmadan telefon değişikliği kullanılamaz.</Text>:<>{pending?<><Text>Bekleyen numara: {pending.phone}</Text><Text>İşlem geçerlilik sonu: {pending.expiresAt}. SMS teslimi henüz doğrulanmış değildir. Uygulama kapanırsa yeniden doğrulama başlatmanız gerekebilir.</Text><TextInput accessibilityLabel="SMS doğrulama kodu" keyboardType="number-pad" autoComplete="sms-otp" maxLength={10} value={code} onChangeText={setCode} editable={!busy} style={field}/>{button('Kodu Doğrula',busy||!/^\d{6,10}$/.test(code),()=>void run('verify'))}{button('Mevcut Doğrulamayı Kontrol Et',busy,()=>void run('reconcile'))}{button('Bu Doğrulamayı Bırak',busy,()=>{session.cancelPhoneContact();setPending(null);setCode('');setError('Doğrulama ekranı kapatıldı. Daha önce gönderilmiş bir SMS veya telefon doğrulama isteği geri alınmış değildir.')} )}</>:<><TextInput accessibilityLabel="Yeni telefon numarası" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} editable={!busy} maxLength={32} style={field}/><TextInput accessibilityLabel="Mevcut hesap parolası" secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword} editable={!busy} maxLength={128} style={field}/>{button('Telefon Doğrulamasını Başlat',busy||!password||!phone,()=>void run('begin'))}</>}</>}{saved?<Text accessibilityRole="alert">Doğrulanmış telefon numaranız profilinize kaydedildi.</Text>:null}{error?<Text accessibilityRole="alert">{error}</Text>:null}</View>;
}
