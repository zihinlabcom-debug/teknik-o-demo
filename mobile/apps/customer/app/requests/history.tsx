import React,{useEffect,useState} from 'react';
import {ActivityIndicator} from 'react-native';
import {Redirect} from 'expo-router';
import {useSession,Loading} from '@hizmetpey/ui';
import {RequestBrandPage} from '../../src/request-brand-ui';
import {RequestCard} from '../../src/main-screens';
import {Body,Button,Notice} from '../../src/design';
import {requestHistory} from '../../src/request-history-contract';
export default function History(){const session=useSession();if(session.state==='loading')return <Loading/>;if(session.state!=='ready'||session.account?.role!=='customer')return <Redirect href="/login"/>;return <HistoryForOwner key={session.account.id} owner={session.account.id}/>}
function HistoryForOwner({owner}:{owner:string}){
 const session=useSession(),[pages,setPages]=useState<(string|null)[]>([null]),[revision,setRevision]=useState(0),cursor=pages.at(-1)??null,scope=owner+':'+cursor+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:ReturnType<typeof requestHistory>}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();setStored(null);setError('');session.requestHistory(cursor,abort.signal).then(raw=>{const value=requestHistory(raw,owner);if(value.nextCursor!==null&&pages.includes(value.nextCursor))throw Error('repeated_cursor');if(!abort.signal.aborted)setStored({scope,value})}).catch(()=>{if(!abort.signal.aborted)setError('Talep geçmişi doğrulanamadı. Bu sonuç boş geçmiş değildir.');});return()=>abort.abort()},[scope,owner,cursor,session.requestHistory]);
 const value=stored?.scope===scope?stored.value:null;
 return <RequestBrandPage title="Talep Geçmişim" compact><Body>Talepleriniz en yeniden eskiye doğru 25 kayıtlık sayfalarda gösterilir.</Body>{error?<Notice warning>{error}</Notice>:!value?<ActivityIndicator accessibilityLabel="Talep geçmişi yükleniyor"/>:null}{value?.items.map(row=><RequestCard key={row.id} item={row}/>)}{value&&!value.items.length?<Notice>Bu sayfada talep kaydı bulunmuyor.</Notice>:null}{pages.length>1?<Button label="Önceki Sayfa" tone="outline" onPress={()=>setPages(old=>old.slice(0,-1))}/>:null}{value?.nextCursor?<Button label="Sonraki 25 Talep" tone="outline" onPress={()=>{const next=value.nextCursor;if(next)setPages(old=>[...old,next])}}/>:null}<Button label="Bu Sayfayı Yenile" tone="outline" onPress={()=>setRevision(old=>old+1)}/></RequestBrandPage>;
}
