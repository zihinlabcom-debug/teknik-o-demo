import test from 'node:test';
import assert from 'node:assert/strict';
import {ActiveTime,waitMode} from '../apps/customer/src/lib/finance/iyzico/g3-wait.ts';
test('20/40 seconds and 3DS suspension',()=>{
 const t=new ActiveTime(0);t.pause(true,12000);t.pause(false,42000);
 assert.deepEqual([19,20,39,40].map(s=>waitMode(t.elapsed(s*1000+30000))),['wait','leave','leave','review']);
});
