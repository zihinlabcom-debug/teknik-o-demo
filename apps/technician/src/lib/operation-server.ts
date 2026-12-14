import 'server-only';
import {adminSupabase} from '@/lib/account-supabase';
import {OperationError} from '@/lib/operation-error';
import {requireRole,requireId,failDb} from '@/lib/operation-guard';
import {boilerTechnicianSummary} from '../../../../src/lib/service-request-assessment-display';
import {captureCompletedIyzicoJob,prepareIyzicoJobCompletion} from '@/lib/finance/iyzico-job-capture';
import {isPaymentEligibilityRefusal,PAYMENT_ACCOUNT_REQUIRED_MESSAGE} from '@/lib/finance/payment-eligibility';

export {OperationError,operationErrorResponse} from '@/lib/operation-error';

export async function acceptTechnicianDispatch(dispatchId:string){
  requireId(dispatchId);
  const account=await requireRole('technician');
  const db=adminSupabase();

  const key=`dispatch:${dispatchId}:${account.id}`;

  const {data:dispatch,error:dispatchError}=await db.from('service_dispatches')
    .select('service_request_id').eq('id',dispatchId).maybeSingle();
  if(dispatchError)failDb(dispatchError,'Teklif kontrolü');
  if(!dispatch)throw new OperationError('not_found',404,'Teklif bulunamadı.');
  const {data:exclusion,error:exclusionError}=await db.from('service_request_technician_exclusions')
    .select('service_request_id').eq('service_request_id',dispatch.service_request_id)
    .eq('technician_id',account.id).maybeSingle();
  if(exclusionError)failDb(exclusionError,'Teklif uygunluğu');
  if(exclusion)throw new OperationError('technician_excluded',403,'İptal ettiğiniz talebi tekrar kabul edemezsiniz.');

  const {data,error}=await db.rpc('accept_service_dispatch',{
    p_dispatch_id:dispatchId,
    p_technician_id:account.id,
    p_idempotency_key:key,
  });

  if(error){
    if(error.message==='Technician is excluded from this request')
      throw new OperationError('technician_excluded',403,'İptal ettiğiniz talebi tekrar kabul edemezsiniz.');
    if(isPaymentEligibilityRefusal(error.message))
      throw new OperationError('payment_account_required',403,PAYMENT_ACCOUNT_REQUIRED_MESSAGE);
    failDb(error,'İş kabulü');
  }
  // An old idempotency entry can outlive cancellation; do not return it as an active acceptance.
  const {data:accepted,error:acceptedError}=await db.from('service_jobs').select('status')
    .eq('id',data).eq('technician_id',account.id).maybeSingle();
  if(acceptedError)failDb(acceptedError,'Atama kontrolü');
  if(!accepted||!['assigned','in_progress'].includes(accepted.status))
    throw new OperationError('assignment_closed',409,'Bu atama artık aktif değil.');
  return {id:data};
}

export async function startTechnicianJob(jobId:string){
  requireId(jobId);
  const account=await requireRole('technician');
  const db=adminSupabase();

  const {data,error}=await db.rpc('start_service_job',{
    p_job_id:jobId,
    p_technician_id:account.id,
  });

  if(error)failDb(error,'İş başlatma');
  return {id:data};
}

export async function completeTechnicianJob(jobId:string,ip='127.0.0.1',lower?:unknown){
  requireId(jobId);
  const account=await requireRole('technician');
  const db=adminSupabase();
  // A technician report never captures money. Customer decision / timeout owns finalization.
  void ip;
  if(lower!==undefined){
    const {finalAmount,reason}=(lower??{}) as Record<string,unknown>;
    if(typeof finalAmount!=='string'||!/^\d{1,10}([.,]\d{1,2})?$/.test(finalAmount)||Number(finalAmount.replace(',','.'))<=0||
      typeof reason!=='string'||reason.trim().length<10||reason.length>1000)
      throw new OperationError('invalid_input',400,'Geçerli bir bedel ve en az 10 karakterlik gerekçe girin.');
    const {error}=await db.rpc('t154_complete_service_job_with_final_price',{
      p_job_id:jobId,p_technician_id:account.id,p_final_amount:finalAmount.replace(',','.'),p_reason:reason.trim()
    });
    if(error)throw new OperationError('invalid_state',409,'Düşük bedel bildirilemedi. Tutarı, randevuyu ve ek maliyet durumunu kontrol edin.');
    return {id:jobId,completion:'awaiting_customer' as const};
  }
  const {data,error}=await db.rpc('complete_service_job',{
    p_job_id:jobId,
    p_technician_id:account.id,
  });
  if(error)failDb(error,'İş tamamlama');
  const {data:job,error:jobError}=await db.from('service_jobs').select('status')
    .eq('id',jobId).eq('technician_id',account.id).maybeSingle();
  if(jobError)failDb(jobError,'İş durumu');
  if(!job)throw new OperationError('not_found',404,'İş bulunamadı.');
  if(job.status==='completed')return {id:data,completion:'completed' as const};
  if(!['assigned','in_progress'].includes(job.status))
    throw new OperationError('invalid_state',409,'İşlem mevcut durumda yapılamaz.');
  return {id:data,completion:'awaiting_customer' as const};
}
type AppointmentDbError={message?:string}|null;

function failAppointmentDb(error:AppointmentDbError):never{
  const raw=error?.message??'';

  if(/Technician is not assigned to this job/i.test(raw))
    throw new OperationError('forbidden',403,'Bu iş size atanmış değil.');

  if(/Technician account is not active/i.test(raw))
    throw new OperationError('invalid_state',409,'Usta hesabı aktif değil.');

  if(/Active appointment already exists for this job/i.test(raw))
    throw new OperationError('appointment_exists',409,'Bu iş için zaten aktif bir randevu var.');

  if(/Appointment scheduling window has expired/i.test(raw))
    throw new OperationError('appointment_window_expired',409,'Randevu belirleme süresi doldu.');

  if(/Appointment cannot start in the past/i.test(raw))
    throw new OperationError('invalid_appointment_time',409,'Randevu geçmiş bir saate verilemez.');

  if(/Appointment cannot start after 20:00/i.test(raw))
    throw new OperationError('invalid_appointment_time',409,'Randevu başlangıcı 20:00 sonrasında olamaz.');

  if(/Appointment date must match requested service date/i.test(raw))
    throw new OperationError('appointment_date_locked',409,'Randevu tarihi müşterinin seçtiği tarihle aynı olmalıdır.');

  if(/Immediate appointment must be within 24 hours of assignment/i.test(raw))
    throw new OperationError('appointment_out_of_window',409,'Hemen talebinde randevu atamadan sonraki 24 saat içinde olmalıdır.');

  if(/Job is not available for appointment scheduling/i.test(raw))
    throw new OperationError('invalid_state',409,'İş randevu oluşturulabilecek durumda değil.');

  if(/Immediate request cannot contain a requested service date|Invalid requested service mode/i.test(raw))
    throw new OperationError('invalid_state',409,'Hizmet talebinin randevu bilgileri geçerli değil.');

  if(/Job not found|Service request not found/i.test(raw))
    throw new OperationError('not_found',404,'Kayıt bulunamadı.');

  failDb(error,'Randevu oluşturma');
}

function normalizeAppointmentStart(value:unknown){
  if(
    typeof value!=='string'
    || value.length>64
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ){
    throw new OperationError(
      'invalid_appointment_time',
      400,
      'Geçerli bir randevu tarihi ve saati gerekli.'
    );
  }

  const parsed=new Date(value);

  if(Number.isNaN(parsed.getTime())){
    throw new OperationError(
      'invalid_appointment_time',
      400,
      'Geçerli bir randevu tarihi ve saati gerekli.'
    );
  }

  return parsed.toISOString();
}

export async function createTechnicianAppointment(jobId:string,startsAt:unknown){
  requireId(jobId);
  const account=await requireRole('technician');
  const normalizedStart=normalizeAppointmentStart(startsAt);
  const db=adminSupabase();

  const {data,error}=await db.rpc('create_service_appointment',{
    p_job_id:jobId,
    p_technician_id:account.id,
    p_starts_at:normalizedStart,
  });

  if(error)failAppointmentDb(error);

  return {id:data};
}
export async function technicianOffers(limit?:50){
  const account=await requireRole('technician');
  const db=adminSupabase();

  let candidateQuery=db
    .from('service_dispatch_candidates')
    .select('dispatch_id,offered_at')
    .eq('technician_id',account.id)
    .eq('status','offered')
    .order('offered_at',{ascending:false});
  if(limit===50)candidateQuery=candidateQuery.limit(50);
  const {data:cands,error}=await candidateQuery;

  if(error)failDb(error,'Yeni işler');

  const dispatchIds=(cands??[]).map(c=>c.dispatch_id);
  if(!dispatchIds.length)return [];

  const {data:dispatches}=await db
    .from('service_dispatches')
    .select('id,service_request_id,quote_id,status')
    .in('id',dispatchIds)
    .in('status',['pending','broadcasting']);

  const requestIds=(dispatches??[]).map(d=>d.service_request_id);
  const quoteIds=(dispatches??[]).map(d=>d.quote_id).filter(Boolean);

  const [{data:reqs},{data:quotes},{data:exclusions,error:exclusionError}]=await Promise.all([
    requestIds.length
      ?db.from('service_requests')
        .select('id,category_id,address_id,created_at,assessment_snapshot')
        .in('id',requestIds)
      :Promise.resolve({data:[]}),

    quoteIds.length
      ?db.from('service_quotes')
        .select('id,total_amount,currency,status')
        .in('id',quoteIds)
      :Promise.resolve({data:[]}),
    requestIds.length
      ?db.from('service_request_technician_exclusions').select('service_request_id')
        .eq('technician_id',account.id).in('service_request_id',requestIds)
      :Promise.resolve({data:[],error:null}),
  ]);

  if(exclusionError)failDb(exclusionError,'Teklif uygunluğu');
  const excludedRequests=new Set((exclusions??[]).map(item=>item.service_request_id));

  return (dispatches??[])
    .filter(d=>!excludedRequests.has(d.service_request_id))
    .map(d=>({
      ...d,
      ...(()=>{
        const found=(reqs??[]).find(r=>r.id===d.service_request_id)??null;
        if(!found)return {request:null,diagnosisSummary:[]};
        // T152: only the derived, PII-free preliminary summary leaves the server; never the raw snapshot.
        const {assessment_snapshot:snapshot,...request}=found;
        return {request,diagnosisSummary:boilerTechnicianSummary(snapshot)};
      })(),
      quote:(quotes??[]).find(q=>q.id===d.quote_id)??null,
    }))
    .filter(x=>x.quote?.status==='accepted');
}

const ACTIVE_APPOINTMENT_STATUSES=new Set(['scheduled','confirmed']);
const APPOINTMENT_SCHEDULING_WINDOW_MS=60*60*1000;
const ISTANBUL_DATE_FORMATTER=new Intl.DateTimeFormat('en-US',{
  timeZone:'Europe/Istanbul',
  year:'numeric',
  month:'2-digit',
  day:'2-digit',
});

function hasActiveAppointment(appointments:Array<{status:string}>){
  return appointments.some(appointment=>ACTIVE_APPOINTMENT_STATUSES.has(appointment.status));
}

function appointmentSchedulingExpired(
  job:{status:string;assigned_at:string|null},
  appointments:Array<{status:string}>
){
  if(job.status!=='assigned'||hasActiveAppointment(appointments))return false;

  const assignedAt=Date.parse(job.assigned_at??'');
  return Number.isFinite(assignedAt)&&Date.now()>assignedAt+APPOINTMENT_SCHEDULING_WINDOW_MS;
}

function istanbulToday(){
  const parts=Object.fromEntries(
    ISTANBUL_DATE_FORMATTER.formatToParts(new Date())
      .filter(part=>part.type!=='literal')
      .map(part=>[part.type,part.value])
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
}

export async function technicianActiveJobs(limit?:50){
  const account=await requireRole('technician');
  const db=adminSupabase();

  let jobsQuery=db
    .from('service_jobs')
    .select('id,service_request_id,status,accepted_quote_id,assigned_at,started_at')
    .eq('technician_id',account.id)
    .in('status',['assigned','in_progress'])
    .order('assigned_at',{ascending:false});
  if(limit===50)jobsQuery=jobsQuery.limit(50);
  const {data,error}=await jobsQuery;

  if(error)failDb(error,'Aktif işler');

  const quoteIds=(data??[])
    .map(j=>j.accepted_quote_id)
    .filter(Boolean);

  const jobIds=(data??[]).map(job=>job.id);

  const [{data:quotes},{data:appointments}]=await Promise.all([
    quoteIds.length
      ?db.from('service_quotes')
        .select('id,total_amount,currency')
        .in('id',quoteIds)
      :Promise.resolve({data:[]}),

    jobIds.length
      ?db.from('service_appointments')
        .select('job_id,status')
        .in('job_id',jobIds)
        .in('status',['scheduled','confirmed'])
      :Promise.resolve({data:[]}),
  ]);

  return (data??[]).map(j=>{
    const jobAppointments=(appointments??[]).filter(appointment=>appointment.job_id===j.id);

    return {
      ...j,
      quote:(quotes??[]).find(q=>q.id===j.accepted_quote_id)??null,
      has_active_appointment:hasActiveAppointment(jobAppointments),
      appointment_scheduling_expired:appointmentSchedulingExpired(j,jobAppointments),
    };
  });
}

export async function technicianJobDetail(id:string){
  requireId(id);
  const account=await requireRole('technician');
  const db=adminSupabase();

  const {data:job,error}=await db
    .from('service_jobs')
    .select('id,service_request_id,dispatch_id,accepted_quote_id,technician_id,status,assigned_at,started_at,completed_at,cancelled_at')
    .eq('id',id)
    .eq('technician_id',account.id)
    .maybeSingle();

  if(error)failDb(error,'İş detayı');
  if(!job)throw new OperationError('not_found',404,'İş bulunamadı.');

  const [{data:req},{data:quote},{data:appointments}]=await Promise.all([
    db.from('service_requests')
      .select('id,category_id,address_id,status,requested_service_mode,requested_service_date')
      .eq('id',job.service_request_id)
      .maybeSingle(),

    db.from('service_quotes')
      .select('id,total_amount,currency,status')
      .eq('id',job.accepted_quote_id)
      .maybeSingle(),

    db.from('service_appointments')
      .select('id,status,starts_at,ends_at')
      .eq('job_id',job.id)
      .order('starts_at'),
  ]);

  const [{data:category},{data:address}]=await Promise.all([
    req?.category_id?db
      .from('service_categories')
      .select('name')
      .eq('id',req.category_id)
      .maybeSingle():Promise.resolve({data:null}),
    req?.address_id?db
      .from('customer_addresses')
      .select('address_line,label,city_id,district_id')
      .eq('id',req.address_id)
      .maybeSingle():Promise.resolve({data:null}),
  ]);

  const jobAppointments=appointments??[];
  const requestedDate=req?.requested_service_date??null;

  return {
    ...job,
    request:req,
    quote,
    category,
    address,
    appointments:jobAppointments,
    has_active_appointment:hasActiveAppointment(jobAppointments),
    appointment_scheduling_expired:appointmentSchedulingExpired(job,jobAppointments),
    scheduled_service_date_reached:
      typeof requestedDate==='string'
      && requestedDate<=istanbulToday(),
  };
}
