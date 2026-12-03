import React,{useEffect,useState} from 'react';
import {Text} from 'react-native';
import {useSession} from '@hizmetpey/ui';
import {parseRequestDelays,type RequestDelays} from '../../../packages/contracts/src/job-updates';
import {ServiceCard,ServiceTitle,ServiceBody,ServiceButton} from './service-flow-ui';
export function RequestDelayNotices({id}:{id:string}){
 const session=useSession(),owner=session.account?.id,[revision,setRevision]=useState(0),scope=owner+':'+id+':'+revision,[stored,setStored]=useState<{scope:string;value:RequestDelays}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();setStored(null);setError('');if(!owner)return()=>abort.abort();session.requestDelays(id,abort.signal).then(raw=>{const value=parseRequestDelays(raw,owner,id);if(!abort.signal.aborted)setStored({scope,value})}).catch(()=>{if(!abort.signal.aborted)setError('Gecikme kayıtları doğrulanamadı.');});return()=>abort.abort()},[scope,id,owner,session.requestDelays]);
 const value=stored?.scope===scope?stored.value:null;
 if(value&&!value.available)return null;
 return <ServiceCard><ServiceTitle>Hizmet Verenin Gecikme Bildirimleri</ServiceTitle>{error?<Text accessibilityRole="alert">{error}</Text>:value?value.items.length?value.items.map(row=><ServiceBody key={row.id}>{new Date(row.createdAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})} · Tahmini {row.delayMinutes} dakika gecikme: {row.message}</ServiceBody>):<ServiceBody>Okunan kayıtlarda gecikme bildirimi bulunmuyor.</ServiceBody>:<ServiceBody>Gecikme kayıtları yükleniyor…</ServiceBody>}<ServiceBody>Bu kayıtlar randevunuzu değiştirmez ve kesin varış saati taahhüdü değildir.</ServiceBody>{value?.truncated?<ServiceBody>Son50 kayıt; tam geçmiş değildir.</ServiceBody>:null}<ServiceButton label="Gecikme Kayıtlarını Yenile" secondary onPress={()=>setRevision(old=>old+1)}/></ServiceCard>;
}
