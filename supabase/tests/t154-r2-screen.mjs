// Exercise the real TSX server component and its server action with local session and query doubles.
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import assert from 'node:assert/strict';
import {financeCommand} from '../../apps/admin/src/lib/t154-finance-input.ts';
const require=createRequire(import.meta.url);
const admin='15450000-0000-4000-8000-0000000000a1';
const id='15450000-0000-4000-8000-000000000201';
let role='admin',calls=[];
const db={
 from(table){
  const rows=table==='finance_chargeback_cases'?[{id,service_request_id:id,intent_id:id,provider_reference:'CB-TEST',amount:10,status:'open',response_deadline:new Date(Date.now()+30000).toISOString(),evidence_note:'Belge örneği',financial_effect:{capturedAmount:100,priorRefundedAmount:0},finance_payment_intents:{status:'captured',refunded_amount:0}}]:[];
  return {select(){return this},order(){return this},limit(){return this},eq(){return this},data:rows};
 },
 rpc(name,args){calls.push({name,args});return {error:null};}
};
const mocks={'next/navigation':{redirect:path=>{throw Error(path)}},'next/link':{default:'a',__esModule:true},
 '@/lib/t154-finance-input':{financeCommand},'@/lib/account-supabase':{adminSupabase:()=>db},
 '../../../../../../src/lib/operation-guard':{requireRole:async expected=>{if(expected!==role)throw Error('denied');return {role,id:admin};}}};
const queue={};
new Function('exports','require',ts.transpileModule(readFileSync('apps/admin/src/components/g3-review.tsx','utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText)(queue,require);
mocks['@/components/g3-review']=queue;
const issues=[599999,600000,899999,900000,1].map((ms,n)=>({id:'0000000'+n+'hidden',created_at:new Date(1000000-ms).toISOString(),
 code:n===4?'marketplace_payout_mismatch':'iyzico_capture_unknown'}));
const rendered=renderToStaticMarkup(queue.G3Review({issues,now:1000000}));
assert.doesNotMatch(rendered,/hidden|00000000|button/);
assert.equal(rendered.match(/>Kritik</g)?.length,2);
assert.equal(rendered.match(/>İnceleme</g)?.length,2);
const code=readFileSync('apps/admin/src/app/admin/finans/page.tsx','utf8');
const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={};
new Function('exports','require',compiled)(mod,k=>mocks[k]??require(k));
const page=()=>mod.default({searchParams:Promise.resolve({})});
const tree=await page(),html=renderToStaticMarkup(tree);
for(const part of ['48 saat','CB-TEST','Belge örneği','captured','Kazanıldı','Kaybedildi','Kanıt kaydet','Banka İtirazları'])assert.ok(html.includes(part),part);
function form(node){
 if(node?.type==='form')return node.props.action;
 return [node?.props?.children].flat(2).filter(child=>child?.props).map(form).find(Boolean);
}
const action=form(tree);
const data=new FormData();
for(const [k,v] of Object.entries({action:'open',payment:id,reference:'CB-TEST',amount:'10',deadline:'2027-01-01T10:00',note:'İtiraz kanıtı',admin_id:id}))data.set(k,v);
role='customer';
await assert.rejects(page(),/denied/);
await assert.rejects(action(data),/denied/);
assert.equal(calls.length,0);
role='admin';
await assert.rejects(action(data),/result=ok/);
assert.equal(calls.length,1);assert.equal(calls[0].name,'t154_chargeback_open');assert.equal(calls[0].args.p_admin_id,admin);
console.log('D10 SSR, server action, role change and evidence PASS');
