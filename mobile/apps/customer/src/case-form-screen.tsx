import React,{useEffect,useState} from 'react';
import {ActivityIndicator} from 'react-native';
import {useCustomer} from './context';
import {useCaseForm} from '../../../packages/ui/src/use-case-form';
import {RequestBrandPage} from './request-brand-ui';
import {Card,Heading,Body,Field,Button,Notice,go} from './design';
export function ConnectedCaseForm({kind,initialId}:{kind:'complaint'|'warranty';initialId?:string}){
 const data=useCustomer(),[id,setId]=useState(initialId??'');
 return <RequestBrandPage title={kind==='warranty'?'Garanti Talebi Oluştur':'Yeni Şikâyet Oluştur'} compact>{!id?<><Heading>İlgili hizmeti seçin</Heading>{data.loading?<ActivityIndicator/>:data.error?<Notice>{data.error}</Notice>:data.requests.length?data.requests.map(row=><Button key={row.id} label={row.title+' · '+row.label} tone="outline" onPress={()=>setId(row.id)}/>):<Notice>Okunan hizmetlerinizde kayıt bulunmuyor.</Notice>}<Button label="Hizmetleri Yenile" tone="outline" onPress={data.reloadRequests}/></>:<VerifiedCase key={data.accountId+':'+id} kind={kind} id={id}/>}<Button label="Başka Hizmet Seç" tone="outline" onPress={()=>setId('')}/></RequestBrandPage>;
}
function VerifiedCase({kind,id}:{kind:'complaint'|'warranty';id:string}){
 const data=useCustomer(),[detail,setDetail]=useState<{category:string}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();data.readRequest(id,abort.signal).then(value=>{if(!abort.signal.aborted)setDetail(value)}).catch(()=>{if(!abort.signal.aborted)setError('Hizmet doğrulanamadı veya size ait değil.');});return()=>abort.abort()},[id,data.readRequest]);
 if(error)return <Notice>{error}</Notice>;if(!detail)return <ActivityIndicator accessibilityLabel="Hizmet doğrulanıyor"/>;
 return <CaseFields kind={kind} id={id} title={detail.category}/>;
}
function CaseFields({kind,id,title}:{kind:'complaint'|'warranty';id:string;title:string}){
 const form=useCaseForm(kind,id);
 return <><Card><Heading>{title}</Heading><Body>Başvuru kapsamı ve süre koşulları hizmetin durumuna göre değerlendirilir. Yeni kayıt otomatik olarak kabul veya ücretsiz hizmet hakkı anlamına gelmez.</Body><Field label="Açıklamanız" multiline maxLength={1000} editable={!form.locked&&!form.busy} value={form.description} onChangeText={form.setDescription}/><Body>20–1000 karakter. Bir kanıt dosyası, en fazla4MB. {kind==='warranty'?'Garanti için fotoğraf veya video zorunludur.':'Fotoğraf, video veya PDF isteğe bağlıdır.'}</Body><Button label={form.file?.name??'Kanıt Dosyası Seç'} tone="outline" disabled={form.locked||form.busy||!form.ready} onPress={()=>void form.choose()}/>{form.file&&!form.locked?<Button label="Dosyayı Kaldır" tone="outline" onPress={form.removeFile}/>:null}<Button label={form.busy?'İşlem sürüyor…':'Başvuruyu Gönder'} disabled={!form.ready||form.busy||form.uncertain||!!form.result||form.description.trim().length<20||(kind==='warranty'&&!form.file)} onPress={()=>void form.submit()}/></Card>{form.error?<Notice>{form.error}</Notice>:null}{form.uncertain?<Button label="Gönderim Durumunu Kontrol Et" tone="outline" disabled={form.busy} onPress={()=>void form.check()}/>:null}{form.result?<Card><Heading>Başvurunuz kayıtlı</Heading><Body>Durum: {form.result.status}</Body><Button label="Başvurumu Aç" onPress={()=>go(kind==='complaint'?'complaint-detail':'warranty-detail',{id:form.result!.id})}/></Card>:null}</>;
}
