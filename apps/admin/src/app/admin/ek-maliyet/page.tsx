export const dynamic='force-dynamic';
import {PanelHeading,PanelCard,EmptyPanelState} from '@/components/operation-panel';
import {AdditionalCostAdminAction} from '@/components/stage10-admin-actions';
import {adminStage10Overview} from '@/lib/stage10-server';
import {t142CostLabel,t142DeadlineLabel} from '../../../../../../src/lib/t142-additional-cost-state';

export default async function AdminExtraCosts(){
 const data=await adminStage10Overview();
 const evidenceByCost=new Map<string,typeof data.evidence>();
 for(const item of data.evidence){if(!item.additional_cost_request_id)continue;const items=evidenceByCost.get(item.additional_cost_request_id)??[];items.push(item);evidenceByCost.set(item.additional_cost_request_id,items);}
 return <><PanelHeading title="Ek maliyet talepleri" description="Usta talebi, müşteri kararı ve kanıta dayalı finans çözümünü tek akışta yönetin."/>
  <PanelCard title="İnceleme kuyruğu">{data.costs.length?data.costs.map(cost=>{
   const evidence=evidenceByCost.get(cost.id)??[],finance=cost.t142;
   return <article key={cost.id} className="border-b border-slate-100 py-4 text-sm">
    <p className="font-bold">Talep {cost.service_request_id.slice(0,8)} · {cost.requested_amount} TRY · {cost.status}</p>
    {cost.final_total!==null&&<p className="mt-1 font-semibold">Kabul sonrası toplam: {cost.final_total} TRY</p>}
    <p className="mt-1 text-slate-600">{cost.reason}</p>
    {finance&&<div className={`mt-3 rounded-xl border p-3 ${finance.workPaused?'border-amber-300 bg-amber-50':'border-slate-200 bg-slate-50'}`}>
     <p className="font-bold">{t142CostLabel(finance.financeState)}</p>
     {finance.reviewDeadline&&<><p className="mt-1">Son karar zamanı: {new Date(finance.reviewDeadline).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</p><p className="mt-1 font-semibold">{t142DeadlineLabel(finance.reviewDeadline)}</p></>}
     {finance.financeActionAmount!==null&&<p className="mt-1">Finans işlem tutarı: {String(finance.financeActionAmount)} TRY</p>}
    </div>}
    {evidence.map(item=><a key={item.id} href={`/api/admin/stage10/evidence/${item.id}`} className="mr-3 mt-2 inline-block font-bold text-[#A94D18]">{item.original_file_name}</a>)}
    {['pending_admin','customer_rejected'].includes(cost.status)&&<AdditionalCostAdminAction id={cost.id} status={cost.status} version={cost.version} finance={finance} evidence={evidence.map(item=>({id:item.id,original_file_name:item.original_file_name}))}/>}
   </article>;
  }):<EmptyPanelState>Henüz ek maliyet talebi bulunmuyor.</EmptyPanelState>}</PanelCard>
 </>;
}
