import React from 'react';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {PhoneContactForm} from '../../../../packages/ui/src/phone-contact-form';
import {RequestBrandPage} from '../../src/request-brand-ui';
export default function Closure(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <RequestBrandPage title="Telefon Doğrulaması" compact><PhoneContactForm key={session.account.id}/></RequestBrandPage>}
