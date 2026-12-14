// T154 G1 — psql bridge to the verified local finance target (network-less). Used by concurrency/load tests only.
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {T154_CONTAINER,assertT154Target} from '../t154-finance-target.mjs';
const run=promisify(execFile);
export const DOCKER=process.env.T145_DOCKER??'D:\\DockerDesktop-T111\\app\\resources\\bin\\docker.exe';
const args=['exec','-i',T154_CONTAINER,'psql','-X','-q','-At','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'];
export function targetReady(){try{assertT154Target(DOCKER);return sql('select 1')==='1'&&sql(`select to_regprocedure('t154_g1_test.job(numeric,text,interval)') is not null`)==='t';}catch{return false;}}
export function sql(text){return execFileSync(DOCKER,args,{input:text,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:120000,maxBuffer:64*1024*1024}).replace(/\r/g,'').trim();}
export async function sqlAsync(text){
  const started=performance.now();
  try{const {stdout}=await run(DOCKER,[...args,'-c',text],{timeout:120000,maxBuffer:16*1024*1024});
    return {ok:true,out:stdout.replace(/\r/g,'').trim(),ms:performance.now()-started};}
  catch(e){return {ok:false,error:String(e.stderr??e.message).split('\n').find(l=>l.includes('ERROR'))??String(e.message),ms:performance.now()-started};}
}
export const job=(amount,label,appt="interval '1 hour'")=>JSON.parse(sql(`select t154_g1_test.job(${amount},'${label}',${appt})`));
