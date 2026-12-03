import {useEffect,useRef,useState} from 'react';
import {randomUUID} from 'expo-crypto';
import {useSession} from './index';
import {pickMobileUpload} from './upload-picker';
type CaseResult={id:string;requestId:string;status:string};
export function useCaseForm(kind:'complaint'|'warranty',requestId:string){
 const session=useSession(),scope=session.account?.id+':'+requestId+':'+kind,current=useRef(scope);current.current=scope;
 const [intent,setIntent]=useState(()=>({scope,key:randomUUID()})),[description,setDescription]=useState(''),[file,setFile]=useState<{file:Blob;name:string}|null>(null),[busy,setBusy]=useState(false),[attempted,setAttempted]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<CaseResult|null>(null);
 const abort=useRef<AbortController|null>(null),pending=useRef(false),generation=useRef(0);
 useEffect(()=>{setIntent({scope,key:randomUUID()});setDescription('');setFile(null);setBusy(false);setAttempted(false);setUncertain(false);setError('');setResult(null);pending.current=false;return()=>{generation.current++;abort.current?.abort()}},[scope]);
 const visible=intent.scope===scope&&session.state==='ready',valid=(ticket:number)=>current.current===scope&&generation.current===ticket;
 function parse(raw:unknown):CaseResult{if(!raw||typeof raw!=='object'||!('id' in raw)||typeof raw.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.id)||!('requestId' in raw)||raw.requestId!==requestId||!('status' in raw)||typeof raw.status!=='string')throw Error('invalid_case_result');return {id:raw.id,requestId:raw.requestId,status:raw.status}}
 async function choose(){if(!visible||busy||pending.current||attempted||current.current!==scope)return;const ticket=generation.current;pending.current=true;setBusy(true);setError('');try{const picked=await session.nativeInteraction(()=>pickMobileUpload(kind==='warranty'?'warranty':'evidence'));if(picked&&valid(ticket))setFile(picked)}catch{if(valid(ticket))setError('Dosya seçilemedi. İzin verilen türde en fazla4MB dosya seçin.')}finally{if(valid(ticket)){pending.current=false;setBusy(false)}}}
 async function send(check=false){
  if(!visible||pending.current||current.current!==scope||result)return;
  if(!check&&(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId)||description.trim().length<20||description.trim().length>1000||(kind==='warranty'&&!file))){setError('Hizmet,20–1000 karakter açıklama ve garanti için kanıt dosyası gerekli.');return}
  if(!check&&uncertain)return;
  const ticket=generation.current,controller=new AbortController();abort.current=controller;pending.current=true;setBusy(true);setError('');if(!check)setAttempted(true);
  try{const raw=check?await session.caseStatus(kind,intent.key,controller.signal):await session.submitCase(kind,{requestId,description:description.trim(),idempotencyKey:intent.key,...(file?{file:file.file,fileName:file.name}:{})},controller.signal);
   if(check&&raw&&typeof raw==='object'&&'found' in raw&&raw.found===false){if(valid(ticket)&&!controller.signal.aborted){setUncertain(false);setError('Bu işlem anahtarıyla kayıt henüz bulunamadı. Aynı başvuruyu aynı anahtarla yeniden gönderebilirsiniz.')}return}
   const saved=parse(raw);if(valid(ticket)&&!controller.signal.aborted){setResult(saved);setUncertain(false);setFile(null)}
  }catch(failure){if(valid(ticket)&&!controller.signal.aborted){const status=(failure as {status?:number}).status;setUncertain(check||![400,403,409,413,415].includes(status??0));setError(status===409?'Başvuru uygunluğu veya mevcut kayıt durumu bu işleme izin vermiyor.':'Başvuru sonucu doğrulanamadı. Tekrar göndermeden gönderim durumunu kontrol edin.')}}
  finally{if(valid(ticket)&&!controller.signal.aborted){pending.current=false;setBusy(false)}}
 }
 return {role:session.role,ready:visible,busy:visible&&busy,description:visible?description:'',setDescription:(value:string)=>{if(visible&&!attempted&&!pending.current)setDescription(value)},file:visible?file:null,choose,removeFile:()=>{if(!attempted&&!pending.current)setFile(null)},locked:attempted||!visible,error:visible?error:'',result:visible?result:null,uncertain:visible&&uncertain,submit:()=>send(false),check:()=>send(true)};
}
