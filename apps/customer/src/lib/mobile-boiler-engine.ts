import 'server-only';
import {createHmac} from 'node:crypto';
import {adminSupabase} from './account-supabase';
import {diagnose} from './diagnosis';
import {productionBoilerAI} from './boiler-ai';
import {productionBoilerRepository} from './boiler-supabase';
import type {BoilerAI} from './boiler-diagnosis';
import type {CategoryEngine} from './service-conversation';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
function integer(name:string,min:number,max:number){const raw=process.env[name];if(!raw||!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)<min||Number(raw)>max)throw new MobileError(503,'mobile_ai_limits_not_configured');return Number(raw)}
export function createMobileBoilerEngine(signal:AbortSignal):CategoryEngine{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 const userLimit=integer('T137_MOBILE_AI_USER_CALLS_PER_HOUR',1,100),globalLimit=integer('T137_MOBILE_AI_GLOBAL_CALLS_PER_HOUR',1,1000),perRequest=integer('T137_MOBILE_AI_CALLS_PER_REQUEST',1,8),maxOutput=integer('T137_MOBILE_AI_MAX_OUTPUT_TOKENS',128,2048),maxInput=integer('T137_MOBILE_AI_MAX_INPUT_CHARACTERS',1000,100000);
 let attempts=0;
 async function reserve(input:unknown){
  if(signal.aborted)throw new MobileError(503,'request_cancelled');
  if(JSON.stringify(input).length>maxInput)throw new MobileError(413,'mobile_ai_input_limit');
  if(++attempts>perRequest)throw new MobileError(429,'mobile_ai_request_limit');
  const db=adminSupabase();
  for(const [scope,limit]of [['actor:'+actor!.id,userLimit],['global',globalLimit]] as const){
   const key=createHmac('sha256',process.env.SUPABASE_SERVICE_ROLE_KEY!).update('t137-mobile-ai:'+scope).digest('hex');
   const result=await db.rpc('email_auth_rate_limit',{p_key:key,p_limit:limit,p_seconds:3600});
   if(result.error)throw new MobileError(503,'mobile_ai_quota_unavailable');if(result.data!==true)throw new MobileError(429,'mobile_ai_hourly_limit');
   if(signal.aborted)throw new MobileError(503,'request_cancelled');
  }
 }
 const aiFactory=():BoilerAI=>{
  const ai=productionBoilerAI({maxCompletionTokens:maxOutput,maxRetries:0,signal}),observations=ai.extractObservedAnswers;
  return {
   async extractIdentity(...args){await reserve(args);return ai.extractIdentity(...args)},
   async classifyAnswer(...args){await reserve(args);return ai.classifyAnswer(...args)},
   async chooseQuestion(...args){await reserve(args);return ai.chooseQuestion(...args)},
   ...(observations?{extractObservedAnswers:async(...args:Parameters<NonNullable<BoilerAI['extractObservedAnswers']>>)=>{await reserve(args);return observations(...args)}}:{}),
  };
 };
 return (message,history,token)=>diagnose(message,history,token,{boiler:{repositoryFactory:productionBoilerRepository,aiFactory}});
}
