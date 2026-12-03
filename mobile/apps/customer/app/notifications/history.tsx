import React from 'react';
import {Redirect,router} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {NotificationHistoryList} from '../../../../packages/ui/src/notification-history';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Bildirim Geçmişi" compact><NotificationHistoryList key={session.account.id} onOpen={id=>router.push({pathname:'/notifications/[id]',params:{id}})}/></RequestBrandPage>}
