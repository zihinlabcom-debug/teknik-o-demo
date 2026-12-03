import {RequestDelayNotices} from './request-delay-notices';
import {router} from 'expo-router';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Text} from 'react-native';
import {useCustomer} from './context';
import {requestState,states} from './model';
import type {OwnRequest} from '@hizmetpey/contracts';
import {go} from './design';
import {ServiceShell,ServiceCard,ServiceTitle,ServiceBody,ServiceButton,IntegrationNote,u} from './service-flow-ui';

const appointmentLabels:Record<string,string>={scheduled:'Planlandı',confirmed:'Onaylandı',completed:'Tamamlandı',cancelled:'İptal Edildi',rescheduled:'Yeniden Planlandı'};

export function ConnectedRequestDetail({id}:{id:string}){
    const data=useCustomer(),owner=data.accountId,[revision,setRevision]=useState(0);
    const scope=owner+':'+id+':'+revision;
    const [stored,setStored]=useState<{scope:string;value:OwnRequest}|null>(null),[error,setError]=useState('');
    const active=useRef(scope);active.current=scope;
    useEffect(()=>{
        const abort=new AbortController();setStored(null);setError('');
        if(!owner||data.state!=='ready')return()=>abort.abort();
        data.readRequest(id,abort.signal).then(value=>{if(!abort.signal.aborted&&active.current===scope)setStored({scope,value})})
            .catch(()=>{if(!abort.signal.aborted&&active.current===scope)setError('Talep bilgileri okunamadı veya erişim izniniz bulunmuyor.');});
        return()=>abort.abort();
    },[scope,data.readRequest,data.state]);
    const value=stored?.scope===scope?stored.value:null;
    return <ServiceShell title="Talep Detayı">{error?<IntegrationNote>{error}</IntegrationNote>:!value?<ActivityIndicator accessibilityLabel="Talep yükleniyor"/>:<>
        <ServiceCard><ServiceTitle>{value.category}</ServiceTitle><ServiceBody>{value.operation.label}</ServiceBody><Text style={u.small}>{states[requestState(value.operation.code)].label}</Text></ServiceCard>
        <ServiceCard><ServiceTitle>Hizmet Bilgileri</ServiceTitle><ServiceBody>{value.addressLine??'Adres bilgisi sağlanmadı'}</ServiceBody>{value.location&&(value.location.city||value.location.district)?<ServiceBody>{[value.location.district,value.location.city].filter(Boolean).join(' / ')}</ServiceBody>:null}{value.technicianAvatarUrl?<Image source={{uri:value.technicianAvatarUrl}} accessibilityLabel="Atanmış hizmet verenin profil fotoğrafı" style={{width:72,height:72,borderRadius:36}}/>:null}<ServiceBody>{value.technicianName?'Hizmet veren: '+value.technicianName:'Hizmet veren bilgisi sağlanmadı'}</ServiceBody><Text style={u.small}>Oluşturulma: {new Date(value.createdAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</Text></ServiceCard>
        <ServiceCard><ServiceTitle>Randevular</ServiceTitle>{value.appointments.length?value.appointments.map((row,index)=><ServiceBody key={`${row.id}:${index}`}>{new Date(row.startsAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})} · {appointmentLabels[row.status]??'Güncel durum bekleniyor'}</ServiceBody>):<ServiceBody>Randevu kaydı bulunmuyor.</ServiceBody>}</ServiceCard>
        {value.job?<ServiceButton label="Şikâyet Oluştur" secondary onPress={()=>go('complaint-new',{id})}/>:null}{value.operation.code==='completed'?<ServiceButton label="Garanti Başvurusu" secondary onPress={()=>go('warranty-new',{id})}/>:null}
        <RequestDelayNotices id={id}/><ServiceButton label="Talep Dosyaları" secondary onPress={()=>router.push({pathname:'/requests/attachments',params:{id}})}/><ServiceButton label="Ek Maliyetler ve Onaylar" secondary onPress={()=>router.push({pathname:'/requests/costs',params:{id}})}/><ServiceButton label="İptal ve Tamamlanma İşlemleri" secondary onPress={()=>go('cancel',{id})}/>
    </>}<ServiceButton label="Güncel Durumu Yenile" secondary onPress={()=>{setRevision(old=>old+1);data.reloadRequests()}}/></ServiceShell>;
}
