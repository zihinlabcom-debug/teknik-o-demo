import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=readFileSync('apps/admin/src/app/admin/hak-edis/page.tsx','utf8');
const js=ts.transpileModule(source+'\nexport {AssignmentCard};',{compilerOptions:{target:9,module:1,jsx:4}}).outputText;
const exports={},load=createRequire(import.meta.url);
new Function('exports','require',js)(exports,k=>k==='react/jsx-runtime'?load(k):{PayoutAdminAction:()=> 'action'});
const card=refund=>renderToStaticMarkup(exports.AssignmentCard({a:{id:'assignment',technicianId:'tech',serviceRequestId:'request',
 state:'verified',paidMinor:1000000,technicianMinor:700000,platformMinor:300000,refund}}));
test('Admin distinguishes the initial plan from booked and held refund balances',()=>{
 assert.match(card(undefined),/action/);
 const partial=card({net:800000,tech:500000,platform:300000});
 assert.match(partial,/İade sonrası usta 5\.000,00 TRY/);
 assert.match(partial,/Net müşteri ödemesi 8\.000,00 TRY/);
 assert.doesNotMatch(partial,/action|24 saat bekleme/);
 const hold=card({net:0,tech:null,platform:null});
 assert.match(hold,/Pay incelemesi sürüyor/);assert.doesNotMatch(hold,/action|İade sonrası usta/);
 assert.match(card({net:0,tech:0,platform:0}),/İade sonrası usta 0,00 TRY/);
});
