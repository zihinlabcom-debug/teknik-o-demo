import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serviceNames, serviceId, serviceAvailable, fieldsFor, missingFields, quantitiesValid, upholsteryProducts, carpetProducts, homeExtras, toggleExtra, canSchedule, serviceDate, validSchedule, previewRequest, mayShowCancel, isServiceRoute } from '../apps/customer/src/service-flow-presentation.ts';
import { previewAllowed, catalog } from '../apps/customer/src/model.ts';
const web = name => readFileSync(new URL('../../apps/customer/src/' + name, import.meta.url), 'utf8');
const source = name => readFileSync(new URL('../apps/customer/src/' + name, import.meta.url), 'utf8');
test('Only the five real category IDs and actual available catalog entries open services', () => {
  assert.deepEqual(Object.keys(serviceNames), ['boiler','painting','cleaning','sofa_cleaning','carpet_cleaning']);
  for(const value of ['moving','electrical','__proto__',undefined,['painting']]){assert.equal(serviceId(value),null);assert.equal(serviceAvailable(value,[]),false)}
  assert.equal(serviceAvailable('painting',[{id:'painting',name:'Boya',available:false}]),false);
  assert.equal(serviceAvailable('painting',[{id:'painting',name:'Boya',available:true}]),true);
  for(const c of catalog)assert.equal(serviceAvailable(c.id,[]),false);
  assert.equal(isServiceRoute('profile'),false);assert.equal(isServiceRoute('soon'),true);
});
test('Upholstery and carpet product identity, order and units match web without copying prices', () => {
  for(const [products,file] of [[upholsteryProducts,'lib/cleaning-upholstery.ts'],[carpetProducts,'lib/cleaning-carpet.ts']]){
    const block=web(file).split('] as const;')[0];
    const keys=[...block.matchAll(/key:\s*'([^']+)'/g)].map(m=>m[1]);assert.deepEqual(products.map(p=>p.key),keys);
    for(const p of products){assert(block.includes(p.label));assert.equal('price' in p,false);if('unit' in p)assert.match(block,new RegExp("key:\\s*'"+p.key+"'[^\\n]+unit:\\s*'"+p.unit+"'"));}
  }
  assert.equal(homeExtras.length,10);for(const label of homeExtras)assert(web('lib/cleaning-home.ts').includes(label));
});
test('Painting preserves conditional surfaces, repairs, paint compatibility and manual color inputs', () => {
  const draft={scope:'Komple ev',area:'100',rooms:'3',furnished:'Boş',heightMode:'Standart — 2,50 m',surfaces:'Duvarlar ve tavan',surface:'Yeni sıvalı',repair:'Yok',oldTone:'Açık',newTone:'Koyu',paint:'Silikonlu mat',brand:'DYO',color:'0142'};
  assert.deepEqual(missingFields(fieldsFor('painting',draft),draft),[]);
  assert(missingFields(fieldsFor('painting',{...draft,paint:'Sentetik parlak'}),{...draft,paint:'Sentetik parlak'}).includes('Boya türü'));
  assert(missingFields(fieldsFor('painting',draft),{...draft,area:'0'}).includes('Net alan (m²)'));
  assert(fieldsFor('painting',{...draft,repair:'Geniş alan macun düzeltmesi var'}).some(f=>f.key==='putty'));
  assert(!fieldsFor('painting',{...draft,repair:'Ciddi sıva / derin hasar var'}).some(f=>f.key==='paint'));
  assert(!fieldsFor('painting',{surfaces:'Yalnız tavan'}).some(f=>f.key==='surface'));
  assert(web('components/painting-service-configurator.tsx').includes("selection.serviceType!=='Duvar Boyama'"));
});
test('Home and apartment cleaning keep independent fields and real extras rules', () => {
  const home=fieldsFor('cleaning',{}),apartment=fieldsFor('cleaning',{},'Apartman Temizliği');
  assert(home.some(f=>f.key==='pet'));assert(home.some(f=>f.key==='equipment'));assert(!apartment.some(f=>f.key==='pet'));
  assert(apartment.some(f=>f.key==='floors'));assert.deepEqual(apartment.find(f=>f.key==='glass').options.map(o=>o.label),['Cam yok','Normal cam','Full cam']);
  assert.equal(toggleExtra('Fırın','Yok'),'Yok');assert.equal(toggleExtra('Yok','Fırın'),'Fırın');assert.equal(toggleExtra('Fırın','Fırın'),'');
  assert(fieldsFor('cleaning',{extras:'Oda dolabı'}).some(f=>f.key==='closets'));
  assert(missingFields(home,{extras:'Yok|Fırın'}).includes('Ek işler'));
});
test('Upholstery quantities and per-carpet measures reject incomplete, negative or unknown products', () => {
  assert.equal(quantitiesValid('sofa_cleaning',{armchair:1},{}),true);
  assert.equal(quantitiesValid('sofa_cleaning',{armchair:101},{}),false);
  assert.equal(quantitiesValid('sofa_cleaning',{fake:1},{}),false);
  assert.equal(quantitiesValid('carpet_cleaning',{machine:2},{machine_0:'4'}),false);
  assert.equal(quantitiesValid('carpet_cleaning',{machine:2},{machine_0:'4',machine_1:'2,5'}),true);
  assert.equal(quantitiesValid('carpet_cleaning',{fiber_duvet:1},{}),true);
});
test('Scheduling mirrors server category and Istanbul tomorrow through day-seven constraints', () => {
  const now=new Date('2026-11-04T22:30:00Z');assert.equal(serviceDate(1,now),'2026-11-06');
  assert.equal(canSchedule('boiler'),false);
  assert.equal(validSchedule('boiler','scheduled','2026-11-06',now),false);
  assert.equal(validSchedule('painting','scheduled','2026-11-06',now),true);
  assert.equal(validSchedule('painting','scheduled','2026-11-12',now),true);
  for(const date of ['2026-11-05','2026-11-13','bad',''])assert.equal(validSchedule('painting','scheduled',date,now),false);
  assert.equal(validSchedule('painting','immediate','',now),true);assert.equal(validSchedule('painting','immediate','2026-11-06',now),false);
  assert(web('lib/operation-server.ts').includes("['painting','cleaning','sofa_cleaning','carpet_cleaning']"));
});
test('Synthetic states require trusted preview; running/completed/cancelled requests never show cancellation', () => {
  for(const state of ['searching','assigned','in_progress','completed','cancelled']){
    assert.equal(previewRequest(false,state,'painting'),null);
    assert.equal(previewRequest(previewAllowed(false,'true'),state,'painting'),null);
    const req=previewRequest(true,state,'painting');assert(req);assert.equal(mayShowCancel(req),['searching','assigned'].includes(state));
    assert.equal(mayShowCancel({...req,cancellation:{verified:false,allowed:true}}),false);
  }
  assert.equal(previewRequest(true,'fake','painting'),null);assert.equal(previewRequest(true,'completed','moving'),null);
});
test('UI reuses guarded session transport and gates request creation on signed quote, address and schedule', () => {
  const ui=source('service-flow-screen.tsx'),presentation=source('service-flow-presentation.ts');
  assert.doesNotMatch(ui+presentation,/\bfetch\s*\(|axios|createClient|signInWith|signUp\s*\(|localStorage|SecureStore|18900|18\.900/);
  assert.match(ui,/if \(!preview \|\| !id\)/);assert.match(ui,/disabled=\{!quoteValid\|\|creating\|\|uncertain\|\|!defaultAddress\|\|!validSchedule/);assert.match(ui,/await data\.createRequest\(intent\.body/);assert.match(ui,/data\.creationStatus\(intent\.body\.conversationToken/);assert.match(ui,/label="Bildirim Al" icon="bell" disabled/);
  assert.match(ui,/Maks\. Ödeyeceğiniz Fiyat/);assert.match(ui,/Henüz hesaplanmadı/);
  assert(!ui.includes('Ödeme/Fatura'));assert(!ui.includes('Usta ile İletişim'));
});
