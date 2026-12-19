// T154 A6 — admin payout monitoring and audited interventions. The database decides everything
// (t154_admin_payout_overview / t154_admin_payout_action, admin-only via t100_private.assert_actor); no action can
// approve a payout, shorten the 24 h hold, change an amount or a target, or bypass the approval gate.
import 'server-only';
import {adminSupabase} from './account-supabase';
import {requireRole,requireId} from '../../../../src/lib/operation-guard';
import {t100Rpc,T100Error} from '../../../../src/lib/t100-rpc';

export type PayoutAdminAction='retry_now'|'resolve_issue'|'release_for_replan';
export const PAYOUT_ADMIN_ACTIONS:readonly PayoutAdminAction[]=Object.freeze(['retry_now','resolve_issue','release_for_replan']);

export type PayoutHealth={overdue:number;highAttempts:number;staleInFlight:number;unresolvedMutations:number;blocked:number;
  failed:number;openMarketplaceIssues:number;registrationStuck:number;failedRunsLastHour:number;staleEnqueued:number;
  lastWorkerRunAt:string|null;cronInstalled:boolean;runtimeReady:boolean};
export type PayoutAssignmentRow={refund?:{net:number;tech:number|null;platform:number|null;transferred:boolean};id:string;state:string;purpose:string;serviceRequestId:string;revision:number;technicianId:string;
  technicianName:string|null;paidMinor:number;technicianMinor:number;platformMinor:number;feeMinor:number|null;ledgerPosted:boolean;
  serviceCompletedAt:string;approveNotBefore:string;approvedAt:string|null;nextAttemptAt:string;attemptCount:number;
  lastErrorCode:string|null;blockCode:string|null;leased:boolean;itemProviderStatus:number|null;unresolvedMutations:number;attention:boolean;
  openComplaint?:boolean};
export type PayoutOperationRow={operationId:string;operation:string;state:string;assignmentId:string|null;intentId:string;attempt:number;
  signed:boolean;errorCode:string|null;observedStatus:number|null;observedKeyPrefix:string|null;targetKeyPrefix:string|null;
  observedPayoutMinor:number|null;observedMerchantPayoutMinor:number|null;createdAt:string};
export type PayoutIssueRow={id:string;code:string;intentId:string|null;serviceRequestId:string|null;createdAt:string;assignmentId:string|null};
export type PayoutRunRow={id:number;kind:string;state:string;code:string|null;counts:Record<string,number>;startedAt:string;finishedAt:string|null};
export type PayoutActionRow={id:string;action:PayoutAdminAction;adminId:string;assignmentId:string|null;issueId:string|null;reason:string;createdAt:string};
export type PayoutOverview={health:PayoutHealth;assignments:PayoutAssignmentRow[];operations:PayoutOperationRow[];issues:PayoutIssueRow[];
  runs:PayoutRunRow[];ledger:{technicianPayableMinor:number;platformCommissionMinor:number;iyzicoFeeMinor:number;postedAssignments:number};
  actions:PayoutActionRow[]};

export async function adminPayoutOverview():Promise<PayoutOverview>{
  const a=await requireRole('admin');
  const db=adminSupabase();
  const summary=await t100Rpc(db,'t154_admin_payout_overview',{p_admin_id:a.id,p_limit:100}) as PayoutOverview;
  if(!summary.assignments.length)return summary;
  // An open complaint holds every payout of its request (payout gate complaint_review_hold): shown as the real reason.
  const complaints=await db.from('service_complaints').select('service_request_id')
    .in('service_request_id',Array.from(new Set(summary.assignments.map(x=>x.serviceRequestId)))).not('status','in','(resolved,rejected,closed)');
  if(complaints.error)throw Error('complaint_lookup_failed');
  const held=new Set(complaints.data.map(c=>c.service_request_id));
  for(const row of summary.assignments)if(held.has(row.serviceRequestId))row.openComplaint=true;
  const decisions=await db.from('t154_refund_decisions').select('id,assignment_id')
    .in('assignment_id',summary.assignments.map(x=>x.id)).gt('amount_minor',0).order('created_at',{ascending:false});
  if(decisions.error)throw Error('refund_lookup_failed');
  // A second partial decision closed as never sent (t154_close_unsent_second_partial) moved no money: skip it.
  const closed=decisions.data.length?await db.from('operational_events').select('entity_id')
    .eq('event_type','finance.second_partial_closed_unsent').in('entity_id',decisions.data.map(d=>d.id)):{data:[],error:null};
  if(closed.error)throw Error('refund_lookup_failed');
  const skip=new Set((closed.data??[]).map(e=>e.entity_id));
  const latest=new Map<string,string>();
  for(const d of decisions.data)if(!skip.has(d.id)&&!latest.has(d.assignment_id))latest.set(d.assignment_id,d.id);
  if(!latest.size)return summary;
  const statuses=await db.from('t154_refund_status').select('id,state,customer_net_minor,technician_minor,platform_minor,transfer_state')
    .in('id',Array.from(latest.values()));
  if(statuses.error||statuses.data.length!==latest.size)throw Error('refund_status_missing');
  for(const row of summary.assignments){
    const status=statuses.data.find(s=>s.id===latest.get(row.id));
    if(status)row.refund={net:status.customer_net_minor,tech:status.technician_minor,platform:status.platform_minor,
      transferred:status.transfer_state==='transferred'};
  }
  return summary;
}

/** Validates the request body shape before the database re-validates everything. */
export function parsePayoutAdminAction(body:Record<string,unknown>){
  const action=body.action,reason=typeof body.reason==='string'?body.reason.trim():'',key=body.idempotencyKey;
  if(typeof action!=='string'||!(PAYOUT_ADMIN_ACTIONS as readonly string[]).includes(action))
    throw new T100Error(400,'t154_admin_action_invalid','Geçersiz hak ediş işlemi.');
  if(reason.length<20||reason.length>2000)throw new T100Error(400,'t154_admin_reason_invalid','Gerekçe 20–2000 karakter olmalıdır.');
  if(typeof key!=='string'||key.length<8||key.length>128)throw new T100Error(400,'t154_admin_idempotency_invalid','İşlem anahtarı geçersiz.');
  const target=body.targetId;
  if(typeof target!=='string')throw new T100Error(400,'t154_admin_target_missing','Hedef kayıt eksik.');
  requireId(target);
  return {action:action as PayoutAdminAction,reason,idempotencyKey:key,
    assignmentId:action==='resolve_issue'?null:target,issueId:action==='resolve_issue'?target:null};
}

export async function adminPayoutAction(body:Record<string,unknown>){
  const input=parsePayoutAdminAction(body);
  const a=await requireRole('admin');
  return await t100Rpc(adminSupabase(),'t154_admin_payout_action',{p_admin_id:a.id,p_action:input.action,
    p_assignment_id:input.assignmentId,p_issue_id:input.issueId,p_reason:input.reason,p_idempotency_key:input.idempotencyKey});
}
