import React from 'react';
import {Redirect,router,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {NotificationDetail} from '../../../../packages/ui/src/notification-detail';
import {ScrollView} from 'react-native';
import {Brand,s} from '../../src/design';
export default function Detail(){const session=useSession(),params=useLocalSearchParams<{id?:string|string[]}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;const id=typeof params.id==='string'?params.id:'';return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}}><Brand/><NotificationDetail onOpenInbox={()=>router.push('/cases/inbox')} key={session.account.id+id} id={id}/></ScrollView>}
