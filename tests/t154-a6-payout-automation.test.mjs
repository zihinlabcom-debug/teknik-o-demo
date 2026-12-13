// T154 A6 — payout automation: queue hardening (B1/B2/B4/B9), tick budget and run log (B3/B5/B10), fee observation
// and ledger (B6/B7), admin read model and audited actions (B8). Offline only: fake store, fake provider, fake clock.
// No database, no network, no real iyzico Sandbox call. Database rules are covered by
// supabase/tests/t154_a6_payout_automation_integration.sql on the local network-less replica.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PayoutService,payoutObservation} from '../apps/customer/src/lib/finance/marketplace/payout-service.ts';
import {payoutBackoffSeconds,parsePayoutLease,keySha256} from '../apps/customer/src/lib/finance/marketplace/payout-contract.ts';
import {SupabasePayoutStore,mapPayoutDbError} from '../apps/customer/src/lib/finance/marketplace/payout-repository.ts';
import {
  payoutTickBudget,summarizePayoutTick,PAYOUT_TICK_DEFAULT_BUDGET_MS,PAYOUT_TICK_MAX_BUDGET_MS,
} from '../apps/customer/src/lib/finance/marketplace/payout-tick-contract.ts';
import {verifyMarketplaceItem,parseIyzicoItemTransactions} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const ASG='15470000-0000-4000-8000-000000000001',LEASE='15470000-0000-4000-8000-000000000002';
const INTENT='15470000-0000-4000-8000-000000000003',ITEM='15470000-0000-4000-8000-000000000004';
const TOKEN='15470000-0000-4000-8000-000000000006',PTX='ptx-a6-unit-1';
const TECH_KEY='synthetic-technician-key-A6';
const COMPLETED='2026-12-11T10:00:00.000Z',NOT_BEFORE='2026-12-12T10:00:00.000Z',AFTER_HOLD='2026-12-12T11:00:00.000Z';
const MIGRATION='supabase/migrations/20261216100000_t154_a6_payout_automation.sql';
const ROLLBACK='supabase/hosted-test/rollback/20261216100000_t154_a6_payout_automation.rollback.sql';

const lease=(over={})=>Object.freeze({assignmentId:ASG,leaseToken:LEASE,state:'verified',purpose:'service',assignmentRevision:1,
  intentId:INTENT,itemId:ITEM,paymentId:'pay-a6-unit',paymentTransactionId:PTX,basketId:'basket-a6-unit',itemPriceMinor:10000n,
  paidMinor:10000n,technicianMinor:7000n,submerchantPriceMinor:7000n,targetSubmerchantKey:TECH_KEY,serviceCompletedAt:COMPLETED,
  approveNotBefore:NOT_BEFORE,databaseNow:AFTER_HOLD,unresolvedOperations:0,updateAttempts:0,approveAttempts:0,attemptCount:0,...over});
const signed=(status,extra={})=>Object.freeze({provider:'iyzico',operation:'item_retrieve',operationId:'x',conversationId:'x',
  outcome:'verified',signatureVerified:true,retryable:false,providerPhase:'POST_AUTH',
  items:[{paymentTransactionId:PTX,transactionStatus:status,priceMinor:10000n,paidPriceMinor:10000n,subMerchantKey:TECH_KEY,
    subMerchantPriceMinor:7000n,subMerchantPayoutMinor:7000n,...extra}]});
const unsigned=()=>Object.freeze({provider:'iyzico',operation:'item_retrieve',operationId:'x',conversationId:'x',outcome:'unknown',
  signatureVerified:false,retryable:true,errorCode:'invalid_response_signature'});
const declined=(operation,errorCode)=>Object.freeze({provider:'iyzico',operation,operationId:'x',conversationId:'x',
  outcome:'declined',signatureVerified:false,retryable:false,errorCode});

/** Records calls; mirrors only what each test needs (the database decides the rest). */
function store(initial,opts={}){
  const s={calls:[],finalized:[],released:[],n:0,leased:false,state:initial?.state};
  const claim=k=>({operationId:`t154${k}-a6-${++s.n}`,businessOperationKey:`t154:${k}:a6:${s.n}`,conversationId:`t154${k}-c-${s.n}`,
    claimToken:TOKEN,attempt:s.n});
  return {s,
    async candidates(){s.calls.push('candidates');return opts.candidates??[];},
    async claimRetrieve(){s.calls.push('claimRetrieve');return claim('r');},
    async finalizeRetrieve(op,token,o,err){s.calls.push('finalizeRetrieve');s.finalized.push({kind:'retrieve',o,err});
      if(!o)return {state:'unknown'};
      if(opts.registering)return {state:'evidence'};
      if(o.transactionStatus===2&&s.state==='approving'){s.state='approved';return {state:'approved',code:'fee_posted'};}
      return {state:s.state};},
    async registerItem(){s.calls.push('registerItem');return ITEM;},
    async planAssignment(){s.calls.push('planAssignment');return ASG;},
    async claimNext(){s.calls.push('claimNext');if(s.leased)return null;s.leased=true;return initial;},
    async claimMutation(a){s.calls.push(`claim:${a.operation}`);if(a.operation==='item_approve')s.state='approving';else s.state='updating';
      return {kind:'claimed',...claim(a.operation==='item_update'?'u':'a')};},
    async finalizeMutation(op,token,outcome,err){s.calls.push(`finalize:${outcome}`);s.finalized.push({kind:'mutation',outcome,err});
      if(outcome==='declined'){s.state='failed';return {state:'failed',code:'declined'};}
      return {state:outcome};},
    async release(id,tok,delay,err){s.calls.push('release');s.released.push({delay,err});},
  };
}
function provider(q){
  const p={calls:[]};
  const next=(k)=>{const v=(q[k]??[]).shift();if(v===undefined)throw new Error(`unexpected ${k}`);if(v==='throw')throw new Error('socket hang up');return v;};
  p.itemRetrieve=async()=>{p.calls.push('retrieve');return next('retrieve');};
  p.itemUpdate=async()=>{p.calls.push('update');return next('update');};
  p.itemApprove=async()=>{p.calls.push('approve');return next('approve');};
  return p;
}
const svc=(st,pr)=>new PayoutService(st,pr,verifyMarketplaceItem);

// ---- B4: 5223 ------------------------------------------------------------------------------------------------------------
test('A6-1 B4: item_approve 5223 sonucu belirsiz sayılır (unknown), imzalı retrieve onayı kanıtlar',async()=>{
  const st=store(lease()),pr=provider({approve:[declined('item_approve','5223')],retrieve:[signed(1),signed(2)]});
  const r=await svc(st,pr).processNext();
  assert.deepEqual(st.s.finalized.filter(x=>x.kind==='mutation').map(x=>x.outcome),['unknown'],'5223 on approve is never a final decline');
  assert.deepEqual(pr.calls,['retrieve','approve','retrieve']);
  assert.equal(r.state,'approved');
});
test('A6-2 B4: item_update 5223 ve item_approve 5225 kesin ret olarak kalır',async()=>{
  const st=store(lease({state:'planned'})),pr=provider({retrieve:[signed(1,{subMerchantKey:'synthetic-platform-key-A6',subMerchantPriceMinor:0n,subMerchantPayoutMinor:0n})],
    update:[declined('item_update','5223')]});
  st.s.state='planned';
  await svc(st,pr).processNext();
  assert.deepEqual(st.s.finalized.filter(x=>x.kind==='mutation').map(x=>x.outcome),['declined']);
  const st2=store(lease()),pr2=provider({retrieve:[signed(1)],approve:[declined('item_approve','5225')]});
  await svc(st2,pr2).processNext();
  assert.deepEqual(st2.s.finalized.filter(x=>x.kind==='mutation').map(x=>x.outcome),['declined']);
});

// ---- B2: a throwing provider never leaves a claim in flight ------------------------------------------------------------
test('A6-3 B2: kayıt okumasında sağlayıcı hata fırlatırsa okuma hemen unknown olarak kapatılır',async()=>{
  const cand={intentId:INTENT,purpose:'service',serviceRequestId:INTENT,paymentId:'p',basketId:'b',authorizationAmount:'100.00',capturedAmount:'100.00'};
  const st=store(null,{candidates:[cand],registering:true}),pr=provider({retrieve:['throw']});
  const out=await svc(st,pr).registerCandidates(5);
  assert.deepEqual(st.s.calls,['candidates','claimRetrieve','finalizeRetrieve']);
  assert.equal(st.s.finalized[0].o,null);assert.equal(st.s.finalized[0].err,'iyzico_unexpected_error');
  assert.equal(out[0].state,'unverified');
});
test('A6-4 B2: hak ediş okumasında sağlayıcı hata fırlatırsa okuma kapatılır, kiralama geri bırakılır',async()=>{
  const st=store(lease({state:'approving'})),pr=provider({retrieve:['throw']});
  st.s.state='approving';
  const r=await svc(st,pr).processNext();
  assert.equal(st.s.finalized[0].o,null);assert.equal(st.s.finalized[0].err,'iyzico_unexpected_error');
  assert.equal(st.s.released.length,1);assert.equal(r.code,'item_retrieve_unverified');
});

// ---- B9: attempt-based backoff --------------------------------------------------------------------------------------------
test('A6-5 B9: geri çekilme atama deneme sayısıyla büyür ve 1 saatte sınırlanır',async()=>{
  assert.equal(payoutBackoffSeconds(1),60);assert.equal(payoutBackoffSeconds(6),1920);
  assert.equal(payoutBackoffSeconds(7),3600);assert.equal(payoutBackoffSeconds(100),3600);
  const st=store(lease({state:'approving',attemptCount:5})),pr=provider({retrieve:[unsigned()]});
  st.s.state='approving';
  await svc(st,pr).processNext();
  assert.equal(st.s.released[0].delay,payoutBackoffSeconds(6),'attempt 5 -> 6th delay');
  const st2=store(lease({state:'approving',attemptCount:40})),pr2=provider({retrieve:[unsigned()]});
  st2.s.state='approving';
  await svc(st2,pr2).processNext();
  assert.equal(st2.s.released[0].delay,3600);
});
test('A6-6 B9: kiralama yükü attemptCount alanını okur; eski yük (alan yok) 0 sayılır, geçersiz değer reddedilir',()=>{
  const raw={assignmentId:ASG,leaseToken:LEASE,state:'verified',purpose:'service',assignmentRevision:1,intentId:INTENT,itemId:ITEM,
    paymentId:'p',paymentTransactionId:PTX,basketId:'b',itemPriceMinor:10000,paidMinor:10000,technicianMinor:7000,submerchantPriceMinor:7000,
    targetSubmerchantKey:TECH_KEY,serviceCompletedAt:COMPLETED,approveNotBefore:NOT_BEFORE,databaseNow:AFTER_HOLD,unresolvedOperations:0,
    updateAttempts:0,approveAttempts:0};
  assert.equal(parsePayoutLease(raw).attemptCount,0);
  assert.equal(parsePayoutLease({...raw,attemptCount:7}).attemptCount,7);
  assert.throws(()=>parsePayoutLease({...raw,attemptCount:-1}));
});

// ---- B5: budget --------------------------------------------------------------------------------------------------------------
test('A6-7 B5: bütçe bitmişse yeni kiralama ve kayıt okuması başlamaz',async()=>{
  const st=store(lease()),pr=provider({});
  assert.equal(await svc(st,pr).processNext(180,()=>false),null);
  assert.deepEqual(await svc(st,pr).registerCandidates(5,()=>false),[]);
  assert.deepEqual(st.s.calls,[],'no lease, no candidate scan');
});
test('A6-8 B5: bütçe adım arasında biterse sağlayıcı çağrısı yapılmaz; kayıt hemen tekrar işlenmek üzere bırakılır',async()=>{
  let left=2;const budget=()=>left-->0;
  const st=store(lease({state:'approving'})),pr=provider({retrieve:[signed(1)]});
  st.s.state='approving';
  const r=await svc(st,pr).processNext(180,budget);
  assert.ok(pr.calls.length<=1,'at most the call started before the budget ran out');
  assert.equal(r.stoppedByBudget,true);
  assert.deepEqual(st.s.released,[{delay:0,err:'payout_tick_budget'}]);
});
test('A6-9 B5: zaman bütçesi varsayılan 40 sn, üst sınır 50 sn; son 15 sn kiralama, son 10 sn çağrı yok',()=>{
  let t=1_000_000;const now=()=>t;
  const b=payoutTickBudget(now);
  assert.equal(b.deadline-t,PAYOUT_TICK_DEFAULT_BUDGET_MS);
  assert.equal(payoutTickBudget(now,999_999).deadline-t,PAYOUT_TICK_MAX_BUDGET_MS);
  t+=25_000;assert.equal(b.lease(),true);assert.equal(b.provider(),true);
  t+=1;assert.equal(b.lease(),false);assert.equal(b.provider(),true);
  t+=5_000;assert.equal(b.provider(),false);
});
test('A6-10 B10: çalışma özeti yalnızca sayı içerir',()=>{
  const c=summarizePayoutTick([{intentId:INTENT,state:'registered'},{intentId:INTENT,state:'unverified',code:'x'},{intentId:INTENT,state:'error'}],
    [{assignmentId:ASG,state:'approved',steps:2},{assignmentId:ASG,state:'verified',steps:1,stoppedByBudget:true},{assignmentId:ASG,state:'blocked',steps:1}]);
  assert.deepEqual(c,{registered:1,registrationUnverified:1,registrationFailed:1,leases:3,approved:1,verified:1,blocked:1,failed:0,
    released:0,budgetStops:1,steps:4,recoveryReleased:0,recoveryPlanned:0,recoveryFailed:0,recoveryHeld:0}); // T154 S1 recovery counts
  assert.ok(Object.entries(c).every(([k,v])=>/^[A-Za-z]{1,40}$/.test(k)&&Number.isSafeInteger(v)&&v>=0),'matches the DB summary check');
});

// ---- B6: fee observation ------------------------------------------------------------------------------------------------------
test('A6-11 B6: imzalı yanıttaki iyzico komisyonu, sabit ücret ve blokaj ayrı ayrı gözleme taşınır; yoksa null kalır',async()=>{
  const full=payoutObservation(signed(2,{merchantPayoutMinor:2600n,iyziCommissionMinor:275n,iyziFeeMinor:25n,blockageMerchantMinor:100n}),PTX);
  assert.deepEqual([full.merchantPayoutMinor,full.iyziCommissionMinor,full.iyziFeeMinor,full.blockageMerchantMinor,full.blockageSubMerchantMinor],[2600n,275n,25n,100n,null]);
  const none=payoutObservation(signed(2),PTX);
  assert.deepEqual([none.merchantPayoutMinor,none.iyziCommissionMinor,none.iyziFeeMinor],[null,null,null]);
  const calls=[];
  const db={rpc:async(fn,args)=>{calls.push([fn,args]);return {data:{state:'approved',code:'fee_posted'},error:null};}};
  await new SupabasePayoutStore(db).finalizeRetrieve('t154r-a6-1',TOKEN,full,null);
  assert.deepEqual([calls[0][1].p_merchant_payout_minor,calls[0][1].p_iyzi_commission_minor,calls[0][1].p_iyzi_fee_minor,
    calls[0][1].p_blockage_merchant_minor,calls[0][1].p_blockage_submerchant_minor],['2600','275','25','100',null]);
  await new SupabasePayoutStore(db).finalizeRetrieve('t154r-a6-1',TOKEN,payoutObservation(signed(2),PTX),null);
  assert.equal(calls[1][1].p_merchant_payout_minor,null);
  assert.equal(mapPayoutDbError('T154 payout registration in flight').code,'payout_registration_busy');
});

// ---- B6/B7: ledger rules in the migration -----------------------------------------------------------------------------------
test('A6-12 B7: defter grubu dengeli, ekleme-yalnız; komisyon 70/30, ek maliyet %100 usta; ücret HizmetPey gideri',()=>{
  const m=read(MIGRATION);
  assert.match(m,/create constraint trigger finance_marketplace_ledger_balance/);
  assert.match(m,/finance_marketplace_ledger_append_only before update or delete/);
  assert.match(m,/unique \(assignment_id,entry_group,line\)/,'no duplicate ledger line');
  assert.match(m,/fee:=case when ev\.observed_iyzi_commission_minor is null or ev\.observed_iyzi_fee_minor is null then null\n    else ev\.observed_iyzi_commission_minor\+ev\.observed_iyzi_fee_minor end;/,'fee only from explicit iyzico fee fields');
  const post=m.slice(m.indexOf('create function public.t154_payout_post_ledger'),m.indexOf('drop function public.t154_payout_finalize_retrieve'));
  assert.ok(!/observed_merchant_payout_minor|observed_blockage|platform_minor-|paid_minor-/.test(post.replace(/^--.*$/gm,'')),'fee never derived from the split, merchant payout or blockage');
  assert.match(m,/'marketplace_fee_unobserved'/);assert.match(m,/'marketplace_fee_anomaly'/);
  assert.match(m,/ev\.observed_payout_minor<>a\.technician_minor/,'technician share never reduced by the fee');
  assert.ok(!/finance_ledger_entries_check|alter table public\.finance_ledger_entries/.test(m),'standard ledger untouched');
  assert.ok(!/service_complaints|complaint_decisions/i.test(m),'no complaint data, no cross-payment dispute link');
  assert.ok(!/batch|toplu/i.test(m.replace(/--.*$/gm,'')),'no batch payout');
});

// ---- B3/B10: scheduler readiness, never installed -----------------------------------------------------------------------------
test('A6-13 B3: zamanlayıcı migration ile kurulmaz; Vault ve onaylı Preview adresi zorunlu; yalnız postgres kurabilir',()=>{
  const m=read(MIGRATION);
  const outsideInstall=m.slice(0,m.indexOf('create function public.t154_install_payout_cron'))+m.slice(m.indexOf('-- Alert thresholds'));
  assert.ok(!/cron\.schedule\(/.test(outsideInstall),'cron.schedule only inside the operator function');
  assert.match(m,/\/api\/internal\/t154\/payout-tick\$'/);
  assert.match(m,/hizmetpey_t154_cron_secret/);assert.ok(!/hizmetpey_t100_cron_secret/.test(m),'own secret, not the T100 one');
  assert.match(m,/has_function_privilege\('service_role','public\.t154_install_payout_cron\(\)','EXECUTE'\)/);
  assert.match(m,/if not public\.t154_payout_runtime_ready\(\) then return null; end if;\n  perform public\.t154_sweep_payout_tick_responses/);
});

test('A6-14 B3/B5: rota ayrı sırla, sabit zamanlı karşılaştırmayla korunur; yalnız sayı döner, loglamaz',()=>{
  const r=read('apps/customer/src/app/api/internal/t154/payout-tick/route.ts');
  assert.match(r,/process\.env\.T154_PAYOUT_CRON_SECRET/);assert.ok(!/process\.env\.CRON_SECRET/.test(r));
  assert.match(r,/timingSafeEqual/);assert.match(r,/export const maxDuration=60;/);assert.match(r,/export const runtime='nodejs';/);
  assert.match(r,/secret\.length<32/);assert.match(r,/'Cache-Control':'no-store'/);
  assert.ok(!/console\.|logger/.test(r));
  const q=read('apps/customer/src/lib/finance/marketplace/payout-queue.ts');
  assert.match(q,/t154_payout_tick_begin/);assert.match(q,/t154_payout_tick_finish/);
  assert.ok(!/intentId|assignmentId/.test(q.replace(/\/\/.*$/gm,'')),'tick response carries counts only');
  for(const f of ['payout-queue.ts','payout-tick-contract.ts'])
    assert.ok(!/console\.|logger/.test(read(`apps/customer/src/lib/finance/marketplace/${f}`)),f);
  assert.ok(!/payout|marketplace/i.test(read('src/lib/t100-service-server.ts')),'T100 tick stays independent');
});

// ---- B8: admin -----------------------------------------------------------------------------------------------------------------
test('A6-15 B8: yönetici işlemleri yalnız üç izinli müdahale; gerekçe, idempotency ve denetim kaydı zorunlu',()=>{
  const m=read(MIGRATION);
  assert.match(m,/action in \('retry_now','resolve_issue','release_for_replan'\)/);
  assert.match(m,/perform t100_private\.assert_actor\(p_admin_id,'admin'\);\n  if p_action is null/);
  assert.match(m,/finance_payout_admin_actions_immutable before update or delete/);
  assert.match(m,/'admin\.payout_action_recorded'/);
  assert.match(m,/r\.code not like 'marketplace\\_%'/,'only marketplace issues are closable');
  const action=m.slice(m.indexOf('create function public.t154_admin_payout_action'),m.indexOf('-- 6. Privileges'));
  assert.ok(!/state='approved'|approve_not_before=|technician_minor=|target_submerchant_id=/.test(action),'never approves, shortens the hold or edits amounts/targets');
  const lib=read('apps/admin/src/lib/t154-payout-admin.ts');
  assert.match(lib,/^import 'server-only';/m);assert.match(lib,/requireRole\('admin'\)/);
  const route=read('apps/admin/src/app/api/admin/t154/payouts/route.ts');
  assert.match(route,/assertT100Origin\(request,process\.env\.ADMIN_AUTH_ORIGIN\)/);assert.match(route,/parseStage10Json\(request,4096\)/);
  const overview=m.slice(m.indexOf('create function public.t154_admin_payout_overview'),m.indexOf('-- Allowed interventions only'));
  assert.ok(!/submerchant_key|claim_token\b|lease_token\b(?!\s*is)/.test(overview.replace(/a\.lease_expires_at/g,'')),'no raw keys or tokens');
  assert.match(overview,/left\(o\.observed_key_sha256,12\)/);
  assert.match(read('apps/admin/src/app/admin/layout.tsx'),/\/admin\/hak-edis/);
});

// ---- Files ------------------------------------------------------------------------------------------------------------------
test('A6-16 A5 migration dosyası değişmedi; rollback yalnız boş A6 nesnelerinde çalışır ve A5 fonksiyonlarını geri yükler',()=>{
  const a5=readFileSync(new URL('../supabase/migrations/20261214100000_t154_a5_marketplace_payout.sql',import.meta.url));
  assert.equal(createHash('sha256').update(a5).digest('hex'),'00ecbded49dd91c43fd2bd736e3dbb47fa16eb203892cf0f5d920bf13c4cf57e');
  const rb=read(ROLLBACK);
  assert.match(rb,/T154_A6_ROLLBACK_REFUSED: A6 data exists/);assert.match(rb,/unschedule hizmetpey-t154-payout-tick first/);
  const a5txt=a5.toString('utf8');
  for(const fn of ['t154_payout_candidates(p_limit integer)','t154_payout_claim_next(p_lease_seconds integer)','t154_payout_plan_assignment(p_item_id uuid)']){
    const start=a5txt.indexOf('create function public.'+fn),body=a5txt.slice(start,a5txt.indexOf('end $$;',start));
    assert.ok(rb.includes(body.replace('create function','create or replace function')),`${fn} restored verbatim`);
  }
  assert.equal(keySha256(TECH_KEY).length,64);
});

test('A6-17 B6: iyzico itemTransactions alanları doğru adlarla okunur; blokaj ücrete karışmaz',()=>{
  const [it]=parseIyzicoItemTransactions({itemTransactions:[{paymentTransactionId:'12345678',transactionStatus:2,price:'100.00',paidPrice:'100.00',
    subMerchantKey:TECH_KEY,subMerchantPrice:'70.00',subMerchantPayoutAmount:'70.00',merchantPayoutAmount:'26.00',
    iyziCommissionRateAmount:'2.75',iyziCommissionFee:'0.25',blockageRateAmountMerchant:'1.00',blockageRateAmountSubMerchant:'0'}]});
  assert.deepEqual([it.iyziCommissionMinor,it.iyziFeeMinor,it.blockageMerchantMinor,it.blockageSubMerchantMinor,it.merchantPayoutMinor],[275n,25n,100n,0n,2600n]);
  const [bare]=parseIyzicoItemTransactions({itemTransactions:[{paymentTransactionId:'12345678',price:'100.00',paidPrice:'100.00'}]});
  assert.equal(bare.iyziCommissionMinor,undefined);assert.equal(bare.iyziFeeMinor,undefined);
});

test('A6-18 T151/T152 guard (strict): A6 was allowed as the only pending file, is recorded byte-exactly on TEST, and is now refused', async()=>{
  const {evaluate,loadManifest}=await import('../scripts/t151-migration-guard.mjs');
  const V='20261216100000';
  const migPath=new URL(`../${MIGRATION}`,import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
  const privileges={current_user:'postgres',can_create_in_public:true,rls_off_tables:[],secdef_without_search_path:[]};
  const current=loadManifest();
  const snap=m=>m.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
  // State right before the approved TEST apply (2026-12-12): A6 is the only pending file and is allowed.
  const before={...current,history:current.history.filter(e=>e.version<V)};
  assert.equal(before.history.length,18);
  const r=evaluate({manifest:before,projectRef:before.project_ref,snapshot:snap(before),pending:[migPath],privileges,strict:true});
  assert.equal(r.status,'allowed');assert.deepEqual(r.pending.map(p=>p.version),[V]);
  // After the apply: the live record is the migration file byte for byte (LF), and the guard refuses a re-run.
  const rec=current.history.find(e=>e.version===V);
  assert.deepEqual([rec.name,rec.statements,rec.repo_migration],['t154_a6_payout_automation',1,MIGRATION]);
  const st=JSON.parse(read(`supabase/hosted-test/${rec.file}`));
  assert.deepEqual(st,[read(MIGRATION).replace(/\r\n/g,'\n')]);
  assert.equal(createHash('md5').update(st.join('\n;\n')).digest('hex'),rec.md5_statements);
  assert.equal(rec.md5_statements,'c8c25624730c3433c0084f1b4e976042');
  assert.equal(createHash('sha256').update(st[0]).digest('hex'),'49af2e52f648da4f766f5864d9b16809808d15bd77d373600be2f1f4267d39cc');
  assert.throws(()=>evaluate({manifest:current,projectRef:current.project_ref,snapshot:snap(current),pending:[migPath],privileges,strict:true}),
    e=>e.code==='T151_ALREADY_APPLIED');
});
