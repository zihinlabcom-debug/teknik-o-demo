function mediaPath(scope:'requests'|'jobs',id:string){if(!['requests','jobs'].includes(scope)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_attachment_parent');return scope+'/'+id+'/attachments';}
export class ApiError extends Error {
 constructor(public status:number,public code:string){super(code)}
}
export function createApi(base:string,token:()=>Promise<string|null>,transport:typeof fetch=fetch,timeoutMs=10000,uploadTransport:typeof fetch=transport){
 const url=new URL(base);
 if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw Error('invalid_timeout');
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'&&/^teknik-o-(customer|technician)-git-codex-t112-native-mobile-teknik-o\.vercel\.app$/.test(url.hostname)||url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('invalid_api_origin');
 async function send(resource:string,method:'GET'|'PUT'|'POST',body:unknown,signal?:AbortSignal,valid:()=>boolean=()=>true,budgetMs=timeoutMs){
  if(!valid())throw Error('stale_account');
  if(signal?.aborted)throw Error('request_cancelled');
  const access=await token();if(!access)throw new ApiError(401,'invalid_session');
  if(!valid())throw Error('stale_account');
  if(signal?.aborted)throw Error('request_cancelled');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),budgetMs),cancel=()=>controller.abort();
  if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',cancel,{once:true});
  try{
   const multipart=typeof FormData!=='undefined'&&body instanceof FormData;
   const r=await (multipart?uploadTransport:transport)(new URL('/api/mobile/v1/'+resource,url),{method,headers:{Authorization:'Bearer '+access,Accept:'application/json',...(method!=='GET'&&!multipart?{'Content-Type':'application/json'}:{})},...(method!=='GET'?{body:multipart?body:JSON.stringify(body)}:{}),signal:controller.signal,redirect:'error'});
   if(!valid()){controller.abort();throw Error('stale_account')}
   if(controller.signal.aborted)throw Error('request_cancelled');
   const response=await r.json().catch(()=>null);
   if(!valid()){controller.abort();throw Error('stale_account')}
   if(controller.signal.aborted)throw Error('request_cancelled');
   if(!r.ok)throw new ApiError(r.status,response?.error?.code??'unavailable');
   if(!response||!Object.hasOwn(response,'data'))throw new ApiError(503,'invalid_response');return response.data as unknown;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }
 return {async funding(id:string,body:{costId:string;approvalVersion?:number;currentPassword:string}|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_funding_parent');return send('additional-costs/'+id+'/funding',body===undefined?'GET':'POST',body,signal,valid,body===undefined?timeoutMs:60000);
 },async providerSandboxPayment(id:string,body:{action:'authorize'|'reconcile';preset?:'success'|'decline';currentPassword:string}|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_payment_id');return send('payments/iyzico/'+id,body===undefined?'GET':'POST',body,signal,valid,body===undefined?timeoutMs:60000);
 },async sandboxPayment(id:string,body:{approve:boolean;currentPassword:string}|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request_id');return send('payments/authorization/'+id,body===undefined?'GET':'POST',body,signal,valid,body===undefined?timeoutMs:60000);
 },async read(resource:'account'|'categories'|'requests'|'offers'|'jobs'|'availability'|'profile'|'addresses'|'locations'|'appointments'|'cases'|'notifications'|'payments',signal?:AbortSignal,valid?:()=>boolean){
  if(!['account','categories','requests','offers','jobs','availability','profile','addresses','locations','appointments','cases','notifications','payments'].includes(resource))throw Error('read_only');
  return send(resource,'GET',undefined,signal,valid);
 },async requestActions(id:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request_id');return send('requests/'+id+'/actions','GET',undefined,signal,valid);
 },async requestAction(id:string,body:{action:'cancel'|'review'|'answer';version?:string;reason?:string;jobId?:string;reportVersion?:string;answer?:'yes'|'no';currentPassword:string},signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!['cancel','review','answer'].includes(body.action))throw Error('invalid_action');
  return send('requests/'+id+'/actions','POST',body,signal,valid,60000);
 },async submitCase(kind:'complaint'|'warranty',input:{requestId:string;description:string;idempotencyKey:string;file?:Blob;fileName?:string},signal?:AbortSignal,valid?:()=>boolean){
  if(!['complaint','warranty'].includes(kind)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.requestId)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.idempotencyKey))throw Error('invalid_case');
  const form=new FormData();form.append('requestId',input.requestId);form.append('description',input.description);form.append('idempotencyKey',input.idempotencyKey);
  if(input.file){if(input.file.size<1||input.file.size>4*1024*1024||!input.fileName||input.fileName.length>200)throw Error('invalid_file');form.append('evidence',input.file,input.fileName)}
  return send('cases/'+kind,'POST',form,signal,valid,60000);
 },async casePage(kind:'complaint'|'warranty',cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(!['complaint','warranty'].includes(kind)||cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_case_page');return send('cases?kind='+kind+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async caseDetail(kind:'complaint'|'warranty',id:string,signal?:AbortSignal,valid?:()=>boolean){if(!['complaint','warranty'].includes(kind)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_case');return send('cases?kind='+kind+'&id='+encodeURIComponent(id),'GET',undefined,signal,valid);
 },async caseInbox(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('cases/inbox'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async caseQuestion(id:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_case_question');return send('cases/questions/'+id,'GET',undefined,signal,valid);
 },async respondCaseQuestion(id:string,body:{key:string;text:string},signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_case_question');return send('cases/questions/'+id+'/response','POST',body,signal,valid);
 },async caseResponseStatus(id:string,key:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw Error('invalid_case_response');return send('cases/questions/'+id+'/response?key='+encodeURIComponent(key),'GET',undefined,signal,valid);
 },async caseStatus(kind:'complaint'|'warranty',key:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!['complaint','warranty'].includes(kind)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw Error('invalid_case');
  return send('cases/'+kind+'?key='+encodeURIComponent(key),'GET',undefined,signal,valid);
 },async removeAvatar(password:string|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('profile/avatar/remove','POST',password===undefined?{}:{currentPassword:password},signal,valid);
 },async uploadAvatar(file:Blob,name:string,password:string|undefined,signal?:AbortSignal,valid?:()=>boolean){
  if(file.size<1||file.size>4*1024*1024||name.length<1||name.length>200||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('invalid_file');
  const form=new FormData();form.append('file',file,name);if(password!==undefined)form.append('currentPassword',password);
  return send('profile/avatar','POST',form,signal,valid,60000);
 },async uploadDocument(file:Blob,name:string,categoryId:string,password:string,signal?:AbortSignal,valid?:()=>boolean){
  if(file.size<1||file.size>4*1024*1024||name.length<1||name.length>200||!['application/pdf','image/jpeg','image/png'].includes(file.type)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(categoryId)||!password||password.length>128)throw Error('invalid_file');
  const form=new FormData();form.append('file',file,name);form.append('categoryId',categoryId);form.append('currentPassword',password);
  return send('documents','POST',form,signal,valid,60000);
 },async createServiceRequest(body:{conversationToken:string;requestedServiceMode:'immediate'|'scheduled';requestedServiceDate:string|null;acceptedTotalMinor:number;addressId:string},signal?:AbortSignal,valid?:()=>boolean){
  return send('requests','POST',{conversationToken:body.conversationToken,requestedServiceMode:body.requestedServiceMode,requestedServiceDate:body.requestedServiceDate,acceptedTotalMinor:body.acceptedTotalMinor,addressId:body.addressId},signal,valid,60000);
 },async creationStatus(conversationToken:string,signal?:AbortSignal,valid?:()=>boolean){return send('requests/status','POST',{conversationToken},signal,valid)}
 ,async paintingColors(query:string,signal?:AbortSignal,valid?:()=>boolean){if(query.length>80||/[\x00-\x1f\x7f]/.test(query))throw Error('invalid_color_query');return send('assessment/painting-colors'+(query?'?q='+encodeURIComponent(query):''),'GET',undefined,signal,valid);
 },async configureService(input:{category:'painting'|'cleaning'|'sofa_cleaning'|'carpet_cleaning';subtype:string;draft:Record<string,string>;counts:Record<string,number>},signal?:AbortSignal,valid?:()=>boolean){
  return send('assessment/configuration','POST',{category:input.category,subtype:input.subtype,draft:input.draft,counts:input.counts},signal,valid,60000);
 },async assessBoiler(body:{message:string;history:{role:'user'|'assistant';content:string}[];conversationToken:string|null;turnId:string},signal?:AbortSignal,valid?:()=>boolean){
  return send('assessment','POST',{message:body.message,history:body.history,conversationToken:body.conversationToken,turnId:body.turnId},signal,valid,60000);
 },async readDocument(id:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_document_id');
  return send('documents/'+id,'GET',undefined,signal,valid);
 },async declineOffer(id:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_offer_id');return send('offers/'+id+'/decline','POST',{},signal,valid);
 },async pushInstallation(action:'config'|'register'|'revoke',body:unknown,signal?:AbortSignal,valid?:()=>boolean){if(!['config','register','revoke'].includes(action))throw Error('invalid_push_action');return send('push/'+action,action==='config'?'GET':'POST',action==='config'?undefined:body,signal,valid,30000);
 },async readSecurityStatus(signal?:AbortSignal,valid?:()=>boolean){return send('profile/security','GET',undefined,signal,valid);
 },async readPhoneContact(signal?:AbortSignal,valid?:()=>boolean){return send('profile/phone','GET',undefined,signal,valid);
 },async phoneContact(action:'begin'|'complete',body:unknown,signal?:AbortSignal,valid?:()=>boolean){if(!['begin','complete'].includes(action))throw Error('invalid_phone_action');return send('profile/phone/'+action,'POST',body,signal,valid,30000);
 },async readJob(id:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_job_id');
  return send('jobs/'+id,'GET',undefined,signal,valid);
 },async readOffer(id:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_offer_id');
  return send('offers/'+id,'GET',undefined,signal,valid);
 },async readRequest(id:string,signal?:AbortSignal,valid?:()=>boolean){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request_id');
  return send('requests/'+id,'GET',undefined,signal,valid);
 },async technicianCommand(command:'accept'|'appointment'|'start'|'complete',id:string,body:{startsAt?:string;finalAmount?:string;reason?:string}={},signal?:AbortSignal,valid?:()=>boolean){
  if(!['accept','appointment','start','complete'].includes(command)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_command');
  return send(command==='accept'?'offers/'+id+'/accept':'jobs/'+id+'/'+command,'POST',command==='appointment'?{startsAt:body.startsAt}:command==='complete'&&body.finalAmount!==undefined?{finalAmount:body.finalAmount,reason:body.reason}:{},signal,valid);
 },async setAvailability(available:boolean,signal?:AbortSignal,valid?:()=>boolean){
  if(typeof available!=='boolean')throw Error('invalid_availability');
  return send('availability','PUT',{available},signal,valid);
 },async setNotificationRead(id:string,read:boolean,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||typeof read!=='boolean')throw Error('invalid_notification_read');return send('notifications/'+id+'/read','POST',{read},signal,valid);
 },async rating(id:string,body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request');return send('requests/'+id+'/rating',body===undefined?'GET':'POST',body,signal,valid);
 },async supportStatus(key:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw Error('invalid_support_key');return send('support-messages?key='+encodeURIComponent(key),'GET',undefined,signal,valid);
 },async supportMessages(body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('support-messages',body===undefined?'GET':'POST',body,signal,valid);
 },async notificationPreferences(body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('notification-preferences',body===undefined?'GET':'POST',body,signal,valid);
 },async serviceAttachments(scope:'requests'|'jobs',id:string,signal?:AbortSignal,valid?:()=>boolean){return send(mediaPath(scope,id),'GET',undefined,signal,valid);
 },async serviceAttachmentStatus(scope:'requests'|'jobs',id:string,key:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw Error('invalid_attachment_key');return send(mediaPath(scope,id)+'/status?key='+encodeURIComponent(key),'GET',undefined,signal,valid);
 },async serviceAttachmentUrl(scope:'requests'|'jobs',id:string,attachmentId:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(attachmentId))throw Error('invalid_attachment_id');return send(mediaPath(scope,id)+'/'+attachmentId,'GET',undefined,signal,valid);
 },async uploadServiceAttachment(scope:'requests'|'jobs',id:string,input:{key:string;purpose:'request_attachment'|'before_photo'|'after_photo';file:Blob;name:string},signal?:AbortSignal,valid?:()=>boolean){const path=mediaPath(scope,id);if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.key)||!(scope==='requests'?input.purpose==='request_attachment':input.purpose==='before_photo'||input.purpose==='after_photo')||input.file.size<1||input.file.size>4194304||!input.name||input.name.length>200)throw Error('invalid_attachment');const form=new FormData();form.append('key',input.key);form.append('purpose',input.purpose);form.append('file',input.file,input.name);return send(path,'POST',form,signal,valid,60000);
 },async jobUpdates(id:string,body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_job_id');return send('jobs/'+id+'/updates',body===undefined?'GET':'POST',body,signal,valid);
 },async requestDelays(id:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request_id');return send('requests/'+id+'/delays','GET',undefined,signal,valid);
 },async requestHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('requests/history'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async readNotification(id:string,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_notification_id');return send('notifications/'+id,'GET',undefined,signal,valid);
 },async appointmentHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('appointments/history'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async paymentHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('payments?history=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async notificationHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('notifications/history'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
},async jobHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('jobs/history'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async financialReadiness(signal?:AbortSignal,valid?:()=>boolean){return send('financial-readiness','GET',undefined,signal,valid);
 },async correctionHistory(cursor:string|null,signal?:AbortSignal,valid?:()=>boolean){if(cursor!==null&&(cursor.length>250||!/^[-_A-Za-z0-9]+$/.test(cursor)))throw Error('invalid_history_cursor');return send('corrections?history=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,signal,valid);
 },async corrections(body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('corrections',body===undefined?'GET':'POST',body,signal,valid);
 },async additionalCosts(id:string,body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_parent');return send('additional-costs/'+id,body===undefined?'GET':'POST',body,signal,valid,60000);
 },async technicianCancellation(id:string,body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_job');return send('jobs/'+id+'/cancellation',body===undefined?'GET':'POST',body,signal,valid);
 },async categoryAssignments(body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('profile/categories',body===undefined?'GET':'PUT',body,signal,valid);
 },async technicianProfile(body:unknown|undefined,signal?:AbortSignal,valid?:()=>boolean){return send('profile/edit',body===undefined?'GET':'PUT',body,signal,valid);
 },async updateCustomerProfile(body:{name:string;addresses:{label:string;cityId:number;districtId:number;addressLine:string}[]},signal?:AbortSignal,valid?:()=>boolean){
  return send('profile','PUT',{name:body.name,addresses:body.addresses.map(row=>({label:row.label,cityId:row.cityId,districtId:row.districtId,addressLine:row.addressLine}))},signal,valid);
 }};
}

export function createRegistrationApi(base:string,transport:typeof fetch=fetch){
 createApi(base,async()=>null);const url=new URL(base);
 return async(action:'catalog'|'begin'|'resend'|'complete'|'complete-profile',body?:unknown,access?:string):Promise<unknown>=>{if(!['catalog','begin','resend','complete','complete-profile'].includes(action))throw Error('invalid_registration_action');const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);try{const response=await transport(new URL('/api/mobile/v1/registration/'+action,url),{method:action==='catalog'?'GET':'POST',redirect:'error',credentials:'omit',headers:{Accept:'application/json',...(action==='catalog'?{}:{'Content-Type':'application/json'}),...(access?{Authorization:'Bearer '+access}:{})},...(action==='catalog'?{}:{body:JSON.stringify(body)}),signal:controller.signal});const result=await response.json().catch(()=>null);if(controller.signal.aborted)throw Error('request_cancelled');if(!response.ok)throw new ApiError(response.status,result?.error?.code??'registration_unavailable');if(!result||!Object.hasOwn(result,'data'))throw Error('invalid_registration_response');return result.data}finally{clearTimeout(timer)}};
}
