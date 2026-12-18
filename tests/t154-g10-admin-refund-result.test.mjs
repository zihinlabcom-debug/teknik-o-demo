// T154 G10 (founder decision 18.12.2026): admin refund inputs use the server balance, and the finance screen shows
// only the result of the current submission, with distinct Turkish texts and no raw provider/database errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {financeCommand} from '../apps/admin/src/lib/t154-finance-input.ts';
import {RESULT_TEXT,REFUSED,decisionPhase,readFlash,refundErrorCode} from '../apps/admin/src/lib/t154-refund-result.ts';

const uuid='15450000-0000-4000-8000-000000000201',admin={id:uuid,role:'admin'};
const form=(action,data={})=>{const f=new FormData();for(const [k,v] of Object.entries({action,payment:uuid,complaint:uuid,amount:'500',note:'İnceleme gerekçesi',...data}))f.set(k,v);return f;};
const bal=(priorMinor,remainingMinor)=>({priorMinor,remainingMinor});

test('G10 refund input: prior always comes from the server balance, client prior is ignored',()=>{
 const r=financeCommand(admin,form('refund',{prior:'9999'}),bal(0,264500));
 assert.equal(r.rpc,'t154_decide_reviewed');
 assert.deepEqual([r.args.p_minor,r.args.p_prior,r.args.p_full],[50000,0,false]);
 assert.throws(()=>financeCommand(admin,form('refund')),/balance/,'no server balance, no decision');
});
test('G10 refund input: full refund must equal the server remaining amount (stale screen refused)',()=>{
 const r=financeCommand(admin,form('full',{amount:'2145.00'}),bal(50000,214500));
 assert.deepEqual([r.args.p_minor,r.args.p_prior,r.args.p_full],[214500,50000,true]);
 assert.throws(()=>financeCommand(admin,form('full',{amount:'2145.00'}),bal(80000,184500)),/stale/);
 assert.throws(()=>financeCommand(admin,form('refund',{amount:'2645.01'}),bal(0,264500)),/exceeds/);
 // G10 ek TEST 4 (Sandbox): after a full refund any amount is reported as fully refunded, not as an amount error.
 assert.throws(()=>financeCommand(admin,form('refund',{amount:'100'}),bal(264500,0)),/fully_refunded/);
 assert.throws(()=>financeCommand(admin,form('full',{amount:'2145.00'}),bal(264500,0)),/fully_refunded/);
 assert.throws(()=>financeCommand(admin,form('refund',{amount:'100'}),bal(0,0)),/exceeds/,'nothing captured is not "fully refunded"');
 assert.throws(()=>financeCommand(admin,form('refund',{amount:'2645'}),bal(0,264500)),/use_full/);
 assert.throws(()=>financeCommand(admin,form('refund',{amount:'0'}),bal(0,264500)),/amount/);
 for(const role of ['customer','technician'])assert.throws(()=>financeCommand({id:uuid,role},form('refund'),bal(0,1)),/forbidden/);
});
test('G10 result codes: every database refusal has its own text; raw messages are never shown',()=>{
 assert.equal(refundErrorCode('T154 second partial refund not allowed'),'second_partial');
 assert.equal(refundErrorCode('T154 payment fully refunded'),'fully_refunded');
 assert.equal(refundErrorCode('T154 refund exceeds remaining'),'exceeds');
 assert.equal(refundErrorCode('T154 refund exceeds captured amount'),'exceeds');
 assert.equal(refundErrorCode('T154 financial hold'),'hold');
 assert.equal(refundErrorCode('T154 invalid decision or stale balance'),'stale');
 assert.equal(refundErrorCode('iyzico errorCode 5221 secret detail'),'rejected');
 const texts=Object.values(RESULT_TEXT);
 assert.equal(new Set(texts).size,texts.length,'distinct texts');
 for(const t of texts)assert.doesNotMatch(t,/T154|iyzico|errorCode|5221|sqlstate/i);
 for(const c of ['second_partial','exceeds','fully_refunded','hold','stale','decision_exists','rejected'])assert.ok(REFUSED.has(c));
 // G10 ek TEST 6 (Sandbox): the losing side of a race on one complaint gets a clear refusal.
 assert.equal(refundErrorCode('T154 decision exists'),'decision_exists');
 for(const c of ['created','already','completed','processing','verifying','review','ok'])assert.ok(!REFUSED.has(c));
 assert.match(RESULT_TEXT.created,/paranın müşteriye iade edildiği anlamına gelmez/);
});
test('G10 phase: "completed" only with a booked (signed) refund; ambiguous or locked rows are verification/review',()=>{
 assert.equal(decisionPhase(true,null),'completed');
 assert.equal(decisionPhase(false,null),'processing');
 assert.equal(decisionPhase(false,{safe_action:'recheck_only',customer_refunded:'unknown',lock_reason:null}),'verifying');
 assert.equal(decisionPhase(false,{safe_action:'automatic_resume',customer_refunded:'no',lock_reason:'update_refused:unknown:5221'}),'review');
 assert.equal(decisionPhase(false,{safe_action:'legacy_review',customer_refunded:'unknown',lock_reason:null}),'review');
 assert.equal(decisionPhase(false,{safe_action:'automatic_resume',customer_refunded:'no',lock_reason:null}),'processing');
 assert.equal(decisionPhase(false,{safe_action:'second_partial_blocked',customer_refunded:'no',lock_reason:null}),'review');
 assert.equal(decisionPhase(false,{safe_action:'retry_limit_review',customer_refunded:'no',lock_reason:null}),'review');
 const page=readFileSync('apps/admin/src/app/admin/finans/page.tsx','utf8');
 assert.match(page,/second_partial_blocked:'İkinci kısmi iade kural gereği engelli/);
 assert.match(page,/!\['repair_plan_required','second_partial_blocked'\]\.includes\(r\.safe_action\)/,'no recheck button for a blocked second partial');
 // G10 ek TEST 5 (Sandbox): a repeated decision is reported as already recorded before balance rules run.
 assert.ok(page.indexOf('throw new AlreadyRecorded(')>0&&page.indexOf('throw new AlreadyRecorded(')<page.indexOf("db.rpc('t154_refund_balance'"),'duplicate lookup precedes the balance check');
});
test('G10 one-time result: shown only for the matching nonce; old ?result=ok, reload without nonce, Back and forged values show nothing',()=>{
 const n='a1b2c3d4-0000-4000-8000-000000000001',m='a1b2c3d4-0000-4000-8000-000000000002';
 const raw=JSON.stringify({n,code:'second_partial'});
 assert.deepEqual(readFlash(raw,n),{n,code:'second_partial',decision:undefined});
 assert.equal(readFlash(raw,m),null,'a later or earlier nonce');
 assert.equal(readFlash(raw,undefined),null,'no nonce (reload after the URL was cleaned, old ?result=ok link)');
 assert.equal(readFlash(JSON.stringify({n,code:'<script>'}),n),null,'unknown code');
 assert.equal(readFlash('not json',n),null);
 assert.equal(readFlash(JSON.stringify({n,code:'created',decision:'x;drop'}),n).decision,undefined);
});
test('G10 admin screen: nonce flash, server balance, single-partial panel, double-submit guard',()=>{
 const page=readFileSync('apps/admin/src/app/admin/finans/page.tsx','utf8');
 assert.ok(!page.includes("searchParams:Promise<{result?:string}>")&&!/result==='ok'/.test(page),'no ?result= rendering');
 assert.match(page,/t154_refund_balance/);
 assert.match(page,/readFlash\(\(await cookies\(\)\)\.get\(FLASH\)\?\.value,n\)/);
 assert.match(page,/httpOnly:true,sameSite:'strict',path:'\/admin\/finans'/);
 assert.match(page,/b\.partialUsed\?[\s\S]+İkinci kısmi iade yapılamaz[\s\S]+value="full"/);
 assert.ok(!/name="prior"/.test(page),'no client prior field');
 const client=readFileSync('apps/admin/src/components/t154-finance-result.tsx','utf8');
 assert.match(client,/useFormStatus/);
 assert.match(client,/disabled=\{pending\}/);
 assert.match(client,/addEventListener\('submit'/);
 assert.match(client,/searchParams\.delete\('n'\)/);
});
