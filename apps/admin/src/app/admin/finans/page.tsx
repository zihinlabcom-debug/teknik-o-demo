import {redirect} from 'next/navigation';
import {cookies} from 'next/headers';
import Link from 'next/link';
import {adminSupabase} from '@/lib/account-supabase';
import {financeCommand} from '@/lib/t154-finance-input';
import {RESULT_TEXT,REFUSED,decisionPhase,isUuid,readFlash,refundErrorCode,type Flash,type RefundResultCode} from '@/lib/t154-refund-result';
import {G3Review} from '@/components/g3-review';
import {FinanceResultBanner,FinanceSubmit} from '@/components/t154-finance-result';
import {requireRole} from '../../../../../../src/lib/operation-guard';

const FLASH='hp_fin_result';
type Balance={capturedMinor:number;priorMinor:number;remainingMinor:number;partialUsed:boolean;pending:boolean;fullyRefunded:boolean;status:string;serviceRequestId:string};
// T154 G10: every submission gets its own nonce. The page shows a result only for the nonce in its URL, so an old
// result (reload, Back, a late response, a stale ?result=ok link) can never describe a newer action.
async function finish(flash:Omit<Flash,'n'>,payment?:string):Promise<never>{
 const n=crypto.randomUUID();
 (await cookies()).set(FLASH,JSON.stringify({n,...flash}),{httpOnly:true,sameSite:'strict',path:'/admin/finans',maxAge:300,secure:process.env.NODE_ENV==='production'});
 redirect('/admin/finans?n='+n+(isUuid(payment)?'&payment='+payment:'')+'#sonuc');
}
class AlreadyRecorded extends Error{constructor(readonly decision:string){super('already');}}
async function decide(form:FormData){
 'use server';
 const actor=await requireRole('admin');
 const action=String(form.get('action')??''),payment=String(form.get('payment')??'').trim();
 let flash:Omit<Flash,'n'>={code:'error'};
 try{
  const db=adminSupabase();
  let balance:Balance|undefined;
  if(action==='refund'||action==='full'){
   if(!isUuid(payment))throw Error('id');
   // A repeated submission of a decision that already exists (even one that has since been booked) is reported as
   // already recorded before any balance rule runs; nothing is sent again.
   const complaint=String(form.get('complaint')??'').trim(),minor=Math.round(Number(form.get('amount'))*100);
   if(isUuid(complaint)&&Number.isSafeInteger(minor)&&minor>0){
    const prior=await db.from('t154_refund_decisions').select('id').eq('complaint_id',complaint).eq('intent_id',payment)
     .eq('amount_minor',minor).eq('g7_full',action==='full').limit(1).maybeSingle();
    if(prior.error)throw Error('read');
    if(prior.data)throw new AlreadyRecorded(prior.data.id);
   }
   const b=await db.rpc('t154_refund_balance',{p_admin:actor.id,p_intent:payment});
   if(b.error||!b.data)throw Error('balance');
   balance=b.data as Balance;
  }
  const {rpc,args}=financeCommand(actor,form,balance);
  if(rpc==='t154_decide_reviewed'){
   // A decision already recorded for this complaint, payment and amount is reported as such; nothing is sent again.
   const seen=await db.from('t154_refund_decisions').select('id').eq('complaint_id',args.p_complaint_id).eq('intent_id',args.p_intent_id)
    .eq('amount_minor',args.p_minor).eq('g7_full',args.p_full).limit(1).maybeSingle();
   if(seen.error)throw Error('read');
   if(seen.data)flash={code:'already',decision:seen.data.id};
   else{
    const {data,error}=await db.rpc(rpc,args);
    flash=error?{code:refundErrorCode(error.message)}:{code:'created',decision:String(data)};
   }
  }else{
   const {error}=await db.rpc(rpc,args);
   flash={code:error?'rejected':'ok'};
  }
 }catch(e){
  const m=e instanceof Error?e.message:'';
  if(e instanceof AlreadyRecorded)flash={code:'already',decision:e.decision};
  else flash={code:m==='stale'?'stale':m==='exceeds'?'exceeds':m==='use_full'?'use_full':m==='fully_refunded'?'fully_refunded':'rejected'};
 }
 await finish(flash,payment);
}
// T154 G10 F03: re-query only. The database refuses anything but scheduling a new provider read.
async function recheck(form:FormData){
 'use server';
 const actor=await requireRole('admin');
 const decision=String(form.get('decision')??'');
 let ok=false;
 if(isUuid(decision)){
  const {error}=await adminSupabase().rpc('t154_refund_recovery_recheck',{p_admin:actor.id,p_decision:decision});
  ok=!error;
 }
 await finish({code:ok?'ok':'error'});
}
// T154 kalan §3: closes a never-sent second partial refund. The database checks the write-ahead state and fresh signed
// provider evidence that the share never changed; no provider call and no money movement happen here.
async function closeUnsent(form:FormData){
 'use server';
 const actor=await requireRole('admin');
 const decision=String(form.get('decision')??''),reason=String(form.get('note')??'').trim();
 let ok=false;
 if(isUuid(decision)&&reason.length>=20&&reason.length<=1000){
  const {error}=await adminSupabase().rpc('t154_close_unsent_second_partial',{p_admin:actor.id,p_decision:decision,p_reason:reason});
  ok=!error;
 }
 await finish(ok?{code:'closed_unsent',decision}:{code:'close_refused'});
}
const tl=(minor:number|null)=>minor==null?'—':(minor/100).toLocaleString('tr-TR',{minimumFractionDigits:2})+' TL';
const reports:Record<string,string>={reported_success:'İade raporda başarılı görünüyor; imzalı kanıt olmadığı için muhasebe ve kilit değişmez',
 reported_other:'İade raporda başarısız veya beklemede görünüyor',reported_mismatch:'Rapordaki iade tutarı veya para birimi kararla uyuşmuyor',
 not_reported:'Raporda bu iade yok',unreadable:'Rapor okunamadı'};
const refunded:Record<string,string>={yes:'Evet (imzalı)',no:'Hayır',unknown:'Belirsiz, sağlayıcı sonucu doğrulanmadı'};
const actions:Record<string,string>={repair_plan_required:'G9 onarım planı onayı bekleniyor; otomatik işlem yok',restore_share_review:'Usta payının geri alınması incelemede',
 recheck_only:'Yalnız yeniden sorgulama; iade tekrar gönderilmez',automatic_resume:'İade hiç gönderilmedi; sistem güvenle devam eder',
 automatic_booking:'İmzalı iade var; eksik kayıt otomatik tamamlanır',legacy_review:'G10 öncesi kayıt; otomatik işlem yok, yönetici incelemesi',
 second_partial_blocked:'İkinci kısmi iade kural gereği engelli; otomatik deneme ve sağlayıcı çağrısı yok, gönderilmediği imzalı sağlayıcı kaydıyla doğrulanırsa aşağıdan para hareketi olmadan kapatılabilir',
 retry_limit_review:'Otomatik deneme sınırı doldu; iade gönderilmedi, yönetici incelemesi',none:'Uygulanabilir işlem yok'};
const note=<textarea name="note" placeholder="Gerekçe veya kanıt notu" required minLength={10} maxLength={1000}/>;
const payment=<><input name="payment" required placeholder="Ödeme kimliği"/><input name="amount" required inputMode="decimal" placeholder="Tutar (TL)"/></>;
const time=(v:string)=>new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'});
const amountOnly=<input name="amount" required inputMode="decimal" placeholder="Tutar (TL)"/>;
const decisionText=(code:RefundResultCode)=>RESULT_TEXT[code];
export default async function Finance({searchParams}:{searchParams:Promise<{n?:string;payment?:string}>}){
 const actor=await requireRole('admin');
 const db=adminSupabase();
 const {n,payment:lookup}=await searchParams;
 const flash=readFlash((await cookies()).get(FLASH)?.value,n);
 const balance=isUuid(lookup)?await db.rpc('t154_refund_balance',{p_admin:actor.id,p_intent:lookup}):null;
 const [cases,journal,runs,decisions,issues,claims,statuses,inbox,daily,recovery]=await Promise.all([
 db.from('finance_chargeback_cases').select('*,finance_payment_intents(status,captured_amount,refunded_amount)').order('response_deadline'),
 db.from('t154_marketplace_adjustments').select('*').order('created_at',{ascending:false}),
 db.from('finance_reconciliation_runs').select('run_day,summary').order('run_day',{ascending:false}).limit(30),
 db.from('t154_refund_decisions').select('*').order('created_at',{ascending:false}),
 db.from('finance_reconciliation_issues').select('id,intent_id,code,created_at').eq('status','open'),
 db.from('t154_refund_claims').select('decision_id'),db.from('t154_refund_status').select('*'),db.from('t154_test_inbox').select('watch_ref,level,delivered_at').is('resolved_at',null).order('delivered_at',{ascending:false}).limit(100),db.from('t154_test_daily').select('run_day,observed_at,summary').order('observed_at',{ascending:false}).limit(3),
 db.from('t154_refund_recovery').select('*').order('created_at',{ascending:false})]);
 const closedEv=await db.from('operational_events').select('entity_id').eq('event_type','finance.second_partial_closed_unsent');
 const closedUnsent=new Set((closedEv.data??[]).map(e=>String(e.entity_id)));
 if([cases,journal,runs,decisions,issues,claims].some(r=>r.error))return <p role="alert">Finans kayıtları alınamadı. Şemayı kontrol edin.</p>;
 const booked=(id:string)=>!!journal.data?.some(j=>j.decision_id===id);
 const phase=(id:string)=>decisionPhase(booked(id),recovery.data?.find(r=>r.decision_id===id),closedUnsent.has(id));
 const b=balance&&!balance.error?balance.data as Balance:null;
 const tlMinor=(m:number)=>tl(m);
 return <main className="grid gap-5 break-words [&_section]:rounded-xl [&_section]:bg-white [&_section]:p-5 [&_form]:grid [&_form]:gap-2 [&_input]:border [&_input]:p-2 [&_textarea]:border [&_textarea]:p-2 [&_button]:rounded-lg [&_button]:bg-slate-900 [&_button]:p-2 [&_button]:text-white [&_h2]:font-bold">
 <h1 className="text-2xl font-bold">Finans · Banka İtirazları</h1>
 {inbox.error?<p role="alert">Test uyarıları okunamadı.</p>:!!inbox.data?.length&&<section><h2>TEST finans bildirimleri</h2>{inbox.data.map(i=><p key={i.watch_ref+i.level}>{time(i.delivered_at)} · {i.level} · {i.watch_ref}</p>)}</section>}
 <G3Review issues={issues.data??[]} now={Date.now()}/>
 {flash&&<FinanceResultBanner tone={REFUSED.has(flash.code)?'refused':flash.code==='ok'?'ok':'info'}>
  <strong>{decisionText(flash.code)}</strong>
  {flash.decision&&<> Karar {flash.decision.slice(0,8)} · Güncel durum: {decisionText(phase(flash.decision))}</>}
 </FinanceResultBanner>}
 <section><h2>Yeni banka itirazı</h2><form action={decide}>{payment}<input name="reference" required placeholder="Banka referansı"/>
 <label>Son savunma zamanı (Türkiye) <input name="deadline" type="datetime-local" required/></label>{note}<button name="action" value="open">İtiraz kaydet</button></form></section>
 {cases.data?.map(c=>{
 const active=['open','evidence_submitted'].includes(c.status);
 const remaining=Date.parse(c.response_deadline)-Date.now();
 return <section key={c.id}><h2>{c.provider_reference} · {c.amount} TL · {c.status}</h2>
 <Link className="underline" href={'/admin/talepler/'+c.service_request_id}>Talep {c.service_request_id}</Link>
 <p>Ödeme {c.intent_id} · {[c.finance_payment_intents].flat()[0]?.status} · Toplam iade {[c.finance_payment_intents].flat()[0]?.refunded_amount} TL</p>
 <p>Son savunma {time(c.response_deadline)} {active&&remaining<172800000&&<strong>{remaining<0?'Süre geçti':'48 saatten az kaldı'}</strong>}</p>
 <p>Kanıtlar · {c.evidence_note}</p><p>{c.outcome_note}</p>
 <p>Tahsilat {c.financial_effect.capturedAmount} TL · Önceki iade {c.financial_effect.priorRefundedAmount} TL · Banka iadesi {c.financial_effect.customerReturnedByBank??'Bekleniyor'}</p>
 {active&&<form action={decide}><input type="hidden" name="case" value={c.id}/>{note}
 <button name="action" value="evidence">Kanıt kaydet</button>
 <button name="action" value="won">Kazanıldı</button><button name="action" value="lost">Kaybedildi</button><button name="action" value="cancelled">İptal edildi</button></form>}</section>})}
 <section><h2>Şikâyet incelemesi · İade kararı</h2><Link className="underline" href="/admin/sikayetler">Şikâyetleri ve kanıtları incele</Link>
 <p>Kural: bir siparişte doğrudan tam iade veya yalnız bir kısmi iade yapılabilir. Kısmi iadeden sonra yalnız kalan tutarın tamamı iade edilebilir; tam iadeden sonra yeni iade yapılamaz. İade onayı Sandbox işlemini başlatır.</p>
 <form method="get" action="/admin/finans"><input name="payment" required defaultValue={isUuid(lookup)?lookup:''} placeholder="Ödeme kimliği"/><button>Sipariş iade durumunu aç</button></form>
 {isUuid(lookup)&&(!b?<p role="alert">Ödemenin iade durumu okunamadı.</p>:<div className="grid gap-2 border-t pt-3">
  <p>Ödeme {lookup} · Durum {b.status} · <Link className="underline" href={'/admin/talepler/'+b.serviceRequestId}>Sipariş</Link></p>
  <p>Tahsilat {tlMinor(b.capturedMinor)} · Önceki doğrulanmış iadeler {tlMinor(b.priorMinor)} · Kalan iade edilebilir {tlMinor(b.remainingMinor)}</p>
  {b.fullyRefunded?<p><strong>{RESULT_TEXT.fully_refunded}</strong></p>
  :b.pending?<p><strong>{RESULT_TEXT.hold}</strong></p>
  :<form action={decide}><input type="hidden" name="payment" value={lookup}/><input required name="complaint" placeholder="İncelenen şikâyet kimliği"/>{note}
   {b.partialUsed?<>
    <p><strong>Bu siparişte kısmi iade yapıldı ({tlMinor(b.priorMinor)}). İkinci kısmi iade yapılamaz.</strong></p>
    <input type="hidden" name="amount" value={(b.remainingMinor/100).toFixed(2)}/>
    <FinanceSubmit name="action" value="full">Kalan tutarın tamamını iade et ({tlMinor(b.remainingMinor)})</FinanceSubmit></>
   :<>{amountOnly}<FinanceSubmit name="action" value="refund">Kısmi iadeyi onayla</FinanceSubmit></>}
  </form>}
  {!b.fullyRefunded&&!b.pending&&!b.partialUsed&&<form action={decide}><input type="hidden" name="payment" value={lookup}/><input required name="complaint" placeholder="İncelenen şikâyet kimliği"/>{note}
   <input type="hidden" name="amount" value={(b.remainingMinor/100).toFixed(2)}/>
   <FinanceSubmit name="action" value="full">Tamamını iade et ({tlMinor(b.remainingMinor)})</FinanceSubmit></form>}
  {!b.fullyRefunded&&<form action={decide}><input type="hidden" name="payment" value={lookup}/><input type="hidden" name="amount" value="0"/><input required name="complaint" placeholder="İncelenen şikâyet kimliği"/>{note}
   <FinanceSubmit name="action" value="reject">İadeyi reddet</FinanceSubmit></form>}
 </div>)}
 {decisions.data?.map(d=><p key={d.id}>{d.complaint_id} · {d.amount_minor/100} TL {d.amount_minor>0&&(d.g7_full?'(tam iade)':'(kısmi iade)')} · {d.reason} · {d.amount_minor===0?'Ret':decisionText(phase(d.id))}</p>)}</section>
 <section><h2>Takılı iadeler · Kurtarma</h2><p>Belirsiz bir iade asla otomatik tekrar gönderilmez. Kilit yalnız imzalı sağlayıcı sonucuyla çözülür.</p>
 {recovery.error?<p role="alert">Kurtarma listesi okunamadı.</p>:!recovery.data?.length?<p>Takılı iade yok.</p>:recovery.data.map(r=><div key={r.decision_id} className="border-t py-2">
 <p><Link className="underline" href={'/admin/talepler/'+r.service_request_id}>Sipariş {r.service_request_id}</Link> · Karar {r.decision_id}</p>
 <p>İade {tl(r.amount_minor)} {r.g7_full?'(tam iade)':'(kısmi iade)'} · Önceki usta payı {tl(r.previous_share_minor)} · Güncel hedef pay {tl(r.target_share_minor)}{r.provider_share_minor!=null&&<> · Sağlayıcıda görülen pay {tl(r.provider_share_minor)}</>}</p>
 <p>Sağlayıcı işlem durumu {r.provider_operation_state} · Müşteriye iade: {refunded[r.customer_refunded]??r.customer_refunded} · Aşama {r.stage??'eski kayıt'}</p>
 <p>Son sorgulama {r.last_checked_at?time(r.last_checked_at):'—'} · Kilit nedeni {r.lock_reason??'—'}</p>
 {r.report_state&&<p>Sağlayıcı raporu (imzasız, kilidi çözmez): {reports[r.report_state]??r.report_state}{r.report_amount_minor!=null&&<> · {tl(r.report_amount_minor)} · iyzico iade no {r.report_refund_tx_id}</>}{r.report_conflict&&<strong> · Raporlar çelişkili</strong>} · Okuma {r.report_read_at?time(r.report_read_at):'—'}</p>}
 <p><strong>Güvenli işlem: {actions[r.safe_action]??r.safe_action}</strong></p>
 {r.safe_action==='second_partial_blocked'&&r.dispatched_at==null&&<form action={closeUnsent}><input type="hidden" name="decision" value={r.decision_id}/><textarea name="note" required minLength={20} maxLength={1000} placeholder="Kapatma gerekçesi (en az 20 karakter)"/><button>Gönderilmemiş ikinci kısmi iadeyi kapat (para hareketi yok)</button></form>}
 {r.stage&&!['repair_plan_required','second_partial_blocked'].includes(r.safe_action)&&<form action={recheck}><input type="hidden" name="decision" value={r.decision_id}/><button>Sağlayıcıyı yeniden sorgula</button></form>}
 </div>)}</section>
 <section><h2>İade ve pay kontrolü</h2><p>Pay kaydı banka aktarımını veya sağlayıcı giderinin iadesini doğrulamaz.</p>{statuses.data?.map(s=><p key={s.id}>{s.id} · {s.state} {s.customer_net_minor===0&&s.state==='allocation_review'&&<strong>· Müşteriye tam iade kaydedildi. Satıcı dağılımı ve muhasebe kapanışı incelemede. İadeyi tekrarlamayın.</strong>} · Net ödeme {s.customer_net_minor/100} TL · {s.technician_minor==null?'Pay kesinleşmedi':'Usta '+s.technician_minor/100+' TL · Platform '+s.platform_minor/100+' TL'}</p>)}</section>
 <section><h2>Finans hareketleri</h2>{journal.data?.map(d=><p key={d.id}>{time(d.created_at)} · {d.kind} · {d.total_minor/100} TL {d.transfer_state==='transferred'&&'· İade maliyetini HizmetPey karşıladı'}</p>)}</section>
 <section><h2>TEST günlük yerel kontrol</h2>{daily.data?.map(d=><p key={d.run_day+d.observed_at}>{d.run_day} · {d.summary.operations} işlem · {d.summary.unresolved} belirsiz · Sağlayıcı ve banka mutabakatı bekleniyor</p>)}</section>
 <section><h2>Günlük mutabakat</h2>{issues.data?.map(i=><p key={i.intent_id+i.code}>{i.intent_id} · {i.code}</p>)}{runs.data?.map(r=><p key={r.run_day}>{r.run_day} · {r.summary.findings} fark · {JSON.stringify(r.summary.byCode)}</p>)}</section></main>;
}
