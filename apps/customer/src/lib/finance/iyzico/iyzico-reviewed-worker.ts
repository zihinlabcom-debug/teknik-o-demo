import {IyzicoMarketplaceAdapter,IyzicoSandboxAdapter} from './iyzico-adapter';
import {IyzicoClient,IyzicoMarketplaceClient,type IyzicoMarketplaceTransportLike} from './iyzico-client';
import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {executeReviewedRefund,type ReviewedPorts} from './iyzico-reviewed-refund';

// No HTTP route or cron. The isolated operator supplies the authenticated transport and
// independently verified settlement evidence; neither comes from the administrator form.
// The database rechecks the current admin and matches the immutable original decision.
export function reviewedRefundWorker(db:ReviewedPorts['db'],config:IyzicoSandboxConfig,
 transport:IyzicoMarketplaceTransportLike,evidence:ReviewedPorts['evidence']){
 const ports:ReviewedPorts={db,evidence,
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
