// T154 G1 R2 / A13 — locked R2 decision: only a provider-confirmed CREDIT_CARD may carry a PRE_AUTH. Debit and prepaid
// cards are refused with the locked message; an undetermined type starts no PRE_AUTH and makes no card-type claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {cardBin,parseBinCheckCardType,lookupPreAuthCardType,preAuthCardDecision,CREDIT_CARD_ONLY_PREAUTH_MESSAGE,CARD_TYPE_UNVERIFIED_MESSAGE}=
  await import('../apps/customer/src/lib/finance/iyzico/iyzico-card-type.ts');
const {IYZICO_ENDPOINTS,isAllowedIyzicoRoute}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-transport.ts');

const ok=(body,extra={})=>({httpStatus:200,trust:'pinned_https_sandbox',body:{status:'success',binNumber:'55287900',...body},...extra});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('A13 exact locked customer message (R2)',()=>{
  assert.equal(CREDIT_CARD_ONLY_PREAUTH_MESSAGE,
    'Bu hizmet için yalnızca kredi kartı kullanılabilir. Lütfen kredi kartınızla devam edin.');
  assert.doesNotMatch(CARD_TYPE_UNVERIFIED_MESSAGE,/banka kart|ön ödemeli|prepaid|debit/i,'unknown type never claims debit/prepaid');
  assert.match(CARD_TYPE_UNVERIFIED_MESSAGE,/Ödeme başlatılmadı/);
});

test('A13 R2 decision table: credit allow, debit/prepaid refuse, unknown refuse without a type claim',()=>{
  assert.equal(preAuthCardDecision('credit'),'allow');
  assert.equal(preAuthCardDecision('debit'),'credit_card_required');
  assert.equal(preAuthCardDecision('prepaid'),'credit_card_required');
  assert.equal(preAuthCardDecision('unknown'),'card_type_unverified');
});

test('A13 only 8 BIN digits are derived; malformed numbers give no BIN',()=>{
  assert.equal(cardBin('5528 7900 0000 0008'),'55287900');
  assert.equal(cardBin('5528-7900-0000-0008'),'55287900');
  assert.equal(cardBin('12345'),undefined);assert.equal(cardBin('abcd'),undefined);assert.equal(cardBin(undefined),undefined);
});

test('A13 card type is trusted only from a successful pinned answer echoing the same BIN',()=>{
  assert.equal(parseBinCheckCardType(ok({cardType:'DEBIT_CARD'}),'55287900'),'debit');
  assert.equal(parseBinCheckCardType(ok({cardType:'CREDIT_CARD'}),'55287900'),'credit');
  assert.equal(parseBinCheckCardType(ok({cardType:'PREPAID_CARD'}),'55287900'),'prepaid');
  assert.equal(parseBinCheckCardType(ok({cardType:'DEBIT_CARD',binNumber:'41111111'}),'55287900'),'unknown','BIN mismatch');
  assert.equal(parseBinCheckCardType(ok({cardType:'DEBIT_CARD',status:'failure'}),'55287900'),'unknown');
  assert.equal(parseBinCheckCardType(ok({cardType:'DEBIT_CARD'},{httpStatus:400}),'55287900'),'unknown');
  assert.equal(parseBinCheckCardType(ok({cardType:'DEBIT_CARD'},{trust:'other'}),'55287900'),'unknown');
  assert.equal(parseBinCheckCardType(ok({cardType:'debit'}),'55287900'),'unknown');
  assert.equal(parseBinCheckCardType(ok({}),'55287900'),'unknown');
});

test('A13 lookup sends only the BIN to the read-only endpoint; failures are unknown (never a false debit claim)',async()=>{
  const sent=[];
  const transport={async post(path,payload){sent.push([path,payload]);return ok({cardType:'DEBIT_CARD'});}};
  assert.equal(await lookupPreAuthCardType(transport,'5528790000000008','hp-bin-x'),'debit');
  assert.deepEqual(sent,[['/payment/bin/check',{locale:'tr',conversationId:'hp-bin-x',binNumber:'55287900'}]]);
  assert.ok(!JSON.stringify(sent).includes('5528790000000008'),'full card number never leaves');
  const failing={async post(){throw new Error('timeout');}};
  assert.equal(await lookupPreAuthCardType(failing,'5528790000000008','c'),'unknown');
  const never={async post(){throw new Error('must not call');}};
  assert.equal(await lookupPreAuthCardType(never,'12','c'),'unknown');
});

test('A13 endpoint is an allowed POST route; standard routes unchanged',()=>{
  assert.equal(IYZICO_ENDPOINTS.binCheck,'/payment/bin/check');
  assert.equal(isAllowedIyzicoRoute('POST','/payment/bin/check',{enabled:false}),true);
  assert.equal(isAllowedIyzicoRoute('PUT','/payment/bin/check',{enabled:true}),false);
});

test('A13 wiring: initial PRE_AUTH refused before any provider payment call; additional charge untouched; no logging',()=>{
  const actions=read('apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts');
  const check=actions.indexOf("if(decision==='credit_card_required')throw new FinanceInputError('credit_card_required',422,CREDIT_CARD_ONLY_PREAUTH_MESSAGE)");
  assert.ok(check>0);
  const unverified=actions.indexOf("if(decision==='card_type_unverified')throw new FinanceInputError('card_type_unverified',422,CARD_TYPE_UNVERIFIED_MESSAGE)");
  assert.ok(unverified>0&&unverified<actions.indexOf('server.authorize(intentId'),'unknown type also refused before the PRE_AUTH');
  assert.ok(actions.indexOf("if(!cardBin(paymentCard.cardNumber))")<check,'malformed number refused before any lookup');
  assert.ok(check<actions.indexOf('server.authorize(intentId'),'refusal precedes the PRE_AUTH');
  assert.match(actions,/if\(scope\.purpose!=='additional'\)\{\s*if\(!cardBin\(paymentCard\.cardNumber\)\)/,'only the initial PRE_AUTH path is checked; additional direct charge untouched');
  const mod=read('apps/customer/src/lib/finance/iyzico/iyzico-card-type.ts');
  assert.doesNotMatch(mod,/console\.|logger|insert\(|from\('/);
  const ui=read('apps/customer/src/components/stage12-iyzico-sandbox-payment.tsx');
  assert.match(ui,/response\.status===400\|\|response\.status===422\)\{setPhase\('ready'\)/,'form stays open for a credit card');
});

test('A13 R2 end-to-end decision per provider outcome (credit, debit, prepaid, unknown type, provider error, timeout)',async()=>{
  const via=answer=>({async post(){if(answer instanceof Error)throw answer;return answer;}});
  const card='5528790000000008';
  const cases=[
    [ok({cardType:'CREDIT_CARD'}),'allow'],
    [ok({cardType:'DEBIT_CARD'}),'credit_card_required'],
    [ok({cardType:'PREPAID_CARD'}),'credit_card_required'],
    [ok({cardType:'CHARGE_CARD'}),'card_type_unverified'],
    [ok({cardType:'CREDIT_CARD',status:'failure',errorCode:'5000'}),'card_type_unverified'],
    [{httpStatus:500,trust:'pinned_https_sandbox',body:{}},'card_type_unverified'],
    [new Error('ETIMEDOUT'),'card_type_unverified'],
  ];
  for(const [answer,expected] of cases)
    assert.equal(preAuthCardDecision(await lookupPreAuthCardType(via(answer),card,'c')),expected);
});
