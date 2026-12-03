import {NotificationDetail} from '../../../packages/ui/src/notification-detail';
import {NotificationReadControl} from '../../../packages/ui/src/notification-read-control';
import React from 'react';
import {router} from 'expo-router';
import {ActivityIndicator} from 'react-native';
import {parseNotifications} from '@hizmetpey/contracts';
import {useOwnedResource} from '../../../packages/ui/src/use-owned-resource';
import {RequestBrandPage} from './request-brand-ui';
import {Card,Heading,Body,Button,Notice,go} from './design';
import {presentUserMessage} from '../../../packages/ui/src/user-visible-copy';
export function ConnectedNotifications({id}:{id?:string}){if(id)return <RequestBrandPage title="Bildirim Detayı" compact><NotificationDetail onOpenInbox={()=>router.push('/cases/inbox')} key={id} id={id} onOpenRequest={id=>go('request',{id})}/></RequestBrandPage>;return <ConnectedNotificationList/>}
function ConnectedNotificationList(){
 const id: string|undefined=undefined;
 const state=useOwnedResource('notifications',parseNotifications),items=state.value?.items.filter(row=>!id||row.id===id)??[];
 return <RequestBrandPage title="Bildirimler" compact>{state.error?<Notice>{state.error}</Notice>:!state.value?<ActivityIndicator accessibilityLabel="Bildirimler yükleniyor"/>:items.length?items.map(row=><Card key={row.id}><Heading>{row.kind==='question'?'Bilgi talebi':row.kind==='case_result'?'Başvuru sonucu':'İşlem kararı'}</Heading><Body>{presentUserMessage(row.message)}</Body><Body>{new Date(row.createdAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</Body>{state.value?.readStateAvailable&&row.read!==null?<NotificationReadControl key={state.value.ownerId+':'+row.id+':'+row.read} owner={state.value.ownerId} id={row.id} read={row.read} onRefresh={state.reload}/>:null}<Button label="İlgili Talep" tone="outline" onPress={()=>go('request',{id:row.requestId})}/></Card>):<Notice>{id?'Bildirim bulunamadı.':'Bildiriminiz bulunmuyor.'}</Notice>}{state.value?.truncated?<Notice>Daha eski bildirimleriniz için geçmişi açabilirsiniz.</Notice>:null}<Button label="Bildirim Geçmişini Aç" tone="outline" onPress={()=>router.push('/notifications/history')}/><Button label="Bildirimleri Yenile" tone="outline" onPress={state.reload}/></RequestBrandPage>;
}
