import {redirect} from 'next/navigation';
import Link from 'next/link';
import {adminSupabase} from '@/lib/account-supabase';
import {financeCommand} from '@/lib/t154-finance-input';
import {G3Review} from '@/components/g3-review';
import {requireRole} from '../../../../../../src/lib/operation-guard';

async function decide(form:FormData){
 'use server';
 const actor=await requireRole('admin');
 let ok=false;
 try{
  const {rpc,args}=financeCommand(actor,form);
  const {error}=await adminSupabase().rpc(rpc,args);
  ok=!error;
 }catch{ok=false;}
 redirect('/admin/finans?result='+(ok?'ok':'error'));
}
// T154 G10 F03: re-query only. The database refuses anything but scheduling a new provider read.
async function recheck(form:FormData){
 'use server';
 const actor=await requireRole('admin');
 const decision=String(form.get('decision')??'');
 let ok=false;
 if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decision)){
  const {error}=await adminSupabase().rpc('t154_refund_recovery_recheck',{p_admin:actor.id,p_decision:decision});
  ok=!error;
 }
 redirect('/admin/finans?result='+(ok?'ok':'error'));
}
const tl=(minor:number|null)=>minor==null?'—':(minor/100).toLocaleString('tr-TR',{minimumFractionDigits:2})+' TL';
const refunded:Record<string,string>={yes:'Evet (imzalı)',no:'Hayır',unknown:'Belirsiz, sağlayıcı sonucu doğrulanmadı'};
const actions:Record<string,string>={repair_plan_required:'G9 onarım planı onayı bekleniyor; otomatik işlem yok',restore_share_review:'Usta payının geri alınması incelemede',
 recheck_only:'Yalnız yeniden sorgulama; iade tekrar gönderilmez',automatic_resume:'İade hiç gönderilmedi; sistem güvenle devam eder',
 automatic_booking:'İmzalı iade var; eksik kayıt otomatik tamamlanır',legacy_review:'G10 öncesi kayıt; otomatik işlem yok, yönetici incelemesi',none:'Uygulanabilir işlem yok'};
const note=<textarea name="note" placeholder="Gerekçe veya kanıt notu" required minLength={10} maxLength={1000}/>;
const payment=<><input name="payment" required placeholder="Ödeme kimliği"/><input name="amount" required inputMode="decimal" placeholder="Tutar (TL)"/></>;
const time=(v:string)=>new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'});
export default async function Finance({searchParams}:{searchParams:Promise<{result?:string}>}){
 await requireRole('admin');
 const db=adminSupabase();
 const [cases,journal,runs,decisions,issues,claims,statuses,inbox,daily,recovery]=await Promise.all([
 db.from('finance_chargeback_cases').select('*,finance_payment_intents(status,captured_amount,refunded_amount)').order('response_deadline'),
 db.from('t154_marketplace_adjustments').select('*').order('created_at',{ascending:false}),
 db.from('finance_reconciliation_runs').select('run_day,summary').order('run_day',{ascending:false}).limit(30),
 db.from('t154_refund_decisions').select('*').order('created_at',{ascending:false}),
 db.from('finance_reconciliation_issues').select('id,intent_id,code,created_at').eq('status','open'),
 db.from('t154_refund_claims').select('decision_id'),db.from('t154_refund_status').select('*'),db.from('t154_test_inbox').select('watch_ref,level,delivered_at').is('resolved_at',null).order('delivered_at',{ascending:false}).limit(100),db.from('t154_test_daily').select('run_day,observed_at,summary').order('observed_at',{ascending:false}).limit(3),
 db.from('t154_refund_recovery').select('*').order('created_at',{ascending:false})]);
 if([cases,journal,runs,decisions,issues,claims].some(r=>r.error))return <p role="alert">Finans kayıtları alınamadı. Şemayı kontrol edin.</p>;
 const {result}=await searchParams;
 return <main className="grid gap-5 break-words [&_section]:rounded-xl [&_section]:bg-white [&_section]:p-5 [&_form]:grid [&_form]:gap-2 [&_input]:border [&_input]:p-2 [&_textarea]:border [&_textarea]:p-2 [&_button]:rounded-lg [&_button]:bg-slate-900 [&_button]:p-2 [&_button]:text-white [&_h2]:font-bold">
 <h1 className="text-2xl font-bold">Finans · Banka İtirazları</h1>
 {inbox.error?<p role="alert">Test uyarıları okunamadı.</p>:!!inbox.data?.length&&<section><h2>TEST finans bildirimleri</h2>{inbox.data.map(i=><p key={i.watch_ref+i.level}>{time(i.delivered_at)} · {i.level} · {i.watch_ref}</p>)}</section>}
 <G3Review issues={issues.data??[]} now={Date.now()}/>
 {result&&<p role="status">{result==='ok'?'Kayıt işlendi.':'İşlem doğrulanamadı. Yeniden göndermeden kayıtları kontrol edin.'}</p>}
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
 <section><h2>Şikâyet incelemesi · İade kararı</h2><Link className="underline" href="/admin/sikayetler">Şikâyetleri ve kanıtları incele</Link><p>İade onayı Sandbox işlemini başlatır. Tam iade için yalnızca kalan tutarı girin. Ret için tutarı 0 girin.</p>
 <form action={decide}><input required name="complaint" placeholder="İncelenen şikâyet kimliği"/>{payment}{note}
 <button name="action" value="refund">Kısmi iadeyi onayla</button>
 <label>Önceki doğrulanmış iadeler toplamı (TL)<input name="prior" required defaultValue="0"/></label>
 <button name="action" value="full">Kalan tutarın tamamını iade et</button><button name="action" value="reject">İadeyi reddet</button></form>
 {decisions.data?.map(d=><p key={d.id}>{d.complaint_id} · {d.amount_minor/100} TL · {d.reason} · {d.amount_minor===0?'Ret':journal.data?.some(j=>j.decision_id===d.id)?'Doğrulandı':claims.data?.some(c=>c.decision_id===d.id)?'İnceleme gerekli. Aktarım, iade veya satıcı kesintisi doğrulanmadı. Tekrar göndermeyin.':'Aktarım doğrulaması bekleniyor'}</p>)}</section>
 <section><h2>Takılı iadeler · Kurtarma</h2><p>Belirsiz bir iade asla otomatik tekrar gönderilmez. Kilit yalnız imzalı sağlayıcı sonucuyla çözülür.</p>
 {recovery.error?<p role="alert">Kurtarma listesi okunamadı.</p>:!recovery.data?.length?<p>Takılı iade yok.</p>:recovery.data.map(r=><div key={r.decision_id} className="border-t py-2">
 <p><Link className="underline" href={'/admin/talepler/'+r.service_request_id}>Sipariş {r.service_request_id}</Link> · Karar {r.decision_id}</p>
 <p>İade {tl(r.amount_minor)} {r.g7_full?'(tam iade)':'(kısmi iade)'} · Önceki usta payı {tl(r.previous_share_minor)} · Güncel hedef pay {tl(r.target_share_minor)}{r.provider_share_minor!=null&&<> · Sağlayıcıda görülen pay {tl(r.provider_share_minor)}</>}</p>
 <p>Sağlayıcı işlem durumu {r.provider_operation_state} · Müşteriye iade: {refunded[r.customer_refunded]??r.customer_refunded} · Aşama {r.stage??'eski kayıt'}</p>
 <p>Son sorgulama {r.last_checked_at?time(r.last_checked_at):'—'} · Kilit nedeni {r.lock_reason??'—'}</p>
 <p><strong>Güvenli işlem: {actions[r.safe_action]??r.safe_action}</strong></p>
 {r.stage&&r.safe_action!=='repair_plan_required'&&<form action={recheck}><input type="hidden" name="decision" value={r.decision_id}/><button>Sağlayıcıyı yeniden sorgula</button></form>}
 </div>)}</section>
 <section><h2>İade ve pay kontrolü</h2><p>Pay kaydı banka aktarımını veya sağlayıcı giderinin iadesini doğrulamaz.</p>{statuses.data?.map(s=><p key={s.id}>{s.id} · {s.state} {s.customer_net_minor===0&&s.state==='allocation_review'&&<strong>· Müşteriye tam iade kaydedildi. Satıcı dağılımı ve muhasebe kapanışı incelemede. İadeyi tekrarlamayın.</strong>} · Net ödeme {s.customer_net_minor/100} TL · {s.technician_minor==null?'Pay kesinleşmedi':'Usta '+s.technician_minor/100+' TL · Platform '+s.platform_minor/100+' TL'}</p>)}</section>
 <section><h2>Finans hareketleri</h2>{journal.data?.map(d=><p key={d.id}>{time(d.created_at)} · {d.kind} · {d.total_minor/100} TL {d.transfer_state==='transferred'&&'· İade maliyetini HizmetPey karşıladı'}</p>)}</section>
 <section><h2>TEST günlük yerel kontrol</h2>{daily.data?.map(d=><p key={d.run_day+d.observed_at}>{d.run_day} · {d.summary.operations} işlem · {d.summary.unresolved} belirsiz · Sağlayıcı ve banka mutabakatı bekleniyor</p>)}</section>
 <section><h2>Günlük mutabakat</h2>{issues.data?.map(i=><p key={i.intent_id+i.code}>{i.intent_id} · {i.code}</p>)}{runs.data?.map(r=><p key={r.run_day}>{r.run_day} · {r.summary.findings} fark · {JSON.stringify(r.summary.byCode)}</p>)}</section></main>;
}
