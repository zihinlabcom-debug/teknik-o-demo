export type CaseQuestion={id:string;requestId:string;message:string;createdAt:string;closed:boolean;response:null|{text:string;createdAt:string}};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function parseCaseQuestion(raw:unknown):CaseQuestion{
 if(!raw||typeof raw!=='object'||!('id'in raw)||typeof raw.id!=='string'||!uuid.test(raw.id)||!('requestId'in raw)||typeof raw.requestId!=='string'||!uuid.test(raw.requestId)||!('message'in raw)||typeof raw.message!=='string'||raw.message.length<10||raw.message.length>1000||!('createdAt'in raw)||typeof raw.createdAt!=='string'||!Number.isFinite(Date.parse(raw.createdAt))||!('closed'in raw)||typeof raw.closed!=='boolean'||!('response'in raw))throw Error('invalid_case_question');
 const reply=raw.response;let response:CaseQuestion['response']=null;
 if(reply!==null){if(!reply||typeof reply!=='object'||!('text'in reply)||typeof reply.text!=='string'||reply.text.length<10||reply.text.length>2000||!('createdAt'in reply)||typeof reply.createdAt!=='string'||!Number.isFinite(Date.parse(reply.createdAt)))throw Error('invalid_case_response');response={text:reply.text,createdAt:reply.createdAt}}
 return {id:raw.id.toLowerCase(),requestId:raw.requestId.toLowerCase(),message:raw.message,createdAt:raw.createdAt,closed:raw.closed,response};
}
export type CaseInboxPage={ownerId:string;items:CaseQuestion[];nextCursor:string|null};
export function parseCaseInboxPage(raw:unknown,owner:string):CaseInboxPage{
 if(!raw||typeof raw!=='object'||!('ownerId'in raw)||raw.ownerId!==owner||!('items'in raw)||!Array.isArray(raw.items)||raw.items.length>25||!('nextCursor'in raw)||!(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length<=250&&/^[-_A-Za-z0-9]+$/.test(raw.nextCursor)))throw Error('invalid_case_inbox');
 const items=raw.items.map(parseCaseQuestion);if(new Set(items.map(row=>row.id)).size!==items.length||raw.nextCursor!==null&&items.length!==25)throw Error('invalid_case_inbox');return {ownerId:owner,items,nextCursor:raw.nextCursor};
}
