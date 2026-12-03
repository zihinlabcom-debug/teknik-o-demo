import {FundingStatus} from '../../../packages/ui/src/funding-status';
import React,{useState} from 'react';
import {ActivityIndicator} from 'react-native';
import {AdditionalCosts} from '../../../packages/ui/src/additional-costs';
import {useCustomer} from './context';
import {RequestBrandPage} from './request-brand-ui';
import {Heading,Button,Notice} from './design';
export function ConnectedAdditionalCosts({initialId}:{initialId?:string}){
 const data=useCustomer(),[id,setId]=useState(initialId??'');
 return <RequestBrandPage title="Ek Maliyetler ve Onaylar" compact>{id?<><AdditionalCosts key={data.accountId+':'+id} id={id}/><FundingStatus key={data.accountId+':funding:'+id} id={id} /></>:<><Heading>İlgili hizmetinizi seçin</Heading>{data.loading?<ActivityIndicator/>:data.error?<Notice>{data.error}</Notice>:data.requests.length?data.requests.map(row=><Button key={row.id} tone="outline" label={row.title+' · '+row.label} onPress={()=>setId(row.id)}/>):<Notice>Hizmet kaydı bulunmuyor.</Notice>}<Button label="Hizmetleri Yenile" tone="outline" onPress={data.reloadRequests}/></>}<Button label="Başka Hizmet Seç" tone="outline" onPress={()=>setId('')}/></RequestBrandPage>;
}
