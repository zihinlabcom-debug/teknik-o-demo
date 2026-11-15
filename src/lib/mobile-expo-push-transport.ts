import 'server-only';
type Role='customer'|'technician';
type Ticket={state:'ticket_received';ticketId:string;deliveryConfirmed:false}|{state:'not_sent'|'unknown'|'retry_later'|'device_unregistered'|'rejected';deliveryConfirmed:false};
type Receipt={state:'provider_accepted'|'pending'|'unknown'|'retry_later'|'device_unregistered'|'rejected';deliveryConfirmed:false};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function ticketIdValue(value:unknown):value is string{return typeof value==='string'&&value.length>0&&value.length<=256&&!/[\u0000-\u001f\u007f]/.test(value)}
function configured(){const access=process.env.T137_EXPO_PUSH_ACCESS_TOKEN;if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='codex/t112-native-mobile'||process.env.T137_MOBILE_PUSH_SENDER_ENABLED!=='true'||process.env.T137_MOBILE_PUSH_PROVIDER_APPROVED!=='true'||!access||!/^[A-Za-z0-9_.-]{20,4096}$/.test(access))throw Error('push_sender_not_configured');return access}
async function boundedJson(response:Response){const reader=response.body?.getReader();if(!reader)throw Error('invalid_push_response');let bytes=0;const chunks:Uint8Array[]=[];try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192)throw Error('invalid_push_response');chunks.push(value)}return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown}finally{await reader.cancel().catch(()=>{})}}
function errorState(value:unknown):'device_unregistered'|'retry_later'|'rejected'{if(!value||typeof value!=='object'||!('details'in value)||!value.details||typeof value.details!=='object'||!('error'in value.details))return 'rejected';return value.details.error==='DeviceNotRegistered'?'device_unregistered':value.details.error==='MessageRateExceeded'?'retry_later':'rejected'}
async function request(path:'send'|'getReceipts',body:unknown,signal:AbortSignal|undefined,fetcher:typeof fetch){
 const access=configured(),controller=new AbortController(),abort=()=>controller.abort();if(signal?.aborted)return {state:'not_sent' as const};signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,10000);
 try{const response=await fetcher('https://exp.host/--/api/v2/push/'+path,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+access},body:JSON.stringify(body),signal:controller.signal,cache:'no-store'});if(response.status===429)return {state:'retry_later' as const};if(response.status>=500)return {state:'unknown' as const};if(!response.ok)return {state:'rejected' as const};return {state:'response' as const,value:await boundedJson(response)}}
 catch{return {state:'unknown' as const}}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}
// Transport only. No route/cron calls this without a separately reviewed durable
// outbox claim, current owner/consent/lease checks and exact token version.
// An ambiguous send must not be automatically replayed: Expo has no application
// idempotency receipt for a request whose response/ticket was lost.
export async function submitExpoNotification(input:{token:string;notificationId:string;role:Role},signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<Ticket>{
 if(!/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$/.test(input.token)||!uuid.test(input.notificationId)||!['customer','technician'].includes(input.role))throw Error('invalid_push_envelope');
 const payload={to:input.token,title:'HizmetPey',body:'Yeni bir bildiriminiz var. Ayrıntılar için uygulamayı açın.',channelId:'hizmetpey-default',data:{notificationId:input.notificationId,role:input.role}};
 const result=await request('send',payload,signal,fetcher);if(result.state!=='response')return {...result,deliveryConfirmed:false};const raw=result.value;
 if(!raw||typeof raw!=='object'||!('data'in raw)||!raw.data||typeof raw.data!=='object'||Array.isArray(raw.data)||!('status'in raw.data))return {state:'unknown',deliveryConfirmed:false};
 if(raw.data.status==='error')return {state:errorState(raw.data),deliveryConfirmed:false};if(raw.data.status!=='ok'||!('id'in raw.data)||!ticketIdValue(raw.data.id))return {state:'unknown',deliveryConfirmed:false};
 return {state:'ticket_received',ticketId:raw.data.id,deliveryConfirmed:false};
}
export async function inspectExpoReceipt(ticketId:string,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<Receipt>{
 if(!ticketIdValue(ticketId))throw Error('invalid_push_ticket');const result=await request('getReceipts',{ids:[ticketId]},signal,fetcher);if(result.state!=='response')return {state:result.state==='not_sent'?'unknown':result.state,deliveryConfirmed:false};
 const raw=result.value;if(!raw||typeof raw!=='object'||!('data'in raw)||!raw.data||typeof raw.data!=='object'||Array.isArray(raw.data))return {state:'unknown',deliveryConfirmed:false};const record=raw.data as Record<string,unknown>;
 if(!Object.prototype.hasOwnProperty.call(record,ticketId))return {state:'pending',deliveryConfirmed:false};const receipt=record[ticketId];if(!receipt||typeof receipt!=='object'||!('status'in receipt))return {state:'unknown',deliveryConfirmed:false};return {state:receipt.status==='ok'?'provider_accepted':receipt.status==='error'?errorState(receipt):'unknown',deliveryConfirmed:false};
}
