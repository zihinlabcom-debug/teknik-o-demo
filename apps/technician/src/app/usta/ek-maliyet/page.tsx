export const dynamic='force-dynamic';

import {EmptyPanelState,PanelCard,PanelHeading} from '@/components/operation-panel';
import {formatMoney,StatusBadge} from '@/components/technician-ui';
import {TechnicianCaseForm} from '@/components/stage10-technician-forms';
import {technicianStage10Overview} from '@/lib/stage10-server';
import {adminSupabase} from '@/lib/account-supabase';
import {t142CostLabel,t142DeadlineLabel} from '../../../../../../src/lib/t142-additional-cost-state';

export default async function ProviderExtraCost(){
  const data=await technicianStage10Overview();
  const eligible=data.jobs.filter(job=>['assigned','in_progress'].includes(job.status));
  const testScope=process.env.NEXT_PUBLIC_T154_EXTRA_TEST==='true'&&eligible.length
    ?await adminSupabase().from('service_requests').select('id,issue_title').in('id',eligible.map(job=>job.service_request_id))
    :{data:[],error:null};
  if(testScope.error)throw testScope.error;
  const g8Requests=new Set((testScope.data??[]).filter(request=>request.issue_title?.startsWith('T154 G8 ')).map(request=>request.id));
  const active=eligible.map(job=>({id:job.id,label:`İş ${job.id.slice(0,8)}`,g8:g8Requests.has(job.service_request_id)}));
  return <><PanelHeading title="Ek maliyet talebi" description="Randevusu oluşturulmuş açık bir iş için gerekçeli talep oluşturun."/>
    <PanelCard title="Yeni talep"><TechnicianCaseForm kind="additional_cost" items={active}/></PanelCard>
    <PanelCard title="Talep geçmişi">{data.costs.length?<div className="space-y-3">{data.costs.map(cost=><article key={cost.id} className="rounded-xl border border-[#DEE5ED] p-3">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold text-slate-500">Talep edilen fark</p><p className="mt-1 text-lg font-extrabold text-[#082B4C]">{formatMoney(cost.requested_amount,'TRY')}</p></div><StatusBadge value={cost.status}/></div>
      <p className="mt-3 text-sm leading-6 text-slate-600">{cost.reason}</p>
      {cost.t142&&<div className={`mt-3 rounded-xl border p-3 text-sm ${cost.t142.workPaused?'border-amber-300 bg-amber-50':'border-slate-200 bg-slate-50'}`}><p className="font-bold">{t142CostLabel(cost.t142.financeState)}</p>{cost.t142.reviewDeadline&&<><p className="mt-1">Yönetici karar sonu: {new Date(cost.t142.reviewDeadline).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</p><p className="mt-1">{t142DeadlineLabel(cost.t142.reviewDeadline)}</p></>}{cost.t142.workPaused&&<p className="mt-1">Finans incelemesi tamamlanana kadar iş ilerletilemez.</p>}</div>}
    </article>)}</div>:<EmptyPanelState>Ek maliyet talebi bulunmuyor.</EmptyPanelState>}</PanelCard>
  </>;
}
