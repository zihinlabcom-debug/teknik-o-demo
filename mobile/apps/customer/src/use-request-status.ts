import {useEffect,useState} from 'react';
import {useCustomer} from './context';
import {statusContent,type StatusRoute} from './status-presentation';
type Override={title:string;detail:string};
// Existing own-request GET only. A deep link never confers a service result.
export function useRequestStatus(screen:StatusRoute,id?:string){
 const data=useCustomer(),owner=data.accountId,[revision,setRevision]=useState(0),scope=owner+':'+screen+':'+id+':'+revision;
 const [stored,setStored]=useState<{scope:string;label:string;matches:boolean}|null>(null),[failure,setFailure]=useState<{scope:string}|null>(null);
 const requestBound=screen==='review'||screen==='no-provider',validId=typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id),ready=data.state==='ready'&&!!owner;
 useEffect(()=>{const abort=new AbortController();setStored(null);setFailure(null);if(data.preview||!requestBound||!validId||!ready||!id)return()=>abort.abort();
  data.readRequest(id,abort.signal).then(row=>{if(row.id!==id||typeof row.operation?.label!=='string'||!row.operation.label||row.operation.label.length>200)throw Error('request_unconfirmed');const matches=row.operation.code===(screen==='review'?'admin_review':'technician_unavailable');if(!abort.signal.aborted)setStored({scope,label:row.operation.label,matches})}).catch(()=>{if(!abort.signal.aborted)setFailure({scope})});return()=>abort.abort();
 },[scope,data.preview,requestBound,validId,ready,id,screen,data.readRequest]);
 let override:Override|null=null,canRefresh=false,refresh=()=>{};
 if(!data.preview&&requestBound){
  if(!validId)override={title:'İlgili Talep Seçilmedi',detail:'Durumu doğrulamak için Taleplerim bölümünden kendi talebinizi seçin. Sayfa adresi tek başına hizmet sonucu değildir.'};
  else if(!ready)override={title:'Talep Durumu Doğrulanmadı',detail:'Kendi talebinizi okumak için geçerli müşteri oturumu gerekli.'};
  else{canRefresh=true;refresh=()=>setRevision(old=>old+1);const value=stored?.scope===scope?stored:null;
   if(!value)override={title:'Talep Durumu Doğrulanmadı',detail:failure?.scope===scope?'Güncel talep bilgisi okunamadı veya erişim reddedildi. Bu sonuç usta bulunamadığı veya inceleme açıldığı anlamına gelmez.':'Güncel talep durumu sunucudan kontrol ediliyor.'};
   else if(!value.matches)override={title:'Talebin Güncel Durumu',detail:'Sunucudan doğrulanan durum: '+value.label+'. Bu sayfanın bağlantısı önceki sonucu doğrulamaz.'};
  }
 }
 if(!data.preview&&screen==='empty'){
  canRefresh=ready;refresh=()=>{if(ready)data.reloadRequests()};
  if(!ready||!data.requestsVerified)override={title:'Talep Listesi Doğrulanmadı',detail:'Kendi taleplerinizin güncel listesi okunmadan hesabınızın boş olduğu söylenemez.'};
  else if(data.requests.length)override={title:'Kayıtlı Talepleriniz Var',detail:'Güncel taleplerinizi Taleplerim bölümünden görüntüleyebilirsiniz.'};
 }
 if(!data.preview&&screen==='no-results')override={title:'Arama Sonucunu Kontrol Edin',detail:'Güncel hizmetler içinde arama yapmak için Kategoriler bölümünü açın. Bu bağlantı bir arama sonucu doğrulamaz.'};
 if(!data.preview&&['offline','unavailable','failed'].includes(screen)){
  canRefresh=ready;refresh=()=>{if(data.state==='ready'&&data.accountId===owner&&!data.preview)data.reloadRequests()};
  override={title:statusContent[screen].title,detail:!ready?'Güncel kayıtları sorgulamak için doğrulanmış müşteri oturumu gerekli.':data.loading?'Güncel kayıtlar sorgulanıyor. Önceki işlem yeniden gönderilmedi.':data.requestsVerified?'Güncel talep listeniz okundu. Bu kontrol önceki ödeme, iptal veya gönderim işleminin başarılı olduğu anlamına gelmez. Taleplerim bölümünden ilgili kaydı açın.':'Önceki işlemi tekrar göndermeden güncel kayıtları sorgulayabilirsiniz. Bağlantı hatası veya boş görünüm, işlemin gerçekleşmediği anlamına gelmez.'};
 }
 return {override,canRefresh,refresh};
}
