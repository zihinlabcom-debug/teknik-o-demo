import 'server-only';
import {customerRequestList} from './operation-server';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
export async function ownRequestHistory(raw:string|null){
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 let before:{id:string;createdAt:string}|undefined;
 if(raw!==null){if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');try{const value:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!value||typeof value!=='object'||!('id'in value)||typeof value.id!=='string'||!('createdAt'in value)||typeof value.createdAt!=='string')throw Error();before={id:value.id,createdAt:value.createdAt}}catch{throw new MobileError(400,'invalid_history_cursor')}}
 try{const rows=await customerRequestList(26,before),items=rows.slice(0,25).map(r=>({id:r.id,status:r.status,label:r.operation_status.label,operation:r.operation_status,category:r.category_name,createdAt:r.created_at})),last=items.at(-1);return {ownerId:actor.id,items,nextCursor:rows.length>25&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null}}
 catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}
}
