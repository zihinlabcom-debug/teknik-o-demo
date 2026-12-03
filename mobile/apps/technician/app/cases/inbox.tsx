import React from 'react';
import {ScrollView} from 'react-native';
import {Redirect,router} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {CaseInbox} from '../../../../packages/ui/src/case-inbox';
import {Brand,s} from '../../src/design';
export default function ExistingCaseInbox(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}} keyboardShouldPersistTaps="handled"><Brand/><CaseInbox key={session.account.id} onOpen={id=>router.push({pathname:'/cases/questions/[id]',params:{id}})}/></ScrollView>}
