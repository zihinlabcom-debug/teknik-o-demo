// T146 scenario catalogue. Every scenario declares a hard provider-call budget, a plan
// (shown in dry-run) and a run function. A run returns one or more results:
// {id, verdict: PASS|FAIL|BLOCKED|NOT RUN, level, evidence, note}.
// level: 'provider' (real Sandbox call evidence), 'simulated' (local fake Sandbox),
//        'server' (product server layer, no provider involved), 'none'.
import {CARDS} from './flows.mjs';
import {snapshot,integrity} from './evidence.mjs';

const ok=(cond,msg,fails)=>{if(!cond)fails.push(msg);};
const verdict=fails=>fails.length?'FAIL':'PASS';
const one=(o,op)=>o.ops.filter(x=>x.operation===op);
const errText=e=>String(e?.code??e?.message??e).slice(0,160);
async function expectRejected(fn){try{await fn();return {rejected:false};}catch(e){return {rejected:true,code:e?.code??null,status:e?.statusCode??e?.status??null,message:String(e?.message??'').slice(0,120)};}}

export const SCENARIOS=[
 {id:'T01',group:1,title:'Hizmet talebi ve iyzico payment intent',budget:{},
  plan:['Test müşterisi (is_test) ile create_iyzico_payment_pending_service_request_v3','Intent: provider=iyzico, environment=sandbox, pending_authorization, tutar=T146_AMOUNT'],
  async run(S){const r=await S.flows.createRequest('T01');const s=await snapshot(S.db(),r.requestId);const f=[];
   const i=s.intents.find(x=>x.purpose==='initial');ok(i,'initial_intent_missing',f);
   ok(i?.provider==='iyzico'&&i?.environment==='sandbox','intent_provider_env',f);ok(i?.status==='pending_authorization','intent_status',f);
   ok(Number(i?.amount)===Number(S.amount),'intent_amount',f);ok(s.ops.length===0&&s.ledger.length===0,'no_money_before_payment',f);
   return [{id:'T01',verdict:verdict(f),level:'server',evidence:{requestId:r.requestId,intent:i,fails:f},
     note:'Talep, ürün DB RPC yolu ile oluşturuldu; imzalı AI değerlendirme belirteci (createCustomerServiceRequest) kapsam dışı.'}];}},

 {id:'T02',group:1,title:'Başarılı PRE_AUTH',budget:{'/payment/preauth':1},
  plan:['T01 akışı','authorizeIyzicoSandboxIntent (resmi Sandbox kartı 5170…0004)','İmzalı PRE_AUTH, intent authorized, tek operasyon, dağıtım başladı'],
  async run(S){const r=await S.flows.createRequest('T02');const out=await S.flows.authorize(r.intentId,CARDS.success);
   const s=await snapshot(S.db(),r.requestId);const f=[];const a=one(s,'authorize');
   ok(out.result.outcome==='succeeded',`outcome:${out.result.outcome}:${out.result.errorCode??''}`,f);ok(out.coreApplied===true,'core_not_applied',f);
   ok(a.length===1&&a[0].state==='succeeded','authorize_op_state',f);ok(a[0]?.signature_verified===true,'signature_not_verified',f);
   ok(a[0]?.provider_phase==='PRE_AUTH','phase',f);ok(Number(a[0]?.amount)===Number(S.amount),'op_amount',f);
   ok(s.intents.find(x=>x.purpose==='initial')?.status==='authorized','intent_not_authorized',f);
   ok(integrity(s).length===0,`integrity:${integrity(s).join(',')}`,f);
   S.shared.t02={...r,snapshot:s};
   return [{id:'T02',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,outcome:out.result,distributionStarted:out.distributionStarted,op:a[0],intent:s.intents,fails:f}}];}},

 {id:'T03',group:1,title:'Reddedilen kart',budget:{'/payment/preauth':1,'/payment/detail':1},
  plan:['Yeni talep','Red kartı 4111…1129 ile tek PRE_AUTH','Sonuç başarı sayılmamalı; unknown ise tek retrieve ile mutabakat'],
  async run(S){const r=await S.flows.createRequest('T03');const out=await S.flows.authorize(r.intentId,CARDS.decline);
   let rec=null;if(out.result.outcome==='unknown')rec=await S.flows.reconcile(r.intentId).catch(e=>({error:errText(e)}));
   const s=await snapshot(S.db(),r.requestId);const f=[];const i=s.intents.find(x=>x.purpose==='initial');
   ok(out.result.outcome!=='succeeded','decline_counted_as_success',f);ok(i?.status!=='authorized','intent_authorized_after_decline',f);
   ok(s.ledger.length===0,'ledger_written_for_decline',f);ok(one(s,'authorize').length===1,'authorize_op_count',f);
   S.shared.failed=[...(S.shared.failed??[]),r.requestId];
   return [{id:'T03',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,outcome:out.result,reconcile:rec?.result??rec,intentStatus:i?.status,issues:s.issues,fails:f},
     note:out.result.outcome==='unknown'?'Ürün, imzasız iyzico failure yanıtını "unknown" olarak saklıyor (iyzico-adapter.ts:132-139); red kesinleşmesi mutabakata bağlı.':undefined}];}},

 {id:'T04',group:1,title:'Aynı ödemenin tekrar gönderilmesi',budget:{'/payment/preauth':1},
  plan:['Yeni talep + başarılı PRE_AUTH','Aynı intent için ikinci authorize','Sağlayıcıya ikinci istek gitmemeli, tek operasyon'],
  async run(S){const r=await S.flows.createRequest('T04');await S.flows.authorize(r.intentId,CARDS.success);const before=S.calls();
   const second=await S.flows.authorize(r.intentId,CARDS.success).then(x=>({outcome:x.result.outcome}),e=>({rejected:errText(e)}));
   const s=await snapshot(S.db(),r.requestId);const f=[];
   ok(S.calls()===before,'second_provider_call',f);ok(one(s,'authorize').length===1,'duplicate_authorize_op',f);
   ok(s.intents.find(x=>x.purpose==='initial')?.status==='authorized','intent_status',f);
   return [{id:'T04',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,second,providerCallsAfterFirst:S.calls()-before,fails:f}}];}},

 {id:'T05',group:1,title:'Eşzamanlı ödeme istekleri',budget:{'/payment/preauth':2},
  plan:['Yeni talep','Aynı intent için 2 paralel authorize (bütçe en fazla 2)','En fazla 1 başarılı operasyon, mükerrer tahsilat yok'],
  async run(S){const r=await S.flows.createRequest('T05');const before=S.calls();
   const res=await Promise.allSettled([S.flows.authorize(r.intentId,CARDS.success),S.flows.authorize(r.intentId,CARDS.success)]);
   const s=await snapshot(S.db(),r.requestId);const f=[];const ok1=one(s,'authorize').filter(o=>o.state==='succeeded');
   ok(ok1.length<=1,'more_than_one_success',f);ok(S.calls()-before<=1,`provider_calls:${S.calls()-before}`,f);ok(integrity(s).length===0,'integrity',f);
   return [{id:'T05',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,providerCalls:S.calls()-before,
     results:res.map(x=>x.status==='fulfilled'?x.value.result.outcome:errText(x.reason)),succeededOps:ok1.length,fails:f},
     note:'Aktör bağlamı süreç genelinde tek; iki istek aynı test müşterisiyle.'}];}},

 {id:'T06',group:2,title:'Timeout',budget:{'/payment/preauth':1,'/payment/detail':1},
  plan:['Yeni talep','IYZICO_TIMEOUT_MS=100 ile tek PRE_AUTH','Sonuç unknown olarak saklanmalı, otomatik tekrar yok','Zaman aşımı geri alınır, tek retrieve ile mutabakat (T07)'],
  async run(S){const r=await S.flows.createRequest('T06');const prev=process.env.IYZICO_TIMEOUT_MS;process.env.IYZICO_TIMEOUT_MS='100';
   if(S.fake)S.fake.control.delayNext={path:'/payment/preauth',ms:400};
   let out;try{out=await S.flows.authorize(r.intentId,CARDS.success);}finally{if(prev===undefined)delete process.env.IYZICO_TIMEOUT_MS;else process.env.IYZICO_TIMEOUT_MS=prev;}
   const mid=await snapshot(S.db(),r.requestId);const f=[];
   const timedOut=out.result.outcome==='unknown';
   if(!timedOut)return [{id:'T06',verdict:'BLOCKED',level:S.level,evidence:{outcome:out.result},note:'Sağlayıcı 100 ms içinde yanıt verdi; timeout tetiklenemedi.'},
     {id:'T07',verdict:'NOT RUN',level:'none',note:'T06 belirsiz sonuç üretmedi.'}];
   ok(one(mid,'authorize').length===1&&one(mid,'authorize')[0].state==='unknown','unknown_not_stored',f);
   ok(S.callsOn('/payment/preauth')===1,'retry_sent',f);
   const before=S.calls();const rec=await S.flows.reconcile(r.intentId).catch(e=>({error:errText(e)}));
   const end=await snapshot(S.db(),r.requestId);const g=[];
   ok(S.calls()-before===1,'reconcile_call_count',g);ok(S.callsOn('/payment/preauth')===1,'reconcile_sent_new_payment',g);
   const st=end.intents.find(x=>x.purpose==='initial')?.status;
   ok(['authorized','authorization_failed','requires_review'].includes(st),`intent_status:${st}`,g);ok(integrity(end).length===0,'integrity',g);
   S.shared.failed=[...(S.shared.failed??[]),r.requestId];
   return [{id:'T06',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,outcome:out.result,op:one(mid,'authorize')[0],issues:mid.issues,fails:f}},
    {id:'T07',verdict:verdict(g),level:S.level,evidence:{reconcile:rec?.result??rec,intentStatus:st,ops:end.ops.map(o=>[o.operation,o.state]),issues:end.issues,fails:g},
     note:st==='requires_review'?'Mutabakat sonucu kesinleştiremedi; manuel inceleme kaldı.':undefined}];}},

 {id:'T08',group:3,title:'Ek maliyet: onay, tahsilat, tekrar (T08–T10)',budget:{'/payment/preauth':1,'/payment/postauth':1,'/payment/auth':1},
  plan:['Talep + PRE_AUTH + usta ataması + randevu','Usta ek maliyet, admin onayı','Müşteri kararı öncesi /payment/auth çağrısı olmamalı (T08)','Müşteri onayı → tick (ilk provizyon kapatma) → ek intent AUTH (T09)','Ek intent ikinci authorize: yeni çağrı yok (T10)'],
  async run(S){const extra=Number(S.additionalAmount);const r=await S.flows.createRequest('T08');await S.flows.authorize(r.intentId,CARDS.success);
   const {jobId,technicianId}=await S.flows.assignAndStart(r.requestId);
   const cost=await S.flows.additionalCost(jobId,technicianId,extra);
   const pre=await snapshot(S.db(),r.requestId);const f8=[];
   ok(S.callsOn('/payment/auth')===0,'charge_before_customer_approval',f8);ok(!pre.intents.some(i=>i.purpose==='additional'&&['captured','authorized'].includes(i.status)),'additional_paid_early',f8);
   await S.flows.customerDecideCost(cost.costId,cost.version,true);
   const tick=await S.flows.tick();
   const mid=await snapshot(S.db(),r.requestId);const add=mid.intents.find(i=>i.purpose==='additional');const f9=[];
   if(!add)return [{id:'T08',verdict:verdict(f8),level:S.level,evidence:{pre:pre.cases,fails:f8}},
     {id:'T09',verdict:'FAIL',level:S.level,evidence:{tick,cases:mid.cases,intents:mid.intents},note:'Ek ödeme niyeti oluşmadı.'},{id:'T10',verdict:'NOT RUN',level:'none'}];
   const {data:full}=await S.db().from('finance_payment_intents').select('id').eq('service_request_id',r.requestId).eq('purpose','additional');
   const addId=full?.[0]?.id;const caseState=mid.cases[0]?.state;
   if(caseState!=='awaiting_additional_payment')return [{id:'T08',verdict:verdict(f8),level:'server',evidence:{costId:cost.costId,casesBeforeDecision:pre.cases,fails:f8}},
     {id:'T09',verdict:'FAIL',level:S.level,evidence:{tick,cases:mid.cases,intents:mid.intents,ops:mid.ops.map(o=>[o.operation,o.state,o.error_code]),fin:mid.fin},note:`Ek ödeme açılmadı: vaka durumu ${caseState}`},{id:'T10',verdict:'NOT RUN',level:'none'}];
   const charge=await S.flows.authorize(addId,CARDS.success);
   const end=await snapshot(S.db(),r.requestId);const dc=one(end,'direct_charge');
   ok(charge.result.outcome==='succeeded',`direct_charge_outcome:${charge.result.outcome}`,f9);ok(dc.length===1&&dc[0].signature_verified===true&&dc[0].provider_phase==='AUTH','direct_charge_op',f9);
   ok(Number(dc[0]?.amount)===extra,`direct_charge_amount:${dc[0]?.amount}`,f9);ok(integrity(end).length===0,`integrity:${integrity(end)}`,f9);
   const before=S.calls();const again=await S.flows.authorize(addId,CARDS.success).then(x=>x.result.outcome,e=>errText(e));
   const f10=[];ok(S.calls()===before,'second_direct_charge_call',f10);ok(one(await snapshot(S.db(),r.requestId),'direct_charge').length===1,'duplicate_direct_charge',f10);
   S.shared.additional={requestId:r.requestId,jobId,technicianId};
   return [{id:'T08',verdict:verdict(f8),level:'server',evidence:{costId:cost.costId,casesBeforeDecision:pre.cases,authCallsBefore:0,fails:f8}},
    {id:'T09',verdict:verdict(f9),level:S.level,evidence:{tick,case:end.cases,op:dc[0],captureInitial:one(end,'capture'),fails:f9}},
    {id:'T10',verdict:verdict(f10),level:S.level,evidence:{secondAttempt:again,fails:f10}}];}},

 {id:'T08R',group:3,title:'Ek maliyet reddi + admin void → T142 ilk provizyon iptali',budget:{"/payment/preauth":1,"/payment/cancel":1},
  plan:['Talep + PRE_AUTH + atama + randevu','Usta ek maliyet, admin onayı, müşteri REDDİ','Admin kararı: void (t142_admin_decide_rejected_cost)','tick → T142 finans aksiyonu: tek sağlayıcı çağrısı, rezervasyon uyuşmazlığı yok'],
  async run(S){const r=await S.flows.createRequest('T08R');await S.flows.authorize(r.intentId,CARDS.success);
   const {jobId,technicianId}=await S.flows.assignAndStart(r.requestId);const cost=await S.flows.additionalCost(jobId,technicianId,Number(S.additionalAmount));
   await S.flows.customerDecideCost(cost.costId,cost.version,false);
   const adm=await S.flows.adminDecideRejected(cost.costId,'void',null).catch(e=>({error:errText(e)}));
   const before=S.calls();const tick=await S.flows.tick();
   const s=await snapshot(S.db(),r.requestId);const f=[];const op=one(s,'cancel');
   ok(!adm.error,`admin_decision:${adm.error}`,f);ok(S.callsOn('/payment/cancel')===1,`provider_calls:${S.calls()-before}`,f);ok(op.length===1,'cancel_op_missing',f);
   ok(one(s,'direct_charge').length===0,'additional_charged_on_reject',f);ok(tick.errors===0,'tick_errors',f);
   ok(!(globalThis.__t146.bridgeLog??[]).some(l=>String(l.error??'').includes('reservation mismatch')),'reservation_mismatch',f);
   ok(['unknown','succeeded'].includes(op[0]?.state),`cancel_state:${op[0]?.state}`,f);ok(one(s,'capture').length===0,'captured_on_void',f);
   ok(integrity(s).length===0,`integrity:${integrity(s)}`,f);
   return [{id:'T08R',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,admin:adm,tick,providerCallsInTick:S.calls()-before,cases:s.cases,ops:s.ops.map(o=>[o.operation,o.state,o.amount,o.error_code]),intents:s.intents.map(i=>[i.purpose,i.status,i.captured_amount]),ledger:s.ledger.length,fails:f},
     note:'İmzasız cancel yanıtı (B4) nedeniyle iptal unknown/mutabakat bekleyebilir; senaryo zincirin sağlayıcıya ulaştığını ölçer.'}];}},

 {id:'T08P',group:3,title:'Ek maliyet reddi + admin kısmi tahsilat → T142 captureDecision',budget:{"/payment/preauth":1,"/payment/postauth":1},
  plan:['Talep + PRE_AUTH + atama + randevu','Usta ek maliyet, admin onayı, müşteri REDDİ','Admin kararı: partial_capture (t142_admin_decide_rejected_cost)','tick → T142 finans aksiyonu: tek sağlayıcı çağrısı, rezervasyon uyuşmazlığı yok'],
  async run(S){const r=await S.flows.createRequest('T08P');await S.flows.authorize(r.intentId,CARDS.success);
   const {jobId,technicianId}=await S.flows.assignAndStart(r.requestId);const cost=await S.flows.additionalCost(jobId,technicianId,Number(S.additionalAmount));
   await S.flows.customerDecideCost(cost.costId,cost.version,false);
   const adm=await S.flows.adminDecideRejected(cost.costId,'partial_capture',S.partialAmount).catch(e=>({error:errText(e)}));
   const before=S.calls();const tick=await S.flows.tick();
   const s=await snapshot(S.db(),r.requestId);const f=[];const op=one(s,'capture');
   ok(!adm.error,`admin_decision:${adm.error}`,f);ok(S.callsOn('/payment/postauth')===1,`provider_calls:${S.calls()-before}`,f);ok(op.length===1,'capture_op_missing',f);
   ok(one(s,'direct_charge').length===0,'additional_charged_on_reject',f);ok(tick.errors===0,'tick_errors',f);
   ok(!(globalThis.__t146.bridgeLog??[]).some(l=>String(l.error??'').includes('reservation mismatch')),'reservation_mismatch',f);
   ok(op[0]?.state==='succeeded'&&op[0]?.signature_verified===true&&Number(op[0]?.amount)===Number(S.partialAmount),`partial_capture:${op[0]?.state}/${op[0]?.amount}`,f);
   ok(integrity(s).length===0,`integrity:${integrity(s)}`,f);
   return [{id:'T08P',verdict:verdict(f),level:S.level,evidence:{requestId:r.requestId,admin:adm,tick,providerCallsInTick:S.calls()-before,cases:s.cases,ops:s.ops.map(o=>[o.operation,o.state,o.amount,o.error_code]),intents:s.intents.map(i=>[i.purpose,i.status,i.captured_amount]),ledger:s.ledger.length,fails:f}}];}},

 {id:'T11',group:4,title:'Sonuçlandırma, POST_AUTH, tekrar (T11–T13) + T19 dağıtım',budget:{'/payment/preauth':1,'/payment/postauth':1},
  plan:['Talep + PRE_AUTH + atama + başlat/tamamla','Müşteri "evet" → processRequestFinalization (T11)','POST_AUTH tutar = toplam (T12)','processRequestFinalization tekrar: yeni çağrı yok (T13)','Dağıtım simülasyonu usta/platform payları (T19)'],
  async run(S){const r=await S.flows.createRequest('T11');await S.flows.authorize(r.intentId,CARDS.success);
   const {jobId,technicianId}=await S.flows.assignAndStart(r.requestId);const done=await S.flows.startAndComplete(jobId,technicianId);
   const out=await S.flows.customerYes(r.requestId,jobId);const s=await snapshot(S.db(),r.requestId);
   const f11=[],f12=[],f13=[],f19=[];const fin=s.fin[0];const cap=one(s,'capture');
   ok(fin&&fin.state==='verified',`finalization:${fin?.state}:${fin?.last_error_code??''}`,f11);
   ok(cap.length===1&&cap[0].state==='succeeded'&&cap[0].signature_verified===true&&cap[0].provider_phase==='POST_AUTH','capture_op',f12);
   ok(Number(cap[0]?.amount)===Number(S.amount),`capture_amount:${cap[0]?.amount}`,f12);
   ok(s.intents.find(i=>i.purpose==='initial')?.status==='captured','intent_not_captured',f12);ok(integrity(s).length===0,`integrity:${integrity(s)}`,f12);
   const before=S.calls();const again=await S.flows.processFinalization(r.requestId);const s2=await snapshot(S.db(),r.requestId);
   ok(S.calls()===before,'second_postauth_call',f13);ok(one(s2,'capture').length===1,'duplicate_capture_op',f13);ok(s2.ledger.length===s.ledger.length,'ledger_changed_on_replay',f13);
   const sim=s.sim[0];ok(sim,'distribution_simulation_missing',f19);
   if(sim){ok(sim.total_minor===Math.round(Number(S.amount)*100),'sim_total',f19);ok(sim.technician_minor+sim.platform_minor===sim.total_minor,'sim_sum',f19);
     ok(sim.technician_minor===Math.round(sim.total_minor*0.7),`split_not_70_30:${sim.technician_minor}/${sim.platform_minor}`,f19);}
   S.shared.captured={requestId:r.requestId,intentId:r.intentId,jobId,technicianId};
   const view=await S.flows.customerState(r.requestId).then(v=>({finalization:v.finalization?.state??null,jobStatus:v.jobStatus}),e=>({error:errText(e)}));
   return [{id:'T11',verdict:verdict(f11),level:'server',evidence:{requestId:r.requestId,completion:done?.completion??done,finalization:fin,customerView:view,fails:f11}},
    {id:'T12',verdict:verdict(f12),level:S.level,evidence:{op:cap[0],ledger:s.ledger,tx:s.tx,fails:f12}},
    {id:'T13',verdict:verdict(f13),level:S.level,evidence:{replay:again,fails:f13}},
    {id:'T19',verdict:verdict(f19),level:'server',evidence:{simulation:sim,fails:f19},note:'Beklenen kural T145 kanıtındaki 70/30 dağıtımdır.'}];}},

 {id:'T14',group:5,title:'Ücretsiz iptal ve tekrar iptal (T14–T15)',budget:{'/payment/preauth':1,'/payment/cancel':1,'/payment/detail':2},
  plan:['Talep + PRE_AUTH (atama yok)','cancelIyzicoSandboxAuthorization (ücretsiz politika)','Cancel imzasız → unknown beklenir → tek retrieve mutabakatı','İkinci iptal ve iptal sonrası authorize: sağlayıcı çağrısı yok (T15)'],
  async run(S){const r=await S.flows.createRequest('T14');await S.flows.authorize(r.intentId,CARDS.success);
   const c=await S.flows.cancel(r.intentId).then(x=>({ok:true,state:x?.state?.finalization??x?.finalization??null}),e=>({error:errText(e)}));
   let s=await snapshot(S.db(),r.requestId);let rec=null;
   if(one(s,'cancel').some(o=>o.state==='unknown')){rec=await S.flows.processFinalization(r.requestId).catch(e=>({error:errText(e)}));s=await snapshot(S.db(),r.requestId);}
   const f14=[];const st=s.intents.find(i=>i.purpose==='initial')?.status;
   ok(!c.error,`cancel_error:${c.error}`,f14);ok(one(s,'cancel').length===1,'cancel_op_count',f14);ok(one(s,'capture').length===0,'captured_on_cancel',f14);
   ok(['voided','cancelled','requires_review'].includes(st),`intent_status:${st}`,f14);
   const before=S.calls();const again=await expectRejected(()=>S.flows.cancel(r.intentId));const pay=await S.flows.authorize(r.intentId,CARDS.success).then(x=>x.result.outcome,e=>errText(e));
   const s2=await snapshot(S.db(),r.requestId);const f15=[];
   ok(S.callsOn('/payment/preauth')===1,'payment_after_cancel',f15);ok(S.calls()-before===0,`provider_calls_after_cancel:${S.calls()-before}`,f15);
   ok(one(s2,'capture').length===0&&!['captured','authorized'].includes(s2.intents.find(i=>i.purpose==='initial')?.status),'cancel_turned_into_payment',f15);
   return [{id:'T14',verdict:verdict(f14),level:S.level,evidence:{requestId:r.requestId,cancel:c,ops:s.ops.map(o=>[o.operation,o.state,o.error_code]),intentStatus:st,fin:s.fin,followUp:rec,fails:f14},
     note:st==='requires_review'?'İptal sağlayıcıda kesinleştirilemedi (imzasız cancel yanıtı).':undefined},
    {id:'T15',verdict:verdict(f15),level:S.level,evidence:{secondCancel:again,authorizeAfterCancel:pay,fails:f15}}];}},

 {id:'T16',group:5,title:'İade (yaşam döngüsü) ve tekrar iade (T16–T17)',budget:{'/payment/preauth':1,'/payment/postauth':2,'/payment/auth':1,'/payment/refund':2,'/payment/detail':2},
  plan:['Talep + PRE_AUTH + atama + randevu','Ek maliyet onayı → tick: ilk provizyon kapatma (POST_AUTH) → ek ödeme (AUTH): iki tahsil edilmiş intent','Müşteri iptali (t100_customer_cancel) → T100/T103 sonuçlandırma: finance_iyzico_refund_context + /payment/refund (T16)','Sonuçlandırma ve tick tekrarı: yeni iade çağrısı yok (T17)'],
  async run(S){const extra=Number(S.additionalAmount);const r=await S.flows.createRequest('T16');await S.flows.authorize(r.intentId,CARDS.success);
   const {jobId,technicianId}=await S.flows.assignAndStart(r.requestId);const cost=await S.flows.additionalCost(jobId,technicianId,extra);
   await S.flows.customerDecideCost(cost.costId,cost.version,true);const tick=await S.flows.tick();
   const {data:add}=await S.db().from('finance_payment_intents').select('id').eq('service_request_id',r.requestId).eq('purpose','additional');
   const charge=add?.[0]?await S.flows.authorize(add[0].id,CARDS.success).then(x=>x.result.outcome,e=>errText(e)):'no_additional_intent';
   const pre=await snapshot(S.db(),r.requestId);const captured=pre.intents.reduce((a,i)=>a+Number(i.captured_amount??0),0);
   if(captured<=0)return [{id:'T16',verdict:'BLOCKED',level:S.level,evidence:{requestId:r.requestId,tick,charge,intents:pre.intents,cases:pre.cases},note:'Tahsil edilmiş tutar oluşmadı; iade öncesi koşul sağlanamadı.'},{id:'T17',verdict:'NOT RUN',level:'none'}];
   const view=await S.flows.customerState(r.requestId);const policy=view.policy;
   if(policy?.action!=='cancel')return [{id:'T16',verdict:'BLOCKED',level:S.level,evidence:{requestId:r.requestId,policy,captured},note:`Müşteri iptal politikası "${policy?.action}"; doğrudan iptal mümkün değil.`},{id:'T17',verdict:'NOT RUN',level:'none'}];
   const before=S.calls();let path='customer_cancel';let cancel=await S.flows.customerCancel(r.requestId,policy.version).then(()=>'ok',e=>errText(e));
   if(cancel!=='ok'){const direct=cancel;path='review→complaint→admin_refund';cancel=await S.flows.refundViaReview(r.requestId,jobId).then(()=>'ok',e=>errText(e));cancel=cancel==='ok'?'ok':`${direct} / ${cancel}`;}
   if(cancel!=='ok'){const prev=cancel;path='completion_no→complaint→admin_refund';cancel=await S.flows.refundViaComplaint(r.requestId,jobId,technicianId).then(()=>'ok',e=>errText(e));cancel=cancel==='ok'?'ok':`${prev} / ${cancel}`;}
   const s=await snapshot(S.db(),r.requestId);const f16=[];const rf=one(s,'refund');const fee=path==='customer_cancel'?Number(policy.feeMinor??0)/100:0;
   const refunded=s.intents.reduce((a,i)=>a+Number(i.refunded_amount??0),0);
   ok(cancel==='ok',`refund_path:${cancel}`,f16);ok(rf.length>=1,'refund_op_missing',f16);
   ok(rf.every(o=>o.state==='succeeded'&&o.signature_verified===true),`refund_ops:${JSON.stringify(rf.map(o=>[o.state,o.signature_verified,o.error_code]))}`,f16);
   ok(Math.abs(refunded-(captured-fee))<0.005,`refunded:${refunded} expected:${captured-fee}`,f16);
   ok(S.callsOn('/payment/refund')===rf.length,'refund_call_count',f16);
   ok(s.fin.length>0&&s.fin.every(x=>x.action==='refund'&&x.state==='verified'),`finalization:${s.fin.map(x=>x.action+'/'+x.state).join(',')||'none'}`,f16);
   ok(s.jobs.length>0&&s.jobs.every(j=>j.status==='cancelled'),`job:${s.jobs.map(j=>j.status).join(',')}`,f16);ok(s.request==='cancelled',`request:${s.request}`,f16);
   ok(s.parts.length>0&&s.parts.every(p=>p.state==='verified'),`parts:${s.parts.map(p=>p.operation+'/'+p.state).join(',')}`,f16);ok(integrity(s).length===0,`integrity:${integrity(s)}`,f16);
   const before17=S.calls();const replay=await S.flows.processFinalization(r.requestId).then(x=>x?.state??x,e=>errText(e));const tick2=await S.flows.tick();
   const again=await S.flows.refund(r.intentId).then(x=>x.result.outcome,e=>errText(e));
   const s2=await snapshot(S.db(),r.requestId);const f17=[];
   ok(S.calls()===before17,`provider_calls_after_refund:${S.calls()-before17}`,f17);ok(one(s2,'refund').length===rf.length,'duplicate_refund_op',f17);
   ok(s2.intents.reduce((a,i)=>a+Number(i.refunded_amount??0),0)===refunded,'refunded_amount_changed',f17);ok(s2.ledger.length===s.ledger.length,'ledger_changed',f17);
   return [{id:'T16',verdict:verdict(f16),level:S.level,evidence:{requestId:r.requestId,tick,additionalCharge:charge,policy:{action:policy.action,feeMinor:policy.feeMinor},path,captured,refunded,
      providerCallsInCancel:S.calls()-before,ops:s.ops.map(o=>[o.operation,o.state,o.amount,o.signature_verified]),intents:s.intents.map(i=>[i.purpose,i.status,i.captured_amount,i.refunded_amount]),fin:s.fin.map(x=>[x.action,x.state,x.last_error_code]),parts:s.parts.map(p=>[p.operation,p.state,p.amount]),jobs:s.jobs.map(j=>j.status),request:s.request,fails:f16},
      note:'İade, ürünün T100/T103 sonuçlandırma yolu ile tetiklendi (doğrudan /api/finance/iyzico/refund T102 tarafından bilinçli olarak engelli). PASS için para iadesi VE finalizasyon/iş/talep terminal durumu birlikte gerekir.'},
    {id:'T17',verdict:verdict(f17),level:S.level,evidence:{replay,tick:tick2,directRefundAttempt:again,fails:f17}}];}},

 {id:'T21',group:6,title:'Test dışı hesap engeli',budget:{},
  plan:['Mevcut test müşterisi kimliğiyle is_test=false sunulan sentetik aktör (DB yazmaz)','authorize/reconcile/refund → finance_lab_test_only 403, sağlayıcı çağrısı yok','DB finance_gate_required_for_customer kontrolü'],
  async run(S){const intentId=S.shared.t02?.intentId??'00000000-0000-4000-8000-000000000000';const before=S.calls();
   S.flows.asNonTest('customer',S.actors.customer);
   const a=await expectRejected(()=>S.P.payments.authorizeIyzicoSandboxIntent(intentId,CARDS.success,'127.0.0.1'));
   S.flows.asNonTest('customer',S.actors.customer);const b=await expectRejected(()=>S.P.payments.refundIyzicoSandboxPayment(intentId,'127.0.0.1'));
   const {data:gate}=await S.db().rpc('finance_gate_required_for_customer',{p_customer_id:S.actors.customer});
   const {data:gateNone}=await S.db().rpc('finance_gate_required_for_customer',{p_customer_id:'00000000-0000-4000-8000-000000000000'});
   const f=[];ok(a.rejected&&a.code==='finance_lab_test_only','authorize_not_blocked',f);ok(b.rejected&&b.code==='finance_lab_test_only','refund_not_blocked',f);
   ok(S.calls()===before,'provider_called',f);ok(gate===true&&gateNone===false,'db_gate',f);
   return [{id:'T21',verdict:verdict(f),level:'server',evidence:{authorize:a,refund:b,dbGateTestCustomer:gate,dbGateUnknown:gateNone,fails:f},
     note:'TEST\'te is_test=false kullanıcı yok; güvenli negatif aktörle doğrulandı. Talep oluşturma TS kapısı (operation-server.ts) bu testte çağrılmadı.'}];}},

 {id:'T22',group:6,title:'Yetkisiz erişim (başka müşterinin intent\'i, yetkisiz tick)',budget:{},
  plan:['İkinci test müşterisi ile T02 intent\'ine authorize/reconcile/cancel/refund','intent_not_found 404 ve sağlayıcı çağrısı yok','Canlı modda Preview tick: başlıksız ve geçersiz Bearer → 403'],
  async run(S){const intentId=S.shared.t02?.intentId;if(!intentId)return [{id:'T22',verdict:'NOT RUN',level:'none',note:'T02 intent\'i yok.'}];
   const before=S.calls();const res={};
   for(const [k,fn] of Object.entries({authorize:()=>S.P.payments.authorizeIyzicoSandboxIntent(intentId,CARDS.success,'127.0.0.1'),
     reconcile:()=>S.P.payments.reconcileIyzicoSandboxAuthorization(intentId),cancel:()=>S.P.payments.cancelIyzicoSandboxAuthorization(intentId,'127.0.0.1'),
     refund:()=>S.P.payments.refundIyzicoSandboxPayment(intentId,'127.0.0.1')})){await S.flows.as('customer',S.actors.customer2);res[k]=await expectRejected(fn);}
   const f=[];for(const [k,v] of Object.entries(res))ok(v.rejected,`${k}_not_rejected`,f);ok(S.calls()===before,'provider_called',f);
   let http=null;if(S.mode==='live')http=await S.httpProbes();if(http)for(const p of http)ok(p.status===403||p.status===405,`http_${p.name}:${p.status}`,f);
   return [{id:'T22',verdict:verdict(f),level:'server',evidence:{crossCustomer:res,http,fails:f}}];}},
];

export const STATIC_RESULTS=[
 {id:'T18',group:6,title:'Muhasebe bütünlüğü',note:'Run sonunda tüm yeni taleplerin snapshot\'larında integrity() değişmezleri değerlendirilir.'},
 {id:'T20',group:6,title:'Cron/tick',note:'Canlı modda t142_cron_runs gözlemi; yerel modda runT100Tick doğrudan.'},
 {id:'T23',group:7,title:'3D Secure',verdict:'BLOCKED',note:'Ürün yalnız non-3DS PRE_AUTH/AUTH çağırıyor; üye işyeri 3DS zorunluluğu iyzico panelinden doğrulanmalı. Canlı T02 3DS hata kodu dönerse kanıt olarak kaydedilir.'},
 {id:'T24',group:7,title:'Web müşteri arayüzü',verdict:'NOT RUN',note:'Tarayıcıda kullanıcı oturumu gerekir; T11 kanıtında yalnız müşteri görünüm modeli (customerT100State) okunur.'},
 {id:'T25',group:7,title:'Mobil müşteri akışı',verdict:'NOT RUN',note:'Gerçek cihaz/Expo build ve mobil Bearer oturumu gerekir.'},
 {id:'T26',group:7,title:'Usta arayüzü',verdict:'NOT RUN',note:'Usta oturumu ile UI testi gerekir.'},
 {id:'T27',group:7,title:'Admin arayüzü',verdict:'NOT RUN',note:'Admin projesi codex dalı için deploy edilmiyor (apps/admin/vercel.json).'},
 {id:'T28',group:7,title:'Hata sonrası bütünlük',note:'T03/T06 taleplerinde integrity() + global in_flight=0.'},
];
