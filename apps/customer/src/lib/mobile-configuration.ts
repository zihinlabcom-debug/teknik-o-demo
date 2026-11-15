import 'server-only';
import {diagnoseService,decodeConversationState} from './service-conversation';
import {decodePaintingState,DYO_CATALOG_OPTION} from './painting-engine';
import {findDyoWallColor} from './painting-color-catalog-dyo';
import {HOME_EXTRA_CHOICES} from './cleaning-home';
import {UPHOLSTERY_PRODUCTS} from './cleaning-upholstery';
import {CARPET_PRODUCTS} from './cleaning-carpet';
import {acceptedMaximumPrice} from './service-request-accepted-price';
import {serviceRequestAssessment} from './service-request-assessment';
import {assessmentDetailRows} from './service-request-assessment-display';
import {servicePricePresentation,type ServiceResponse} from './service-presentation';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
type Category='painting'|'cleaning'|'sofa_cleaning'|'carpet_cleaning';
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function configurationInput(raw:unknown){
 if(!object(raw)||Object.keys(raw).some(k=>!['category','subtype','draft','counts'].includes(k))||(typeof raw.category!=='string'||!['painting','cleaning','sofa_cleaning','carpet_cleaning'].includes(raw.category))||!object(raw.draft)||!object(raw.counts)||Object.keys(raw.draft).length>1600||Object.keys(raw.counts).length>20)throw new MobileError(400,'invalid_configuration');
 const category=raw.category as Category,subtype=raw.subtype;
 if(subtype!=='Ev Temizliği'&&subtype!=='Apartman Temizliği')throw new MobileError(400,'invalid_configuration');
 const draft:Record<string,string>={},counts:Record<string,number>={};
 for(const [key,value]of Object.entries(raw.draft)){if(['__proto__','constructor','prototype'].includes(key)||key.length>64||typeof value!=='string'||value.length>80)throw new MobileError(400,'invalid_configuration');draft[key]=value.trim()}
 for(const [key,value]of Object.entries(raw.counts)){if(['__proto__','constructor','prototype'].includes(key)||key.length>64||!Number.isSafeInteger(value)||Number(value)<0||Number(value)>100)throw new MobileError(400,'invalid_configuration');counts[key]=Number(value)}
 const allowed=category==='painting'?['scope','area','rooms','furnished','heightMode','height','surfaces','surface','repair','putty','oldTone','newTone','paint','brand','color','colorSource','dyoCode']:category==='cleaning'?subtype==='Ev Temizliği'?['area','rooms','bathrooms','balconies','extras','closets','pet','materials','equipment','duration']:['floors','apartments','glass','elevator','materials']:[];
 if(category==='painting'||category==='cleaning'){if(Object.keys(counts).length||Object.keys(draft).some(k=>!allowed.includes(k)))throw new MobileError(400,'invalid_configuration')}
 else{const products=category==='sofa_cleaning'?UPHOLSTERY_PRODUCTS:CARPET_PRODUCTS;if(Object.keys(counts).some(k=>!products.some(p=>p.key===k))||!Object.values(counts).some(n=>n>0))throw new MobileError(400,'invalid_configuration');
  if(Object.keys(draft).some(k=>!CARPET_PRODUCTS.some(p=>p.unit==='m2'&&Array.from({length:counts[p.key]??0},(_,i)=>p.key+'_'+i).includes(k))))throw new MobileError(400,'invalid_configuration');}
 if(category==='painting'){
  if(draft.colorSource!==undefined&&!['manual','dyo_catalog'].includes(draft.colorSource))throw new MobileError(400,'invalid_configuration');
  if(draft.colorSource==='dyo_catalog'){const color=findDyoWallColor(draft.dyoCode);if(!color||draft.brand!=='DYO'||draft.color!==color.colorCode)throw new MobileError(400,'invalid_catalog_color')}
 }
 return {category,subtype,draft,counts};
}
function answerFor(input:ReturnType<typeof configurationInput>,state:NonNullable<ReturnType<typeof decodeConversationState>>){
 const {category,subtype,draft,counts}=input;
 if(category==='painting'){
  if(!state.paintingServiceType)return 'Duvar Boyama';
  const child=decodePaintingState(state.paintingStateToken),key=child?.currentQuestionKey;
  const values:Record<string,string|undefined>={scopeType:draft.scope,netAreaM2:draft.area,paintedRoomCount:draft.rooms,furnished:draft.furnished,ceilingHeightM:draft.heightMode==='Standart — 2,50 m'?draft.heightMode:draft.height,surfaces:draft.surfaces,surfaceType:draft.surface,repairStatus:draft.repair,extraPuttyM2:draft.putty,oldColorTone:draft.oldTone,newColorTone:draft.newTone,paintType:draft.paint,brandColor:draft.brand&&draft.color?'Marka: '+draft.brand+'; Renk kodu: '+draft.color:undefined};
  if(key==='brandColor'&&draft.colorSource==='dyo_catalog')return child?.fields.colorSelectionSource==='dyo_catalog'?'DYO renk kodu: '+draft.dyoCode:DYO_CATALOG_OPTION;
  return key?values[key]:undefined;
 }
 const cleaning=state.cleaningState;if(!cleaning?.serviceType)return subtype;
 if(category==='sofa_cleaning')return UPHOLSTERY_PRODUCTS.filter(p=>(counts[p.key]??0)>0).map(p=>counts[p.key]+' adet '+p.label).join(', ');
 if(category==='carpet_cleaning')return CARPET_PRODUCTS.filter(p=>(counts[p.key]??0)>0).map(p=>p.label+': '+(p.unit==='m2'?Array.from({length:counts[p.key]},(_,i)=>{const area=draft[p.key+'_'+i];if(!area)throw new MobileError(400,'invalid_configuration');return area+' m2'}).join(' + '):counts[p.key]+' adet')).join('; ');
 const step=cleaning.serviceType==='home_cleaning'?cleaning.home?.step:cleaning.apartment?.step;
 if(step==='rooms')return draft.rooms?draft.rooms+'+1':undefined;
 if(step==='closetRooms')return draft.closets;
 if(step==='extras')return draft.extras==='Yok'?'Yok':draft.extras?.split('|').map(value=>{const choice=HOME_EXTRA_CHOICES.find(row=>row.label===value);if(!choice)throw new MobileError(400,'invalid_configuration');return choice.answer}).join(', ');
 return step?draft[step]:undefined;
}
export function assessmentProjection(reply:ServiceResponse){
 const state=decodeConversationState(reply.conversationToken);if(!state||!reply.conversationToken)throw new MobileError(503,'assessment_unavailable');
 const accepted=acceptedMaximumPrice(state);
 const envelope=JSON.parse(Buffer.from(reply.conversationToken.split('.')[1],'base64url').toString('utf8')) as {expires:unknown};
 if(typeof envelope.expires!=='number'||!Number.isFinite(envelope.expires))throw new MobileError(503,'assessment_unavailable');
 return {expiresAt:new Date(envelope.expires).toISOString(),category:reply.category,conversationToken:reply.conversationToken,message:reply.aiText,options:reply.options,readyForPrice:reply.isReadyForPrice,assessmentComplete:reply.assessmentComplete,price:servicePricePresentation(reply),acceptedMaximum:accepted?{currency:accepted.currency,totalMinor:Math.round(accepted.totalAmount*100)}:null,summary:assessmentDetailRows(serviceRequestAssessment(state))};
}
export async function configureOwnService(raw:unknown,signal?:AbortSignal){
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');const input=configurationInput(raw);
 let reply=await diagnoseService('',[],undefined,{category:input.category,categorySelected:true,customerId:actor.id,turnId:'mobile-config-start'});
 for(let turn=0;turn<24;turn++){
  if(signal?.aborted)throw new MobileError(503,'request_cancelled');
  const state=decodeConversationState(reply.conversationToken);if(!state||state.customerId!==actor.id||state.category!==input.category)throw new MobileError(503,'assessment_unavailable');
  if(reply.assessmentComplete||reply.resultState==='minimum_order_not_met')return assessmentProjection(reply);
  const answer=answerFor(input,state);if(!answer)throw new MobileError(400,'configuration_incomplete');
  const previous=JSON.stringify(input.category==='painting'?[decodePaintingState(state.paintingStateToken)?.currentQuestionKey,decodePaintingState(state.paintingStateToken)?.fields.colorSelectionSource]:state.cleaningState);
  reply=await diagnoseService(answer,[],undefined,{conversationToken:reply.conversationToken,customerId:actor.id,turnId:'mobile-config-'+turn});
  const next=decodeConversationState(reply.conversationToken);if(!next||next.category!==input.category)throw new MobileError(400,'invalid_configuration');
  const progress=JSON.stringify(input.category==='painting'?[decodePaintingState(next.paintingStateToken)?.currentQuestionKey,decodePaintingState(next.paintingStateToken)?.fields.colorSelectionSource]:next.cleaningState);
  if(progress===previous&&!reply.assessmentComplete&&reply.resultState!=='minimum_order_not_met')throw new MobileError(400,'configuration_rejected');
 }
 throw new MobileError(400,'configuration_incomplete');
}
