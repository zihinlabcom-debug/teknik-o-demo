// T154 G12 F10: every server-rendered date/time in the three apps is shown in Europe/Istanbul.
// Vercel functions run in UTC, so a bare toLocaleString('tr-TR') showed 16:55 for a 19:55 TSİ request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';

const files=[];
const walk=dir=>{for(const name of readdirSync(dir)){const p=join(dir,name);
 if(statSync(p).isDirectory()){if(name!=='node_modules')walk(p);}else if(/\.(tsx?|mts)$/.test(name))files.push(p);}};
for(const app of ['customer','technician','admin'])walk(join('apps',app,'src'));

test('no Date is formatted for display without the Istanbul time zone', ()=>{
  const bad=[];
  for(const f of files){
    const lines=readFileSync(f,'utf8').split('\n');
    lines.forEach((line,i)=>{
      for(const m of line.matchAll(/new Date\((?:[^()]|\([^()]*\))*\)\.toLocale(?:Date|Time)?String\(([^)]*)\)/g))
        if(!/timeZone:'Europe\/Istanbul'/.test(m[1]))bad.push(`${f}:${i+1} ${m[0].slice(0,80)}`);
    });
  }
  // Client-only chat bubble times use the device clock by design and are not finance data.
  assert.deepEqual(bad.filter(x=>!x.includes('use-service-conversation')),[]);
});

test('display boundary: 23:59:59 and 00:00:00 TSİ fall on the Istanbul day, not the UTC day', ()=>{
  const f=v=>new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'});
  assert.equal(f('2026-12-18T20:59:59Z'),'18.12.2026 23:59:59');
  assert.equal(f('2026-12-18T21:00:00Z'),'19.12.2026 00:00:00');
  assert.equal(f('2026-12-18T16:55:19Z'),'18.12.2026 19:55:19');
  assert.equal(new Date('2026-12-18T21:00:00Z').toLocaleDateString('tr-TR',{timeZone:'Europe/Istanbul'}),'19.12.2026');
});
