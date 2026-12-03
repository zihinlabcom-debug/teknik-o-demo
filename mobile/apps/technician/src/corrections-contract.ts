export type OwnCorrections={ownerId:string;writeEnabled:boolean;truncated:boolean;items:{id:string;claimId:string;kind:string;status:string;costResponsibility:string;offeredAt:string}[]};
export function ownCorrections(raw:unknown,owner:string):OwnCorrections{
 if(!raw||typeof raw!=='object')throw Error('invalid_corrections');const p=raw as Record<string,unknown>;
 if(p.ownerId!==owner||typeof p.writeEnabled!=='boolean'||typeof p.truncated!=='boolean'||!Array.isArray(p.items)||p.items.length>50)throw Error('invalid_corrections');
 const items=p.items.map(value=>{if(!value||typeof value!=='object')throw Error('invalid_correction');const row=value as Record<string,unknown>;if(typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||typeof row.claimId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.claimId)||typeof row.kind!=='string'||!['original_technician','replacement_technician'].includes(row.kind)||typeof row.status!=='string'||!['offered','accepted','declined','completed','cancelled'].includes(row.status)||typeof row.costResponsibility!=='string'||!['original_technician','teknik_o'].includes(row.costResponsibility)||typeof row.offeredAt!=='string'||!Number.isFinite(Date.parse(row.offeredAt)))throw Error('invalid_correction');return {id:row.id,claimId:row.claimId,kind:row.kind,status:row.status,costResponsibility:row.costResponsibility,offeredAt:row.offeredAt}});
 if(new Set(items.map(row=>row.id)).size!==items.length)throw Error('invalid_corrections');return {ownerId:owner,writeEnabled:p.writeEnabled,truncated:p.truncated,items};
}

export type OwnCorrectionPage=OwnCorrections&{nextCursor:string|null};
export function ownCorrectionPage(raw:unknown,owner:string):OwnCorrectionPage{
 const value=ownCorrections(raw,owner);if(!raw||typeof raw!=='object'||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor))||value.items.length>25||raw.nextCursor!==null&&value.items.length!==25||value.truncated!==(raw.nextCursor!==null))throw Error('invalid_correction_page');return {...value,nextCursor:raw.nextCursor};
}
export function confirmedCorrection(raw:unknown,owner:string,id:string,action:'accept'|'decline'|'complete'){
 ownCorrections(raw,owner);if(!raw||typeof raw!=='object'||!('confirmed'in raw)||!raw.confirmed||typeof raw.confirmed!=='object'||!('id'in raw.confirmed)||raw.confirmed.id!==id||!('status'in raw.confirmed)||raw.confirmed.status!==({accept:'accepted',decline:'declined',complete:'completed'} as const)[action])throw Error('correction_write_unconfirmed');
}
