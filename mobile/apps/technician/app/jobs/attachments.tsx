import React from 'react';
import {ScrollView,Text} from 'react-native';
import {Redirect,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {ServiceAttachments} from '../../../../packages/ui/src/service-attachments';
import {Brand,s} from '../../src/design';
export default function Attachments(){const session=useSession(),params=useLocalSearchParams<{id?:string}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='technician')return <Redirect href="/login"/>;if(typeof params.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(params.id))return <Text>Geçerli iş kimliği gerekli.</Text>;return <ScrollView style={s.screen} contentContainerStyle={{padding:24,paddingTop:64,gap:20}}><Brand/><ServiceAttachments key={session.account.id+':'+params.id} scope="jobs" id={params.id}/></ScrollView>}
