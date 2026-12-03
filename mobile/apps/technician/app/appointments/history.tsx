import React from 'react';
import {ScrollView} from 'react-native';
import {Redirect,router} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {AppointmentHistory} from '../../../../packages/ui/src/appointment-history';
import {Brand,s} from '../../src/design';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}} keyboardShouldPersistTaps="handled"><Brand/><AppointmentHistory key={session.account.id} onOpen={row=>router.push({pathname:'/detail/[screen]',params:{screen:'is-detayi',id:row.jobId,resource:'jobs'}})}/></ScrollView>}
