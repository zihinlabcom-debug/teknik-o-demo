export type OwnCancellation={jobId:string;status:string;held:boolean;writeEnabled:boolean;policy:{action:'closed'|'cancel'|'review';version:string;points:number;startsAt:string|null}|null};
export function ownCancellation(raw:unknown,id:string):OwnCancellation{
 if(!raw||typeof raw!=='object')throw Error('invalid_cancellation');const row=raw as Record<string,unknown>;
 if(row.jobId!==id||typeof row.status!=='string'||!['assigned','in_progress','completed','cancelled'].includes(row.status)||typeof row.held!=='boolean'||typeof row.writeEnabled!=='boolean')throw Error('invalid_cancellation');
 let policy:OwnCancellation['policy']=null;
 if(row.policy!==null){if(!row.policy||typeof row.policy!=='object')throw Error('invalid_cancellation');const p=row.policy as Record<string,unknown>;if(typeof p.action!=='string'||!['closed','cancel','review'].includes(p.action)||typeof p.version!=='string'||!p.version||p.version.length>128||!Number.isSafeInteger(p.points)||Number(p.points)<0||!(p.startsAt===null||typeof p.startsAt==='string'&&Number.isFinite(Date.parse(p.startsAt))))throw Error('invalid_cancellation');policy={action:p.action as 'closed'|'cancel'|'review',version:p.version,points:Number(p.points),startsAt:p.startsAt};}
 return {jobId:id,status:row.status,held:row.held,writeEnabled:row.writeEnabled,policy};
}
