import React from 'react';
import {go} from '../../src/design';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {AppointmentHistory} from '../../../../packages/ui/src/appointment-history';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Randevu Kayıtlarım" compact><AppointmentHistory key={session.account.id} onOpen={row=>go('request',{id:row.requestId})}/></RequestBrandPage>}
