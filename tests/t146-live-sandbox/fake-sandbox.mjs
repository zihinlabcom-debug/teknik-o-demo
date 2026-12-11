// LOCAL MODE ONLY. Stateful iyzico Sandbox simulator used to validate the scenario code
// paths offline. Responses follow the shapes the product adapter expects; success bodies
// are signed with the product's own response-signature function and the local fake secret.
// Behaviour that the real Sandbox may differ on (cancel/detail after cancel, decline codes)
// is marked SIMULATED in reports and never counts as a provider result.
import {randomUUID} from 'node:crypto';

export const LOCAL_SECRET='sandbox-t146-local-fake-secret-0001';
export const LOCAL_APIKEY='sandbox-t146-local-fake-apikey-0001';
const DECLINE_CARDS=new Set(['4111111111111129']);
const id=p=>`${p}${randomUUID().replace(/-/g,'').slice(0,18)}`;
const money=v=>Number(v).toFixed(2);

export function createFakeSandbox(sign){
  const payments=new Map(); // paymentId -> {conversationId,basketId,price,phase,status,transactionId,refunded}
  const byConversation=new Map();
  const control={delayNext:null,calls:[]};
  const signed=(op,body)=>({...body,signature:sign(op,body)});
  async function handle(path,req){
    control.calls.push(path);
    if(control.delayNext&&control.delayNext.path===path){const ms=control.delayNext.ms;control.delayNext=null;await new Promise(r=>setTimeout(r,ms));}
    if(path==='/payment/preauth'||path==='/payment/auth'){
      const card=req.paymentCard?.cardNumber;
      if(DECLINE_CARDS.has(card))return {body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'10051',errorMessage:'SIMULATED decline'}};
      const p={paymentId:id('t146pay'),conversationId:req.conversationId,basketId:req.basketId,price:money(req.price),paid:money(req.price),
        phase:path==='/payment/preauth'?'PRE_AUTH':'AUTH',status:'SUCCESS',transactionId:id('t146tx'),refunded:0};
      payments.set(p.paymentId,p);byConversation.set(p.conversationId,p);
      return {body:signed(path==='/payment/preauth'?'authorize':'direct_charge',{status:'success',locale:'tr',conversationId:req.conversationId,
        paymentId:p.paymentId,basketId:p.basketId,price:p.price,paidPrice:p.price,currency:'TRY',phase:p.phase,fraudStatus:1,
        itemTransactions:[{paymentTransactionId:p.transactionId}]})};
    }
    if(path==='/payment/postauth'){
      const p=payments.get(req.paymentId);
      if(!p||p.phase!=='PRE_AUTH'||p.status!=='SUCCESS')return {body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'5000',errorMessage:'SIMULATED invalid postauth'}};
      // SIMULATED partial POST_AUTH: price stays the original authorization, paidPrice is the captured amount.
      p.phase='POST_AUTH';p.paid=money(req.paidPrice);
      return {body:signed('capture',{status:'success',locale:'tr',conversationId:req.conversationId,paymentId:p.paymentId,
        basketId:p.basketId,price:p.price,paidPrice:p.paid,currency:'TRY',phase:'POST_AUTH'})};
    }
    if(path==='/payment/cancel'){
      const p=payments.get(req.paymentId);
      if(!p)return {body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'5000',errorMessage:'SIMULATED unknown payment'}};
      p.status='CANCELLED';
      return {body:{status:'success',locale:'tr',conversationId:req.conversationId,paymentId:p.paymentId,price:p.price,currency:'TRY'}};
    }
    if(path==='/payment/refund'){
      const p=[...payments.values()].find(x=>x.transactionId===req.paymentTransactionId);
      if(!p||Number(p.paid)-p.refunded<Number(req.price)-1e-9)return {body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'5000',errorMessage:'SIMULATED refund rejected'}};
      p.refunded+=Number(req.price);
      return {body:signed('refund',{status:'success',locale:'tr',conversationId:req.conversationId,paymentId:p.paymentId,
        paymentTransactionId:p.transactionId,price:money(req.price),currency:'TRY'})};
    }
    if(path==='/payment/detail'){
      const p=req.paymentId?payments.get(req.paymentId):byConversation.get(req.paymentConversationId);
      if(!p)return {body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'5087',errorMessage:'SIMULATED not found'}};
      return {body:signed('retrieve',{status:'success',locale:'tr',conversationId:req.conversationId,paymentId:p.paymentId,
        basketId:p.basketId,price:p.price,paidPrice:p.paid,currency:'TRY',phase:p.phase,paymentStatus:p.status==='SUCCESS'?'SUCCESS':p.status,
        fraudStatus:1,itemTransactions:[{paymentTransactionId:p.transactionId}]})};
    }
    return {status:404,body:{status:'failure',errorCode:'404'}};
  }
  return {handle,control,payments};
}
