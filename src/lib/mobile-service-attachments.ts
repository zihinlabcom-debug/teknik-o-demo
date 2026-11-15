import 'server-only';
import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError,type MobileRole} from './mobile-principal';
import {mobileFileLimit} from './mobile-upload';
const bucket='mobile-service-attachments',mimeExt={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const enabled=()=>process.env.T137_MOBILE_SERVICE_ATTACHMENTS_ENABLED==='true';
function own(role:MobileRole,id:string){const actor=mobileAccount();if(actor?.role!==role)throw new MobileError(403,'account_unavailable');if(!uuid(id))throw new MobileError(400,'invalid_attachment_parent');if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');return {actor,db:createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}}
async function parent(role:MobileRole,id:string){
 const context=own(role,id),{db,actor}=context;
 if(role==='customer'){const {data,error}=await db.from('service_requests').select('id,status').eq('id',id).eq('customer_id',actor.id).maybeSingle();if(error)throw new MobileError(503,'request_unavailable');if(!data)throw new MobileError(404,'request_unavailable');return {...context,requestId:data.id as string,jobId:null,status:data.status as string,canUpload:!['completed','cancelled','technician_unavailable'].includes(data.status)}}
 const {data,error}=await db.from('service_jobs').select('id,service_request_id,status').eq('id',id).eq('technician_id',actor.id).maybeSingle();if(error)throw new MobileError(503,'job_unavailable');if(!data)throw new MobileError(404,'job_unavailable');return {...context,requestId:data.service_request_id as string,jobId:data.id as string,status:data.status as string,canUpload:['assigned','in_progress'].includes(data.status)};
}
function mediaOn(){if(!enabled())throw new MobileError(503,'service_attachments_not_installed')}
function magic(bytes:Uint8Array,mime:string){if(mime==='image/jpeg')return bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;if(mime==='image/png')return bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);if(mime==='image/webp')return bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';return mime==='application/pdf'&&bytes.length>=5&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-'}
export async function serviceAttachmentInput(role:MobileRole,form:FormData,file:File){
 const key=form.get('key'),purpose=form.get('purpose');if(!uuid(key)||typeof purpose!=='string'||!(role==='customer'?purpose==='request_attachment':purpose==='before_photo'||purpose==='after_photo')||!(Object.hasOwn(mimeExt,file.type))||role==='technician'&&file.type==='application/pdf'||file.size<1||file.size>mobileFileLimit||file.name.length<1||file.name.length>200||[...file.name].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))throw new MobileError(400,'invalid_service_attachment');
 const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length!==file.size||!magic(bytes,file.type))throw new MobileError(400,'invalid_attachment_content');
 return {key,purpose,name:file.name,mime:file.type as keyof typeof mimeExt,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bytes};
}
type MediaRecord={id:string;actor_id:string;actor_role:MobileRole;service_request_id:string;job_id:string|null;idempotency_key:string;purpose:string;original_name:string;mime_type:string;size_bytes:number;sha256:string;storage_path:string;state:string;created_at:string;ready_at:string|null};
function expectedPath(row:MediaRecord){if(!['customer','technician'].includes(row.actor_role)||!uuid(row.actor_id)||!uuid(row.idempotency_key)||!(Object.hasOwn(mimeExt,row.mime_type)))throw new MobileError(503,'invalid_attachment_record');const expected=`v1/${row.actor_role}/${row.actor_id}/${row.idempotency_key}.${mimeExt[row.mime_type as keyof typeof mimeExt]}`;if(row.storage_path!==expected)throw new MobileError(503,'invalid_attachment_path');return expected}
const fields='id,actor_id,actor_role,service_request_id,job_id,idempotency_key,purpose,original_name,mime_type,size_bytes,sha256,storage_path,state,created_at,ready_at';
function receipt(row:MediaRecord,owner:string,parentId:string){return {ownerId:owner,parentId,id:row.id,key:row.actor_id===owner?row.idempotency_key:null,purpose:row.purpose,name:row.original_name,mime:row.mime_type,size:row.size_bytes,state:row.state,resumeAllowed:row.actor_id===owner&&row.state==='pending'&&Date.parse(row.created_at)>=Date.now()-15*60*1000,createdAt:row.created_at,readyAt:row.ready_at}}
type BucketReader=()=>PromiseLike<{data:{public:boolean;file_size_limit?:number|string|null;allowed_mime_types?:string[]|null}|null;error:unknown}>;
async function privateBucket(read:BucketReader){const {data,error}=await read();const wanted=Object.keys(mimeExt),allowed=data?.allowed_mime_types;if(error||!data||data.public!==false||Number(data.file_size_limit)!==mobileFileLimit||!Array.isArray(allowed)||allowed.length!==wanted.length||wanted.some(mime=>!allowed.includes(mime)))throw new MobileError(503,'private_attachment_bucket_unavailable')}
export async function listOwnServiceAttachments(role:MobileRole,id:string){
 const context=await parent(role,id),{db,actor}=context;
 if(!enabled())return {ownerId:actor.id,parentId:id,available:false,writeEnabled:false,truncated:false,items:[],pendingItems:[]};
 let query=db.from('mobile_service_attachments').select(fields).eq('service_request_id',context.requestId).eq('state','ready');
 if(role==='technician')query=context.canUpload?query.or(`job_id.eq.${id},and(actor_role.eq.customer,purpose.eq.request_attachment)`):query.eq('job_id',id).eq('actor_id',actor.id);
 let pendingQuery=db.from('mobile_service_attachments').select(fields).eq('actor_id',actor.id).eq('actor_role',role).eq('service_request_id',context.requestId).eq('state','pending');
 pendingQuery=role==='technician'?pendingQuery.eq('job_id',id):pendingQuery.is('job_id',null);
 const [ready,pending]=await Promise.all([query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(51),pendingQuery.order('created_at',{ascending:false}).limit(11)]);
 if(ready.error||pending.error||(pending.data?.length??0)>10)throw new MobileError(503,'service_attachments_unavailable');const ids=new Set((ready.data??[]).map(row=>row.id));
 return {ownerId:actor.id,parentId:id,available:true,writeEnabled:context.canUpload,truncated:(ready.data?.length??0)>50,items:(ready.data??[]).slice(0,50).map(row=>receipt(row as MediaRecord,actor.id,id)),pendingItems:(pending.data??[]).filter(row=>!ids.has(row.id)).map(row=>receipt(row as MediaRecord,actor.id,id))};
}
export async function ownServiceAttachmentStatus(role:MobileRole,id:string,key:unknown){
 mediaOn();if(!uuid(key))throw new MobileError(400,'invalid_attachment_key');const context=await parent(role,id),{db,actor}=context;
 const {data,error}=await db.from('mobile_service_attachments').select(fields).eq('actor_id',actor.id).eq('idempotency_key',key).eq('service_request_id',context.requestId).eq('actor_role',role).maybeSingle();
 if(error)throw new MobileError(503,'attachment_status_unavailable');if(!data)return {ownerId:actor.id,parentId:id,found:false,attachment:null};if(role==='technician'&&data.job_id!==id)throw new MobileError(404,'attachment_unavailable');
 expectedPath(data as MediaRecord);return {ownerId:actor.id,parentId:id,found:true,attachment:receipt(data as MediaRecord,actor.id,id)};
}
export async function uploadOwnServiceAttachment(role:MobileRole,id:string,form:FormData,file:File,signal:AbortSignal){
 mediaOn();const input=await serviceAttachmentInput(role,form,file),context=await parent(role,id),{db,actor}=context;
 if(signal.aborted)throw new MobileError(503,'request_cancelled');await privateBucket(()=>db.storage.getBucket(bucket));
 const reservation=await db.rpc('mobile_reserve_service_attachment',{p_actor_id:actor.id,p_parent_id:id,p_key:input.key,p_purpose:input.purpose,p_name:input.name,p_mime:input.mime,p_size:input.size,p_sha256:input.sha256});
 if(reservation.error&&['Mobile actor denied','Attachment purpose denied'].includes(reservation.error.message))throw new MobileError(403,'account_unavailable');
 if(reservation.error&&['Own request required','Own assigned job required'].includes(reservation.error.message))throw new MobileError(404,'attachment_parent_unavailable');
 if(reservation.error&&/Attachment (rate|service) limit/.test(reservation.error.message))throw new MobileError(429,'attachment_limit');
 if(reservation.error?.code)throw new MobileError(reservation.error.code==='P0001'?409:503,reservation.error.code==='P0001'?'attachment_reservation_rejected':'attachment_reservation_unavailable');
 const reserved=await db.from('mobile_service_attachments').select(fields).eq('actor_id',actor.id).eq('idempotency_key',input.key).maybeSingle();const row=reserved.data as MediaRecord|null;
 if(reserved.error||!row)throw new MobileError(503,'attachment_reservation_unconfirmed');
 if(row.actor_role!==role||row.service_request_id!==context.requestId||row.job_id!==context.jobId||row.purpose!==input.purpose||row.original_name!==input.name||row.mime_type!==input.mime||row.size_bytes!==input.size||row.sha256!==input.sha256)throw new MobileError(409,'attachment_intent_conflict');
 if(!reservation.error&&reservation.data!==row.id)throw new MobileError(503,'attachment_reservation_unconfirmed');const path=expectedPath(row);
 if(row.state==='ready')return receipt(row,actor.id,id);if(row.state!=='pending'||Date.parse(row.created_at)<Date.now()-15*60*1000)throw new MobileError(409,'attachment_reservation_expired');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 // Immutable per-intent path. A lost upload response is reconciled by reading
 // exact bytes; a failed/unconfirmed upload never triggers automatic deletion.
 await db.storage.from(bucket).upload(path,input.bytes,{contentType:input.mime,upsert:false,cacheControl:'0'}).catch(()=>null);
 if(signal.aborted)throw new MobileError(503,'attachment_upload_unconfirmed');
 const stored=await db.storage.from(bucket).download(path);if(stored.error||!stored.data||stored.data.size!==input.size||stored.data.size>mobileFileLimit)throw new MobileError(503,'attachment_upload_unconfirmed');
 const actual=createHash('sha256').update(new Uint8Array(await stored.data.arrayBuffer())).digest('hex');if(actual!==input.sha256)throw new MobileError(503,'attachment_content_unconfirmed');
 if(signal.aborted)throw new MobileError(503,'attachment_upload_unconfirmed');const finalized=await db.rpc('mobile_finalize_service_attachment',{p_actor_id:actor.id,p_key:input.key,p_sha256:actual});
 if(finalized.error&&['Mobile actor denied','Attachment actor role changed'].includes(finalized.error.message))throw new MobileError(403,'account_unavailable');
 if(finalized.error?.code)throw new MobileError(finalized.error.code==='P0001'?409:503,finalized.error.code==='P0001'?'attachment_finalization_rejected':'attachment_finalization_unavailable');
 const saved=await ownServiceAttachmentStatus(role,id,input.key);if(!saved.found||saved.attachment?.state!=='ready'||!finalized.error&&finalized.data!==saved.attachment.id)throw new MobileError(503,'attachment_write_unconfirmed');return saved.attachment;
}
export async function ownServiceAttachmentUrl(role:MobileRole,id:string,attachmentId:string){
 mediaOn();if(!uuid(attachmentId))throw new MobileError(400,'invalid_attachment_id');const context=await parent(role,id),{db,actor}=context;
 const {data,error}=await db.from('mobile_service_attachments').select(fields).eq('id',attachmentId).eq('service_request_id',context.requestId).eq('state','ready').maybeSingle();if(error)throw new MobileError(503,'attachment_unavailable');const row=data as MediaRecord|null;if(!row)throw new MobileError(404,'attachment_unavailable');
 if(role==='technician'&&!(row.job_id===id&&row.actor_id===actor.id||context.canUpload&&row.actor_role==='customer'&&row.purpose==='request_attachment'&&row.job_id===null))throw new MobileError(404,'attachment_unavailable');
 await privateBucket(()=>db.storage.getBucket(bucket));const path=expectedPath(row),signed=await db.storage.from(bucket).createSignedUrl(path,120);if(signed.error||!signed.data?.signedUrl)throw new MobileError(503,'attachment_url_unavailable');return {ownerId:actor.id,parentId:id,attachmentId:row.id,url:signed.data.signedUrl,expiresIn:120};
}
