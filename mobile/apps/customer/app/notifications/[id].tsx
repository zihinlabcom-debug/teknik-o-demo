import React from 'react';
import {Redirect,router,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {NotificationDetail} from '../../../../packages/ui/src/notification-detail';
import {RequestBrandPage} from '../../src/request-brand-ui';
import {go} from '../../src/design';
export default function Detail(){const session=useSession(),params=useLocalSearchParams<{id?:string|string[]}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;const id=typeof params.id==='string'?params.id:'';return <RequestBrandPage title="Bildirim Detayı" compact><NotificationDetail onOpenInbox={()=>router.push('/cases/inbox')} key={session.account.id+id} id={id} onOpenRequest={id=>go('request',{id})}/></RequestBrandPage>}
