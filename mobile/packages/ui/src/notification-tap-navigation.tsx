import {useEffect,useRef} from 'react';
import {Platform} from 'react-native';
import {router} from 'expo-router';
import {useSession} from './index';
import {createNotificationTapHandler} from './notification-tap-policy';
export function NotificationTapNavigation(){
 const session=useSession(),owner=session.account?.id,role=session.role,tapSeen=useRef<{owner:string;ids:Set<string>}|null>(null);
 useEffect(()=>{if(session.state==='anonymous')tapSeen.current=null},[session.state]);
 useEffect(()=>{
  if(!owner||session.state!=='ready'||process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED!=='true'||process.env.EXPO_PUBLIC_PUSH_REGISTRATION_ENABLED!=='true'||!['android','ios'].includes(Platform.OS))return;
  let live=true,subscription:{remove:()=>void}|undefined;
  // Only a previously confirmed, same-owner local receipt can renew. The
  // controller obtains the current Expo token again; native FCM/APNs tokens
  // from this listener are never sent to the Expo registration endpoint.
  const renew=()=>{if(live)void session.renewPushInstallation().catch(()=>{})};
  void import('expo-notifications').then(sdk=>{if(!live)return;subscription=sdk.addPushTokenListener(renew);renew()}).catch(()=>{});
  return()=>{live=false;subscription?.remove()};
 },[owner,session.state,session.renewPushInstallation]);
 useEffect(()=>{
  if(!owner||session.state!=='ready'||process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED!=='true'||process.env.EXPO_PUBLIC_NOTIFICATION_TAPS_ENABLED!=='true'||!['android','ios'].includes(Platform.OS))return;
  let live=true,subscription:{remove:()=>void}|undefined;
  const scope=role+':'+owner;if(tapSeen.current?.owner!==scope)tapSeen.current={owner:scope,ids:new Set()};
  const handle=createNotificationTapHandler(owner,role,id=>session.readNotification(id),id=>{if(live)router.push({pathname:'/notifications/[id]',params:{id}})},()=>live,tapSeen.current.ids);
  void import('expo-notifications').then(async sdk=>{if(!live)return;let received=false;subscription=sdk.addNotificationResponseReceivedListener(value=>{received=true;void handle(value)});const last=await sdk.getLastNotificationResponseAsync();if(live&&last&&!received)await handle(last)}).catch(()=>{/* Missing native module never grants access or fabricates delivery. */});
  return()=>{live=false;subscription?.remove()};
 },[owner,role,session.state,session.readNotification]);
 return null;
}
