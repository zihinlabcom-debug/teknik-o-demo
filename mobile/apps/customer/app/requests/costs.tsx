import {FundingStatus} from '../../../../packages/ui/src/funding-status';
import React from 'react';
import {ScrollView} from 'react-native';
import {useLocalSearchParams,Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {AdditionalCosts} from '../../../../packages/ui/src/additional-costs';
export default function CostsRoute(){const session=useSession(),params=useLocalSearchParams<{id?:string}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;if(typeof params.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(params.id))return <Redirect href="/taleplerim"/>;return <ScrollView contentContainerStyle={{padding:24,paddingTop:64,gap:20}} keyboardShouldPersistTaps="handled"><AdditionalCosts key={session.account.id+':'+params.id} id={params.id}/><FundingStatus key={session.account.id+':funding:'+params.id} id={params.id}/></ScrollView>}
