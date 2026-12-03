import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable,Linking} from 'react-native';
import {useSession} from './index';
import {readDeviceNotificationPermission,requestDeviceNotificationPermission,type DeviceNotificationPermission} from './notification-device';
export function DeviceNotificationControls(){
 const session=useSession(),owner=session.account?.id??'',current=useRef(owner);current.current=owner;
 const [value,setValue]=useState<{owner:string;permission:DeviceNotificationPermission;canAskAgain:boolean}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[pushMessage,setPushMessage]=useState<{owner:string;text:string}|null>(null),pending=useRef(false),live=useRef(true);
 useEffect(()=>{live.current=true;setValue(null);setPushMessage(null);setError('');setBusy(false);pending.current=false;return()=>{live.current=false}},[owner]);
 async function run(action:'read'|'request'|'settings'){
  if(pending.current||!owner||current.current!==owner)return;pending.current=true;setBusy(true);setError('');const valid=()=>live.current&&current.current===owner;
  try{if(action==='settings'){await session.nativeInteraction(()=>Linking.openSettings());if(valid())setValue(null)}else{const result=await session.nativeInteraction(()=>action==='read'?readDeviceNotificationPermission(valid):requestDeviceNotificationPermission(valid));if(valid())setValue({owner,...result})}}
  catch{if(valid())setError('Cihaz izni doğrulanamadı. Bu derlemede bildirim native modülü etkin olmalı; yeni native build ve cihaz doğrulaması gerekebilir.')}
  finally{if(valid()){pending.current=false;setBusy(false)}}
 }
 async function push(action:'register'|'revoke'){
  if(pending.current||!owner||current.current!==owner)return;pending.current=true;setBusy(true);setError('');setPushMessage(null);
  try{const result=action==='register'?await session.registerPushInstallation():await session.revokePushInstallation();if(live.current&&current.current===owner)setPushMessage({owner,text:'registered'in result?'Cihaz kaydı sunucuda doğrulandı. Bu sonuç bildirim gönderildiği veya teslim edildiği anlamına gelmez.':'revoked'in result&&result.revoked?'Bu cihazın bildirim kaydının iptali sunucuda doğrulandı.':'Bu hesap için yerel bir kayıt kimliği bulunmadı; sunucudaki tüm cihazların iptal edildiği anlamına gelmez.'})}
  catch{if(live.current&&current.current===owner)setError('Cihaz kayıt/iptal sonucu sunucudan doğrulanamadı. Önceki hesabın temizliği gerekiyorsa o hesapla yeniden giriş yapıp kaydı iptal edin. Kayıt veya iptal tamamlandı kabul edilmez.')}
  finally{if(live.current&&current.current===owner){pending.current=false;setBusy(false)}}
 }
 const enabled=process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED==='true',visible=value?.owner===owner?value:null,labels={granted:'İzin verildi',provisional:'Geçici/sessiz izin',denied:'İzin reddedildi',undetermined:'Henüz karar verilmedi'};
 const button=(label:string,action:'read'|'request'|'settings')=><Pressable accessibilityRole="button" accessibilityState={{disabled:busy||!enabled}} disabled={busy||!enabled} onPress={()=>void run(action)} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12,opacity:enabled?1:.5}}><Text>{label}</Text></Pressable>;
 return <View style={{gap:12}}><Text style={{fontWeight:'700'}}>Cihaz Bildirim İzni</Text><Text>{visible?labels[visible.permission]:'İşletim sistemi izni henüz okunmadı.'}</Text><Text>Sunucu tercihinden ayrıdır. İzin verilmesi push kaydı, gönderimi veya teslimatı anlamına gelmez.</Text>{!enabled?<Text>Bu derlemede cihaz bildirim modülü etkinleştirilmedi. Native derleme ve cihaz doğrulaması bekleniyor.</Text>:null}{pushMessage?.owner===owner?<Text>{pushMessage.text}</Text>:null}{error?<Text accessibilityRole="alert">{error}</Text>:null}<Pressable accessibilityRole="button" disabled={busy||!enabled||process.env.EXPO_PUBLIC_PUSH_REGISTRATION_ENABLED!=='true'} accessibilityState={{disabled:busy||!enabled||process.env.EXPO_PUBLIC_PUSH_REGISTRATION_ENABLED!=='true'}} onPress={()=>void push('register')} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>Cihaz Bildirim Kaydını Oluştur / Yenile</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} onPress={()=>void push('revoke')} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>Bu Cihazın Bildirim Kaydını İptal Et</Text></Pressable>{button('Cihaz İznini Kontrol Et','read')}{button('Cihaz Bildirim İzni İste','request')}{visible?.permission==='denied'&&!visible.canAskAgain?button('Cihaz Ayarlarını Aç','settings'):null}</View>;
}
