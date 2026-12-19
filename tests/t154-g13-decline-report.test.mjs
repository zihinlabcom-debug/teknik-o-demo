// T154 G13 §5 — report-verified 10051 decline for additional direct charges (founder-approved, narrow scope).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';

registerHooks({resolve(specifier,context,nextResolve){
  if(specifier==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};
  return nextResolve(specifier,context);
}});

const base='apps/customer/src/lib/finance/iyzico/';
function load(file,modules){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(base+file,'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
 {exports,require:n=>{if(!(n in modules))throw Error('Unexpected import '+n);return modules[n];},
  URL,URLSearchParams,AbortSignal,TextDecoder,Response,Date});return exports;}
const origin='https://sandbox-api.iyzipay.com';
const signed={createIyzicoAuthorization:()=>({authorization:'IYZWSv2 test',randomKey:'test'}),createIyzicoRandomKey:()=>'test'};
const contract={IYZICO_SANDBOX_ORIGIN:origin};
const refund=load('iyzico-refund-report.ts',{'./iyzico-config-contract':contract,'./iyzico-signature':signed});
const cancel=load('iyzico-cancel-report.ts',{'./iyzico-config-contract':contract,'./iyzico-signature':signed,'./iyzico-refund-report':refund});
const decline=load('iyzico-decline-report.ts',{'./iyzico-config-contract':contract,'./iyzico-signature':signed,
  './iyzico-cancel-report':cancel,'./iyzico-refund-report':refund});
const config={baseUrl:origin,timeoutMs:1000};
const conv='hp-direct_charge-d82ff1655e1f6fcac8e7c0336a89e09c';
const scope={conversationId:conv,amountMinor:20000,currency:'TRY'};
const failed={paymentId:'39444330',paymentStatus:'0',phase:'AUTH',price:'200',paidPrice:'200',currency:'TRY',
  paymentConversationId:conv,basketId:'33264622',paymentRefundStatus:'NOT_REFUNDED',createdDate:'2026-12-18T18:39:43Z'};
const other={transactionType:'PAYMENT',transactionId:'1',paymentId:'39444001',conversationId:'hp-direct_charge-other0000000000000000000000000'};
function fake(payments,pages){const seen=[];return {seen,fetch:async(url,options)=>{
  seen.push({url:String(url),method:options.method,redirect:options.redirect,date:url.searchParams.get('transactionDate')});
  const body=url.pathname.endsWith('/details')?{status:'success',payments}
    :pages[Number(url.searchParams.get('page'))-1];
  return new Response(JSON.stringify(body),{status:200});}};}
const twoPages=[{status:'success',currentPage:'1',totalPageCount:'2',transactions:[other]},
  {status:'success',currentPage:'2',totalPageCount:'2',transactions:[]}];

test('R-1 paymentStatus=0 with matching identity and every daily page yields unsigned evidence (GET only)',async()=>{
  const p=fake([failed],twoPages);
  const e=await decline.readDirectChargeDeclineReport(scope,config,p.fetch);
  assert.equal(e.providerPaymentId,'39444330');assert.equal(e.paymentStatus,'0');assert.equal(e.directErrorCode,'10051');
  assert.equal(e.evidenceLevel,'direct_failure_10051_report_unsigned');assert.equal(e.pages,2);
  assert.deepEqual([...e.transactionDates],['2026-12-18']);
  assert.ok(p.seen.every(x=>x.method==='GET'&&x.redirect==='error'&&x.url.startsWith(origin+'/v2/reporting/payment/')));
  assert.ok(p.seen[0].url.includes('paymentConversationId='+conv));
});
for(const [name,payments] of [
  ['success status',[{...failed,paymentStatus:'1'}]],['3DS status',[{...failed,paymentStatus:'2'}]],
  ['amount',[{...failed,price:'199.99'}]],['paid amount',[{...failed,paidPrice:'201'}]],['currency',[{...failed,currency:'USD'}]],
  ['conversation',[{...failed,paymentConversationId:'hp-direct_charge-x0000000000000000000000000000000'}]],
  ['phase',[{...failed,phase:'PRE_AUTH'}]],['refund status',[{...failed,paymentRefundStatus:'TOTALLY_REFUNDED'}]],
  ['refund rows',[{...failed,refunds:[{refundTxId:'1'}]}]],['cancel rows',[{...failed,cancels:[{refundId:'1'}]}]],
  ['two payments',[failed,{...failed,paymentId:'39444331'}]],['no payment',[]],['non-numeric id',[{...failed,paymentId:'abc'}]],
]){
  test(`R-2 detail contradiction refused: ${name}`,async()=>{
    await assert.rejects(()=>decline.readDirectChargeDeclineReport(scope,config,fake(payments,twoPages).fetch),/decline_report_unverified/);
  });
}
test('R-3 a PAYMENT for the same conversation or payment id in any daily page refuses',async()=>{
  for(const tx of [{...other,conversationId:conv},{...other,paymentId:'39444330'}]){
    const pages=[twoPages[0],{...twoPages[1],transactions:[tx]}];
    await assert.rejects(()=>decline.readDirectChargeDeclineReport(scope,config,fake([failed],pages).fetch),/decline_report_unverified/);
  }
});
test('R-4 incomplete paging never counts as evidence',async()=>{
  for(const pages of [[{status:'success',currentPage:'1',transactions:[]}],
    [twoPages[0],{status:'success',currentPage:'2',totalPageCount:'3',transactions:[]}],
    [{status:'failure',currentPage:'1',totalPageCount:'1',transactions:[]}]]){
    await assert.rejects(()=>decline.readDirectChargeDeclineReport(scope,config,fake([failed],pages).fetch),/decline_report_unverified/);
  }
});
test('R-5 near midnight both the UTC and the Istanbul day are read in full',async()=>{
  const p=fake([{...failed,createdDate:'2026-12-18T21:39:43Z'}],[{status:'success',currentPage:'1',totalPageCount:'1',transactions:[]}]);
  const e=await decline.readDirectChargeDeclineReport(scope,config,p.fetch);
  assert.deepEqual([...e.transactionDates],['2026-12-18','2026-12-19']);
  assert.deepEqual(p.seen.slice(1).map(x=>x.date),['2026-12-18','2026-12-19']);
});
test('R-6 invalid scope never calls the provider',async()=>{
  const p=fake([failed],twoPages);
  await assert.rejects(()=>decline.readDirectChargeDeclineReport({...scope,amountMinor:0},config,p.fetch),/decline_report_unverified/);
  await assert.rejects(()=>decline.readDirectChargeDeclineReport({...scope,currency:'USD'},config,p.fetch),/decline_report_unverified/);
  assert.equal(p.seen.length,0);
});

// ---- Server flow: which attempts may be closed, and what the customer sees afterwards. ----
const {IyzicoStage12Server,directChargeDiscriminator}=await import('../'+base+'iyzico-stage12-server.ts');
const {stage12IyzicoOperationKeys,IyzicoAttemptsExhaustedError}=await import('../'+base+'iyzico-stage12-contract.ts');
const S={intentId:'11111111-2222-4333-8444-555555555555',purpose:'additional',serviceRequestId:'66666666-7777-4888-8999-000000000000',
  customerId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',quoteId:'q',amount:'200.00',currency:'TRY',basketId:'b',intentStatus:'requires_review'};
function rec(attempt,state,errorCode,extra={}){
  const k=stage12IyzicoOperationKeys(S,'direct_charge',directChargeDiscriminator(attempt));
  return {provider:'iyzico',environment:'sandbox',operation:'direct_charge',...k,fingerprint:'f'.repeat(64),
    money:{amount:'200.00',currency:'TRY'},state,revision:2,createdAt:'x',updatedAt:'x',leaseExpiresAt:'x',
    result:{provider:'iyzico',operation:'direct_charge',operationId:k.operationId,conversationId:k.conversationId,outcome:state,
      money:{amount:'200.00',currency:'TRY'},signatureVerified:false,retryable:false,errorCode,...extra}};
}
function server(records,{report,close}={}){
  const calls={report:[],close:[],authorize:[]};
  const byId=new Map(records.map(r=>[r.operationId,r]));
  const repository={assertEnabled:async()=>{},scope:async()=>S,store:()=>({get:async id=>byId.get(id)}),
    apply:async()=>{},release:async()=>{},issue:async()=>{},recordDirectChargeOutcome:async()=>{},
    authorizeAdditionalPayment:async(...a)=>{calls.authorize.push(a);throw Error('stop_before_provider');},
    closeReportedDecline:async(...a)=>{calls.close.push(a);return close?close(...a):'report_declined';}};
  const reader=async s=>{calls.report.push(s);if(report)return report(s);
    return {conversationId:s.conversationId,providerPaymentId:'39444330',amountMinor:s.amountMinor,currency:'TRY',paymentStatus:'0',
      directErrorCode:'10051',transactionDates:['2026-12-18'],pages:2,evidenceLevel:'direct_failure_10051_report_unsigned'};};
  const srv=new IyzicoStage12Server({},repository,{IYZICO_ENVIRONMENT:'sandbox'},reader);
  const unknown={result:{outcome:'unknown',operation:'direct_charge',signatureVerified:false},coreApplied:false,distributionStarted:false,reconciliationRequired:true};
  srv.reconcile=async()=>unknown; // the signed retrieve stays unknown, exactly as iyzico answers a declined card
  return {srv,calls};
}
test('R-7 an unsigned 10051 attempt is closed only through the report evidence and stays unsigned',async()=>{
  const {srv,calls}=server([rec(1,'unknown','10051')]);
  const out=await srv.reconcileDirectCharge(S.intentId,S.customerId);
  assert.equal(out.result.outcome,'declined');assert.equal(out.result.signatureVerified,false);
  assert.equal(out.reconciliationRequired,false);assert.equal(out.result.errorCode,'10051');
  assert.equal(calls.report.length,1);assert.equal(calls.report[0].amountMinor,20000);
  assert.equal(calls.close.length,1);assert.equal(calls.close[0][1],rec(1,'unknown','10051').operationId);
});
for(const code of ['iyzico_transport_unknown','provider_http_error','invalid_response_signature','10054','unverified_provider_failure']){
  test(`R-8 ${code} is never report-declined (no report read, lock kept)`,async()=>{
    const {srv,calls}=server([rec(1,'unknown',code)]);
    const out=await srv.reconcileDirectCharge(S.intentId,S.customerId);
    assert.equal(out.result.outcome,'unknown');assert.equal(calls.report.length+calls.close.length,0);
  });
}
test('R-9 missing or contradictory report keeps the attempt unknown; the database refusal is not a decline',async()=>{
  for(const opts of [{report:async()=>{throw Error('decline_report_unverified');}},{close:async()=>{throw Error('T154 decline operation mismatch');}},{close:async()=>'unknown'}]){
    const {srv}=server([rec(1,'unknown','10051')],opts);
    assert.equal((await srv.reconcileDirectCharge(S.intentId,S.customerId)).result.outcome,'unknown');
  }
  const withPayment=server([rec(1,'unknown','10051',{paymentId:'39444330'})]);
  assert.equal((await withPayment.srv.reconcileDirectCharge(S.intentId,S.customerId)).result.outcome,'unknown');
  assert.equal(withPayment.calls.report.length,0);
});
test('R-10 a report-declined attempt replays as declined without any provider or report call',async()=>{
  const {srv,calls}=server([rec(1,'report_declined','10051')]);
  srv.reconcile=async()=>{throw Error('must not reconcile');};
  const out=await srv.reconcileDirectCharge(S.intentId,S.customerId);
  assert.equal(out.result.outcome,'declined');assert.equal(out.result.signatureVerified,false);
  assert.equal(calls.report.length+calls.close.length,0);
});
test('R-11 after a report-declined attempt the next customer attempt uses its own new identifiers',async()=>{
  const {srv,calls}=server([rec(1,'report_declined','10051')]);
  await assert.rejects(()=>srv.directCharge(S.intentId,S.customerId,{}),/stop_before_provider/);
  assert.equal(calls.authorize.length,1);
  assert.equal(calls.authorize[0][2],stage12IyzicoOperationKeys(S,'direct_charge',directChargeDiscriminator(2)).operationId);
});
test('R-12 a fourth attempt is refused before any authority or provider call',async()=>{
  const {srv,calls}=server([rec(1,'report_declined','10051'),rec(2,'report_declined','10051'),rec(3,'report_declined','10051')]);
  await assert.rejects(()=>srv.directCharge(S.intentId,S.customerId,{}),e=>e instanceof IyzicoAttemptsExhaustedError);
  assert.equal(calls.authorize.length,0);
});
test('R-13 an unresolved attempt is never followed by a new charge',async()=>{
  const {srv,calls}=server([rec(1,'unknown','iyzico_transport_unknown')]);
  const out=await srv.directCharge(S.intentId,S.customerId,{});
  assert.equal(out.result.outcome,'unknown');assert.equal(calls.authorize.length,0);
});
test('R-14 migration keeps the evidence unsigned and only re-labels the 10051 direct charge',()=>{
  const m=readFileSync('supabase/migrations/20261223200000_t154_direct_charge_report_decline.sql','utf8');
  assert.match(m,/state='report_declined' and operation='direct_charge' and claim_token is null and not signature_verified\s+and error_code='10051' and payment_id is null/);
  assert.doesNotMatch(m,/set state='report_declined',[^;]*signature_verified=true/);
  assert.match(m,/grant execute on function public\.t154_close_reported_decline\(uuid,text,jsonb\) to service_role/);
  assert.match(m,/revoke all on function public\.t154_close_reported_decline\(uuid,text,jsonb\) from public,anon,authenticated/);
});

test('R-15 the customer form closes after the third settled decline with the server refusal wording', async () => {
  const {readFile} = await import('node:fs/promises');
  const component = await readFile(new URL('../apps/customer/src/components/stage12-iyzico-sandbox-payment.tsx', import.meta.url), 'utf8');
  const page = await readFile(new URL('../apps/customer/src/app/musteri/taleplerim/[id]/page.tsx', import.meta.url), 'utf8');
  const server = await readFile(new URL('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts', import.meta.url), 'utf8');
  const wording = 'Ek ödeme için üç deneme hakkı kullanıldı. Ana hizmetiniz iptal edilmedi; ek ödeme beklemede ve ustanız bilgilendirildi.';
  assert.ok(server.includes(wording) && component.includes(`ADDITIONAL_EXHAUSTED_MESSAGE='${wording}'`));
  // The page reads the marker the database writes at the third settled decline (no direct operation-table read).
  assert.match(page, /eq\('event_type','additional_cost\.direct_payment_attempts_exhausted'\)/);
  assert.match(page, /attemptsExhausted=\{attemptsExhausted\(x\.additional_cost_id\)\}/);
  assert.doesNotMatch(page, /from\('finance_iyzico_operations'\)/);
  // The second form on the page (service actions → funding panel) receives the same marker.
  const funding = await readFile(new URL('../src/components/t103-funding-actions.tsx', import.meta.url), 'utf8');
  const actions = await readFile(new URL('../src/components/t100-service-actions.tsx', import.meta.url), 'utf8');
  assert.match(page, /exhaustedCostIds=\{exhaustedCostIds\}/);
  assert.match(actions, /exhaustedCostIds=\{exhaustedCostIds\}/);
  assert.match(funding, /attemptsExhausted=\{part\.costId!==null&&exhaustedCostIds\.includes\(part\.costId\)\}/);
  assert.match(component, /setPhase\(p=>p==='ready'\|\|p==='declined'\?'exhausted':p\)/);
  // The exhausted phase hides the card form and the submit button.
  assert.match(component, /phase!=='exhausted'&&<div className="mt-3 grid grid-cols-2 gap-2">/);
});
