// Product lifecycle steps, executed through the unmodified product server modules.
// Every actor switch re-reads the actor row and refuses anything that is not an active
// test account with the expected role. Nothing here sends card data except the public
// iyzico Sandbox test cards below.
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const app=rel=>import(pathToFileURL(path.join(root,rel)).href);

// Official iyzico Sandbox test cards (public documentation values, no real money).
export const CARDS=Object.freeze({
  success:{cardHolderName:'TEST USER',cardNumber:'5170410000000004',expireMonth:'12',expireYear:'2030',cvc:'123',registerCard:'0'},
  successAlt:{cardHolderName:'TEST USER',cardNumber:'5528790000000008',expireMonth:'12',expireYear:'2030',cvc:'123',registerCard:'0'},
  decline:{cardHolderName:'TEST USER',cardNumber:'4111111111111129',expireMonth:'12',expireYear:'2030',cvc:'123',registerCard:'0'},
});

export async function loadProduct(){
  return {
    payments:await app('apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts'),
    customerT100:await app('apps/customer/src/lib/t100-server.ts'),
    adminT100:await app('apps/admin/src/lib/t100-server.ts'),
    customerStage10:await app('apps/customer/src/lib/stage10-server.ts'),
    techOps:await app('apps/technician/src/lib/operation-server.ts'),
    techStage10:await app('apps/technician/src/lib/stage10-server.ts'),
    adminStage10:await app('apps/admin/src/lib/stage10-server.ts'),
    service:await app('src/lib/t100-service-server.ts'),
    factory:await app('apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory.ts'),
    signature:await app('apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts'),
    account:await import(process.env.T146_BACKEND==='local'?'./seams/local-account.mjs':'./seams/live-account.mjs'),
  };
}

export function createFlows(P,ctx){
  const db=()=>P.account.adminSupabase();
  async function as(role,id){
    const {data:u,error}=await db().from('users').select('id,role,is_test,is_active,name').eq('id',id).maybeSingle();
    if(error||!u)throw new Error(`actor_unavailable:${role}`);
    if(u.role!==role||u.is_test!==true||u.is_active!==true)throw new Error(`actor_refused:${role}`);
    globalThis.__t146.actor={id:u.id,role:u.role,is_test:true,is_active:true,name:u.name};
    return u.id;
  }
  /** Synthetic negative actor: same id, but presented as a non-test account. Never persisted. */
  function asNonTest(role,id){globalThis.__t146.actor={id,role,is_test:false,is_active:true,name:'T146 negative'};}
  async function rpc(name,args){const {data,error}=await db().rpc(name,args);if(error)throw new Error(`${name}: ${error.message}`);return data;}

  async function createRequest(tag){
    const customerId=await as('customer',ctx.actors.customer);
    const {data:addr,error}=await db().from('customer_addresses').select('id,is_default').eq('customer_id',customerId).eq('is_default',true).limit(1);
    if(error||!addr?.length)throw new Error('customer_default_address_missing');
    const key=`t146:${ctx.runId}:${tag}`;
    const created=await rpc('create_iyzico_payment_pending_service_request_v3',{
      p_customer_id:customerId,p_category_code:'painting',p_address_id:addr[0].id,
      p_issue_title:`T146 ${ctx.runId} ${tag}`,p_problem_description:`T146 automated Sandbox finance test ${tag}`,
      p_pricing_reference:`t146:${ctx.runId}`,p_request_key:key,p_assessment_snapshot:{schemaVersion:'1',category:'painting'},
      p_requested_service_mode:'immediate',p_requested_service_date:null,p_currency:'TRY',
      p_subtotal:ctx.amount,p_service_fee:0,p_total_amount:ctx.amount,p_breakdown:{},p_payment_idempotency_key:`${key}:intent`});
    ctx.created.push({tag,requestId:created.id,intentId:created.paymentIntentId});
    return {requestId:created.id,intentId:created.paymentIntentId,raw:created};
  }
  async function authorize(intentId,card=CARDS.success){
    await as('customer',ctx.actors.customer);
    return P.payments.authorizeIyzicoSandboxIntent(intentId,card,'127.0.0.1');
  }
  async function reconcile(intentId){await as('customer',ctx.actors.customer);return P.payments.reconcileIyzicoSandboxAuthorization(intentId);}
  async function cancel(intentId){await as('customer',ctx.actors.customer);return P.payments.cancelIyzicoSandboxAuthorization(intentId,'127.0.0.1');}
  async function refund(intentId){await as('customer',ctx.actors.customer);return P.payments.refundIyzicoSandboxPayment(intentId,'127.0.0.1');}

  /** Accept the broadcast dispatch as the offered test technician, book and start the job. */
  async function assignAndStart(requestId){
    const {data:dispatches}=await db().from('service_dispatches').select('id,status').eq('service_request_id',requestId);
    const d=(dispatches??[]).find(x=>x.status==='broadcasting');
    if(!d)throw new Error('dispatch_not_broadcasting');
    const {data:cands}=await db().from('service_dispatch_candidates').select('technician_id,status').eq('dispatch_id',d.id);
    const offered=(cands??[]).filter(c=>c.status==='offered').map(c=>c.technician_id);
    const tech=offered.includes(ctx.actors.technician)?ctx.actors.technician:offered[0];
    if(!tech)throw new Error('no_offered_technician');
    await as('technician',tech);ctx.technicianUsed=tech;
    const job=await P.techOps.acceptTechnicianDispatch(d.id);
    const jobId=job.id??job;
    await P.techOps.createTechnicianAppointment(jobId,new Date(Math.ceil((Date.now()+2*3600e3)/60e3)*60e3).toISOString());
    return {jobId,technicianId:tech};
  }
  async function startAndComplete(jobId,technicianId){
    await as('technician',technicianId);
    await P.techOps.startTechnicianJob(jobId);
    return P.techOps.completeTechnicianJob(jobId);
  }
  async function customerYes(requestId,jobId){
    await as('customer',ctx.actors.customer);
    const state=await P.customerT100.customerT100State(requestId);
    if(!state.completion?.version)throw new Error('completion_report_missing');
    return P.customerT100.customerT100Action(requestId,{action:'answer',answer:'yes',jobId,reportVersion:state.completion.version});
  }
  async function customerState(requestId){await as('customer',ctx.actors.customer);return P.customerT100.customerT100State(requestId);}
  async function additionalCost(jobId,technicianId,amount){
    await as('technician',technicianId);
    const cost=await P.techStage10.createTechnicianAdditionalCost({jobId,amount,reason:'T146 otomatik Sandbox ek maliyet testi gerekcesi',
      idempotencyKey:`t146-${ctx.runId}-${randomUUID().slice(0,8)}`,files:[]});
    await as('admin',ctx.actors.admin);
    const {data:row}=await db().from('service_additional_cost_requests').select('id,version,status').eq('id',cost.id).maybeSingle();
    await P.adminStage10.adminReviewAdditionalCost(cost.id,{action:'approve',reason:'T146 otomatik onay gerekcesi',version:row?.version??1});
    const {data:row2}=await db().from('service_additional_cost_requests').select('id,version,status').eq('id',cost.id).maybeSingle();
    return {costId:cost.id,version:row2?.version??2};
  }
  async function customerDecideCost(costId,version,accept=true){
    await as('customer',ctx.actors.customer);
    return P.customerStage10.customerDecideAdditionalCost(costId,accept,version);
  }
  async function adminDecideRejected(costId,decision,amount){
    await as('admin',ctx.actors.admin);
    const {data:c}=await db().from('t142_additional_cost_cases').select('id').eq('additional_cost_id',costId).maybeSingle();
    if(!c)throw new Error('t142_case_missing');
    if(!ctx.evidenceFor)throw Object.assign(new Error('evidence_upload_required_in_live_mode'),{code:'evidence_upload_required_in_live_mode'});
    const evidence=await ctx.evidenceFor(costId,ctx.technicianUsed,'additional_cost_request_id');
    return P.adminStage10.adminReviewAdditionalCost(costId,{action:decision,caseId:c.id,reason:'T146 otomatik admin kararı gerekçesi (test)',evidenceIds:[evidence],
      ...(amount?{captureAmount:amount}:{}),idempotencyKey:`t146-${ctx.runId}-${decision}`});
  }
  async function customerCancel(requestId,version){
    await as('customer',ctx.actors.customer);
    return P.customerT100.customerT100Action(requestId,{action:'cancel',version,reason:'T146 otomatik iptal testi'});
  }
  /** Captured money is never refunded by a direct customer cancel (T103): review → complaint → admin refund decision. */
  async function refundViaReview(requestId,jobId){
    await as('customer',ctx.actors.customer);
    await P.customerT100.customerT100Action(requestId,{action:'review'});
    const complaint=await P.customerStage10.createCustomerComplaint({requestId,description:'T146 otomatik iptal incelemesi ve iade talebi testi',idempotencyKey:`t146-${ctx.runId}-complaint`,files:[]});
    if(!ctx.evidenceFor)throw Object.assign(new Error('evidence_upload_required_in_live_mode'),{code:'evidence_upload_required_in_live_mode'});
    const evidence=await ctx.evidenceFor(complaint.id,ctx.actors.customer,'complaint_id');
    await as('admin',ctx.actors.admin);
    return P.adminT100.adminT100Decision(jobId,{decision:'refund',complaintId:complaint.id,reportVersion:null,reason:'T146 otomatik yönetici iade kararı gerekçesi (test)',evidenceIds:[evidence],idempotencyKey:`t146-${ctx.runId}-refund`});
  }
  /** Completion dispute: customer answers "no", files a complaint, admin decides refund (T100/T111). */
  async function refundViaComplaint(requestId,jobId,technicianId){
    await startAndComplete(jobId,technicianId);
    await as('customer',ctx.actors.customer);
    const state=await P.customerT100.customerT100State(requestId);
    if(!state.completion?.version)throw new Error('completion_report_missing');
    await P.customerT100.customerT100Action(requestId,{action:'answer',answer:'no',jobId,reportVersion:state.completion.version});
    const complaint=await P.customerStage10.createCustomerComplaint({requestId,description:'T146 otomatik tamamlanma itirazı ve iade talebi testi',idempotencyKey:`t146-${ctx.runId}-complaint`,files:[]});
    if(!ctx.evidenceFor)throw Object.assign(new Error('evidence_upload_required_in_live_mode'),{code:'evidence_upload_required_in_live_mode'});
    const evidence=await ctx.evidenceFor(complaint.id,ctx.actors.customer,'complaint_id');
    await as('admin',ctx.actors.admin);
    return P.adminT100.adminT100Decision(jobId,{decision:'refund',complaintId:complaint.id,reportVersion:state.completion.version,reason:'T146 otomatik yönetici iade kararı gerekçesi (test)',evidenceIds:[evidence],idempotencyKey:`t146-${ctx.runId}-refund`});
  }
  async function tick(){return P.service.runT100Tick(db());}
  async function processFinalization(requestId){return P.service.processRequestFinalization(db(),requestId);}
  return {as,asNonTest,createRequest,authorize,reconcile,cancel,refund,assignAndStart,startAndComplete,customerYes,customerState,
    additionalCost,customerDecideCost,adminDecideRejected,customerCancel,refundViaReview,refundViaComplaint,tick,processFinalization,db};
}
