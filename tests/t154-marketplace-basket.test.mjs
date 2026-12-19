// T154 A4 — iyzico marketplace PRE_AUTH / additional-charge basket. Offline only: injected fake ports, a fake Supabase
// client and a fake transport. No database, no network, no real iyzico Sandbox call. Synthetic identifiers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {
  resolveStage12BasketItem,marketplaceBasketItem,parseMerchantModel,MarketplaceBasketError,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-marketplace-basket.ts';
import {assertIyzicoOperationInput,assertMarketplaceBasketItem} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {IyzicoClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {fingerprintIyzicoOperation} from '../apps/customer/src/lib/finance/iyzico/iyzico-operation-fingerprint.ts';
import * as money from '../apps/customer/src/lib/finance/iyzico/iyzico-money.ts';
import * as configContract from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import * as basketModule from '../apps/customer/src/lib/finance/iyzico/iyzico-marketplace-basket.ts';
import * as submerchantRepository from '../apps/customer/src/lib/finance/marketplace/submerchant-repository.ts';
import * as submerchantContract from '../apps/customer/src/lib/finance/marketplace/submerchant-contract.ts';

const ROOT='apps/customer/src/lib/finance/iyzico/';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const REQ='15440000-0000-4000-8000-000000000001';
const OTHER_REQ='15440000-0000-4000-8000-000000000002';
const TECH='15440000-0000-4000-8000-0000000000b1';
const TECH2='15440000-0000-4000-8000-0000000000b2';
const COST='15440000-0000-4000-8000-0000000000c1';
const JOB='15440000-0000-4000-8000-0000000000d1';
const INTENT='15440000-0000-4000-8000-0000000000e1';
const PLATFORM_ID='15440000-0000-4000-8000-0000000000f1';
const TECH_SM_ID='15440000-0000-4000-8000-0000000000f2';
// Synthetic keys: never real iyzico keys.
const PLATFORM_KEY='synthetic-platform-key-A4';
const TECH_KEY='synthetic-technician-key-A4';
const VERIFIED='2026-12-12T10:00:00Z';

const base=(price='1500.00',name='HizmetPey test hizmeti')=>Object.freeze({id:REQ,price,name,category1:'Hizmet',itemType:'VIRTUAL'});
const platformRow=(over={})=>({id:PLATFORM_ID,environment:'sandbox',role:'platform',userId:null,
  submerchantKey:PLATFORM_KEY,status:'active',lastVerifiedAt:VERIFIED,...over});
const technicianRow=(over={})=>({id:TECH_SM_ID,environment:'sandbox',role:'technician',userId:TECH,
  submerchantKey:TECH_KEY,status:'active',lastVerifiedAt:VERIFIED,...over});
const target=(over={})=>({costId:COST,serviceRequestId:REQ,costTechnicianId:TECH,costJobId:JOB,
  jobId:JOB,jobServiceRequestId:REQ,jobTechnicianId:TECH,jobStatus:'in_progress',...over});

function ports(over={}){
  const calls=[];
  const p={
    merchantModel:async()=>{calls.push('merchantModel');return 'marketplace';},
    platformSubmerchant:async env=>{calls.push(`platform:${env}`);return platformRow();},
    additionalChargeTarget:async()=>{calls.push('target');return target();},
    technicianEligibility:async(env,id)=>{calls.push(`eligibility:${env}:${id}`);return {eligible:true,reason:null,submerchantId:TECH_SM_ID};},
    technicianSubmerchant:async(env,id)=>{calls.push(`technician:${env}:${id}`);return technicianRow();},
  };
  for(const [k,v] of Object.entries(over))p[k]=async(...a)=>{calls.push(`${k}*`);return typeof v==='function'?v(...a):v;};
  return {calls,ports:p};
}
const resolve=(over={},args={})=>{
  const f=ports(over.ports);
  return {f,run:resolveStage12BasketItem({marketplaceEnabled:true,purpose:'initial',environment:'sandbox',
    base:base(),serviceRequestId:REQ,ports:f.ports,...args})};
};
async function rejectsWith(promise,code,status){
  await assert.rejects(promise,e=>{
    assert.ok(e instanceof MarketplaceBasketError,`beklenen MarketplaceBasketError, gelen ${e?.name}`);
    assert.equal(e.code,code);assert.equal(e.status,status);
    assert.ok(!e.message.includes(PLATFORM_KEY)&&!e.message.includes(TECH_KEY),'hata metni anahtar içermemeli');
    return true;
  });
}

// ---- 1. Standard mode stays byte-identical ---------------------------------------------------------------------
test('A4-1 ortam bayrağı kapalı ve merchant_model=standard iken aynı standart nesne döner; yalnızca kip okunur',async()=>{
  const f=ports({merchantModel:'standard'});const item=base();
  const flags=[false,undefined,'true',1];
  for(const enabled of flags){
    const r=await resolveStage12BasketItem({marketplaceEnabled:enabled,purpose:'initial',environment:'sandbox',
      base:item,serviceRequestId:REQ,ports:f.ports});
    assert.equal(r.mode,'standard');assert.equal(r.item,item,'aynı nesne (bayt düzeyinde aynı istek)');
  }
  assert.deepEqual(f.calls,flags.map(()=>'merchantModel*'),'bayrak kapalıyken yalnızca kip okunmalı');
});

test('A6-G1 ortam bayrağı kapalı ama merchant_model=marketplace ise ödeme sağlayıcıdan önce reddedilir',async()=>{
  for(const purpose of ['initial','additional']){
    for(const enabled of [false,undefined,'true']){
      const f=ports();
      await rejectsWith(resolveStage12BasketItem({marketplaceEnabled:enabled,purpose,environment:'sandbox',
        base:base(),serviceRequestId:REQ,ports:f.ports}),'marketplace_flag_mismatch',503);
      assert.deepEqual(f.calls,['merchantModel'],'alt üye veya teknisyen okunmamalı');
    }
  }
  for(const value of [null,'','hybrid']){
    await rejectsWith(resolveStage12BasketItem({marketplaceEnabled:false,purpose:'initial',environment:'sandbox',
      base:base(),serviceRequestId:REQ,ports:ports({merchantModel:value}).ports}),'marketplace_mode_unreadable',503);
  }
});

test('A4-2 bayrak açık ama merchant_model=standard ise standart sepet döner; yalnızca kip okunur',async()=>{
  for(const purpose of ['initial','additional']){
    const {f,run}=resolve({ports:{merchantModel:'standard'}},{purpose});
    const r=await run;
    assert.equal(r.mode,'standard');assert.equal(r.item.subMerchantKey,undefined);
    assert.deepEqual(f.calls,['merchantModel*']);
  }
});

test('A4-3 okunamayan veya beklenmeyen merchant_model kapalı-güvenli reddedilir',async()=>{
  for(const value of [null,undefined,'','MARKETPLACE','hybrid',1,{}]){
    const {run}=resolve({ports:{merchantModel:value}});
    await rejectsWith(run,'marketplace_mode_unreadable',503);
  }
  assert.equal(parseMerchantModel('standard'),'standard');assert.equal(parseMerchantModel('marketplace'),'marketplace');
});

test('A4-4 standart istek gövdesi A3 sürümüyle bayt düzeyinde aynıdır (sahte taşıma)',async()=>{
  const captured=[];
  const client=new IyzicoClient({post:async(path,payload)=>{captured.push(JSON.stringify(payload));return {httpStatus:200,body:{},trust:'pinned_https_sandbox'};}});
  const input={operationId:'op-1',businessOperationKey:'bok-1',conversationId:'conv-1',amount:'1500.00',currency:'TRY',
    basketId:REQ,paymentCard:{cardHolderName:'Test Kart',cardNumber:'0000000000000000',expireMonth:'12',expireYear:'2030',cvc:'000',registerCard:'0'},
    buyer:{id:'buyer-1'},shippingAddress:{},billingAddress:{}};
  // Old (pre-A4) literal from iyzico-stage12-actions.ts at a3857585.
  const legacyItem={id:REQ,price:'1500.00',name:'HizmetPey test hizmeti',category1:'Hizmet',itemType:'VIRTUAL'};
  const r=await resolveStage12BasketItem({marketplaceEnabled:false,purpose:'initial',environment:'sandbox',
    base:{id:REQ,price:'1500.00',name:'HizmetPey test hizmeti',category1:'Hizmet',itemType:'VIRTUAL'},serviceRequestId:REQ,
    ports:ports({merchantModel:'standard'}).ports});
  await client.authorize({...input,basketItems:[legacyItem]});
  await client.authorize({...input,basketItems:[r.item]});
  assert.equal(captured[0],captured[1]);
  assert.ok(!captured[1].includes('subMerchant'));
  assert.equal(fingerprintIyzicoOperation('authorize',{...input,basketItems:[legacyItem]}),
    fingerprintIyzicoOperation('authorize',{...input,basketItems:[r.item]}));
});

// ---- 2. PRE_AUTH: platform sub-merchant, share 0 -------------------------------------------------------------------
test('A4-5 PRE_AUTH sepeti platform alt üyesine 0.00 pay ile bağlanır',async()=>{
  const {f,run}=resolve();
  const r=await run;
  assert.equal(r.mode,'marketplace');assert.equal(r.submerchantRole,'platform');assert.equal(r.submerchantId,PLATFORM_ID);
  assert.deepEqual(r.item,{...base(),subMerchantKey:PLATFORM_KEY,subMerchantPrice:'0.00'});
  assert.ok(Object.isFrozen(r.item));
  assertMarketplaceBasketItem(r.item);
  assert.deepEqual(f.calls,['merchantModel','platform:sandbox'],'PRE_AUTH usta okumamalı');
});

test('A4-6 pazaryeri kalemi standart adaptör doğrulamasından geçer ve fiyat/tutar eşitliği korunur',async()=>{
  const r=await resolve().run;
  const input={operationId:'op-1',businessOperationKey:'bok-1',conversationId:'conv-1',amount:'1500.00',currency:'TRY',
    basketId:REQ,paymentCard:{cardHolderName:'Test Kart',cardNumber:'0000000000000000',expireMonth:'12',expireYear:'2030',cvc:'000',registerCard:'0'},
    buyer:{id:'buyer-1',name:'Test',surname:'Kullanıcı',gsmNumber:'+905000000000',email:'test@example.invalid',identityNumber:'11111111111',
      lastLoginDate:'2026-01-01 00:00:00',registrationDate:'2026-01-01 00:00:00',registrationAddress:'Test',ip:'127.0.0.1',city:'Test',country:'Turkey'},
    shippingAddress:{contactName:'Test',city:'Test',country:'Turkey',address:'Test'},
    billingAddress:{contactName:'Test',city:'Test',country:'Turkey',address:'Test'},basketItems:[r.item]};
  assert.doesNotThrow(()=>assertIyzicoOperationInput('authorize',input));
  const captured=[];
  const client=new IyzicoClient({post:async(path,payload)=>{captured.push(payload);return {httpStatus:200,body:{},trust:'pinned_https_sandbox'};}});
  await client.authorize(input);
  assert.equal(captured[0].basketItems[0].subMerchantKey,PLATFORM_KEY);
  assert.equal(captured[0].basketItems[0].subMerchantPrice,'0.00');
  assert.equal(captured[0].price,'1500.00');
});

test('A4-7 platform alt üyesi hazır değilse PRE_AUTH kapalı-güvenli reddedilir (sağlayıcı çağrısı öncesi)',async()=>{
  const bad=[null,platformRow({status:'needs_update'}),platformRow({status:'submitted'}),platformRow({status:'disabled'}),
    platformRow({submerchantKey:null}),platformRow({submerchantKey:''}),platformRow({lastVerifiedAt:null}),
    platformRow({role:'technician'}),platformRow({environment:'live'}),platformRow({userId:TECH})];
  for(const row of bad){
    const {f,run}=resolve({ports:{platformSubmerchant:row}});
    await rejectsWith(run,'marketplace_platform_unavailable',503);
    assert.ok(!f.calls.some(c=>c.startsWith('technician')||c.startsWith('eligibility')));
  }
});

test('A4-8 onaylı olmayan ortam (live) pazaryeri sepetine izin vermez',async()=>{
  const {f,run}=resolve({},{environment:'live'});
  await rejectsWith(run,'marketplace_environment_not_approved',503);
  assert.deepEqual(f.calls,['merchantModel']);
});

// ---- 3. Additional charge (T143 AUTH): the requesting technician's verified sub-merchant, 100 % ---------------------
test('A4-9 ek ücret sepeti talep eden ustanın doğrulanmış alt üyesine %100 pay ile bağlanır',async()=>{
  const {f,run}=resolve({},{purpose:'additional',base:base('250.40','HizmetPey ek maliyet')});
  const r=await run;
  assert.equal(r.submerchantRole,'technician');assert.equal(r.submerchantId,TECH_SM_ID);
  assert.deepEqual(r.item,{...base('250.40','HizmetPey ek maliyet'),subMerchantKey:TECH_KEY,subMerchantPrice:'250.40'});
  assert.deepEqual(f.calls,['merchantModel','target',`eligibility:sandbox:${TECH}`,`technician:sandbox:${TECH}`]);
  assert.ok(!f.calls.includes('platform:sandbox'),'ek ücret platform alt üyesini kullanmamalı');
});

test('A4-10 ek ücrette usta yalnızca sunucu satırlarından gelir; tutarsız satırlar reddedilir',async()=>{
  const cases=[null,target({jobTechnicianId:TECH2}),target({jobStatus:'completed'}),target({jobStatus:'cancelled'}),
    target({serviceRequestId:OTHER_REQ}),target({jobServiceRequestId:OTHER_REQ}),target({costJobId:'other-job'}),
    target({costTechnicianId:'not-a-uuid',jobTechnicianId:'not-a-uuid'}),target({costTechnicianId:''})];
  for(const t of cases){
    const {f,run}=resolve({ports:{additionalChargeTarget:t}},{purpose:'additional'});
    await rejectsWith(run,'marketplace_technician_mismatch',409);
    assert.ok(!f.calls.some(c=>c.startsWith('eligibility')),'tutarsızlıkta uygunluk sorgusu yapılmamalı');
  }
  for(const status of ['assigned','in_progress']){
    const r=await resolve({ports:{additionalChargeTarget:target({jobStatus:status})}},{purpose:'additional'}).run;
    assert.equal(r.submerchantRole,'technician');
  }
});

test('A4-11 uygun olmayan ustanın ek ücreti reddedilir; neden kodu güvenli biçimde taşınır',async()=>{
  for(const [reason,code] of [['not_active','marketplace_technician_not_active'],['missing','marketplace_technician_missing'],
    [null,'marketplace_technician_ineligible'],['Bad Reason; drop','marketplace_technician_ineligible']]){
    const {f,run}=resolve({ports:{technicianEligibility:{eligible:false,reason,submerchantId:null}}},{purpose:'additional'});
    await rejectsWith(run,code,409);
    assert.ok(!f.calls.some(c=>c.startsWith('technician:')||c==='technicianSubmerchant*'));
  }
  // eligible:true without an id is still refused
  await rejectsWith(resolve({ports:{technicianEligibility:{eligible:true,reason:null,submerchantId:null}}},{purpose:'additional'}).run,
    'marketplace_technician_ineligible',409);
});

test('A4-12 usta alt üye satırı doğrulanmamış veya farklıysa ek ücret reddedilir',async()=>{
  const bad=[null,technicianRow({status:'needs_update'}),technicianRow({submerchantKey:null}),technicianRow({lastVerifiedAt:null}),
    technicianRow({userId:TECH2}),technicianRow({role:'platform'}),technicianRow({environment:'live'})];
  for(const row of bad)
    await rejectsWith(resolve({ports:{technicianSubmerchant:row}},{purpose:'additional'}).run,'marketplace_technician_unverified',409);
  await rejectsWith(resolve({ports:{technicianSubmerchant:technicianRow({id:'15440000-0000-4000-8000-0000000000ff'})}},{purpose:'additional'}).run,
    'marketplace_technician_mismatch',409);
});

test('A4-13 bilinmeyen amaç reddedilir; geçersiz kalem A2 kuralıyla durdurulur',async()=>{
  await rejectsWith(resolve({},{purpose:'refund'}).run,'marketplace_purpose_invalid',503);
  assert.throws(()=>marketplaceBasketItem(base(),PLATFORM_KEY,'1500.01'),e=>e.code==='marketplace_basket_invalid');
  assert.throws(()=>marketplaceBasketItem(base(),'bad key with spaces','0.00'),e=>e.code==='marketplace_basket_invalid');
  assert.equal(marketplaceBasketItem(base(),PLATFORM_KEY,'1500.00').subMerchantPrice,'1500.00');
});

// ---- 4. Repository ports (fake Supabase client, read-only) ---------------------------------------------------------
function loadCjs(file,modules,env={}){
  const exports={};const cjs={exports};
  vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports,module:cjs,process:{env},require:n=>{if(!(n in modules))throw Error('Unexpected import '+n);return modules[n];}});
  return cjs.exports;
}
function fakeDb({rows={},rpc={},failTable}={}){
  const calls=[];
  return {calls,
    from(table){return {select(columns){return {eq(column,value){return {async maybeSingle(){
      calls.push(['select',table,columns,column,value]);
      if(failTable===table)return {data:null,error:{message:'boom'}};
      return {data:rows[table]?.[value]??null,error:null};
    }};}};}};},
    async rpc(name,args){calls.push(['rpc',name,args]);
      const v=typeof rpc[name]==='function'?rpc[name](args):rpc[name];return {data:v??null,error:null};},
  };
}
function loadRepository(){
  return loadCjs(`${ROOT}iyzico-stage12-repository.ts`,{
    'server-only':{},'@/lib/account-supabase':{adminSupabase:()=>{throw Error('real client forbidden in tests');}},
    './iyzico-money':money,'./iyzico-stage12-contract':{assertIyzicoStage12Enabled:()=>{}},
    './supabase-iyzico-operation-store':{SupabaseIyzicoOperationStore:class{}},
    '../marketplace/submerchant-repository':submerchantRepository,
  });
}
const dbRecord=(over={})=>({id:PLATFORM_ID,environment:'sandbox',role:'platform',userId:null,externalId:'hp-platform-sandbox',
  submerchantType:'PRIVATE_COMPANY',submerchantKey:PLATFORM_KEY,status:'active',ibanLast4:null,identityLast4:null,
  lastVerifiedAt:VERIFIED,revision:4,...over});

test('A4-14 depo portları yalnızca okur: kip, platform satırı ve ek ücretin ustası sunucudan gelir',async()=>{
  const {IyzicoStage12Repository}=loadRepository();
  const db=fakeDb({
    rows:{finance_runtime_config:{1:{merchant_model:'marketplace'}},
      finance_payment_intents:{[INTENT]:{id:INTENT,purpose:'additional',additional_cost_id:COST}},
      service_additional_cost_requests:{[COST]:{id:COST,service_request_id:REQ,job_id:JOB,technician_id:TECH}},
      service_jobs:{[JOB]:{id:JOB,service_request_id:REQ,technician_id:TECH,status:'in_progress'}}},
    rpc:{t154_submerchant_get:a=>a.p_role==='platform'?dbRecord():dbRecord({id:TECH_SM_ID,role:'technician',userId:TECH,
      externalId:'hp-tech-x',submerchantType:'PERSONAL',submerchantKey:TECH_KEY}),
    t154_submerchant_eligibility:{eligible:true,reason:null,submerchantId:TECH_SM_ID,lastVerifiedAt:VERIFIED}},
  });
  const p=new IyzicoStage12Repository(db).marketplaceBasketPorts(INTENT);
  assert.equal(await p.merchantModel(),'marketplace');
  const platform=await p.platformSubmerchant('sandbox');
  assert.equal(platform.role,'platform');assert.equal(platform.submerchantKey,PLATFORM_KEY);
  assert.deepEqual({...await p.additionalChargeTarget()},target());
  assert.equal((await p.technicianEligibility('sandbox',TECH)).submerchantId,TECH_SM_ID);
  assert.equal((await p.technicianSubmerchant('sandbox',TECH)).userId,TECH);
  assert.deepEqual(db.calls.filter(c=>c[0]==='rpc').map(c=>[c[1],{...c[2]}]),[
    ['t154_submerchant_get',{p_environment:'sandbox',p_role:'platform',p_user_id:null}],
    ['t154_extra_charge_split',{p_cost:COST}],
    ['t154_submerchant_eligibility',{p_environment:'sandbox',p_user_id:TECH}],
    ['t154_submerchant_get',{p_environment:'sandbox',p_role:'technician',p_user_id:TECH}],
  ]);
  assert.ok(db.calls.every(c=>c[0]==='select'||c[1].startsWith('t154_submerchant_get')||c[1]==='t154_submerchant_eligibility'||c[1]==='t154_extra_charge_split'),
    'yazma RPC\'si çağrılmamalı');
  // End to end over the ports: the resolver yields the technician item.
  const r=await resolveStage12BasketItem({marketplaceEnabled:true,purpose:'additional',environment:'sandbox',
    base:base('80.00','HizmetPey ek maliyet'),serviceRequestId:REQ,ports:p});
  assert.equal(r.item.subMerchantKey,TECH_KEY);assert.equal(r.item.subMerchantPrice,'80.00');
});

test('A4-15 depo: ek ücret niyeti değilse hedef yok; okuma hatası yutulmaz',async()=>{
  const {IyzicoStage12Repository}=loadRepository();
  const initial=fakeDb({rows:{finance_payment_intents:{[INTENT]:{id:INTENT,purpose:'initial',additional_cost_id:null}}}});
  assert.equal(await new IyzicoStage12Repository(initial).marketplaceBasketPorts(INTENT).additionalChargeTarget(),null);
  const missingJob=fakeDb({rows:{finance_payment_intents:{[INTENT]:{id:INTENT,purpose:'additional',additional_cost_id:COST}},
    service_additional_cost_requests:{[COST]:{id:COST,service_request_id:REQ,job_id:JOB,technician_id:TECH}}}});
  assert.equal(await new IyzicoStage12Repository(missingJob).marketplaceBasketPorts(INTENT).additionalChargeTarget(),null);
  const failing=fakeDb({failTable:'finance_runtime_config'});
  await assert.rejects(new IyzicoStage12Repository(failing).marketplaceBasketPorts(INTENT).merchantModel(),
    /iyzico_stage12_finance_runtime_config_read_failed/);
});

// ---- 5. Factory entry used by the action ---------------------------------------------------------------------------
class FakeFinanceInputError extends Error{constructor(code,status,message){super(message);this.code=code;this.statusCode=status;}}
function loadFactory(env,repositoryPorts){
  let constructed=0;
  class Repo{constructor(){constructed++;}marketplaceBasketPorts(){return repositoryPorts;}}
  const exports=loadCjs(`${ROOT}iyzico-stage12-factory.ts`,{
    'server-only':{},'./iyzico-adapter':{IyzicoSandboxAdapter:class{}},'./iyzico-client':{IyzicoClient:class{}},
    './iyzico-config':{loadIyzicoSandboxConfig:()=>{throw Error('not used');}},
    './iyzico-stage12-repository':{IyzicoStage12Repository:Repo},'./iyzico-stage12-server':{IyzicoStage12Server:class{}},
    './iyzico-transport':{IyzicoHttpTransport:class{}},'../sandbox-contract':{FinanceInputError:FakeFinanceInputError},
    './iyzico-decline-report':{readDirectChargeDeclineReport:()=>{throw Error('not used');}},
    './iyzico-config-contract':configContract,'./iyzico-marketplace-basket':basketModule,
    '../marketplace/submerchant-contract':submerchantContract,
  },env);
  return {resolveItem:exports.resolveIyzicoStage12BasketItem,constructed:()=>constructed};
}
const scope=(over={})=>({intentId:INTENT,purpose:'initial',serviceRequestId:REQ,customerId:'c',quoteId:'q',amount:'1500.00',
  currency:'TRY',basketId:REQ,intentStatus:'created',...over});

test('A4-16 fabrika: bayrak kapalı ve kip standard iken aynı kalem döner; kip marketplace ise ödeme reddedilir',async()=>{
  for(const env of [{},{IYZICO_MARKETPLACE_ENABLED:''},{IYZICO_MARKETPLACE_ENABLED:'false'}]){
    const standard=loadFactory(env,ports({merchantModel:'standard'}).ports);const item=base();
    assert.equal(await standard.resolveItem(INTENT,scope(),item),item);
    const market=loadFactory(env,ports().ports);
    for(const purpose of ['initial','additional'])
      await assert.rejects(market.resolveItem(INTENT,scope({purpose}),base()),
        e=>e instanceof FakeFinanceInputError&&e.code==='marketplace_flag_mismatch'&&e.statusCode===503);
    const down=loadFactory(env,ports({merchantModel:()=>{throw new Error('db down');}}).ports);
    await assert.rejects(down.resolveItem(INTENT,scope(),base()),e=>e.code==='marketplace_basket_unavailable');
  }
  const bad=loadFactory({IYZICO_MARKETPLACE_ENABLED:'yes'},ports().ports);
  await assert.rejects(bad.resolveItem(INTENT,scope(),base()),e=>e.code==='marketplace_flag_invalid'&&e.statusCode===503);
  assert.equal(bad.constructed(),0);
});

test('A4-17 fabrika: bayrak açıkken sunucu değerleriyle kalem üretir; hatalar güvenli koda çevrilir',async()=>{
  const on={IYZICO_MARKETPLACE_ENABLED:'true'};
  const ok=loadFactory(on,ports().ports);
  assert.equal((await ok.resolveItem(INTENT,scope(),base())).subMerchantPrice,'0.00');
  assert.equal((await ok.resolveItem(INTENT,{...scope(),purpose:undefined},base())).subMerchantKey,PLATFORM_KEY,'amaç yoksa initial');
  const standard=loadFactory(on,ports({merchantModel:'standard'}).ports);
  const item=base();assert.equal(await standard.resolveItem(INTENT,scope(),item),item);
  const notReady=loadFactory(on,ports({platformSubmerchant:null}).ports);
  await assert.rejects(notReady.resolveItem(INTENT,scope(),base()),
    e=>e instanceof FakeFinanceInputError&&e.code==='marketplace_platform_unavailable'&&e.statusCode===503);
  const storeDown=loadFactory(on,ports({technicianEligibility:()=>{throw new submerchantContract.SubmerchantError('submerchant_store_unavailable',503,'x');}}).ports);
  await assert.rejects(storeDown.resolveItem(INTENT,scope({purpose:'additional'}),base()),e=>e.code==='submerchant_store_unavailable');
  const unknown=loadFactory(on,ports({merchantModel:()=>{throw new Error(`db said ${PLATFORM_KEY}`);}}).ports);
  await assert.rejects(unknown.resolveItem(INTENT,scope(),base()),e=>e.code==='marketplace_basket_unavailable'&&!e.message.includes(PLATFORM_KEY));
});

// ---- 6. Static guards -----------------------------------------------------------------------------------------------
test('A4-18 kaynak korumaları: anahtar istemciye dönmez, günlük yok, standart sunucu/adaptör değişmedi',()=>{
  const basket=read(`${ROOT}iyzico-marketplace-basket.ts`);
  const action=read(`${ROOT}iyzico-stage12-actions.ts`);
  assert.doesNotMatch(basket,/console\.|fetch\(|process\.env/);
  assert.match(action,/basketItems:\[basketItem\]/);
  assert.match(action,/resolveIyzicoStage12BasketItem\(intentId,scope,\{id:request\.id,price:scope\.amount,/);
  // The action returns only the server outcome; the basket item is never part of the response.
  assert.doesNotMatch(action,/return[^;]*basketItem/);
  // A6: the flag-off shortcut is gone; the action resolves the basket before any provider call.
  assert.doesNotMatch(read(`${ROOT}iyzico-stage12-factory.ts`),/if\(!marketplaceEnabled\)return base;/);
  assert.ok(action.indexOf('resolveIyzicoStage12BasketItem(')<action.indexOf('server.authorize('),'sepet sağlayıcıdan önce');
  assert.ok(action.indexOf('resolveIyzicoStage12BasketItem(')<action.indexOf('server.directCharge('),'sepet sağlayıcıdan önce');
  // Platform readiness on the database side stays the A3 rule (active + key + last_verified_at).
  assert.match(read('supabase/migrations/20261213100000_t154_a3_submerchant_writers.sql'),/t154_platform_submerchant_ready/);
});

// ---- G12 F07: G8 96/4 extra cost sends its technician target at charge time --------------------------------------
test('G12-F07-1 G8 ek maliyetinde alt üye payı hedef tutardır (1562.50 satış → 1500.00 usta)',async()=>{
  const t=target({g8TargetMinor:150000n,g8SaleMinor:156250n});
  const r=await resolve({ports:{additionalChargeTarget:t}},{purpose:'additional',base:base('1562.50','HizmetPey ek maliyet')}).run;
  assert.equal(r.submerchantRole,'technician');
  assert.deepEqual(r.item,{...base('1562.50','HizmetPey ek maliyet'),subMerchantKey:TECH_KEY,subMerchantPrice:'1500.00'});
});
test('G12-F07-2 kuruşlu hedef: 1234.56 → satış 1286.00, pay 1234.56',async()=>{
  const sale=(123456n*100n+48n)/96n;assert.equal(sale,128600n);
  const r=await resolve({ports:{additionalChargeTarget:target({g8TargetMinor:123456n,g8SaleMinor:sale})}},
    {purpose:'additional',base:base('1286.00','HizmetPey ek maliyet')}).run;
  assert.equal(r.item.subMerchantPrice,'1234.56');
});
test('G12-F07-3 hedef ile tahsilat tutarı uyuşmazsa sağlayıcı çağrısından önce reddedilir',async()=>{
  for(const over of [{g8TargetMinor:150000n,g8SaleMinor:156000n},{g8TargetMinor:156250n,g8SaleMinor:156250n},
    {g8TargetMinor:0n,g8SaleMinor:156250n},{g8SaleMinor:156250n},{g8TargetMinor:150000n}]){
    const {f,run}=resolve({ports:{additionalChargeTarget:target(over)}},{purpose:'additional',base:base('1562.50','HizmetPey ek maliyet')});
    await rejectsWith(run,'marketplace_extra_split_mismatch',409);
    assert.ok(!f.calls.some(c=>c.startsWith('eligibility')));
  }
});
test('G12-F07-4 depo: G8 hedefi RPC ile okunur, bozuk yanıt yutulmaz, G8 dışı ek maliyet %100 kalır',async()=>{
  const {IyzicoStage12Repository}=loadRepository();
  const rows={finance_payment_intents:{[INTENT]:{id:INTENT,purpose:'additional',additional_cost_id:COST}},
    service_additional_cost_requests:{[COST]:{id:COST,service_request_id:REQ,job_id:JOB,technician_id:TECH}},
    service_jobs:{[JOB]:{id:JOB,service_request_id:REQ,technician_id:TECH,status:'in_progress'}}};
  const g8=fakeDb({rows,rpc:{t154_extra_charge_split:{target:150000,sale:156250}}});
  const t=await new IyzicoStage12Repository(g8).marketplaceBasketPorts(INTENT).additionalChargeTarget();
  assert.equal(t.g8TargetMinor,150000n);assert.equal(t.g8SaleMinor,156250n);
  const legacy=await new IyzicoStage12Repository(fakeDb({rows})).marketplaceBasketPorts(INTENT).additionalChargeTarget();
  assert.equal(legacy.g8TargetMinor,undefined);
  const bad=fakeDb({rows,rpc:{t154_extra_charge_split:{target:'150000',sale:156250}}});
  await assert.rejects(new IyzicoStage12Repository(bad).marketplaceBasketPorts(INTENT).additionalChargeTarget(),/extra_split_invalid/);
});
