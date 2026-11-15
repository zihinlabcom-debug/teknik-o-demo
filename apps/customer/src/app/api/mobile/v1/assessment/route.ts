import {mobileAssessment} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../src/lib/mobile-json';
import {MobileError,mobileAccount} from '../../../../../../../../src/lib/mobile-principal';
import {diagnoseService,decodeConversationState} from '@/lib/service-conversation';
import {normalizeHistory} from '@/lib/diagnosis';
import {assessmentProjection} from '@/lib/mobile-configuration';
import {createMobileBoilerEngine} from '@/lib/mobile-boiler-engine';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function POST(request:Request){return mobileAssessment(request,async()=>{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 const raw=await mobileJson(request,300000);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_assessment');
 const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['message','history','conversationToken','turnId'].includes(key))||typeof body.message!=='string'||body.message.trim().length<1||body.message.length>6000||typeof body.turnId!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(body.turnId)||!(body.conversationToken===null||typeof body.conversationToken==='string'&&body.conversationToken.startsWith('service.')&&body.conversationToken.length<=250000)||!Array.isArray(body.history)||body.history.length>8||body.history.some(row=>!row||typeof row!=='object'||!['user','assistant'].includes(row.role)||typeof row.content!=='string'||row.content.length>6000))throw new MobileError(400,'invalid_assessment');
 if(body.conversationToken){let previous;try{previous=decodeConversationState(body.conversationToken)}catch{throw new MobileError(400,'invalid_conversation')}
  if(!previous||previous.customerId!==actor.id||previous.category!=='boiler')throw new MobileError(403,'conversation_unavailable');}
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
 const result=await diagnoseService(body.message.trim(),normalizeHistory(body.history),undefined,{category:'boiler',categorySelected:body.conversationToken===null,conversationToken:body.conversationToken,turnId:body.turnId,customerId:actor.id,boiler:createMobileBoilerEngine(request.signal)});
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
 if(!result.conversationToken||result.category!=='boiler')throw new MobileError(503,'assessment_unavailable');
 return assessmentProjection(result);
})}
