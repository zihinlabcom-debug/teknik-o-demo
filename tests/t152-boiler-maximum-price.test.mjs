import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boilerMaximumPrice,maximumForRow,pricingCoverage,validBoilerMaximumPrice} from '../src/lib/boiler-maximum-price.ts';
import {acceptedMaximumPrice} from '../src/lib/service-request-accepted-price.ts';
import {servicePricePresentation} from '../src/lib/service-presentation.ts';
import {diagnoseBoiler} from '../src/lib/boiler-diagnosis.ts';

// T152 — kombi maximum price: catalog-backed, worst case over every plausible candidate,
// never invented. All tests are local and offline (no Supabase, no OpenAI, no iyzico).

const row=(id,candidate_id,extra={})=>({id,candidate_id,operation_name:'İşlem '+id,operation_description:null,
  pricing_mode:'range',currency:'TRY',labor_price_min:500,labor_price_max:800,part_price_min:null,part_price_max:null,
  service_fee:200,part_name:null,part_required:false,valid_from:null,valid_until:null,...extra});

test('coverage keeps every candidate >=5% and extends until 95% of the weight is covered',()=>{
  assert.deepEqual(pricingCoverage([{candidateId:'a',probability:80},{candidateId:'b',probability:15},
    {candidateId:'c',probability:3},{candidateId:'d',probability:2}]).map(i=>i.candidateId),['a','b']);
  assert.deepEqual(pricingCoverage([{candidateId:'a',probability:90},{candidateId:'b',probability:4},
    {candidateId:'c',probability:3},{candidateId:'d',probability:3}]).map(i=>i.candidateId),['a','b','c']);
  assert.deepEqual(pricingCoverage([{candidateId:'a',probability:100},{candidateId:'z',probability:0}]).map(i=>i.candidateId),['a']);
});

test('a row without verifiable amounts is never priced; onsite rows block a remote maximum',()=>{
  assert.equal(maximumForRow(null),'missing');
  assert.equal(maximumForRow(row('r','a',{pricing_mode:'onsite_required'})),'onsite');
  assert.equal(maximumForRow(row('r','a',{labor_price_min:null,labor_price_max:null})),'missing');
  assert.equal(maximumForRow(row('r','a',{currency:'EUR'})),'missing');
  assert.equal(maximumForRow(row('r','a',{pricing_mode:'guess'})),'missing');
  assert.equal(maximumForRow(row('r','a',{part_required:true})),'missing');
  assert.equal(maximumForRow(row('r','a',{labor_price_max:0,service_fee:0})),'missing');
  assert.deepEqual(maximumForRow(row('r','a',{part_required:true,part_price_min:300,part_price_max:1200})),
    {labor:800,part:1200,fee:200,total:2200});
  assert.deepEqual(maximumForRow(row('r','a',{pricing_mode:'fixed',labor_price_min:650,labor_price_max:null,service_fee:null})),
    {labor:650,part:0,fee:0,total:650});
});

test('the maximum is the most expensive plausible candidate, with full provenance',()=>{
  const coverage=[{candidateId:'a',probability:80},{candidateId:'b',probability:20}];
  const prices=new Map([['a',row('pa','a')],['b',row('pb','b',{part_required:true,part_price_max:1500})]]);
  const result=boilerMaximumPrice(coverage,prices);
  assert.equal(result.status,'priced');
  assert.equal(result.price.totalAmount,2500);
  assert.equal(result.price.serviceFee,200);
  assert.equal(result.price.subtotal,2300);
  assert.equal(result.price.governingCandidateId,'b');
  assert.equal(result.price.governingPricingId,'pb');
  assert.equal(result.price.coveredProbability,100);
  assert.deepEqual(result.price.coveredCandidates.map(c=>[c.candidateId,c.totalAmount]),[['a',1000],['b',2500]]);
  assert.equal(validBoilerMaximumPrice(result.price),true);
});

test('one unpriced or onsite plausible candidate blocks the whole maximum',()=>{
  const coverage=[{candidateId:'a',probability:80},{candidateId:'b',probability:20}];
  assert.deepEqual(boilerMaximumPrice(coverage,new Map([['a',row('pa','a')],['b',null]])),
    {status:'pricing_missing',candidateIds:['b']});
  assert.deepEqual(boilerMaximumPrice(coverage,new Map([['a',row('pa','a')],['b',row('pb','b',{pricing_mode:'onsite_required'})]])),
    {status:'onsite_required',candidateIds:['b']});
  assert.equal(boilerMaximumPrice([],new Map()),null);
});

test('a tampered or inconsistent maximum is rejected by the accepted-price gate',()=>{
  const {price}=boilerMaximumPrice([{candidateId:'a',probability:100}],new Map([['a',row('pa','a')]]));
  const final=(maximumPrice,extra={})=>({category:'boiler',lastResponse:{assessmentComplete:true,canRouteTechnician:true,
    resultState:'priced_candidate',isReadyForPrice:true,maximumPrice,...extra}});
  const accepted=acceptedMaximumPrice(final(price));
  assert.equal(accepted.totalAmount,1000);assert.equal(accepted.serviceFee,200);assert.equal(accepted.subtotal,800);
  assert.equal(accepted.breakdown.source,'boiler_maximum_price');
  assert.equal(accepted.breakdown.governingPricingId,'pa');
  for(const bad of [{...price,totalAmount:999},{...price,governingCandidateId:'x'},{...price,coveredProbability:50},
    {...price,currency:'USD'},{...price,coveredCandidates:[]},{...price,totalAmount:-1},null])
    assert.equal(acceptedMaximumPrice(final(bad)),null);
  assert.equal(acceptedMaximumPrice(final(price,{canRouteTechnician:false})),null);
  assert.equal(acceptedMaximumPrice(final(price,{resultState:'pricing_missing'})),null);
  assert.equal(acceptedMaximumPrice(final(price,{resultState:'uncertain_price'})),null);
  assert.equal(acceptedMaximumPrice(final(price,{isReadyForPrice:false})),null);
});

test('the customer sees the maximum before the visit; missing pricing shows no amount',()=>{
  const {price}=boilerMaximumPrice([{candidateId:'a',probability:100}],new Map([['a',row('pa','a',{part_required:true,part_price_max:400})]]));
  const shown=servicePricePresentation({resultState:'priced_candidate',estimatedPrice:null,pricingData:null,deterministicOMF:null,maximumPrice:price});
  assert.equal(shown.title,'Maksimum servis tutarı');
  assert.match(shown.amount,/1\.400/);
  assert.ok(shown.lines.some(l=>l.label==='Parça (en fazla)'));
  assert.ok(shown.lines.some(l=>/aşamaz/.test(l.value)));
  assert.deepEqual(servicePricePresentation({resultState:'pricing_missing',estimatedPrice:null,pricingData:null,deterministicOMF:null,maximumPrice:price}),
    {title:'Fiyat',amount:null,lines:[]});
});

// --- engine integration with a fake catalog repository ---
const candidate=(id)=>({id,candidate_name:id,verification_status:'verified',is_active:true,family_id:'family',official_model_id:null,error_code:'F28'});
const question=(n)=>({id:`q${n}`,question_key:`topic${n}`,question_text:`Cihazınızda ${n}. gözlemi görüyor musunuz?`,
  evidence_group:`group${n}`,customer_observable:true,is_safety_question:false,is_active:true,priority:13-n});
function store(prices){
  const calls={pricing:[],updates:[]};
  return {calls,repo:{
    async resolveDevice(){return {familyId:'family',familyName:'Test Model',officialModelId:null,officialModelName:null};},
    async getCandidates(){return [candidate('c0'),candidate('c1')];},
    async getQuestions(){return [question(1),question(2)];},
    async getEffects(){return [question(1),question(2)].map(q=>({question_id:q.id,candidate_id:'c0',answer_key:'yes',effect:'support'}));},
    async getPricing(id){calls.pricing.push(id);return prices[id]??null;},
    async createSession(){return 'session';},async recordQuestionAsked(){},async deleteAnswer(){},async recordAnswer(){},
    async recordCandidates(){},async updateSession(id,input){calls.updates.push(input);},
  }};
}
const ai={async extractIdentity(){return {brand:'Test',model:'Model',errorCode:'F28'};},
  async classifyAnswer(_q,m){return /hayır/i.test(m)?'no':'yes';},async chooseQuestion({questions}){return questions[0]?.id??null;}};
async function run(prices){
  const saved=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-signing-secret';
  try{
    const {repo,calls}=store(prices);
    let r=await diagnoseBoiler('Test Model F28 arızalı.',[],null,repo,ai);
    r=await diagnoseBoiler('Evet',[],r.stateToken,repo,ai);
    r=await diagnoseBoiler('Evet',[],r.stateToken,repo,ai);
    return {r,calls};
  }finally{if(saved===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=saved;}
}

test('engine prices only when every plausible candidate has a catalog price row',async()=>{
  const {r,calls}=await run({c0:row('p0','c0'),c1:row('p1','c1',{labor_price_max:1800})});
  assert.equal(r.resultState,'priced_candidate');
  assert.equal(r.isReadyForPrice,true);
  assert.equal(r.maximumPrice.totalAmount,2000);
  assert.equal(r.maximumPrice.governingCandidateId,'c1');
  assert.deepEqual(calls.pricing,['c0','c1']);
  assert.match(r.aiText,/kesin teşhis değildir/);
  assert.equal(calls.updates.at(-1).confidenceBasis.maximumPrice.totalAmount,2000);
});

test('a missing runner-up price is reported as a pricing gap, never as an invented amount',async()=>{
  const {r,calls}=await run({c0:row('p0','c0')});
  assert.equal(r.resultState,'pricing_missing');
  assert.equal(r.isReadyForPrice,false);
  assert.equal(r.maximumPrice,null);
  assert.deepEqual(calls.updates.at(-1).confidenceBasis.pricingGap,{status:'pricing_missing',candidateIds:['c1']});
  const state={category:'boiler',lastResponse:{...r,assessmentComplete:true}};
  assert.equal(acceptedMaximumPrice(state),null);
});

test('an onsite-only candidate stops remote pricing with an explicit message',async()=>{
  const {r}=await run({c0:row('p0','c0'),c1:row('p1','c1',{pricing_mode:'onsite_required'})});
  assert.equal(r.resultState,'pricing_missing');
  assert.match(r.aiText,/yalnızca yerinde/);
  assert.equal(r.maximumPrice,null);
});

test('gas smell stops diagnosis before any catalog or pricing access',async()=>{
  const saved=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-signing-secret';
  try{
    const {repo,calls}=store({c0:row('p0','c0'),c1:row('p1','c1')});
    for(const message of ['Test Model F28, gaz kokusu var.','Test Model F28 duman çıkıyor','Kombiden yanık kokusu geliyor']){
      const r=await diagnoseBoiler(message,[],null,repo,ai);
      assert.equal(r.resultState,'safety_stop');assert.equal(r.isReadyForPrice,false);assert.equal(r.maximumPrice,null);
    }
    assert.deepEqual(calls.pricing,[]);
  }finally{if(saved===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=saved;}
});

test('web and customer-app copies of the pricing chain stay byte-identical',()=>{
  for(const f of ['boiler-maximum-price.ts','boiler-diagnosis.ts','service-request-accepted-price.ts','service-presentation.ts','boiler-supabase.ts'])
    assert.equal(readFileSync(new URL('../src/lib/'+f,import.meta.url),'utf8'),
      readFileSync(new URL('../apps/customer/src/lib/'+f,import.meta.url),'utf8'),f);
});

// --- request snapshot, technician summary and admin rows (T152 §11) ---
test('the request snapshot carries the preliminary candidates and price ceiling; technician summary has no customer data',async()=>{
  const saved=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-signing-secret';
  try{
  const {serviceRequestAssessment}=await import('../src/lib/service-request-assessment.ts');
  const {assessmentDetailRows,boilerTechnicianSummary}=await import('../src/lib/service-request-assessment-display.ts');
  const {r}=await run({c0:row('p0','c0'),c1:row('p1','c1',{labor_price_max:1800})});
  const snapshot=serviceRequestAssessment({category:'boiler',boilerStateToken:r.stateToken,lastResponse:{...r,assessmentComplete:true}});
  assert.equal(snapshot.outcome.preliminary,true);
  assert.deepEqual(snapshot.outcome.candidates.map(c=>c.name),['c0','c1']);
  assert.equal(snapshot.outcome.maximumPrice.totalAmount,2000);
  assert.equal(snapshot.outcome.maximumPrice.governingOperation,'İşlem p1');
  const rows=boilerTechnicianSummary(snapshot);
  const labels=rows.map(x=>x.label);
  for(const l of ['Marka','Model','Hata kodu','Teşhis sonucu','Olası arızalar (göreli ağırlık)','Maksimum servis tutarı','Teşhis niteliği'])assert.ok(labels.includes(l),l);
  assert.match(rows.find(x=>x.label==='Maksimum servis tutarı').value,/2\.000 TL/);
  assert.doesNotMatch(JSON.stringify(rows),/adres|telefon|e-posta|customer/i);
  assert.ok(assessmentDetailRows(snapshot).some(x=>x.label==='Maksimum servis tutarı'));
  assert.deepEqual(boilerTechnicianSummary({category:'painting'}),[]);
  assert.deepEqual(boilerTechnicianSummary(null),[]);
  const {r:missing}=await run({c0:row('p0','c0')});
  const gap=serviceRequestAssessment({category:'boiler',boilerStateToken:missing.stateToken,lastResponse:{...missing,assessmentComplete:true}});
  assert.equal(gap.outcome.maximumPrice,null);
  assert.equal(boilerTechnicianSummary(gap).find(x=>x.label==='Teşhis sonucu').value,'Ön teşhis, fiyat kuralı eksik');
  }finally{if(saved===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=saved;}
});

// --- pricing-rule data path (T152 §6: missing rule -> correction proposal, never an invented price) ---
test('pricing builder refuses an empty template and every invalid rule; valid rules become a guarded package',async()=>{
  const {parsePricing,buildPricingSql,HEADER}=await import('../supabase/reference-data/t152-boiler-pricing/build-pricing.mjs');
  const tpl=readFileSync(new URL('../supabase/reference-data/t152-boiler-pricing/pricing-template.csv',import.meta.url),'utf8');
  assert.deepEqual(parsePricing(tpl),[]);
  const h=HEADER.join(',');
  const ok=`${h}\nvaillant:f28:gas_valve,Gaz valfi değişimi,range,500,900,true,Gaz valfi,1500,2400,250,2026-12-01,,Onay: işletme 2026-12-11`;
  const rows=parsePricing(ok);assert.equal(rows.length,1);assert.equal(rows[0].part_price_max,2400);
  const sql=buildPricingSql(rows,{sourceSha:'x'});
  assert.match(sql,/T152_PRICING_REFUSED: target is not the Hosted TEST line/);
  assert.match(sql,/T152_PRICING_CONFLICT/);
  assert.match(sql,/where not exists\(select 1 from public\.boiler_repair_pricing p where p\.candidate_id=c\.id and p\.is_active\)/);
  const bad=[['500','400'],['-1','900'],['abc','900']];
  for(const [min,max] of bad)assert.throws(()=>parsePricing(ok.replace(',500,900,',`,${min},${max},`)),/T152_PRICING_REFUSED/);
  assert.throws(()=>parsePricing(ok.replace(',range,',',guess,')),/pricing_mode/);
  assert.throws(()=>parsePricing(ok.replace(',1500,2400,',',,,')),/part_required needs part_price_max/);
  assert.throws(()=>parsePricing(ok.replace('Onay: işletme 2026-12-11','')),/source_note/);
  assert.throws(()=>parsePricing(ok+'\n'+ok.split('\n')[1]),/duplicate candidate_key/);
  assert.throws(()=>parsePricing(ok.replace('candidate_key','key')),/header/);
  assert.throws(()=>parsePricing(ok.replace(',500,900,true,Gaz valfi,1500,2400,250,',',,,false,,,,,')),/labor_price_max is required/);
});
