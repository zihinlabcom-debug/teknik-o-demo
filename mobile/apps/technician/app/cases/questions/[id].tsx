import React from 'react';
import {Redirect,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {CaseQuestionForm} from '../../../../../packages/ui/src/case-question';
import {ScrollView} from 'react-native';
import {Brand,s} from '../../../src/design';
export default function Question(){const session=useSession(),params=useLocalSearchParams<{id?:string|string[]}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;const id=typeof params.id==='string'?params.id.toLowerCase():'';return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}} keyboardShouldPersistTaps="handled"><Brand/><CaseQuestionForm key={session.account.id+':'+id} id={id}/></ScrollView>}
