import React from 'react';
import {Redirect,router} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {CaseInbox} from '../../../../packages/ui/src/case-inbox';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function ExistingCaseInbox(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Başvuru Bilgi Talepleri" compact><CaseInbox key={session.account.id} onOpen={id=>router.push({pathname:'/cases/questions/[id]',params:{id}})}/></RequestBrandPage>}
