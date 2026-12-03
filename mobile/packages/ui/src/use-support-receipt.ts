import {useEffect,useState} from 'react';
import {useSessionWhen} from './index';
import {parseSupportReceipt} from './general-support';
export function useSupportReceipt(key:unknown,enabled:boolean){
 const session=useSessionWhen(enabled),owner=session?.account?.id??'',[revision,setRevision]=useState(0),valid=typeof key==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key),scope=owner+':'+String(key)+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:NonNullable<ReturnType<typeof parseSupportReceipt>>|null;error:string}|null>(null);
 useEffect(()=>{const abort=new AbortController();setStored(null);if(!enabled||!valid||!owner||!session||session.state!=='ready'||typeof key!=='string')return()=>abort.abort();
  session.supportStatus(key,abort.signal).then(raw=>{const value=parseSupportReceipt(raw,owner,key);if(!abort.signal.aborted)setStored({scope,value,error:value?'':'Destek kaydınız henüz bulunamadı. Mesaj gönderilmiş kabul edilmez.'})}).catch(()=>{if(!abort.signal.aborted)setStored({scope,value:null,error:'Destek kaydı okunamadı veya erişim doğrulanamadı. Bu sonuç başarılı gönderim değildir.'})});return()=>abort.abort();
 },[scope,enabled,valid,owner,key,session?.state,session?.supportStatus]);
 const visible=enabled&&valid&&!!owner&&stored?.scope===scope&&session?.state==='ready';return {value:visible?stored.value:null,error:visible?stored.error:'',loading:enabled&&valid&&!!owner&&session?.state==='ready'&&!visible,canRefresh:enabled&&valid&&!!owner&&session?.state==='ready',refresh:()=>setRevision(old=>old+1)};
}
