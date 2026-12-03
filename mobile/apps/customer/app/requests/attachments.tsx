import React from 'react';
import {Text} from 'react-native';
import {Redirect,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {ServiceAttachments} from '../../../../packages/ui/src/service-attachments';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Attachments(){const session=useSession(),params=useLocalSearchParams<{id?:string}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;if(typeof params.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(params.id))return <Text>Geçerli talep kimliği gerekli.</Text>;return <RequestBrandPage title="Talep Dosyaları" compact><ServiceAttachments key={session.account.id+':'+params.id} scope="requests" id={params.id}/></RequestBrandPage>}
