// T151: compares two catalog-fingerprint.sql outputs (local psql JSON or a saved Supabase MCP result).
// usage: node catalog-diff.mjs <a.json> <b.json> <labelA> <labelB> [out.json]
import fs from 'node:fs';
const load=p=>{const raw=fs.readFileSync(p,'utf8');let t=raw;try{const o=JSON.parse(raw);t=o.result??raw;}catch{}
 if(t.includes('untrusted-data')){const a=t.indexOf('[{'),b=t.lastIndexOf('}]');return JSON.parse(t.slice(a,b+2))[0].cat;}return JSON.parse(t);};
const [pa,pb,la,lb,outp]=process.argv.slice(2);const A=load(pa),B=load(pb);
const keys=[...new Set([...Object.keys(A),...Object.keys(B)])].sort();
const onlyA=[],onlyB=[],diff=[];
for(const k of keys){if(!(k in B))onlyA.push(k);else if(!(k in A))onlyB.push(k);else if(A[k]!==B[k])diff.push(k);}
const kind=k=>k.split(':')[0];const cnt=a=>a.reduce((m,k)=>(m[kind(k)]=(m[kind(k)]||0)+1,m),{});
console.log(`${la}: ${Object.keys(A).length} | ${lb}: ${Object.keys(B).length} | ortak-ayni: ${keys.length-onlyA.length-onlyB.length-diff.length}`);
console.log(`yalniz ${la}:`,JSON.stringify(cnt(onlyA)));console.log(`yalniz ${lb}:`,JSON.stringify(cnt(onlyB)));console.log('farkli:',JSON.stringify(cnt(diff)));
if(outp)fs.writeFileSync(outp,JSON.stringify({onlyA,onlyB,diff:diff.map(k=>({k,a:A[k],b:B[k]}))},null,1));
process.exitCode=onlyA.length+onlyB.length+diff.length?1:0;
