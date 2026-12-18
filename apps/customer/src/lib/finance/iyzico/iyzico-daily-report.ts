import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {IYZICO_SANDBOX_ORIGIN} from './iyzico-config-contract';
import {createIyzicoAuthorization,createIyzicoRandomKey} from './iyzico-signature';
import {parseLosslessReport,reportMinor} from './iyzico-refund-report';
const PATH='/v2/reporting/payment/transactions';
type ProviderRow=Readonly<{type:'PAYMENT'|'CANCEL'|'REFUND';transactionId:string;paymentId:string;
 paymentTxId:string;conversationId:string;basketId:string;amountMinor:number;currency:'TRY';
 phase:string;transactionDate:string}>;
const fail=(code:string):never=>{throw Error(code);};
const numeric=(value:unknown):string=>{
 const s=typeof value==='string'?value:null;
 if(!s||!/^\d{1,24}$/.test(s))throw Error('daily_report_id');return s;
};
const bounded=(value:unknown):string=>{
 if(typeof value!=='string'||value.length<1||value.length>128)throw Error('daily_report_text');return value;
};
function pageNumber(value:unknown){const s=typeof value==='string'?value:null;
 if(!s||!/^\d{1,3}$/.test(s))fail('daily_report_pagination');return Number(s);}
/** Complete, lossless, GET-only Sandbox daily snapshot. No money endpoint is reachable. */
export async function readDailyTransactions(config:IyzicoSandboxConfig,day:string,
 fetchImpl:typeof fetch=fetch,randomKey:()=>string=createIyzicoRandomKey):Promise<{day:string;pages:number;rows:ProviderRow[]}>{
 if(config.baseUrl!==IYZICO_SANDBOX_ORIGIN||!/^\d{4}-\d{2}-\d{2}$/.test(day))fail('daily_report_scope');
 const rows:ProviderRow[]=[],seen=new Map<string,string>();let pages=0,total=0;
 do{
  pages++;
  const url=new URL(PATH,IYZICO_SANDBOX_ORIGIN);
  url.search=new URLSearchParams({transactionDate:day,page:String(pages)}).toString();
  const signed=createIyzicoAuthorization(config,randomKey(),PATH,'');
  const res=await fetchImpl(url,{method:'GET',headers:{authorization:signed.authorization,'x-iyzi-rnd':signed.randomKey,accept:'application/json'},
   redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(config.timeoutMs,15000))});
  if(!res.ok||!res.body)throw Error('daily_report_transport');
  const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>1_000_000){await reader.cancel();fail('daily_report_limit');}raw+=decoder.decode(value,{stream:true});}
  const body=parseLosslessReport(raw+decoder.decode());
  if(body.status!=='success'||!Array.isArray(body.transactions)||pageNumber(body.currentPage)!==pages)
   throw Error('daily_report_pagination');
  const count=pageNumber(body.totalPageCount);
  if(count<1||count>100||total&&count!==total)fail('daily_report_pagination');total=count;
  for(const rawTx of body.transactions){
   if(!rawTx||typeof rawTx!=='object'||Array.isArray(rawTx))fail('daily_report_row');
   const tx=rawTx as Record<string,unknown>,type=tx.transactionType;
   if(type!=='PAYMENT'&&type!=='CANCEL'&&type!=='REFUND')throw Error('daily_report_type');
   if(typeof tx.transactionDate!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(tx.transactionDate)||
    tx.transactionDate.slice(0,10)!==day||tx.transactionCurrency!=='TRY')throw Error('daily_report_day_currency');
   const row:ProviderRow={type,transactionId:numeric(tx.transactionId),paymentId:numeric(tx.paymentId),
    paymentTxId:numeric(tx.paymentTxId),conversationId:bounded(tx.conversationId),
    basketId:bounded(tx.basketId),amountMinor:reportMinor(tx.price),currency:'TRY',
    phase:bounded(tx.paymentPhase),transactionDate:tx.transactionDate};
   const key=type+':'+row.transactionId,canonical=JSON.stringify(row),prior=seen.get(key);
   if(prior!==undefined){if(prior!==canonical)fail('daily_report_duplicate_conflict');continue;}
   seen.set(key,canonical);rows.push(row);
  }
 }while(pages<total);
 rows.sort((a,b)=>a.type.localeCompare(b.type)||a.transactionId.localeCompare(b.transactionId));
 return {day,pages,rows};
}
