import React,{useEffect,useState} from 'react';
import {View,Text,Pressable,ActivityIndicator} from 'react-native';
import {parseNotifications,type OwnNotifications} from '@hizmetpey/contracts';
import {useSession} from './index';
import {NotificationReadControl} from './notification-read-control';
import {presentUserMessage} from './user-visible-copy';
export function NotificationDetail({id,onOpenRequest,onOpenInbox}:{id:string;onOpenRequest?:(id:string)=>void;onOpenInbox?:()=>void}){
 const session=useSession(),owner=session.account?.id??'',[revision,setRevision]=useState(0),scope=owner+':'+id+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:OwnNotifications}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();setStored(null);setError('');if(!owner||session.state!=='ready')return()=>abort.abort();
  void session.readNotification(id,abort.signal).then(raw=>{const value=parseNotifications(raw,owner);if(value.items.length!==1||value.items[0].id!==id||value.truncated)throw Error('notification_unconfirmed');if(!abort.signal.aborted)setStored({scope,value})}).catch(()=>{if(!abort.signal.aborted)setError('Bildirim bulunamadı veya erişim doğrulanamadı. Başka bir hesaba ait içerik açılmaz.')});return()=>abort.abort();
 },[scope,owner,id,session.state,session.readNotification]);
 const value=stored?.scope===scope&&session.state==='ready'?stored.value:null,row=value?.items[0];
 return <View style={{gap:14}}>{error?<Text accessibilityRole="alert">{error}</Text>:!row?<ActivityIndicator accessibilityLabel="Bildirim doğrulanıyor"/>:null}{row?<><Text style={{fontSize:20,fontWeight:'700'}}>{row.kind==='question'?'Bilgi talebi':row.kind==='case_result'?'Başvuru sonucu':'İşlem kararı'}</Text><Text>{presentUserMessage(row.message)}</Text><Text>{new Date(row.createdAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</Text>{value?.readStateAvailable&&row.read!==null?<NotificationReadControl key={owner+':'+id+':'+row.read} owner={owner} id={id} read={row.read} onRefresh={()=>setRevision(old=>old+1)}/>:null}{row.kind==='question'&&onOpenInbox?<Pressable accessibilityRole="button" onPress={onOpenInbox} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>Başvuru Bilgi Taleplerini Aç</Text></Pressable>:null}{onOpenRequest?<Pressable accessibilityRole="button" onPress={()=>onOpenRequest(row.requestId)} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>İlgili Talebi Aç</Text></Pressable>:null}</>:null}<Pressable accessibilityRole="button" onPress={()=>setRevision(old=>old+1)} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>Bildirimi Yenile</Text></Pressable></View>;
}
