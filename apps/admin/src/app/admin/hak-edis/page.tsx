export const dynamic='force-dynamic';
import {PanelHeading,PanelCard,EmptyPanelState} from '@/components/operation-panel';
import {PayoutAdminAction} from '@/components/t154-payout-actions';
import {adminPayoutOverview,type PayoutAssignmentRow} from '@/lib/t154-payout-admin';

const STATE_LABELS:Record<string,string>={planned:'Planlandı',updating:'Alt üye işyeri güncelleniyor',updated:'Güncellendi',
  verified:'Doğrulandı · 24 saat bekleme',approving:'Onay sonucu bekleniyor',approved:'iyzico onayladı',blocked:'İnceleme gerekiyor',
  failed:'Başarısız',superseded:'Yerine yenisi planlandı'};
const ISSUE_LABELS:Record<string,string>={marketplace_registration_stuck:'Kalem kaydı tekrarlanan denemelerde doğrulanamadı',
  marketplace_fee_unobserved:'iyzico işlem ücreti imzalı yanıtta yok',marketplace_fee_anomaly:'iyzico işlem ücreti tutarsız',
  marketplace_payout_mismatch:'Hak ediş tutarı veya hedef uyuşmuyor',full_refund_closed:'Tam iade: hak ediş kalıcı olarak kapalı'};

const tl=(minor:number|null)=>minor===null?'—':`${(minor/100).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})} TRY`;
const at=(v:string|null)=>v?new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'}):'—';

function AssignmentCard({a}:{a:PayoutAssignmentRow}){
  // A full refund closes the payout for good; the first plan and iyzico's old item share are history, not payable.
  const fullRefund=a.blockCode==='full_refund_closed';
  const live=['planned','updating','updated','verified','approving'].includes(a.state);
  return <article className={`border-b border-slate-100 py-4 text-sm ${a.attention?'bg-amber-50':''}`}>
    <p className="font-bold">Talep {a.serviceRequestId.slice(0,8)} · {a.purpose==='additional'?'Ek maliyet':'Hizmet'} · {a.refund?'İade kaydı mevcut':STATE_LABELS[a.state]??a.state} · rev {a.revision}</p>
    <p className="mt-1">Usta: {a.technicianName??a.technicianId.slice(0,8)} · {a.refund?'Tarihsel ilk dağıtım (ödenebilir tutar değildir)':'Ödenen'} {tl(a.paidMinor)} · Usta {tl(a.technicianMinor)} · HizmetPey {tl(a.platformMinor)} · iyzico ücreti {a.ledgerPosted?tl(a.feeMinor):'—'}</p>
    {a.refund&&<p className="font-bold">Net müşteri ödemesi {tl(a.refund.net)} · {a.refund.tech===null?'Pay incelemesi sürüyor':
      a.refund.transferred?'Aktarım sonrası iadeyi HizmetPey karşıladı':
      'İade sonrası usta '+tl(a.refund.tech)+' · HizmetPey '+tl(a.refund.platform)}</p>}
    <p className="mt-1 text-slate-600">Hizmet tamamlandı: {at(a.serviceCompletedAt)} · En erken onay: {at(a.approveNotBefore)} · Sonraki deneme: {at(a.nextAttemptAt)} · Deneme: {a.attemptCount}</p>
    {a.approvedAt&&<p className="mt-1 text-emerald-700">iyzico onay zamanı: {at(a.approvedAt)} (banka transferi iyzico&apos;nun hesap kesimidir)</p>}
    {fullRefund&&<p className="mt-1 font-semibold text-red-700">Güncel engel: tam iade. Güncel ödenebilir hak ediş 0,00 TRY; hak ediş yeniden açılmaz. iyzico raporunda görünen eski usta payı ödeme veya aktarım kanıtı değildir.</p>}
    {fullRefund&&a.openComplaint&&<p className="mt-1 text-slate-700">Ayrıca açık şikâyet incelemede; şikâyet kendi akışında sonuçlandırılır.</p>}
    {a.openComplaint&&!fullRefund&&a.state!=='approved'&&<p className="mt-1 font-semibold text-red-700">Güncel engel: açık şikâyet incelemede. Şikâyet sonuçlanmadan hak ediş onaylanmaz; bu engel otomatik kaldırılmaz.</p>}
    {(a.blockCode||a.lastErrorCode)&&<p className="mt-1 font-semibold text-red-700">{a.openComplaint&&!fullRefund?'Kayıtlı ilk engel':'Kod'}: {ISSUE_LABELS[a.blockCode??'']??a.blockCode??a.lastErrorCode}{a.blockCode&&ISSUE_LABELS[a.blockCode]?` (${a.blockCode})`:''}</p>}
    {a.unresolvedMutations>0&&<p className="mt-1 font-semibold text-amber-800">Sonucu belirsiz {a.unresolvedMutations} iyzico işlemi var; imzalı sorgu sonucu beklenmeden müdahale edilemez.</p>}
    {!a.refund&&live&&!a.leased&&<PayoutAdminAction action="retry_now" targetId={a.id}/>}
    {!a.refund&&['blocked','failed'].includes(a.state)&&a.unresolvedMutations===0&&a.itemProviderStatus!==2&&<PayoutAdminAction action="release_for_replan" targetId={a.id}/>}
  </article>;
}

export default async function AdminPayouts(){
  const d=await adminPayoutOverview();
  const h=d.health;
  const alerts=[h.blocked&&`${h.blocked} hak ediş incelemede`,h.failed&&`${h.failed} hak ediş başarısız`,h.overdue&&`${h.overdue} hak ediş 15 dakikadan uzun gecikti`,
    h.highAttempts&&`${h.highAttempts} hak ediş 10+ kez denendi`,h.staleInFlight&&`${h.staleInFlight} iyzico işlemi 2 dakikadan uzun süredir yanıt bekliyor`,
    h.unresolvedMutations&&`${h.unresolvedMutations} iyzico işleminin sonucu belirsiz`,h.registrationStuck&&`${h.registrationStuck} ödeme kalemi kaydı takıldı`,
    h.failedRunsLastHour&&`Son 1 saatte ${h.failedRunsLastHour} başarısız çalışma`,h.staleEnqueued&&`${h.staleEnqueued} zamanlayıcı isteği yanıtsız`].filter(Boolean) as string[];
  return <>
    <PanelHeading title="Hak ediş ve uzlaştırma" description="Pazaryeri hak edişlerinin durumu, iyzico işlem ücretleri, uyarılar ve denetlenen müdahaleler."/>
    <PanelCard title="Durum">
      <p className="text-sm">Pazaryeri: <strong>{h.runtimeReady?'Açık':'Kapalı'}</strong> · Zamanlayıcı: <strong>{h.cronInstalled?'Kurulu':'Kurulu değil'}</strong> · Son çalışma: {at(h.lastWorkerRunAt)}</p>
      {alerts.length?<ul className="mt-2 list-disc pl-5 text-sm font-semibold text-red-700">{alerts.map(x=><li key={x}>{x}</li>)}</ul>
        :<p className="mt-2 text-sm text-emerald-700">Uyarı yok.</p>}
      <p className="mt-2 text-sm">Usta alacağı {tl(d.ledger.technicianPayableMinor)} · HizmetPey komisyonu {tl(d.ledger.platformCommissionMinor)} · iyzico işlem ücreti {tl(d.ledger.iyzicoFeeMinor)} · Kayıtlı onay {d.ledger.postedAssignments}</p>
    </PanelCard>
    <PanelCard title="Hak edişler">{d.assignments.length?d.assignments.map(a=><AssignmentCard key={a.id} a={a}/>)
      :<EmptyPanelState>Henüz pazaryeri hak edişi yok.</EmptyPanelState>}</PanelCard>
    <PanelCard title="Açık uzlaştırma kayıtları">{d.issues.length?d.issues.map(i=><article key={i.id} className="border-b border-slate-100 py-3 text-sm">
      <p className="font-bold">{ISSUE_LABELS[i.code]??i.code}</p>
      <p className="mt-1 text-slate-600">Açılış: {at(i.createdAt)}{i.serviceRequestId?` · Talep ${i.serviceRequestId.slice(0,8)}`:''}</p>
      <PayoutAdminAction action="resolve_issue" targetId={i.id}/>
    </article>):<EmptyPanelState>Açık kayıt yok.</EmptyPanelState>}</PanelCard>
    <PanelCard title="Son iyzico işlemleri">{d.operations.length?<ul className="text-xs">{d.operations.map(o=><li key={o.operationId} className="border-b border-slate-100 py-2">
      {at(o.createdAt)} · {o.operation} · {o.state}{o.signed?' · imzalı':''}{o.errorCode?` · ${o.errorCode}`:''}{o.observedStatus!==null?` · durum ${o.observedStatus}`:''}
    </li>)}</ul>:<EmptyPanelState>Kayıt yok.</EmptyPanelState>}</PanelCard>
    <PanelCard title="Çalışma kayıtları">{d.runs.length?<ul className="text-xs">{d.runs.map(r=><li key={r.id} className="border-b border-slate-100 py-2">
      {at(r.startedAt)} · {r.kind==='worker'?'Çalışan':'Zamanlayıcı'} · {r.state}{r.code?` · ${r.code}`:''}{Object.keys(r.counts).length?` · ${Object.entries(r.counts).filter(([,v])=>v).map(([k,v])=>`${k}=${v}`).join(' ')}`:''}
    </li>)}</ul>:<EmptyPanelState>Kayıt yok.</EmptyPanelState>}</PanelCard>
    <PanelCard title="Yönetici müdahaleleri">{d.actions.length?<ul className="text-xs">{d.actions.map(x=><li key={x.id} className="border-b border-slate-100 py-2">
      {at(x.createdAt)} · {x.action} · {x.reason}
    </li>)}</ul>:<EmptyPanelState>Henüz müdahale yok.</EmptyPanelState>}</PanelCard>
  </>;
}
