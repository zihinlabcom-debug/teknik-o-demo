import 'server-only';
import {createDecipheriv,createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {submitExpoNotification,inspectExpoReceipt} from './mobile-expo-push-transport';
type Role='customer'|'technician';
type Claim={deliveryId:string;notificationId:string;actorId:string;installationId:string;role:Role;tokenHash:string;ciphertext:string|null;ticketId:string|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
class WorkerError extends Error{constructor(public status:number){super('push_worker_unavailable')}}
function configuration(request:Request){
 if(request.method!=='POST')throw new WorkerError(405);
 if(process.env.T137_MOBILE_PUSH_WORKER_ENABLED!=='true'||process.env.T137_MOBILE_PUSH_SENDER_ENABLED!=='true'||process.env.T137_MOBILE_PUSH_PROVIDER_APPROVED!=='true'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='codex/t112-native-mobile'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new WorkerError(503);
 const secret=process.env.T137_MOBILE_PUSH_WORKER_SECRET,stateSecret=process.env.T137_MOBILE_PUSH_STATE_SECRET,access=process.env.T137_EXPO_PUSH_ACCESS_TOKEN;
 if(!secret||!/^[A-Za-z0-9_-]{43,128}$/.test(secret)||!stateSecret||!/^[A-Za-z0-9_-]{43,128}$/.test(stateSecret)||!access||!/^[A-Za-z0-9_.-]{20,4096}$/.test(access))throw new WorkerError(503);
 const header=Buffer.from(request.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);if(header.length!==expected.length||!timingSafeEqual(header,expected))throw new WorkerError(401);
 const integer=(name:string,max:number)=>{const raw=process.env[name];if(!raw||!/^[1-9][0-9]*$/.test(raw)||Number(raw)>max)throw new WorkerError(503);return Number(raw)};
 return {stateSecret,batch:integer('T137_PUSH_BATCH_SIZE',10),lookbackSeconds:integer('T137_PUSH_LOOKBACK_SECONDS',86400)};
}
function claims(raw:unknown,role:Role,receipt:boolean):Claim[]{
 if(!Array.isArray(raw)||raw.length>10)throw new WorkerError(503);const seen=new Set<string>();
 return raw.map(value=>{if(!value||typeof value!=='object'||typeof value.delivery_id!=='string'||!uuid.test(value.delivery_id)||seen.has(value.delivery_id)||typeof value.notification_id!=='string'||!uuid.test(value.notification_id)||typeof value.actor_id!=='string'||!uuid.test(value.actor_id)||typeof value.installation_id!=='string'||!uuid.test(value.installation_id)||value.app_role!==role||typeof value.token_hash!=='string'||!/^[a-f0-9]{64}$/.test(value.token_hash)||receipt&&(typeof value.ticket_id!=='string'||value.ticket_id.length<1||value.ticket_id.length>256||/[\u0000-\u001f\u007f]/.test(value.ticket_id))||!receipt&&(typeof value.token_ciphertext!=='string'||!/^[A-Za-z0-9_-]{40,4096}$/.test(value.token_ciphertext)))throw new WorkerError(503);
  seen.add(value.delivery_id);return {deliveryId:value.delivery_id,notificationId:value.notification_id,actorId:value.actor_id,installationId:value.installation_id,role,tokenHash:value.token_hash,ciphertext:receipt?null:value.token_ciphertext,ticketId:receipt?value.ticket_id:null};
 });
}
function token(row:Claim,secret:string){
 if(!row.ciphertext)throw Error('push_token_unavailable');const bytes=Buffer.from(row.ciphertext,'base64url'),key=createHash('sha256').update('t137:push-token:v1:').update(secret).digest(),decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(12,28));decipher.setAAD(Buffer.from(row.role+':'+row.installationId));const value=Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8');
 const digest=createHmac('sha256',secret).update('t137:push:token:').update(value).digest('hex');if(!/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$/.test(value)||!timingSafeEqual(Buffer.from(digest),Buffer.from(row.tokenHash)))throw Error('push_token_unavailable');return value;
}
export async function runCasePushWorker(request:Request,role:Role){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 try{
  const config=configuration(request);if(request.signal.aborted)throw new WorkerError(503);
  const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000),...(init?.signal?[init.signal]:[])])})}});
  const enqueued=await db.rpc('mobile_enqueue_case_push',{p_role:role,p_since:new Date(Date.now()-config.lookbackSeconds*1000).toISOString(),p_limit:100});if(enqueued.error||!Number.isSafeInteger(enqueued.data)||enqueued.data<0||enqueued.data>100)throw new WorkerError(503);
  let claimed=0,finished=0,unconfirmed=0;
  for(const receipt of [true,false]){
   if(request.signal.aborted)break;const claimKey=randomUUID(),result=await db.rpc('mobile_claim_case_push',{p_role:role,p_claim:claimKey,p_limit:config.batch,p_receipt:receipt});if(result.error)throw new WorkerError(503);const batch=claims(result.data,role,receipt);if(batch.length>config.batch)throw new WorkerError(503);claimed+=batch.length;
   for(const row of batch){
    let state:string,ticket:string|null=null;
    if(receipt){const result=await inspectExpoReceipt(row.ticketId!,request.signal);state=result.state}
    else if(request.signal.aborted)state='not_sent';
    else{try{const result=await submitExpoNotification({token:token(row,config.stateSecret),notificationId:row.notificationId,role},request.signal);state=result.state;if(result.state==='ticket_received')ticket=result.ticketId}catch{state='rejected'}}
    const result=await db.rpc('mobile_finish_case_push',{p_id:row.deliveryId,p_claim:claimKey,p_state:state,p_ticket:ticket});if(result.error||result.data!==true)unconfirmed++;else finished++;
   }
  }
  return Response.json({data:{role,enqueued:enqueued.data,claimed,finished,unconfirmed,deliveryConfirmed:false}},{headers});
 }catch(error){return Response.json({error:{code:'push_worker_unavailable'}},{status:error instanceof WorkerError?error.status:503,headers})}
}
