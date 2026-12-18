// T154 G10: refund figures come from the server-side balance (booked refunds), never from the form.
export type RefundBalance={priorMinor:number;remainingMinor:number};
export function financeCommand(actor:{id:string;role:string},form:FormData,balance?:RefundBalance){
 if(actor.role!=='admin')throw Error('forbidden');
 const field=(k:string)=>String(form.get(k)??'').trim();
 const id=(k:string)=>{
  const value=field(k);
  if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value))throw Error('id');
  return value;
 };
 const note=field('note'),action=field('action');
 if(note.length<10||note.length>1000)throw Error('note');
 const common={p_admin_id:actor.id,p_note:note};
 if(action==='evidence')return {rpc:'t154_chargeback_record_evidence',args:{...common,p_case_id:id('case')}};
 if(['won','lost','cancelled'].includes(action))return {rpc:'t154_chargeback_close',args:{...common,p_case_id:id('case'),p_outcome:action}};
 const amount=field('amount').replace(',','.');
 if(!/^\d{1,10}(\.\d{1,2})?$/.test(amount))throw Error('amount');
 const p_intent_id=id('payment');
 if(action==='refund'||action==='full'){
  if(!balance||!Number.isSafeInteger(balance.priorMinor)||!Number.isSafeInteger(balance.remainingMinor))throw Error('balance');
  const minor=Math.round(Number(amount)*100);
  if(minor<=0)throw Error('amount');
  // Booked refunds already cover the whole capture: say so instead of a generic amount error.
  if(balance.priorMinor>0&&balance.remainingMinor<=0)throw Error('fully_refunded');
  // The full button carries the remaining amount the admin saw; a different server figure means a stale screen.
  if(action==='full'&&minor!==balance.remainingMinor)throw Error('stale');
  if(action==='refund'&&minor>balance.remainingMinor)throw Error('exceeds');
  if(action==='refund'&&minor===balance.remainingMinor)throw Error('use_full');
  return {rpc:'t154_decide_reviewed',args:{p_admin_id:actor.id,p_complaint_id:id('complaint'),p_intent_id,
    p_minor:minor,p_prior:balance.priorMinor,p_full:action==='full',p_reason:note}};
 }
 if(action==='reject'){
  if((action==='reject')!==(Number(amount)===0))throw Error('amount');
  return {rpc:'t154_decide_refund',args:{p_admin_id:actor.id,p_complaint_id:id('complaint'),p_intent_id,p_minor:Math.round(Number(amount)*100),p_reason:note}};
 }
 const date=field('deadline'),reference=field('reference');
 if(action!=='open'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(date)||reference.length<3||reference.length>128||Number(amount)<=0)throw Error('input');
 return {rpc:'t154_chargeback_open',args:{...common,p_intent_id,p_amount:amount,p_provider_reference:reference,p_response_deadline:date+':00+03:00'}};
}
