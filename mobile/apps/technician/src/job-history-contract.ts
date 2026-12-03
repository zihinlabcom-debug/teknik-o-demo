export type JobHistory={ownerId:string;items:{id:string;status:'completed'|'cancelled';createdAt:string}[];nextCursor:string|null};
export function jobHistory(raw:unknown,owner:string):JobHistory{
 if(!raw||typeof raw!=='object'||!('ownerId'in raw)||raw.ownerId!==owner||!('items'in raw)||!Array.isArray(raw.items)||raw.items.length>25||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor)))throw Error('invalid_job_history');
 const seen=new Set<string>();const items=raw.items.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id)||!['completed','cancelled'].includes(row.status)||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('invalid_job_history');seen.add(row.id);return {id:row.id,status:row.status as 'completed'|'cancelled',createdAt:row.createdAt}});
 if(raw.nextCursor!==null&&items.length!==25)throw Error('invalid_job_history_cursor');
 return {ownerId:owner,items,nextCursor:raw.nextCursor};
}
