import {useEffect,useState} from 'react';
import {useSession} from './index';
export function useOwnedResource<T>(resource:'notifications'|'payments',parse:(raw:unknown,owner:string)=>T){
 const session=useSession(),owner=session.account?.id,[revision,setRevision]=useState(0),scope=owner+':'+resource+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:T|null;error:string}|null>(null);
 useEffect(()=>{const abort=new AbortController();setStored(null);if(!owner||session.state!=='ready')return()=>abort.abort();
  session.read(resource,abort.signal).then(raw=>{const value=parse(raw,owner);if(!abort.signal.aborted)setStored({scope,value,error:''})}).catch(()=>{if(!abort.signal.aborted)setStored({scope,value:null,error:'Kayıtlar doğrulanamadı. Bu sonuç boş liste değildir.'})});return()=>abort.abort();
 },[scope,owner,session.state,session.read,parse,resource]);
 const visible=stored?.scope===scope&&session.state==='ready';
 return {owner,value:visible?stored?.value??null:null,error:visible?stored?.error??'':'',reload:()=>setRevision(old=>old+1)};
}
