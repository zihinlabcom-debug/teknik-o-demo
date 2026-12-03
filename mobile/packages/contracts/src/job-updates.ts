const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export type JobUpdate={id:string;key:string;kind:'private_note'|'arrival_delay';message:string;delayMinutes:number|null;createdAt:string};
export function parseJobUpdate(raw:unknown):JobUpdate{
 if(!object(raw)||!uuid(raw.id)||!uuid(raw.key)||(raw.kind!=='private_note'&&raw.kind!=='arrival_delay')||typeof raw.message!=='string'||raw.message.length<10||raw.message.length>2000||typeof raw.createdAt!=='string'||!Number.isFinite(Date.parse(raw.createdAt))||(raw.kind==='private_note'?raw.delayMinutes!==null:!Number.isSafeInteger(raw.delayMinutes)||Number(raw.delayMinutes)<1||Number(raw.delayMinutes)>240))throw Error('invalid_job_update');
 return {id:raw.id,key:raw.key,kind:raw.kind,message:raw.message,delayMinutes:raw.delayMinutes as number|null,createdAt:raw.createdAt};
}
export type JobUpdates={ownerId:string;jobId:string;available:boolean;writeEnabled:boolean;truncated:boolean;items:JobUpdate[]};
export function parseJobUpdates(raw:unknown,owner:string,jobId:string):JobUpdates{
 if(!object(raw)||raw.ownerId!==owner||raw.jobId!==jobId||typeof raw.available!=='boolean'||typeof raw.writeEnabled!=='boolean'||typeof raw.truncated!=='boolean'||!Array.isArray(raw.items)||raw.items.length>50||!raw.available&&(raw.items.length>0||raw.writeEnabled||raw.truncated))throw Error('invalid_job_updates');
 const items=raw.items.map(parseJobUpdate);if(new Set(items.map(row=>row.id)).size!==items.length)throw Error('invalid_job_updates');return {ownerId:owner,jobId,available:raw.available,writeEnabled:raw.writeEnabled,truncated:raw.truncated,items};
}
export type RequestDelays={ownerId:string;requestId:string;available:boolean;truncated:boolean;items:{id:string;jobId:string;message:string;delayMinutes:number;createdAt:string}[]};
export function parseRequestDelays(raw:unknown,owner:string,requestId:string):RequestDelays{
 if(!object(raw)||raw.ownerId!==owner||raw.requestId!==requestId||typeof raw.available!=='boolean'||typeof raw.truncated!=='boolean'||!Array.isArray(raw.items)||raw.items.length>50||!raw.available&&(raw.items.length>0||raw.truncated))throw Error('invalid_request_delays');
 const seen=new Set<string>();const items=raw.items.map(row=>{if(!object(row)||!uuid(row.id)||!uuid(row.jobId)||seen.has(row.id)||typeof row.message!=='string'||row.message.length<10||row.message.length>2000||!Number.isSafeInteger(row.delayMinutes)||Number(row.delayMinutes)<1||Number(row.delayMinutes)>240||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('invalid_request_delay');seen.add(row.id);return {id:row.id,jobId:row.jobId,message:row.message,delayMinutes:Number(row.delayMinutes),createdAt:row.createdAt}});return {ownerId:owner,requestId,available:raw.available,truncated:raw.truncated,items};
}
