import 'server-only';
import {adminSupabase} from './account-supabase';
import {requireId,requireRole,failDb} from '../../../../src/lib/operation-guard';
import {OperationError} from '../../../../src/lib/operation-error';
import {complaintPageRange,finalizeComplaintPage} from './stage10-pagination';
import {t142CostView,type T142AdditionalCostState} from '../../../../src/lib/t142-additional-cost-state';

function valueText(value:unknown,min:number,max:number,label:string){if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)throw new OperationError('invalid_input',400,`${label} ${min}-${max} karakter olmalıdır.`);return value.trim();}
function version(value:unknown){const n=Number(value);if(!Number.isInteger(n)||n<1)throw new OperationError('invalid_version',400,'Geçersiz sürüm.');return n;}
function evidenceIds(value:unknown){if(!Array.isArray(value)||value.length<1||value.length>5||new Set(value).size!==value.length||value.some(id=>typeof id!=='string'))throw new OperationError('invalid_evidence',400,'Karar için 1-5 kanıt seçin.');for(const id of value)requireId(id);return value as string[];}
function captureAmount(value:unknown){if(typeof value!=='string'||!/^[0-9]{1,9}([.,][0-9]{1,2})?$/.test(value))throw new OperationError('invalid_amount',400,'Geçerli bir kısmi tahsilat tutarı girin.');const amount=Number(value.replace(',','.'));if(!Number.isFinite(amount)||amount<=0)throw new OperationError('invalid_amount',400,'Geçerli bir kısmi tahsilat tutarı girin.');return amount;}
function failStage10Db(error:{message?:string}|null,context:string):never{const raw=error?.message??'';if(/forbidden|active admin required|access denied|not related|not assigned/i.test(raw))throw new OperationError('forbidden',403,'Bu işlem için yetkiniz yok.');if(/not found/i.test(raw))throw new OperationError('not_found',404,'Kayıt bulunamadı.');if(/T154 technician payment account is not eligible/.test(raw))throw new OperationError('technician_payment_account_required',409,'Seçilen ustanın ödeme hesabı doğrulanmadığı için yeni iş atanamaz.');if(/T111|conflict|already|closed service|not open|must decline|cannot|required|not eligible/i.test(raw))throw new OperationError('invalid_state',409,'İşlem mevcut durumda yapılamaz.');if(/^invalid /i.test(raw))throw new OperationError('invalid_input',400,'İstek bilgileri geçerli değil.');failDb(error,context);}

export async function adminStage10Overview({openPage=1,resolvedPage=1}:{openPage?:number;resolvedPage?:number}={}){
  await requireRole('admin');const db=adminSupabase();
  const openRange=complaintPageRange(openPage),resolvedRange=complaintPageRange(resolvedPage);
  const [costResult,openResult,resolvedResult,warrantyResult,correctionResult]=await Promise.all([
    db.from('service_additional_cost_requests').select('id,service_request_id,job_id,technician_id,requested_amount,reason,status,version,admin_reason,final_total,created_at').order('created_at',{ascending:false}).limit(200),
    db.from('service_complaints').select('id,service_request_id,applicant_user_id,applicant_role,description,status,ai_category,ai_priority,ai_recommendation,version,created_at,resolved_at').eq('status','under_review').order('created_at',{ascending:true}).order('id',{ascending:true}).range(openRange.from,openRange.to),
    db.from('service_complaints').select('id,service_request_id,applicant_user_id,applicant_role,description,status,ai_category,ai_priority,ai_recommendation,version,created_at,resolved_at').eq('status','resolved').order('created_at',{ascending:false}).order('id',{ascending:false}).range(resolvedRange.from,resolvedRange.to),
    db.from('service_warranty_claims').select('id,service_request_id,customer_id,original_job_id,warranty_class,warranty_days,description,status,version,customer_reason,internal_reason,created_at').order('created_at',{ascending:false}).limit(200),
    db.from('warranty_correction_assignments').select('id,warranty_claim_id,technician_id,assignment_kind,status,cost_responsibility,offered_at').order('offered_at',{ascending:false}).limit(200),
  ]);
  for(const [result,label] of [[costResult,'Ek maliyet kayıtları'],[openResult,'Açık şikâyet kayıtları'],[resolvedResult,'Sonuçlanan şikâyet kayıtları'],[warrantyResult,'Garanti kayıtları'],[correctionResult,'Garanti düzeltmeleri']] as const)if(result.error)failDb(result.error,label);
  const open=finalizeComplaintPage(openResult.data??[]),resolved=finalizeComplaintPage(resolvedResult.data??[]);
  const complaintIds=[...open.items,...resolved.items].map(item=>item.id),warrantyIds=(warrantyResult.data??[]).map(item=>item.id),costIds=(costResult.data??[]).map(item=>item.id);
  const evidenceSelect='id,complaint_id,warranty_claim_id,additional_cost_request_id,original_file_name,evidence_kind,created_at';
  const [complaintEvidence,warrantyEvidence,costEvidence]=await Promise.all([
    complaintIds.length?db.from('service_case_evidence').select(evidenceSelect).in('complaint_id',complaintIds).order('created_at',{ascending:true}):Promise.resolve({data:[],error:null}),
    warrantyIds.length?db.from('service_case_evidence').select(evidenceSelect).in('warranty_claim_id',warrantyIds).order('created_at',{ascending:true}):Promise.resolve({data:[],error:null}),
    costIds.length?db.from('service_case_evidence').select(evidenceSelect).in('additional_cost_request_id',costIds).order('created_at',{ascending:true}):Promise.resolve({data:[],error:null}),
  ]);
  for(const result of [complaintEvidence,warrantyEvidence,costEvidence])if(result.error)failDb(result.error,'Kanıt kayıtları');
  const evidence=[...(complaintEvidence.data??[]),...(warrantyEvidence.data??[]),...(costEvidence.data??[])];
  const financeResult=costIds.length?await db.from('t142_additional_cost_cases').select('id,additional_cost_id,state,decision,admin_deadline,action_amount,updated_at').in('additional_cost_id',costIds):{data:[],error:null};
  if(financeResult.error)failDb(financeResult.error,'Ek maliyet finans durumları');
  const financeByCost=new Map((financeResult.data??[]).map(row=>[row.additional_cost_id,t142CostView(row as T142AdditionalCostState)]));
  const requestIds=[...new Set([...open.items,...resolved.items].map(c=>c.service_request_id))];
  const [requestParties,jobParties,questions]=await Promise.all([
    requestIds.length?db.from('service_requests').select('id,customer_id').in('id',requestIds):Promise.resolve({data:[],error:null}),
    requestIds.length?db.from('service_jobs').select('service_request_id,technician_id').in('service_request_id',requestIds):Promise.resolve({data:[],error:null}),
    complaintIds.length?db.from('complaint_information_requests').select('id,complaint_id,recipient_user_id,message,created_at').in('complaint_id',complaintIds).order('created_at',{ascending:true}):Promise.resolve({data:[],error:null})]);
  for(const result of [requestParties,jobParties,questions])if(result.error)failDb(result.error,'İnceleme iletişimi');
  const partyIds=[...new Set([...(requestParties.data??[]).map(x=>x.customer_id),...(jobParties.data??[]).map(x=>x.technician_id)])];
  const qIds=(questions.data??[]).map(q=>q.id);
  const [parties,responses,resolutions]=await Promise.all([
    partyIds.length?db.from('users').select('id,name,role,is_active').in('id',partyIds):Promise.resolve({data:[],error:null}),
    qIds.length?db.from('t111_information_responses').select('question_id,response_text,created_at').in('question_id',qIds):Promise.resolve({data:[],error:null}),
    complaintIds.length?db.from('t111_case_resolutions').select('complaint_id,customer_message,operation_message').in('complaint_id',complaintIds):Promise.resolve({data:[],error:null})]);
  for(const result of [parties,responses,resolutions])if(result.error)failDb(result.error,'İnceleme yanıtları');
  const recipients=(requestId:string)=> (parties.data??[]).filter(u=>u.is_active&&((requestParties.data??[]).some(p=>p.id===requestId&&p.customer_id===u.id)||(jobParties.data??[]).some(j=>j.service_request_id===requestId&&j.technician_id===u.id))).map(u=>({id:u.id,name:u.name,role:u.role}));
  return {questions:questions.data??[],responses:responses.data??[],resolutions:resolutions.data??[],recipients,costs:(costResult.data??[]).map(cost=>({...cost,t142:financeByCost.get(cost.id)??null})),complaints:[...open.items,...resolved.items],openComplaints:open.items,resolvedComplaints:resolved.items,complaintPagination:{openPage,resolvedPage,openHasNext:open.hasNext,resolvedHasNext:resolved.hasNext},warranties:warrantyResult.data??[],corrections:correctionResult.data??[],evidence};
}

export async function adminReviewAdditionalCost(id:string,input:{action:unknown;reason:unknown;version:unknown;caseId?:unknown;evidenceIds?:unknown;captureAmount?:unknown;idempotencyKey?:unknown}){
  requireId(id);const account=await requireRole('admin');const action=String(input.action);let result;
  if(action==='approve'||action==='reject'){
   const reason=valueText(input.reason,10,1000,'Gerekçe');const expected=version(input.version);
   result=await adminSupabase().rpc('stage10_admin_review_additional_cost',{p_id:id,p_admin_id:account.id,p_approve:action==='approve',p_reason:reason,p_expected_version:expected});
  }else if(action==='void'||action==='partial_capture'){
   const caseId=valueText(input.caseId,36,36,'Finans kaydı');requireId(caseId);
   result=await adminSupabase().rpc('t142_admin_decide_rejected_cost',{p_case_id:caseId,p_admin_id:account.id,p_decision:action,
    p_capture_amount:action==='partial_capture'?captureAmount(input.captureAmount):null,p_reason:valueText(input.reason,20,2000,'Gerekçe'),
    p_evidence_ids:evidenceIds(input.evidenceIds),p_idempotency_key:valueText(input.idempotencyKey,8,128,'İşlem anahtarı')});
  }else throw new OperationError('invalid_action',400,'Geçersiz ek maliyet kararı.');
  if(result.error)failStage10Db(result.error,'Ek maliyet kararı');return {status:result.data};
}

export async function adminDecideComplaint(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const finalCategory=valueText(input.finalCategory,2,100,'Kategori');const decision=String(input.decision);const reason=valueText(input.reason,20,2000,'Gerekçe');
  const subjectUserId=typeof input.subjectUserId==='string'&&input.subjectUserId?input.subjectUserId:null;if(subjectUserId)requireId(subjectUserId);
  let sanctionEndsAt:null|string=null;if(typeof input.sanctionEndsAt==='string'&&input.sanctionEndsAt){const parsed=new Date(input.sanctionEndsAt);if(Number.isNaN(parsed.getTime()))throw new OperationError('invalid_date',400,'Geçerli yaptırım bitiş tarihi gerekli.');sanctionEndsAt=parsed.toISOString();}
  const {data,error}=await adminSupabase().rpc('t111_close_complaint',{p_id:id,p_admin_id:account.id,p_category:finalCategory,p_decision:decision,p_reason:reason,p_subject_id:subjectUserId,p_ends_at:sanctionEndsAt,p_version:version(input.version),p_customer_message:valueText(input.customerMessage,20,2000,'Müşteriye sonuç açıklaması'),p_operation_message:typeof input.operationMessage==='string'&&input.operationMessage.trim()?valueText(input.operationMessage,10,1000,'Operasyon kararı'):null,p_key:valueText(input.key,8,128,'İşlem anahtarı')});
  if(error)failStage10Db(error,'Şikâyet kararı');return {id:data};
}

export async function adminRequestComplaintInfo(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const recipient=valueText(input.recipientId,36,36,'Alıcı');requireId(recipient);const {data,error}=await adminSupabase().rpc('t111_request_information',{p_id:id,p_admin_id:account.id,p_recipient_id:recipient,p_message:valueText(input.message,10,1000,'Bilgi talebi'),p_key:valueText(input.key,8,128,'İşlem anahtarı'),p_version:version(input.version)});if(error)failStage10Db(error,'Bilgi talebi');return {id:data};
}

export async function adminCorrectComplaintDecision(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const {data,error}=await adminSupabase().rpc('stage10_admin_correct_complaint_decision',{p_complaint_id:id,p_admin_id:account.id,p_correction_text:valueText(input.correctionText,20,2000,'Düzeltme gerekçesi'),p_revoke_sanction:input.revokeSanction===true});if(error)failStage10Db(error,'Karar düzeltmesi');return {id:data};
}

export async function adminDecideWarranty(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const {data,error}=await adminSupabase().rpc('stage10_admin_decide_warranty',{p_id:id,p_admin_id:account.id,p_accept:input.accept===true,p_customer_reason:valueText(input.customerReason,10,1000,'Müşteri açıklaması'),p_internal_reason:valueText(input.internalReason,10,2000,'İç gerekçe'),p_expected_version:version(input.version)});if(error)failStage10Db(error,'Garanti kararı');return {status:data};
}

export async function adminAssignWarranty(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const technicianId=valueText(input.technicianId,36,36,'Usta');requireId(technicianId);const {data,error}=await adminSupabase().rpc('stage10_admin_assign_warranty_correction',{p_claim_id:id,p_admin_id:account.id,p_technician_id:technicianId,p_expected_version:version(input.version)});if(error)failStage10Db(error,'Garanti düzeltme ataması');return {id:data};
}

export async function adminKpi(period:'monthly'|'yearly',anchor:string){
  const account=await requireRole('admin');if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor))throw new OperationError('invalid_date',400,'Geçerli tarih gerekli.');const {data,error}=await adminSupabase().rpc('stage10_admin_kpi',{p_admin_id:account.id,p_period:period,p_anchor:anchor});if(error)failStage10Db(error,'KPI');return data as {general:Record<string,unknown>;technicians:Array<Record<string,unknown>>;period:string};
}

export async function adminInterveneRequest(id:string,input:Record<string,unknown>){
  requireId(id);const account=await requireRole('admin');const reason=valueText(input.reason,10,1000,'Gerekçe');const action=String(input.action);let result;
  const idempotencyKey=valueText(input.idempotencyKey,8,128,'İşlem anahtarı');
  if(action==='cancel')result=await adminSupabase().rpc('stage10_admin_cancel_service',{p_request_id:id,p_admin_id:account.id,p_reason:reason,p_idempotency_key:idempotencyKey});
  else if(action==='change_technician'){const technicianId=valueText(input.technicianId,36,36,'Usta');requireId(technicianId);const expectedJobId=valueText(input.expectedJobId,36,36,'Güncel iş');requireId(expectedJobId);result=await adminSupabase().rpc('stage10_admin_change_technician',{p_request_id:id,p_new_technician_id:technicianId,p_admin_id:account.id,p_reason:reason,p_idempotency_key:idempotencyKey,p_expected_job_id:expectedJobId});}
  else throw new OperationError('invalid_action',400,'Yalnız iptal veya usta değişikliği yapılabilir.');
  if(result.error)failStage10Db(result.error,'Operasyon müdahalesi');return {result:result.data};
}

export async function adminOperationContract(requestId:string){requireId(requestId);const account=await requireRole('admin');const {data,error}=await adminSupabase().rpc('stage10_operation_contract',{p_request_id:requestId,p_actor_id:account.id});if(error)failStage10Db(error,'Operasyon durumu');return data as {currentJobId:string|null;stage:string;assignmentSource:string|null;appointmentState:string|null;terminal:boolean;adminInterventionRequired:boolean;effectiveTotal:number|null;currency:string;permissions:Record<string,boolean>};}
