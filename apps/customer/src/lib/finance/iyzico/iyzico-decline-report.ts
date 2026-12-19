import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {createIyzicoRandomKey} from './iyzico-signature';
import {getSandboxReport} from './iyzico-cancel-report';
import {reportMinor} from './iyzico-refund-report';

const DETAIL_PATH='/v2/reporting/payment/details';
const DAILY_PATH='/v2/reporting/payment/transactions';
const MAX_PAGES=100;
type Json=Record<string,unknown>;

export type DeclineReportScope=Readonly<{conversationId:string;amountMinor:number;currency:'TRY'}>;
export type DeclineReportEvidence=Readonly<{
  conversationId:string;providerPaymentId:string;amountMinor:number;currency:'TRY';
  paymentStatus:'0';directErrorCode:'10051';transactionDates:readonly string[];pages:number;
  evidenceLevel:'direct_failure_10051_report_unsigned';
}>;
export type DeclineReportReader=(scope:DeclineReportScope)=>Promise<DeclineReportEvidence>;

function fail():never{throw Error('decline_report_unverified');}
function row(v:unknown):Json{if(!v||typeof v!=='object'||Array.isArray(v))fail();return v as Json;}
function id(v:unknown){const s=typeof v==='string'?v:null;if(!s||!/^\d{1,24}$/.test(s))fail();return s;}
function num(v:unknown){const s=typeof v==='string'?v:null;if(!s||!/^\d{1,3}$/.test(s))fail();return Number(s);}
function empty(v:unknown){return v===undefined||v===null||Array.isArray(v)&&v.length===0;}
/** Provider day candidates: the UTC calendar day of createdDate and the Europe/Istanbul day (UTC+3, no DST). */
function days(v:unknown):string[]{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(v))fail();
  const utc=v.slice(0,10),ist=new Date(Date.parse(v)+3*3600_000).toISOString().slice(0,10);
  return utc===ist?[utc]:[utc,ist];
}

/**
 * T154 G13 §5 — evidence for an additional direct charge that our server saw fail with iyzico's own
 * status=failure/errorCode=10051 answer. The reporting detail for the same conversation must show exactly one
 * payment with paymentStatus=0, the same amount and currency, AUTH phase and nothing refunded or cancelled; and no
 * page of the daily report for that day may contain a PAYMENT for the conversation or payment id (contradiction
 * check only: absence alone proves nothing). Reporting responses carry no signature: the result stays unsigned.
 * Only GET reporting endpoints are called; no money endpoint is reachable from here.
 */
export async function readDirectChargeDeclineReport(scope:DeclineReportScope,config:IyzicoSandboxConfig,
  fetchImpl:typeof fetch=fetch,randomKey:()=>string=createIyzicoRandomKey):Promise<DeclineReportEvidence>{
  if(!/^[A-Za-z0-9:_-]{8,128}$/.test(scope.conversationId)||!Number.isSafeInteger(scope.amountMinor)||
    scope.amountMinor<=0||scope.currency!=='TRY')fail();
  const detail=await getSandboxReport(config,DETAIL_PATH,new URLSearchParams({paymentConversationId:scope.conversationId}),
    fetchImpl,randomKey);
  if(detail.status!=='success'||!Array.isArray(detail.payments)||detail.payments.length!==1)fail();
  const p=row(detail.payments[0]);
  const providerPaymentId=id(p.paymentId);
  if(p.paymentConversationId!==scope.conversationId||String(p.paymentStatus)!=='0'||p.phase!=='AUTH'||
    reportMinor(p.price)!==scope.amountMinor||reportMinor(p.paidPrice)!==scope.amountMinor||p.currency!=='TRY'||
    p.paymentRefundStatus!=='NOT_REFUNDED'||!empty(p.cancels)||!empty(p.refunds))fail();
  const transactionDates=days(p.createdDate);
  let pages=0;
  for(const transactionDate of transactionDates){
    let page=0,total=0;
    do{
      page++;pages++;
      const daily=await getSandboxReport(config,DAILY_PATH,new URLSearchParams({transactionDate,page:String(page)}),
        fetchImpl,randomKey);
      if(daily.status!=='success'||!Array.isArray(daily.transactions)||num(daily.currentPage)!==page)fail();
      const count=num(daily.totalPageCount);
      if(count<1||count>MAX_PAGES||total&&count!==total)fail();total=count;
      for(const raw of daily.transactions){
        const tx=row(raw);
        if(tx.conversationId===scope.conversationId||String(tx.paymentId)===providerPaymentId)fail();
      }
    }while(page<total);
  }
  return {conversationId:scope.conversationId,providerPaymentId,amountMinor:scope.amountMinor,currency:'TRY',
    paymentStatus:'0',directErrorCode:'10051',transactionDates,pages,evidenceLevel:'direct_failure_10051_report_unsigned'};
}
