// Read-only evidence snapshots. Only `.from().select().eq()` and read RPCs are used, so the
// same code works against the TEST service-role client and the local PG bridge.
const mask=v=>typeof v==='string'&&v.length>6?`…${v.slice(-6)}`:v??null;

// finance_iyzico_operations is not readable by service_role (revoked by design, migration
// 20261014193758 line 112). Operations are read through the product's read-only RPC
// finance_iyzico_get_operation, using the deterministic server keys the product itself derives
// (stage12IyzicoOperationKeys) plus every operation id exposed on finalizations/T142 cases.
// Retrieve operations (attempt-scoped keys) are therefore not enumerated.
let keysFn=null;
async function opKeys(){
  if(!keysFn){const {fileURLToPath,pathToFileURL}=await import('node:url');const path=await import('node:path');
    const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
    keysFn=(await import(pathToFileURL(path.join(root,'apps/customer/src/lib/finance/iyzico/iyzico-stage12-contract.ts')).href)).stage12IyzicoOperationKeys;}
  return keysFn;
}
export async function operationsFor(db,{intents,fin,cases,jobs,parts=[]}){
  const keys=await opKeys();const ids=new Map();
  for(const p of parts){try{if(['capture','refund'].includes(p.operation))ids.set(keys({intentId:p.intent_id},p.operation,p.id).operationId,p.intent_id);}catch{}}
  for(const i of intents){
    const add=(op,d)=>{try{ids.set(keys({intentId:i.id},op,d).operationId,i.id);}catch{}};
    add('authorize','initial');add('direct_charge','customer-authorized');add('cancel','terminal');add('refund','full-balance');
    for(const j of jobs)add('capture',j.id);for(const f of fin)add('capture',f.id);
  }
  for(const f of fin)if(f.provider_operation_id&&!ids.has(f.provider_operation_id))ids.set(f.provider_operation_id,null);
  for(const c of cases)for(const k of [c.action_operation_id,c.additional_operation_id])if(k&&!ids.has(k))ids.set(k,null);
  const out=[];
  for(const [id,intentId] of ids){
    const {data,error}=await db.rpc('finance_iyzico_get_operation',{p_operation_id:id});
    if(error||!data)continue;
    out.push({operation:data.operation,operation_id:id,state:data.state,amount:data.money?.amount??null,
      provider_phase:data.result?.providerPhase??null,signature_verified:data.result?.signatureVerified===true,
      error_code:data.result?.errorCode??null,payment_id:data.paymentId??null,intent_id:intentId,created_at:data.createdAt});
  }
  return out.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
}

export async function snapshot(db,requestId){
  const q=async(table,cols)=>{const {data,error}=await db.from(table).select(cols).eq('service_request_id',requestId);if(error)throw new Error(`${table}: ${error.message}`);return data??[];};
  const [intents,ledger,tx,issues,fin,sim,cases,jobs]=await Promise.all([
    q('finance_payment_intents','id,purpose,provider,environment,status,amount,authorized_amount,captured_amount,refunded_amount'),
    q('finance_ledger_entries','account,direction,amount,intent_id,transaction_id'),
    q('finance_transactions','operation,status,amount,intent_id,idempotency_key'),
    q('finance_reconciliation_issues','code,status'),
    q('t100_finalizations','id,action,state,amount,multi_payment,attempt_count,last_error_code,provider_operation_id'),
    q('t100_distribution_simulations','total_minor,technician_minor,platform_minor,purpose,mode'),
    q('t142_additional_cost_cases','state,decision,action_amount,action_operation_id,additional_operation_id'),
    q('service_jobs','id,status'),
  ]);
  let parts=[];
  if(fin.length){const {data,error}=await db.from('t103_finance_parts').select('id,intent_id,operation,state,amount').in('finalization_id',fin.map(x=>x.id));if(!error)parts=data??[];}
  const ops=await operationsFor(db,{intents,fin,cases,jobs,parts});
  const {data:request,error:reqError}=await db.from('service_requests').select('status').eq('id',requestId).maybeSingle();
  if(reqError)throw new Error(`service_requests: ${reqError.message}`);
  return {
    request:request?.status??null,
    intents:intents.map(i=>({...i,id:mask(i.id)})),
    ops:ops.map(o=>({...o,operation_id:mask(o.operation_id),payment_id:mask(o.payment_id),intent_id:mask(o.intent_id)})),
    ledger:ledger.map(l=>({...l,intent_id:mask(l.intent_id),transaction_id:mask(l.transaction_id)})),
    tx:tx.map(t=>({...t,intent_id:mask(t.intent_id),idempotency_key:mask(t.idempotency_key)})),
    issues,fin:fin.map(f=>({...f,id:mask(f.id),provider_operation_id:mask(f.provider_operation_id)})),sim,
    cases:cases.map(c=>({state:c.state,decision:c.decision,action_amount:c.action_amount})),jobs:jobs.map(j=>({status:j.status})),
    parts:parts.map(p=>({operation:p.operation,state:p.state,amount:p.amount,intent_id:mask(p.intent_id)})),
  };
}

/** Global counters used to prove that protected legacy rows are untouched. */
export async function globalCounts(db){
  const count=async(table,filter)=>{let b=db.from(table).select('id');if(filter)b=b.eq(filter[0],filter[1]);const {data,error}=await b;if(error)throw new Error(`${table}: ${error.message}`);return data.length;};
  return {
    intents:await count('finance_payment_intents'),
    ledger:await count('finance_ledger_entries'),tx:await count('finance_transactions'),
    issues:await count('finance_reconciliation_issues'),openIssues:await count('finance_reconciliation_issues',['status','open']),
    // Global operation counts need direct table access, which service_role does not have.
    operations:'not readable by service_role (finance_iyzico_get_operation only)',
  };
}

export async function protectedRows(db,ids){
  const out={};
  for(const id of ids.intents??[]){const {data}=await db.from('finance_payment_intents').select('status,version').eq('id',id).maybeSingle();out[`intent…${id.slice(-6)}`]=data;}
  for(const id of ids.issues??[]){const {data}=await db.from('finance_reconciliation_issues').select('status,resolved_at').eq('id',id).maybeSingle();out[`issue…${id.slice(-6)}`]=data;}
  return out;
}

/** Integrity invariants over one request's evidence (T18/T28). */
export function integrity(s){
  const problems=[];
  const opsKey=new Map();
  for(const o of s.ops){if(o.state==='succeeded'){const k=`${o.operation}:${o.intent_id}`;opsKey.set(k,(opsKey.get(k)??0)+1);}}
  for(const [k,n] of opsKey)if(n>1&&!k.startsWith('refund'))problems.push(`duplicate_succeeded_operation:${k}x${n}`);
  if(s.ops.some(o=>o.state==='in_flight'))problems.push('in_flight_operation_left');
  if(s.ops.some(o=>o.state==='succeeded'&&o.signature_verified!==true&&o.operation!=='cancel'))problems.push('unsigned_success');
  const succeededTx=s.tx.filter(t=>t.status==='succeeded');
  const txKeys=new Set();for(const t of succeededTx){const k=t.idempotency_key;if(txKeys.has(k))problems.push(`duplicate_transaction_key:${k}`);txKeys.add(k);}
  for(const i of s.intents){
    const cap=Number(i.captured_amount??0),ref=Number(i.refunded_amount??0),auth=Number(i.authorized_amount??0);
    if(cap>Number(i.amount)+1e-9)problems.push(`captured_exceeds_amount:${i.id}`);
    if(ref>cap+1e-9)problems.push(`refund_exceeds_capture:${i.id}`);
    if(auth>Number(i.amount)+1e-9)problems.push(`authorized_exceeds_amount:${i.id}`);
    const capTx=succeededTx.filter(t=>t.intent_id===i.id&&t.operation==='capture').reduce((a,t)=>a+Number(t.amount),0);
    if(Math.abs(capTx-cap)>0.005&&['captured','partially_refunded','refunded'].includes(i.status))problems.push(`capture_tx_mismatch:${i.id}:${capTx}!=${cap}`);
  }
  // Ledger: per transaction, debits equal credits.
  const byTx=new Map();
  for(const l of s.ledger){const k=l.transaction_id;const e=byTx.get(k)??{d:0,c:0};if(l.direction==='debit')e.d+=Number(l.amount);else e.c+=Number(l.amount);byTx.set(k,e);}
  for(const [k,e] of byTx)if(Math.abs(e.d-e.c)>0.005)problems.push(`ledger_unbalanced:${k}`);
  for(const sim of s.sim)if(sim.technician_minor+sim.platform_minor!==sim.total_minor)problems.push('distribution_split_mismatch');
  problems.push(...terminalCoupling(s));
  return problems;
}

/**
 * T149 permanent regression check: verified money movement and the service's terminal state
 * must never drift apart. Runs inside integrity(), so every scenario and T18 enforce it.
 *  - a verified refund/cancel finalization must leave no active job and a cancelled request;
 *  - a verified distribute finalization must leave the job completed;
 *  - every T103 part verified, or every captured intent fully refunded by signed refunds, while a
 *    refund finalization exists, means that finalization must itself be verified.
 */
export function terminalCoupling(s){
  const out=[];const active=(s.jobs??[]).filter(j=>['assigned','in_progress'].includes(j.status));
  for(const f of s.fin??[]){
    if(f.state==='verified'&&['refund','cancel'].includes(f.action)){
      if(active.length)out.push(`terminal_decoupled:verified_${f.action}_job_${active.map(j=>j.status).join('+')}`);
      if(s.request!==undefined&&s.request!=='cancelled')out.push(`terminal_decoupled:verified_${f.action}_request_${s.request}`);
    }
    if(f.state==='verified'&&f.action==='distribute'&&!(s.jobs??[]).some(j=>j.status==='completed'))out.push('terminal_decoupled:verified_distribute_job_not_completed');
    if(f.state!=='verified'&&f.multi_payment&&(s.parts??[]).length&&(s.parts??[]).every(p=>p.state==='verified'))out.push(`terminal_decoupled:parts_verified_finalization_${f.state}`);
  }
  const captured=(s.intents??[]).filter(i=>Number(i.captured_amount??0)>0);
  const fullyRefunded=captured.length>0&&captured.every(i=>i.status==='refunded'&&Number(i.refunded_amount)===Number(i.captured_amount));
  const refundsSigned=(s.ops??[]).filter(o=>o.operation==='refund').every(o=>o.state==='succeeded'&&o.signature_verified===true);
  for(const f of (s.fin??[]).filter(x=>x.action==='refund'))
    if(fullyRefunded&&refundsSigned&&f.state!=='verified')out.push(`terminal_decoupled:money_refunded_finalization_${f.state}`);
  return out;
}
