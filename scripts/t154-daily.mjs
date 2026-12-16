// Offline composition only. No HTTP implementation, credentials or scheduler registration.
// The injected reader authenticates the provider response and checks its conversation ID.
const dayMs=86400000;
function minor(value){
 if(!/^\d{1,10}(?:\.\d{1,2}0*)?$/.test(String(value)))throw Error('unresolved_precision');
 return Math.round(Number(value)*100);
}
function id(value){
 if(typeof value==='number'&&!Number.isSafeInteger(value)||!['string','number'].includes(typeof value)||!/^[\w:-]{1,128}$/.test(String(value)))throw Error('invalid_reference');
 return String(value);
}
export async function readDaily(day,readVerifiedPage){
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||new Date(day).toISOString().slice(0,10)!==day)throw Error('invalid_day');
 const rows=[],seen=new Set();
 let pages;
 for(let page=1;page<=(pages??1);page++){
  const receipt=await readVerifiedPage('/v2/reporting/payment/transactions',{transactionDate:day,page});
  const p=receipt?.body;
  if(receipt?.verified!==true||p?.status!=='success'||p.currentPage!==page||!Number.isSafeInteger(p.totalPageCount)||
    p.totalPageCount<0||p.totalPageCount>10000||pages!==undefined&&pages!==p.totalPageCount||
    !Array.isArray(p.transactions)||(!p.totalPageCount&&p.transactions.length))throw Error('incomplete_report');
  pages=p.totalPageCount;
  for(const t of p.transactions){
   const key=[id(t.transactionType),id(t.transactionId),id(t.paymentTxId)].join('/');
   if(seen.has(key))throw Error('duplicate_provider_row');
   seen.add(key);
   const reversal=t.transactionType==='REFUND'||t.transactionType==='CANCEL';
   const statusMissing=reversal&&t.transactionStatus===undefined;
   if(t.transactionCurrency!=='TRY'||(!statusMissing&&![1,2].includes(t.transactionStatus)))throw Error('unverified_transaction');
   const operation=({CANCEL:'cancel',REFUND:'refund',PAYMENT:({PRE_AUTH:'authorize',POST_AUTH:'capture',AUTH:'direct_charge'})[t.paymentPhase]})[t.transactionType];
   if(typeof operation!=='string')throw Error('unsupported_operation');
   const row={paymentId:id(t.paymentId),item:id(t.paymentTxId),operation,amountMinor:minor(reversal?t.price:t.paidPrice),reference:key};
   if(reversal&&(row.amountMinor<=0||row.amountMinor>minor(t.paidPrice)))throw Error('invalid_reversal_amount');
   if(statusMissing)row.statusUnresolved=true;
   if(t.transactionType==='PAYMENT'){
    row.approved=t.transactionStatus===2;
    // Do not infer a transfer from an approval. Compare the declared allocation only.
    if(t.subMerchantPayoutAmount!=null){
     row.payoutMinor=minor(t.subMerchantPayoutAmount);
     // A seller's net payout may already exclude provider fees. Only a separately
     // evidenced gross seller price can establish the platform share.
     if(t.subMerchantPrice!=null&&operation!=='authorize'){
      const gross=minor(t.subMerchantPrice);
      if(gross>row.amountMinor)throw Error('invalid_seller_share');
      row.commissionMinor=row.amountMinor-gross;
     }
    }
    if(t.iyzicoCommission!=null&&t.iyzicoFee!=null){
     try{row.feeMinor=minor(t.iyzicoCommission)+minor(t.iyzicoFee);}catch{row.feeUnresolved=true;}
    }else if(operation!=='authorize')row.feeUnresolved=true;
   }
   rows.push(row);
  }
 }
 return rows;
}
export function compareDaily(local,provider){
 const findings=[];
 const byKey=rows=>{
  const groups=new Map();
  for(const r of rows){
   const key=JSON.stringify([r.paymentId,r.item,r.operation]);
   if(!Number.isSafeInteger(r.amountMinor)||r.amountMinor<0)throw Error('invalid_minor');
   const group=groups.get(key)??[];
   group.push(r);groups.set(key,group);
  }
  return groups;
 };
 const a=byKey(local),b=byKey(provider);
 for(const k of new Set([...a.keys(),...b.keys()])){
  const left=a.get(k)??[],right=b.get(k)??[];
  const issue=code=>findings.push({key:k,code});
  if(!left.length||!right.length){issue(!left.length?'missing_local':'missing_provider');continue;}
  if(left.length!==right.length)issue('count');
  const amounts=rows=>rows.map(r=>r.amountMinor).sort((x,y)=>x-y).join(',');
  if(amounts(left)!==amounts(right))issue('amount');
  if(left.length!==1||right.length!==1){
   if(right.some(r=>r.statusUnresolved))issue('reversal_status_unverified');
   const refs=rs=>rs.map(r=>JSON.stringify([r.reference,r.amountMinor])).sort().join('|');
   if([...left,...right].some(r=>!r.reference)||refs(left)!==refs(right))issue('reference_review');
   continue;
  }
  const l=left[0],r=right[0];
  for(const field of ['approved','payoutMinor','feeMinor','commissionMinor','transferredMinor']){
   if(l[field]!==r[field]||r[field]===null)issue(field);
  }
  if(l.reference&&r.reference&&l.reference!==r.reference)issue('reference_review');
  if(r.feeUnresolved)issue('fee_precision');
  if(r.statusUnresolved)issue('reversal_status_unverified');
  if(r.approved&&r.transferredMinor==null)issue('settlement_required');
 }
 return findings;
}
// A durable store must serialize runDay and upsert by day. A failed fetch cannot clear a prior report.
// A settlement file alone does not prove receipt at a technician's bank.
// Never infer a transfer from afterSettlement, a date, or a payout instruction.
export function compareSettlement(rows,file){
 if(file?.verified!==true||!Array.isArray(file.rows))throw Error('unverified_settlement');
 const findings=[],seen=new Set(),matched=new Set();
 for(const s of file.rows){
  const item=id(s.paymentTxId),ref=id(s.settlementReferenceCode);
  const key=JSON.stringify([item,ref,s.transactionStatus]);
  if(seen.has(key))throw Error('duplicate_settlement');
  seen.add(key);
  const candidates=rows.filter(r=>r.item===item&&(
   s.transactionStatus==='PAYMENT'?['capture','direct_charge'].includes(r.operation):
   s.transactionStatus==='REFUND'?r.operation==='refund':s.transactionStatus==='CANCEL'&&r.operation==='cancel'));
  if(candidates.length!==1){findings.push({key,code:'settlement_unmatched'});continue;}
  const row=candidates[0];
  if(matched.has(row))findings.push({key,code:'multiple_settlements_review'});
  matched.add(row);
  if(s.transactionStatus!=='PAYMENT'){
   if(s.settlementPriceTRY==null||minor(s.settlementPriceTRY)!==row.amountMinor)
    findings.push({key,code:'reversal_settlement_review'});
  }
  if(s.transactionStatus==='PAYMENT'&&minor(s.subMerchantPayout)!==row.payoutMinor)findings.push({key,code:'settlement_payout'});
  if(!s.settlementDate||s.settlementPriceTRY==null)findings.push({key,code:'settlement_incomplete'});
 }
 for(const row of rows){
  if((row.approved||['refund','cancel'].includes(row.operation))&&!matched.has(row))
   findings.push({key:JSON.stringify([row.paymentId,row.item,row.operation,row.reference]),code:'missing_settlement'});
 }
 return findings;
}
export async function dailyTick(now,store,readVerifiedPage,readVerifiedSettlement){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul'}).format(new Date(now.getTime()-dayMs));
 return store.runDay(day,async()=>{
  const local=await store.snapshot(day);
  const provider=await readDaily(day,readVerifiedPage);
  const differences=compareDaily(local,provider);
  if(readVerifiedSettlement)differences.push(...compareSettlement(provider,await readVerifiedSettlement(day)));
  else differences.push({code:'settlement_file_missing',key:day});
  return store.record(day,{differences,rows:provider.length,moneyMoved:false},provider);
 });
}

// Inject a transaction-scoped, parameterized SQL client on the isolated replica.
// Snapshot and write use Europe/Istanbul boundaries. Line-item identifiers come from the item journal.
export function localDailyStore(client){
 return {
  async runDay(day,fn){
   await client.query('begin');
   try{
    await client.query("set local time zone 'Europe/Istanbul'");
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,154))',[day]);
    const value=await fn();await client.query('commit');return value;
   }catch(e){await client.query('rollback');throw e;}
  },
  async snapshot(day){
   const {rows}=await client.query(`select o.payment_id "paymentId",coalesce(o.payment_transaction_id,it.payment_transaction_id) item,
     o.operation,round(o.amount*100)::float8 "amountMinor",
     case when o.operation in ('capture','direct_charge') then a.state='approved' end approved,
     case when o.operation in ('capture','direct_charge') then a.technician_minor::float8 end "payoutMinor",
     case when o.operation in ('capture','direct_charge') then a.platform_minor::float8 end "commissionMinor",
     case when o.operation='capture' then j.total_minor::float8 end "feeMinor"
    from public.finance_iyzico_operations o left join public.finance_payment_items it on it.intent_id=o.intent_id
    left join public.finance_payout_assignments a on a.item_id=it.id and a.state<>'superseded'
    left join public.t154_marketplace_adjustments j on j.intent_id=o.intent_id and j.kind='provider_cost'
    where o.state='succeeded' and o.signature_verified and o.operation in ('authorize','capture','direct_charge','cancel','refund')
    and o.updated_at>=$1::date and o.updated_at<$1::date+1`,[day]);
   return rows.map(r=>Object.fromEntries(Object.entries(r).filter(([,v])=>v!==null)));
  },
  async record(day,report,rows){
   const result=await client.query('select t100_private.t154_import_day($1,$2,$3) summary',[day,JSON.stringify(rows),JSON.stringify(report.differences)]);
   return result.rows[0].summary;
  }
 };
}
export function scheduleLocal({clock,arm,run,onError}){
 let stopped=false,timer;
 const next=()=>{
  const now=clock(),at=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),1);
  timer=arm(async()=>{if(stopped)return;try{await run(clock());}catch(e){onError(e);}finally{if(!stopped)next();}},at+(at<=now.getTime()?dayMs:0)-now.getTime());
 };
 next();
 return ()=>{stopped=true;clearTimeout(timer);};
}
