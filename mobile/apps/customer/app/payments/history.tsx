import React from 'react';
import {Redirect} from 'expo-router';
import {useCustomer} from '../../src/context';
import {Page,Notice} from '../../src/design';
export default function PaymentsRoute(){const data=useCustomer();if(data.preview||data.state!=='ready')return <Redirect href="/login"/>;return <Page title="Ödeme Geçmişim" compact><Notice>Ödeme geçmişi henüz kullanıma açık değil.</Notice></Page>}
