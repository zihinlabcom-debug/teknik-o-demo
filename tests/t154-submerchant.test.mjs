// T154 A3 — iyzico sub-merchant management. Offline only: in-memory repository that mirrors the A3 RPC rules, fake
// provider ports and the real A2 adapter over a fake transport. Synthetic data only (no real people, no real keys).
// The database-level test is supabase/tests/t154_a3_submerchant_integration.sql (local network-less replica).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  parseSubmerchantApplication,normalizeTurkishIban,isValidTckn,isValidVkn,toSubmerchantClientView,assertPayoutEligible,
  technicianExternalId,platformExternalId,parseSubmerchantRecord,SubmerchantError,
} from '../apps/customer/src/lib/finance/marketplace/submerchant-contract.ts';
import {
  SupabaseSubmerchantRepository,mapSubmerchantDbError,
} from '../apps/customer/src/lib/finance/marketplace/submerchant-repository.ts';
import {SubmerchantService} from '../apps/customer/src/lib/finance/marketplace/submerchant-service.ts';
import {parseIyzicoSandboxConfig} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoMarketplaceAdapter} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const T1='15430000-0000-4000-8000-0000000000a1';
const T2='15430000-0000-4000-8000-0000000000a2';

// ---- synthetic, checksum-valid identifiers (fictional bank code 00000; computed TCKN) ---------------------------
function syntheticIban(account){
  const bban=`00000${'0'}${account.padStart(16,'0')}`;
  const numeric=(bban+'TR00').replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55));
  let r=0;for(const d of numeric)r=(r*10+Number(d))%97;
  return `TR${String(98-r).padStart(2,'0')}${bban}`;
}
function syntheticTckn(prefix9){
  const d=[...prefix9].map(Number);
  const odd=d[0]+d[2]+d[4]+d[6]+d[8],even=d[1]+d[3]+d[5]+d[7];
  const d10=((odd*7-even)%10+10)%10;const d11=(d.reduce((a,b)=>a+b,0)+d10)%10;
  return prefix9+d10+d11;
}
const IBAN=syntheticIban('1234');
const IBAN_2=syntheticIban('5678');
const TCKN=syntheticTckn('100000001');
const personal=(over={})=>({subMerchantType:'PERSONAL',name:'Sentetik Usta İşyeri',email:'synthetic.tech@example.invalid',
  gsmNumber:'+905000000000',address:'Sentetik Mah. Test Sok. No:1',iban:IBAN,contactName:'Sentetik',contactSurname:'Usta',
  identityNumber:TCKN,...over});
const PII=[IBAN,TCKN,'synthetic.tech@example.invalid','+905000000000','Sentetik Mah. Test Sok. No:1'];
const assertNoPii=(value,label)=>{const text=typeof value==='string'?value:JSON.stringify(value,(_k,v)=>typeof v==='bigint'?String(v):v);
  for(const p of PII)assert.ok(!text.includes(p),`${label}: kişisel veri sızdı`);};

// ---- in-memory repository mirroring the A3 RPC semantics -----------------------------------------------------------
class MemoryRepo{
  constructor({activeTechnicians=[T1,T2],runtimeEnvironment='sandbox'}={}){
    this.rows=new Map();this.active=new Set(activeTechnicians);this.runtimeEnvironment=runtimeEnvironment;this.calls=[];
  }
  tick(){return new Promise(r=>setImmediate(r));}
  conflict(){return new SubmerchantError('submerchant_revision_conflict',409,'conflict');}
  view(r){return parseSubmerchantRecord({...r});}
  find(env,role,userId){for(const r of this.rows.values())if(r.environment===env&&r.role===role&&(role==='platform'||r.userId===userId))return r;return null;}
  bump(r,patch){Object.assign(r,patch,{revision:r.revision+1});return this.view(r);}
  async reserve(env,role,userId,type){this.calls.push('reserve');await this.tick();
    if(env!==this.runtimeEnvironment)throw mapSubmerchantDbError('T154 sub-merchant environment does not match the iyzico runtime');
    if(role==='technician'&&!this.active.has(userId))throw mapSubmerchantDbError('T154 sub-merchant user must be an active technician');
    let r=this.find(env,role,userId);
    if(!r){r={id:`id-${this.rows.size+1}`,environment:env,role,userId:role==='technician'?userId:null,
      externalId:role==='technician'?technicianExternalId(userId):platformExternalId(env),submerchantType:type,
      submerchantKey:null,status:'draft',ibanLast4:null,identityLast4:null,lastVerifiedAt:null,revision:1};this.rows.set(r.id,r);}
    if(r.submerchantType!==type)throw mapSubmerchantDbError('T154 sub-merchant type is immutable');
    return this.view(r);}
  async get(env,role,userId){this.calls.push('get');await this.tick();const r=this.find(env,role,userId);return r?this.view(r):null;}
  async markSubmitted(id,rev,iban4,id4){this.calls.push('markSubmitted');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||!['draft','needs_update'].includes(r.status))throw this.conflict();
    return this.bump(r,{status:'submitted',ibanLast4:iban4,identityLast4:id4});}
  async release(id,rev){this.calls.push('release');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||r.status!=='submitted'||r.submerchantKey)throw this.conflict();return this.bump(r,{status:'draft'});}
  async recordKey(id,rev,key){this.calls.push('recordKey');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||r.status!=='submitted'||(r.submerchantKey&&r.submerchantKey!==key))throw this.conflict();
    return this.bump(r,{submerchantKey:key});}
  async activate(id,rev,key,op){this.calls.push('activate');await this.tick();const r=this.rows.get(id);
    assert.match(op,/^[A-Za-z0-9:_-]{8,128}$/,'kanıt işlem kimliği DB kısıtına uymalı');
    if(!r||r.revision!==rev||!['submitted','active'].includes(r.status)||(r.submerchantKey&&r.submerchantKey!==key))throw this.conflict();
    return this.bump(r,{status:'active',submerchantKey:r.submerchantKey??key,lastVerifiedAt:'2026-12-13T10:00:00.000Z',evidence:op});}
  async setStatus(id,rev,status){this.calls.push(`setStatus:${status}`);await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev)throw this.conflict();return this.bump(r,{status});}
  async eligibility(env,userId){await this.tick();const r=this.find(env,'technician',userId);
    const reason=env!==this.runtimeEnvironment?'runtime_mismatch':!this.active.has(userId)?'technician_inactive':!r?'not_registered':
      r.status!=='active'?`status_${r.status}`:!r.submerchantKey||!r.lastVerifiedAt?'unverified':null;
    return {eligible:reason===null,reason,submerchantId:r?.id??null,lastVerifiedAt:r?.lastVerifiedAt??null};}
  async platformReady(env){const r=this.find(env,'platform',null);return !!r&&r.status==='active'&&!!r.submerchantKey;}
}

// ---- fake provider port ---------------------------------------------------------------------------------------------
function fakeProvider({create,detail}={}){
  const calls={create:[],detail:[]};
  const result=(op,input,over)=>({provider:'iyzico',operation:op,operationId:input.operationId,conversationId:input.conversationId,
    signatureVerified:false,retryable:false,...over});
  return {calls,
    async submerchantCreate(input){calls.create.push(input);
      return result('submerchant_create',input,create?create(input):{outcome:'accepted_unverified',errorCode:'unsigned_submerchant_response',
        submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,subMerchantExternalId:input.subMerchantExternalId,subMerchantType:input.subMerchantType}});},
    async submerchantRetrieve(input){calls.detail.push(input);
      return result('submerchant_retrieve',input,detail?detail(input):{outcome:'accepted_unverified',errorCode:'unsigned_submerchant_response',
        submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,subMerchantExternalId:input.subMerchantExternalId,
          subMerchantType:'PERSONAL',ibanLast4:'1234'}});},
  };
}
let seq=0;
const opts=(over={})=>({environment:'sandbox',marketplaceEnabled:true,newId:()=>`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`,...over});

// ---------------------------------------------------------------------------------------------------------------------
test('A3-1 başvuru doğrulaması: üç iyzico tipi, tip bazlı zorunlu alanlar, IBAN/TCKN/VKN kontrolü, değer yankısı yok',()=>{
  assert.ok(isValidTckn(TCKN));assert.equal(isValidTckn('10000000100'),false);assert.equal(isValidTckn('01234567890'),false);
  assert.equal(normalizeTurkishIban(IBAN.replace(/(.{4})/g,'$1 ').toLowerCase()),IBAN);
  assert.throws(()=>normalizeTurkishIban(IBAN.slice(0,-1)+((Number(IBAN.at(-1))+1)%10)),e=>e.code==='invalid_iban');
  assert.ok(isValidVkn('1234567890'));assert.equal(isValidVkn('123'),false);
  const p=parseSubmerchantApplication(personal({gsmNumber:'+90 500 000 00 00'}));
  assert.equal(p.gsmNumber,'+905000000000');assert.ok(Object.isFrozen(p));
  for(const missing of ['contactName','contactSurname','identityNumber','iban','email','name','address','gsmNumber']){
    const body=personal();delete body[missing];
    assert.throws(()=>parseSubmerchantApplication(body),e=>e.code===`missing_${missing}`,missing);
  }
  const company={subMerchantType:'PRIVATE_COMPANY',name:'Sentetik Şahıs Şirketi',email:'synthetic.co@example.invalid',
    gsmNumber:'+905000000001',address:'Sentetik adres',iban:IBAN,taxOffice:'Sentetik VD',legalCompanyTitle:'Sentetik Ticaret'};
  assert.equal(parseSubmerchantApplication(company).subMerchantType,'PRIVATE_COMPANY');
  for(const missing of ['taxOffice','legalCompanyTitle']){const b={...company};delete b[missing];
    assert.throws(()=>parseSubmerchantApplication(b),e=>e.code===`missing_${missing}`);}
  const limited={...company,subMerchantType:'LIMITED_OR_JOINT_STOCK_COMPANY'};
  assert.throws(()=>parseSubmerchantApplication(limited),e=>e.code==='missing_taxNumber');
  assert.equal(parseSubmerchantApplication({...limited,taxNumber:'1234567890'}).taxNumber,'1234567890');
  assert.throws(()=>parseSubmerchantApplication({...limited,taxNumber:'12345'}),e=>e.code==='invalid_taxNumber');
  const bad=[[personal({subMerchantType:'FREELANCER'}),'invalid_subMerchantType'],[personal({identityNumber:'12345678901'}),'invalid_identityNumber'],
    [personal({email:'not-an-email'}),'invalid_email'],[personal({gsmNumber:'02120000000'}),'invalid_gsmNumber'],
    [personal({iban:'DE89370400440532013000'}),'invalid_iban'],[personal({userId:T2}),'unexpected_field'],
    [personal({name:'<script>'}),'invalid_name'],[personal({name:12}),'invalid_name'],[[],'invalid_body'],[null,'invalid_body']];
  for(const [body,code] of bad){
    try{parseSubmerchantApplication(body);assert.fail(code);}
    catch(e){assert.equal(e.code,code);assert.equal(e.status,400);assertNoPii(`${e.message} ${e.code}`,code);}
  }
});

test('A3-2 istemci görünümü: anahtar, dış kimlik, iç kimlik ve kullanıcı kimliği yok',()=>{
  const record=parseSubmerchantRecord({id:'id-1',environment:'sandbox',role:'technician',userId:T1,externalId:technicianExternalId(T1),
    submerchantType:'PERSONAL',submerchantKey:'sm-secret-ish',status:'active',ibanLast4:'1234',identityLast4:'0098',
    lastVerifiedAt:'2026-12-13T10:00:00Z',revision:3});
  const view=toSubmerchantClientView(record);
  assert.deepEqual(Object.keys(view).sort(),['ibanLast4','identityLast4','lastVerifiedAt','pending','registered','status','submerchantType','verified']);
  const text=JSON.stringify(view);
  for(const s of ['sm-secret-ish',T1,'hp-tech-','id-1'])assert.ok(!text.includes(s),s);
  assert.equal(view.verified,true);
  assert.deepEqual({...toSubmerchantClientView(null)},{registered:false,status:'not_registered',submerchantType:null,
    ibanLast4:null,identityLast4:null,verified:false,lastVerifiedAt:null,pending:false});
  assert.throws(()=>parseSubmerchantRecord({id:'x'}),e=>e.code==='submerchant_record_invalid');
  assert.equal(technicianExternalId(T1.toUpperCase()),`hp-tech-${T1}`);
  assert.throws(()=>technicianExternalId('../etc'),e=>e.code==='invalid_user');
});

test('A3-3 kayıt: create → anahtar → detail doğrulaması → active; yanıtta ve hatada kişisel veri yok',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider();
  const svc=new SubmerchantService(repo,provider,opts());
  const result=await svc.registerTechnician(T1,personal());
  assert.equal(result.outcome,'active');
  assert.equal(result.view.status,'active');assert.equal(result.view.ibanLast4,'1234');
  assert.equal(result.view.identityLast4,TCKN.slice(-4));
  assert.equal(provider.calls.create.length,1);assert.equal(provider.calls.detail.length,1);
  const sent=provider.calls.create[0];
  assert.equal(sent.subMerchantExternalId,`hp-tech-${T1}`);assert.equal(sent.iban,IBAN);assert.equal(sent.identityNumber,TCKN);
  assert.match(sent.operationId,/^sm-create-[0-9a-f-]{8,}$/);
  assert.deepEqual(repo.calls.filter(c=>c!=='get'),['reserve','markSubmitted','recordKey','activate']);
  assertNoPii(result,'sonuç');
  const row=[...repo.rows.values()][0];
  assertNoPii(row,'depo satırı');
  assert.equal(row.submerchantKey,`sm-key-hp-tech-${T1}`);
  assert.ok(!JSON.stringify(result).includes('sm-key-'),'anahtar istemciye dönmemeli');
  // Already active: no provider call, no new row.
  const again=await svc.registerTechnician(T1,personal());
  assert.equal(again.outcome,'already_active');
  assert.equal(provider.calls.create.length,1);assert.equal(provider.calls.detail.length,1);assert.equal(repo.rows.size,1);
});

test('A3-4 mükerrer koruma: eşzamanlı iki kayıt isteğinde sağlayıcıya tek create gider',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider();
  const svc=new SubmerchantService(repo,provider,opts());
  const results=await Promise.all([svc.registerTechnician(T1,personal()),svc.registerTechnician(T1,personal()),
    svc.registerTechnician(T1,personal())]);
  assert.equal(provider.calls.create.length,1,'tek create');
  assert.equal(repo.rows.size,1);
  assert.equal(results.filter(r=>r.outcome==='active').length,1);
  for(const r of results.filter(r=>r.outcome!=='active')){assert.ok(['pending','already_active'].includes(r.outcome));
    assert.equal(r.code,'concurrent_registration');}
  // Type change on an existing row is refused (identity immutable).
  await assert.rejects(svc.registerTechnician(T1,{...personal(),subMerchantType:'PRIVATE_COMPANY',taxOffice:'VD',legalCompanyTitle:'Unvan'}),
    e=>e.code==='submerchant_type_immutable'&&e.status===409);
});

test('A3-5 belirsiz create: kayıt submitted kalır; tekrar kayıt veya uzlaştırma yeniden create göndermez, detail ile kesinleşir',async()=>{
  const repo=new MemoryRepo();
  let detailMode='unknown';
  const provider=fakeProvider({create:()=>({outcome:'unknown',errorCode:'iyzico_transport_unknown',retryable:true}),
    detail:input=>detailMode==='unknown'?{outcome:'unknown',errorCode:'1001'}:{outcome:'accepted_unverified',
      submerchant:{subMerchantKey:'sm-key-late',subMerchantExternalId:input.subMerchantExternalId,subMerchantType:'PERSONAL',ibanLast4:'1234'}}});
  const svc=new SubmerchantService(repo,provider,opts());
  const first=await svc.registerTechnician(T1,personal());
  assert.equal(first.outcome,'pending');assert.equal(first.code,'iyzico_transport_unknown');assert.equal(first.view.pending,true);
  assert.equal(first.view.status,'submitted');
  const second=await svc.registerTechnician(T1,personal());
  assert.equal(second.outcome,'pending');assert.equal(second.code,'1001');
  assert.equal(provider.calls.create.length,1,'belirsiz sonuçtan sonra kör create yok');
  detailMode='found';
  const reconciled=await svc.reconcileTechnician(T1);
  assert.equal(reconciled.outcome,'active');
  assert.equal(provider.calls.create.length,1);
  assert.equal([...repo.rows.values()][0].submerchantKey,'sm-key-late');
  // eligibility contract now satisfied
  assert.equal(await svc.assertTechnicianPayoutEligible(T1),'id-1');
});

test('A3-6 yerel ret (ağa çıkmadı): satır draft durumuna bırakılır ve yeniden denenebilir',async()=>{
  const repo=new MemoryRepo();
  let refuse=true;
  const provider=fakeProvider({create:input=>refuse?{outcome:'declined',errorCode:'marketplace_disabled'}:
    {outcome:'accepted_unverified',submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,subMerchantExternalId:input.subMerchantExternalId,subMerchantType:'PERSONAL'}}});
  const svc=new SubmerchantService(repo,provider,opts());
  await assert.rejects(svc.registerTechnician(T1,personal()),e=>e.code==='marketplace_disabled'&&e.status===503);
  assert.equal([...repo.rows.values()][0].status,'draft');
  refuse=false;
  assert.equal((await svc.registerTechnician(T1,personal())).outcome,'active');
  // A provider-coded decline (sent to iyzico) is never released: it stays submitted for reconciliation.
  const repo2=new MemoryRepo();
  const svc2=new SubmerchantService(repo2,fakeProvider({create:()=>({outcome:'declined',errorCode:'5223'}),
    detail:()=>({outcome:'unknown',errorCode:'x'})}),opts());
  assert.equal((await svc2.registerTechnician(T1,personal())).outcome,'pending');
  assert.equal([...repo2.rows.values()][0].status,'submitted');
  assert.ok(!repo2.calls.includes('release'));
});

test('A3-7 pazaryeri kapalı: veritabanına yazılmaz ve sağlayıcı çağrılmaz; durum okunabilir',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider();
  const svc=new SubmerchantService(repo,provider,opts({marketplaceEnabled:false}));
  await assert.rejects(svc.registerTechnician(T1,personal()),e=>e.code==='marketplace_disabled');
  await assert.rejects(svc.reconcileTechnician(T1),e=>e.code==='marketplace_disabled');
  await assert.rejects(svc.registerPlatform(personal(),'hp-platform-sandbox'),e=>e.code==='marketplace_disabled');
  assert.equal(repo.rows.size,0);assert.equal(provider.calls.create.length+provider.calls.detail.length,0);
  assert.equal((await svc.technicianView(T1)).status,'not_registered');
  assert.throws(()=>new SubmerchantService(repo,provider,opts({environment:'live'})),e=>e.code==='submerchant_live_not_approved');
});

test('A3-8 detail uyuşmazlığı: tip, anahtar, IBAN son 4 ve dış kimlik farkı aktivasyonu engeller; aktif satır needs_update olur',async()=>{
  const cases={
    provider_type_mismatch:()=>({subMerchantType:'PRIVATE_COMPANY'}),
    provider_iban_mismatch:()=>({ibanLast4:'9999'}),
    provider_iban_missing:()=>({ibanLast4:undefined}),
    provider_type_missing:()=>({subMerchantType:undefined}),
    provider_reference_mismatch:()=>({subMerchantExternalId:'hp-tech-other'}),
    provider_key_mismatch:()=>({subMerchantKey:'sm-key-other'}),
  };
  for(const [code,patch] of Object.entries(cases)){
    const repo=new MemoryRepo();
    const provider=fakeProvider({detail:i=>({outcome:'accepted_unverified',submerchant:{subMerchantKey:`sm-key-${i.subMerchantExternalId}`,
      subMerchantExternalId:i.subMerchantExternalId,subMerchantType:'PERSONAL',ibanLast4:'1234',...patch(i)}})});
    const r=await new SubmerchantService(repo,provider,opts()).registerTechnician(T1,personal());
    assert.equal(r.outcome,'pending',code);assert.equal(r.code,code);
    assert.notEqual([...repo.rows.values()][0].status,'active',code);
  }
  // Active row re-verification mismatch → needs_update (blocks payouts).
  const repo=new MemoryRepo();let iban='1234';
  const provider=fakeProvider({detail:i=>({outcome:'accepted_unverified',submerchant:{subMerchantKey:`sm-key-${i.subMerchantExternalId}`,
    subMerchantExternalId:i.subMerchantExternalId,subMerchantType:'PERSONAL',ibanLast4:iban}})});
  const svc=new SubmerchantService(repo,provider,opts());
  assert.equal((await svc.registerTechnician(T1,personal())).outcome,'active');
  assert.equal((await svc.reverifyTechnician(T1)).outcome,'already_active');
  iban='0000';
  const flagged=await svc.reverifyTechnician(T1);
  assert.equal(flagged.outcome,'needs_update');assert.equal(flagged.code,'provider_iban_mismatch');
  await assert.rejects(svc.assertTechnicianPayoutEligible(T1),e=>e.code==='payout_target_status_needs_update'&&e.status===409);
  // needs_update with a key: an iyzico update endpoint is required (not in A2) → explicit refusal, no create.
  await assert.rejects(svc.registerTechnician(T1,personal({iban:IBAN_2})),e=>e.code==='submerchant_update_not_supported');
  assert.equal(provider.calls.create.length,1);
});

test('A3-9 inceleme ve uygunluk sözleşmesi: reddedilen/kapatılan kayıt yeniden gönderilemez; bayat doğrulama engeller',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider();
  const svc=new SubmerchantService(repo,provider,opts());
  await assert.rejects(svc.assertTechnicianPayoutEligible(T1),e=>e.code==='payout_target_not_registered');
  await svc.registerTechnician(T1,personal());
  assert.equal(await svc.assertTechnicianPayoutEligible(T1),'id-1');
  await assert.rejects(svc.assertTechnicianPayoutEligible(T1,new Date('2026-12-14T00:00:00Z')),e=>e.code==='payout_target_verification_stale');
  const row=[...repo.rows.values()][0];
  await assert.rejects(svc.reviewTechnician(T1,'disabled',row.revision-1),e=>e.code==='submerchant_revision_conflict');
  await assert.rejects(svc.reviewTechnician(T1,'active',row.revision),e=>e.code==='invalid_review_decision');
  const view=await svc.reviewTechnician(T1,'disabled',row.revision);
  assert.equal(view.status,'disabled');
  await assert.rejects(svc.assertTechnicianPayoutEligible(T1),e=>e.code==='payout_target_status_disabled');
  await assert.rejects(svc.registerTechnician(T1,personal()),e=>e.code==='submerchant_review_required');
  repo.active.delete(T1);
  await assert.rejects(svc.assertTechnicianPayoutEligible(T1),e=>e.code==='payout_target_technician_inactive');
  await assert.rejects(svc.registerTechnician(T2,personal()).then(()=>{repo.active.delete(T2);return svc.assertTechnicianPayoutEligible(T2);}),
    e=>e.code==='payout_target_technician_inactive');
  // pure contract
  assert.throws(()=>assertPayoutEligible({eligible:true,reason:null,submerchantId:null,lastVerifiedAt:null}),e=>e.status===409);
});

test('A3-10 platform alt üyesi: ayrı yöntem, açık onay, teknisyen rotasından erişilemez, anahtar dönmez',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider({detail:i=>({outcome:'accepted_unverified',submerchant:{
    subMerchantKey:'sm-key-platform',subMerchantExternalId:i.subMerchantExternalId,subMerchantType:'PRIVATE_COMPANY'}}),
    create:i=>({outcome:'accepted_unverified',submerchant:{subMerchantKey:'sm-key-platform',subMerchantExternalId:i.subMerchantExternalId,
      subMerchantType:i.subMerchantType}})});
  const svc=new SubmerchantService(repo,provider,opts());
  const app={subMerchantType:'PRIVATE_COMPANY',name:'Sentetik Platform',email:'synthetic.platform@example.invalid',
    gsmNumber:'+905000000002',address:'Sentetik adres',iban:IBAN_2,taxOffice:'Sentetik VD',legalCompanyTitle:'Sentetik Platform A.Ş.'};
  await assert.rejects(svc.registerPlatform(app,'hp-platform-live'),e=>e.code==='platform_confirmation_required');
  await assert.rejects(svc.registerPlatform(app,''),e=>e.code==='platform_confirmation_required');
  assert.equal(await svc.platformReady(),false);
  const r=await svc.registerPlatform(app,'hp-platform-sandbox');
  assert.equal(r.outcome,'active');assert.ok(!JSON.stringify(r).includes('sm-key-platform'));
  assert.equal(await svc.platformReady(),true);
  assert.equal(provider.calls.create[0].subMerchantExternalId,'hp-platform-sandbox');
  // the platform row is never a technician's row
  assert.equal((await svc.technicianView(T1)).status,'not_registered');
  const route=read('apps/technician/src/app/api/technician/odeme-hesabi/route.ts');
  assert.doesNotMatch(route,/registerPlatform|reconcilePlatform|reviewTechnician|platformReady/);
});

test('A3-11 gerçek A2 adaptörü + sahte taşıma: T153 biçimli yanıtla uçtan uca, ham veri sonuçta ve depoda yok',async()=>{
  const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});
  const sent=[];
  const transport={
    async post(path,payload){sent.push({method:'POST',path,payload});
      if(path==='/onboarding/submerchant')return {httpStatus:200,trust:'pinned_https_sandbox',
        body:{status:'success',locale:'tr',systemTime:1,conversationId:payload.conversationId,subMerchantKey:'synthetic-sm-key-a3'}};
      if(path==='/onboarding/submerchant/detail')return {httpStatus:200,trust:'pinned_https_sandbox',body:{status:'success',locale:'tr',
        systemTime:1,conversationId:payload.conversationId,name:'Sentetik Usta İşyeri',email:'synthetic.tech@example.invalid',
        gsmNumber:'+905000000000',address:'Sentetik Mah. Test Sok. No:1',iban:IBAN,bankCountry:'TR',currency:'TRY',
        contactName:'Sentetik',contactSurname:'Usta',subMerchantExternalId:payload.subMerchantExternalId,identityNumber:TCKN,
        subMerchantType:'PERSONAL',subMerchantKey:'synthetic-sm-key-a3'}};
      throw new Error('unexpected path');},
    async put(){throw new Error('PUT not expected');},
  };
  const adapter=new IyzicoMarketplaceAdapter(config,{enabled:true},new IyzicoMarketplaceClient(transport));
  const repo=new MemoryRepo();
  const result=await new SubmerchantService(repo,adapter,opts()).registerTechnician(T1,personal());
  assert.equal(result.outcome,'active');
  assert.deepEqual(sent.map(s=>s.path),['/onboarding/submerchant','/onboarding/submerchant/detail']);
  assert.equal(sent[0].payload.currency,'TRY');
  assertNoPii(result,'A2 entegrasyon sonucu');
  assertNoPii([...repo.rows.values()],'A2 entegrasyon deposu');
  assert.equal([...repo.rows.values()][0].ibanLast4,'1234');
});

test('A3-12 Supabase deposu: yalnız A3 RPC adları, doğru argümanlar, ham DB hatası dışarı sızmaz',async()=>{
  const calls=[];
  const row={id:'id-1',environment:'sandbox',role:'technician',userId:T1,externalId:`hp-tech-${T1}`,submerchantType:'PERSONAL',
    submerchantKey:null,status:'draft',ibanLast4:null,identityLast4:null,lastVerifiedAt:null,revision:1};
  let next={data:row,error:null};
  const repo=new SupabaseSubmerchantRepository({rpc:async(name,args)=>{calls.push([name,args]);return next;}});
  await repo.reserve('sandbox','technician',T1,'PERSONAL');
  await repo.markSubmitted('id-1',1,'1234','0098');
  await repo.release('id-1',2);
  await repo.recordKey('id-1',3,'k');
  await repo.activate('id-1',4,'k','sm-detail-00000001');
  await repo.setStatus('id-1',5,'disabled');
  next={data:null,error:null};assert.equal(await repo.get('sandbox','technician',T1),null);
  next={data:{eligible:false,reason:'not_registered',submerchantId:null,lastVerifiedAt:null},error:null};
  assert.equal((await repo.eligibility('sandbox',T1)).reason,'not_registered');
  next={data:true,error:null};assert.equal(await repo.platformReady('sandbox'),true);
  assert.deepEqual(calls.map(c=>c[0]),['t154_submerchant_reserve','t154_submerchant_mark_submitted','t154_submerchant_release',
    't154_submerchant_record_key','t154_submerchant_activate','t154_submerchant_set_status','t154_submerchant_get',
    't154_submerchant_eligibility','t154_platform_submerchant_ready']);
  assert.deepEqual(calls[1][1],{p_id:'id-1',p_revision:1,p_iban_last4:'1234',p_identity_last4:'0098'});
  const leak='duplicate key value violates unique constraint "finance_submerchants_key_uq" Key (environment, submerchant_key)=(sandbox, sm-x)';
  next={data:null,error:{message:leak}};
  await assert.rejects(repo.reserve('sandbox','technician',T1,'PERSONAL'),e=>e.code==='submerchant_store_unavailable'&&!e.message.includes('sm-x'));
  for(const [msg,code,status] of [['T154 sub-merchant revision conflict','submerchant_revision_conflict',409],
    ['T154 sub-merchant type is immutable','submerchant_type_immutable',409],['T154 sub-merchant user must be an active technician','technician_inactive',403],
    ['T154 sub-merchant environment does not match the iyzico runtime','submerchant_runtime_mismatch',503],
    ['T154 sub-merchant transition submitted -> disabled refused','submerchant_transition_refused',409]]){
    const e=mapSubmerchantDbError(msg);assert.equal(e.code,code);assert.equal(e.status,status);
  }
  next={data:{id:'bad'},error:null};
  await assert.rejects(repo.reserve('sandbox','technician',T1,'PERSONAL'),e=>e.code==='submerchant_record_invalid');
  const throwing=new SupabaseSubmerchantRepository({rpc:async()=>{throw new Error('socket hang up sm-secret');}});
  await assert.rejects(throwing.get('sandbox','technician',T1),e=>e.code==='submerchant_store_unavailable'&&!e.message.includes('sm-secret'));
});

test('A3-13 migration: yalnız ekleme, A1 nesnelerine dokunmaz, yalnız service_role çalıştırır, ham kişisel veri sütunu yok',()=>{
  const sql=read('supabase/migrations/20261213100000_t154_a3_submerchant_writers.sql');
  const body=sql.replace(/--[^\n]*/g,'');
  assert.match(body,/^\s*begin;/);assert.match(body,/commit;\s*$/);
  assert.doesNotMatch(body,/\balter\s+(table|function)\b/i,'mevcut nesne değiştirilmez');
  assert.doesNotMatch(body,/\bdrop\s+/i);assert.doesNotMatch(body,/create\s+or\s+replace/i);
  assert.doesNotMatch(body,/\b(insert\s+into|update|delete\s+from)\s+public\.(?!finance_submerchants\b)/i,'yalnız alt üye tablosuna yazılır');
  assert.doesNotMatch(body,/grant\s+(insert|update|delete|all)\b/i,'tablo yazma yetkisi verilmez');
  assert.doesNotMatch(body,/\bto\s+(anon|authenticated|public)\b/i,'anon/authenticated yetkisi yok');
  assert.doesNotMatch(body,/merchant_model\s*=\s*'marketplace'/i);
  const functions=[...body.matchAll(/create function (public\.[a-z0-9_]+)\(/g)].map(m=>m[1]);
  assert.equal(functions.length,13);
  for(const block of body.split(/create function /).slice(1)){
    const header=block.slice(0,block.indexOf(' as $$'));
    assert.match(header,/security definer set search_path=''/,header.slice(0,60));
  }
  assert.doesNotMatch(body,/\b(identity_number|tax_number|tckn|vkn)\b|\biban\s+text/i);
  const rollback=read('supabase/hosted-test/rollback/20261213100000_t154_a3_submerchant_writers.rollback.sql');
  for(const fn of functions)assert.ok(rollback.includes(`drop function ${fn}(`),`rollback ${fn}`);
  assert.doesNotMatch(rollback,/\b(delete\s+from|truncate|drop\s+table)\b/i,'rollback veri silmez');
  const integration=read('supabase/tests/t154_a3_submerchant_integration.sql');
  assert.match(integration,/network-none-replica/);assert.match(integration,/\nrollback;\s*$/);
});

test('A3-14 teknisyen rotası: oturumdan kimlik, yalnız güvenli görünüm, gövde sınırı, log yok',()=>{
  const route=read('apps/technician/src/app/api/technician/odeme-hesabi/route.ts');
  assert.match(route,/requireRole\('technician'\)/);
  assert.match(route,/registerTechnician\(account\.id,/);assert.match(route,/reconcileTechnician\(account\.id\)/);
  assert.doesNotMatch(route,/console\.|logger|submerchantKey|externalId|userId/);
  assert.match(route,/MAX_BODY_BYTES=16_384/);assert.match(route,/'Cache-Control':'no-store'/);
  assert.match(route,/import 'server-only'/);
  for(const file of ['submerchant-contract','submerchant-service','submerchant-repository']){
    const src=read(`apps/customer/src/lib/finance/marketplace/${file}.ts`);
    assert.doesNotMatch(src,/console\.|process\.env/,`${file}: log veya ortam okuma yok`);
  }
});

test('A3-15 T151/T152 guard (strict): A3 was allowed as the only pending file, is recorded byte-exactly on TEST, and is now refused', async()=>{
  const {evaluate,loadManifest}=await import('../scripts/t151-migration-guard.mjs');
  const crypto=await import('node:crypto');
  const V='20261213100000',FILE='supabase/migrations/20261213100000_t154_a3_submerchant_writers.sql';
  const migPath=new URL(`../${FILE}`,import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
  const privileges={current_user:'postgres',can_create_in_public:true,rls_off_tables:[],secdef_without_search_path:[]};
  const current=loadManifest();
  const snap=m=>m.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
  // State right before the approved TEST apply (2026-12-12): A3 is the only pending file and is allowed.
  const before={...current,history:current.history.filter(e=>e.version<V)};
  assert.equal(before.history.length,16);
  const r=evaluate({manifest:before,projectRef:before.project_ref,snapshot:snap(before),pending:[migPath],privileges,strict:true});
  assert.equal(r.status,'allowed');assert.deepEqual(r.pending.map(p=>p.version),[V]);
  // After the apply: the live record is the committed file byte for byte (LF), and the guard refuses a re-run.
  const rec=current.history.find(e=>e.version===V);
  assert.deepEqual([rec.name,rec.statements,rec.repo_migration],['t154_a3_submerchant_writers',1,FILE]);
  const st=JSON.parse(read(`supabase/hosted-test/${rec.file}`));
  assert.deepEqual(st,[read(FILE).replace(/\r\n/g,'\n')]);
  assert.equal(crypto.createHash('md5').update(st.join('\n;\n')).digest('hex'),rec.md5_statements);
  assert.equal(rec.md5_statements,'684ec252ba13e25c74264f61c404df54');
  assert.throws(()=>evaluate({manifest:current,projectRef:current.project_ref,snapshot:snap(current),pending:[migPath],privileges,strict:true}),
    e=>e.code==='T151_ALREADY_APPLIED');
});
