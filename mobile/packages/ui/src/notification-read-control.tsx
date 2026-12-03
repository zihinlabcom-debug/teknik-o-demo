import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {useSession} from './index';
export function NotificationReadControl({owner,id,read,onRefresh}:{owner:string;id:string;read:boolean;onRefresh:()=>void}){
 const session=useSession(),[busy,setBusy]=useState(false),[error,setError]=useState(''),pending=useRef(false),abort=useRef(new AbortController());
 useEffect(()=>{const controller=new AbortController();abort.current=controller;return()=>controller.abort()},[]);
 async function change(){const controller=abort.current;if(pending.current||controller.signal.aborted||session.account?.id!==owner)return;pending.current=true;setBusy(true);setError('');try{const value=await session.setNotificationRead(id,!read,controller.signal);if(!value||typeof value!=='object'||!('ownerId'in value)||value.ownerId!==owner||!('notificationId'in value)||value.notificationId!==id||!('read'in value)||value.read!==!read)throw Error('notification_read_unconfirmed');if(!controller.signal.aborted)onRefresh()}catch{if(!controller.signal.aborted)setError('Okunma kaydı doğrulanamadı. Güncel bildirimi yenileyin.')}finally{if(!controller.signal.aborted){pending.current=false;setBusy(false)}}}
 return <View style={{gap:8}}><Text>{read?'Okundu':'Okunmadı'}</Text><Pressable accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void change()} style={{padding:12,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>{busy?'Doğrulanıyor…':read?'Okunmadı Olarak İşaretle':'Okundu Olarak İşaretle'}</Text></Pressable>{error?<Text accessibilityRole="alert">{error}</Text>:null}</View>;
}
