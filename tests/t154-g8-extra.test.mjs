import test from 'node:test';
import assert from 'node:assert/strict';
import {extraQuote} from '../apps/technician/src/lib/t154-extra.ts';
test('G8 target and cents',()=>{
 assert.deepEqual(extraQuote('1500'),{target:150000,sale:156250,commission:6250});
 for(const v of ['0','-1','1.001','1e3','960000.01'])assert.equal(extraQuote(v),null);
 for(let n=1;n<=5000;n++){
  const q=extraQuote((n/100).toFixed(2));
  assert.equal(q.target+q.commission,q.sale);
  assert.ok(Math.abs(q.sale*96-n*100)<=48);
 }
});
