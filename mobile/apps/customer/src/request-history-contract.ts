import {parseRequests,type RequestItem} from './model';
export function requestHistory(raw:unknown,owner:string):{ownerId:string;items:RequestItem[];nextCursor:string|null}{
 if(!raw||typeof raw!=='object'||!('ownerId'in raw)||raw.ownerId!==owner||!('items'in raw)||!Array.isArray(raw.items)||raw.items.length>25||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor)))throw Error('invalid_request_history');
 const items=parseRequests(raw.items);if(new Set(items.map(row=>row.id)).size!==items.length||raw.nextCursor!==null&&items.length!==25)throw Error('invalid_request_history');return {ownerId:owner,items,nextCursor:raw.nextCursor};
}
