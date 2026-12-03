import React from 'react';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {AccountClosureRequest} from '../../../../packages/ui/src/account-closure-request';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Hesap İnceleme Talebi" compact><AccountClosureRequest key={session.account.id}/></RequestBrandPage>}
