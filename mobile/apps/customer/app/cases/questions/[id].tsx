import React from 'react';
import {Redirect,useLocalSearchParams} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {CaseQuestionForm} from '../../../../../packages/ui/src/case-question';
import {RequestBrandPage} from '../../../src/request-brand-ui';
export default function Question(){const session=useSession(),params=useLocalSearchParams<{id?:string|string[]}>();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;const id=typeof params.id==='string'?params.id.toLowerCase():'';return <RequestBrandPage title="Başvuru Bilgi Talebi" compact><CaseQuestionForm key={session.account.id+':'+id} id={id}/></RequestBrandPage>}
