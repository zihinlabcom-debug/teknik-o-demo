import React from 'react';
import {ScrollView,Text,Switch,View} from 'react-native';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {useNotificationPreferences} from '../../../../packages/ui/src/use-notification-preferences';
import {Brand,Card,Action,s} from '../../src/design';
export default function NotificationSettingsRoute(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;return <Settings key={session.account.id}/>}
function Settings(){const state=useNotificationPreferences();return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}}><Brand/><Card><Text style={s.title}>Bildirim Tercihleri</Text>{([['requests','Hizmet Durumu'],['appointments','Randevular'],['system','Sistem Bildirimleri']] as const).map(([key,label])=><View key={key} style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}><Text style={s.text}>{label}</Text><Switch accessibilityLabel={label} value={state.values[key]} disabled={!state.ready||state.busy} onValueChange={value=>state.change(key,value)}/></View>)}{state.error?<Text accessibilityRole="alert" style={s.text}>{state.error}</Text>:null}{state.message?<Text accessibilityRole="alert" style={s.text}>{state.message}</Text>:null}<Action title="Tercihleri Yenile" secondary onPress={state.reload}/>{state.ready&&!state.busy?<Action title="Tercihleri Kaydet" onPress={()=>void state.save()}/>:null}</Card></ScrollView>}
