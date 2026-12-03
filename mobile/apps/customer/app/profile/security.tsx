import React from 'react';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {AccountSecurityStatus} from '../../../../packages/ui/src/account-security-status';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Hesap Doğrulama Durumu" compact><AccountSecurityStatus key={session.account.id}/></RequestBrandPage>}
