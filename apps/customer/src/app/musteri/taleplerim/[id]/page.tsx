export const dynamic = 'force-dynamic';

import {notFound} from 'next/navigation';
import {adminSupabase} from '@/lib/account-supabase';
import {customerT100State} from '@/lib/t100-server';
import {T100ServiceActions} from '@/components/t100-service-actions';
import {EmptyPanelState,PanelCard,PanelHeading} from '@/components/operation-panel';
import {OperationActionButton} from '@/components/operation-action-button';
import {Stage12IyzicoSandboxPayment} from '@/components/stage12-iyzico-sandbox-payment';
import {customerRequestDetail,OperationError} from '@/lib/operation-server';
import {customerOperationContract} from '@/lib/stage10-server';

export default async function CustomerRequestDetail({params}:{params:Promise<{id:string}>}){
  const {id}=await params; let d;
  let contract;try{[d,contract]=await Promise.all([customerRequestDetail(id),customerOperationContract(id)]);}catch(error){if(error instanceof OperationError&&error.status===404)notFound(); throw error;}
  const lifecycle=await customerT100State(id);
  // customerRequestDetail above scopes the request to the authenticated customer.
  const db=adminSupabase();
  const [prices,decisions,extras]=await Promise.all([
    db.from('t154_final_price_reports').select('report_version,final_amount,reason').eq('service_request_id',id).maybeSingle(),
    db.from('t154_refund_status').select('id,amount_minor,state,customer_net_minor').eq('service_request_id',id),
    // G12 F07: an accepted extra cost creates a direct-charge intent; the customer pays it here (3 attempts, enforced server-side).
    db.from('finance_payment_intents').select('id,amount,status,additional_cost_id,service_additional_cost_requests!inner(status)')
      .eq('service_request_id',id).eq('purpose','additional').eq('provider','iyzico')
      .in('status',['pending_authorization','authorization_failed']).eq('service_additional_cost_requests.status','customer_accepted')
  ]);
  if(prices.error||decisions.error||extras.error)throw Error('Finans bilgisi doğrulanamadı.');
  // G13 §5: the database itself records attempts_exhausted at the third settled decline (signed decline or
  // report-verified 10051; t154_g1_additional_attempts_exhausted). Then the customer is told the attempts are used
  // instead of being invited to try again (the server refuses a 4th anyway).
  const extraCostIds=(extras.data??[]).map(x=>x.additional_cost_id).filter(Boolean);
  const exhausted=extraCostIds.length?await db.from('operational_events').select('entity_id').eq('service_request_id',id)
    .eq('event_type','additional_cost.direct_payment_attempts_exhausted').in('entity_id',extraCostIds):null;
  if(exhausted?.error)throw Error('Ek ödeme denemeleri doğrulanamadı.');
  const attemptsExhausted=(costId:string|null)=>!!costId&&(exhausted?.data??[]).some(e=>e.entity_id===costId);
  const live=prices.data?await db.from('t100_completion_reports').select('job_id').eq('service_request_id',id).eq('report_version',prices.data.report_version).is('voided_at',null).maybeSingle():null;
  if(live?.error)throw Error('Tamamlanma bilgisi doğrulanamadı.');
  const accepted=d.quotes.find(q=>q.status==='accepted');
  const offered=d.quotes.find(q=>q.status==='offered'&&(!q.expires_at||new Date(q.expires_at)>new Date()));
  const technicianFallback=
    d.operation_status.code==='redistributing'
      ?'Yeniden atanıyor'
      :d.operation_status.code==='technician_unavailable'
        ?'Usta bulunamadı'
        :d.operation_status.code==='admin_review'
          ?'Atama bekleniyor'
          :'Henüz atanmadı';

  return <><PanelHeading title="Talep detayı" description="Talep, fiyat ve atama durumunuz."/><div className="space-y-4">
    <PanelCard title="Talep bilgileri"><dl className="grid gap-3 sm:grid-cols-2"><div><dt className="font-bold">Hizmet</dt><dd>{d.category_name}</dd></div><div><dt className="font-bold">Durum</dt><dd>{d.operation_status.label}</dd></div><div><dt className="font-bold">Operasyon aşaması</dt><dd>{contract.stage}</dd></div><div><dt className="font-bold">Randevu durumu</dt><dd>{contract.appointmentState??'—'}</dd></div><div><dt className="font-bold">Oluşturulma</dt><dd>{new Date(d.created_at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</dd></div><div><dt className="font-bold">Adres</dt><dd>{d.address?.address_line||d.address?.label||'—'}</dd></div><div><dt className="font-bold">Usta</dt><dd>{d.technician?.name||technicianFallback}</dd></div><div><dt className="font-bold">Fiyat</dt><dd>{contract.effectiveTotal!==null?`${contract.effectiveTotal} ${contract.currency}`:offered?`${offered.total_amount} ${offered.currency}`:'—'}</dd></div></dl></PanelCard>
    {offered&&!accepted&&<PanelCard title="Fiyat teklifi"><p className="mb-4 text-sm">{offered.total_amount} {offered.currency}</p><OperationActionButton endpoint={`/api/operations/quotes/${offered.id}/accept`} label="Teklifi kabul et" confirmText="Bu fiyat teklifini kabul ediyor musunuz?"/></PanelCard>}
    {/* T154 G1 / A02: an open or verified-declined initial PRE_AUTH can be (re)tried here, also after a reload. */}
    {d.payment?.provider==='iyzico'&&(['pending_authorization','authorization_failed'].includes(d.payment.status)||d.payment.status==='requires_review'&&Number(d.payment.authorized_amount)===0)&&<PanelCard title="Ödeme"><Stage12IyzicoSandboxPayment intentId={d.payment.id} initialReview={d.payment.status==='requires_review'}/></PanelCard>}
    {extras.data?.map(x=><PanelCard key={x.id} title="Ek maliyet ödemesi"><p className="mb-3 text-sm">Kabul ettiğiniz ek maliyet: {Number(x.amount).toLocaleString('tr-TR',{minimumFractionDigits:2})} TL</p><Stage12IyzicoSandboxPayment intentId={x.id} purpose="additional" attemptsExhausted={attemptsExhausted(x.additional_cost_id)}/></PanelCard>)}
    <PanelCard title="Randevu">{d.appointments.length?d.appointments.map(a=><p key={a.id} className="text-sm">{a.status} — {new Date(a.starts_at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</p>):<EmptyPanelState>Henüz randevu yok.</EmptyPanelState>}</PanelCard>
    <PanelCard title="Durum zaman çizelgesi">{d.events.length?d.events.map(e=><p key={e.id} className="text-sm">{new Date(e.occurred_at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})} · {e.event_type}</p>):<EmptyPanelState>Henüz olay kaydı yok.</EmptyPanelState>}</PanelCard>
    {prices.data&&live?.data&&<aside className="rounded-xl bg-emerald-50 p-4"><strong>Nihai hizmet bedeli {prices.data.final_amount} TL</strong><p>{prices.data.reason}</p><p>Ayrı fiyat onayı gerekmez. Hizmetle ilgili sorun bildirebilirsiniz.</p></aside>}
    {decisions.data?.map(r=><aside key={r.id}>{r.amount_minor===0?'İade talebiniz reddedildi':['booked','allocation_review'].includes(r.state)?'İadeniz doğrulandı':'İadeniz onaylandı, ödeme kuruluşunun doğrulaması bekleniyor'} · {r.amount_minor/100} TL · Net ödeme {r.customer_net_minor/100} TL</aside>)}
    <T100ServiceActions key={JSON.stringify(lifecycle)} role="customer" requestId={id} initialState={lifecycle}/>
  </div></>;
}
