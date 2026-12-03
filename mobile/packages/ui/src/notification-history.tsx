import React,{useEffect,useState} from 'react';
import {View,Text,Pressable,ActivityIndicator} from 'react-native';
import {parseNotifications,type OwnNotifications} from '@hizmetpey/contracts';
import {useSession} from './index';
import {NotificationReadControl} from './notification-read-control';
import {presentUserMessage} from './user-visible-copy';
export type NotificationHistory=OwnNotifications&{nextCursor:string|null};
export function parseNotificationHistory(raw:unknown,owner:string):NotificationHistory{
 const value=parseNotifications(raw,owner);
 if(!raw||typeof raw!=='object'||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor))||value.items.length>25||value.truncated!==(raw.nextCursor!==null)||raw.nextCursor!==null&&value.items.length!==25)throw Error('invalid_notification_history');
 return {...value,nextCursor:raw.nextCursor};
}
export function NotificationHistoryList({onOpen}:{onOpen?:(id:string)=>void}={}){const session=useSession();return <OwnerHistory key={session.account?.id??'anonymous'} owner={session.account?.id??''} onOpen={onOpen}/>}
function OwnerHistory({owner,onOpen}:{owner:string;onOpen?:(id:string)=>void}){
 const session=useSession(),[pages,setPages]=useState<(string|null)[]>([null]),[revision,setRevision]=useState(0),cursor=pages.at(-1)??null,scope=owner+':'+cursor+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:NotificationHistory}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();setStored(null);setError('');if(!owner||session.state!=='ready')return()=>abort.abort();
  void session.notificationHistory(cursor,abort.signal).then(raw=>{const value=parseNotificationHistory(raw,owner);if(value.nextCursor!==null&&pages.includes(value.nextCursor))throw Error('repeated_cursor');if(!abort.signal.aborted)setStored({scope,value})}).catch(()=>{if(!abort.signal.aborted)setError('Bildirim geçmişi doğrulanamadı. Bu sonuç boş geçmiş değildir.')});return()=>abort.abort();
 },[scope,owner,cursor,session.state,session.notificationHistory]);
 const value=stored?.scope===scope?stored.value:null,button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" onPress={onPress} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>{label}</Text></Pressable>;
 return <View style={{gap:16}}>{error?<Text accessibilityRole="alert">{error}</Text>:!value?<ActivityIndicator accessibilityLabel="Bildirim geçmişi yükleniyor"/>:null}{value?.items.map(row=><View key={row.id} style={{padding:16,gap:10,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text style={{fontWeight:'700'}}>{row.kind==='question'?'Bilgi talebi':row.kind==='case_result'?'Başvuru sonucu':'İşlem kararı'}</Text><Text>{presentUserMessage(row.message)}</Text>{onOpen?button('Bildirimi Aç',()=>onOpen(row.id)):null}<Text>{new Date(row.createdAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</Text>{value.readStateAvailable&&row.read!==null?<NotificationReadControl key={owner+':'+row.id+':'+row.read} owner={owner} id={row.id} read={row.read} onRefresh={()=>setRevision(old=>old+1)}/>:null}</View>)}{value&&!value.items.length?<Text>Bildirim kaydı bulunmuyor.</Text>:null}{pages.length>1?button('Önceki Sayfa',()=>setPages(old=>old.slice(0,-1))):null}{value?.nextCursor?button('Sonraki Bildirimler',()=>{const next=value.nextCursor;if(next&&!pages.includes(next))setPages(old=>[...old,next])}):null}{button('Bildirimleri Yenile',()=>setRevision(old=>old+1))}</View>;
}
