import {IyzicoMarketplaceAdapter,IyzicoSandboxAdapter} from './iyzico-adapter';
import {IyzicoClient,IyzicoMarketplaceClient,type IyzicoMarketplaceTransportLike} from './iyzico-client';
import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {executeReviewedRefund,resumeReviewedRefund,type Instruction,type Mark,type ReviewedPorts} from './iyzico-reviewed-refund';

// The server supplies the authenticated transport and
// independently verified settlement evidence; neither comes from the administrator form.
// The database rechecks the current admin and matches the immutable original decision.
export function reviewedRefundWorker(db:ReviewedPorts['db'],config:IyzicoSandboxConfig,
 transport:IyzicoMarketplaceTransportLike,evidence:ReviewedPorts['evidence'],mark:Mark){
 const ports:ReviewedPorts={db,evidence,mark,
  provider:new IyzicoSandboxAdapter(config,new IyzicoClient(transport)),
  market:new IyzicoMarketplaceAdapter(config,{enabled:true},new IyzicoMarketplaceClient(transport))};
 return async(actor:{role:string;id:string},decision:string,ip:string)=>{
  if(actor.role!=='admin')throw Error('forbidden');
  if(config.baseUrl!=='https://sandbox-api.iyzipay.com')throw Error('sandbox_only');
  const check=await db.query("select exists(select from public.finance_runtime_config where id=1 and provider='iyzico' and environment='sandbox' and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled) enabled",[]);
  if(check.rows[0]?.enabled!==true)throw Error('marketplace_disabled');
  return executeReviewedRefund(actor,decision,ip,ports);
 };
}
/** T154 G10 F02: the same composition, for a decision the database proved was never dispatched. */
export function resumedRefundWorker(db:ReviewedPorts['db'],config:IyzicoSandboxConfig,
 transport:IyzicoMarketplaceTransportLike,evidence:ReviewedPorts['evidence'],mark:Mark){
 const ports:ReviewedPorts={db,evidence,mark,
  provider:new IyzicoSandboxAdapter(config,new IyzicoClient(transport)),
  market:new IyzicoMarketplaceAdapter(config,{enabled:true},new IyzicoMarketplaceClient(transport))};
 return async(decision:string,instruction:Instruction,token:string)=>{
  if(config.baseUrl!=='https://sandbox-api.iyzipay.com')throw Error('sandbox_only');
  return resumeReviewedRefund(decision,'127.0.0.1',ports,instruction,token);
 };
}
