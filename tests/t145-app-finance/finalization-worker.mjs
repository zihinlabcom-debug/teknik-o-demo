// T145 — separate OS process running the real finalization worker for one request.
// Used to race two independent workers (own module graph, own in-memory state, own
// PostgreSQL sessions) against the same finalization. Any provider call is answered with a
// signed success so a second capture would be visible, then counted and reported.
//   node --import ./register.mjs finalization-worker.mjs <requestId> <startAtEpochMs>
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBridge} from './pg-bridge.mjs';
import {installFakeIyzico} from './fake-iyzico.mjs';

const [requestId,startAt]=process.argv.slice(2);
const SECRET='sandbox-t145-local-fake-secret-0001';
Object.assign(process.env,{
  IYZICO_SANDBOX_API_KEY:'sandbox-t145-local-fake-apikey-0001',IYZICO_SANDBOX_SECRET_KEY:SECRET,
  STAGE12_IYZICO_SANDBOX_ENABLED:'true',APP_ENV:'staging',NODE_ENV:'development',
  NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co/',T100_IYZICO_EXECUTION_ENABLED:'true',
  NODE_USE_ENV_PROXY:'1',HTTPS_PROXY:'http://127.0.0.1:9',HTTP_PROXY:'http://127.0.0.1:9',
});
delete process.env.VERCEL_ENV;delete process.env.SUPABASE_SERVICE_ROLE_KEY;delete process.env.T100_SIMULATION_ONLY;

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const app=rel=>import(new URL(`file:///${path.join(root,rel).replace(/\\/g,'/')}`).href);
const fake=installFakeIyzico();
const db=createBridge([]);
globalThis.__t145={db,actor:null};
const {computeIyzicoResponseSignature}=await app('apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts');
const {processRequestFinalization}=await app('src/lib/t100-service-server.ts');
for(let i=0;i<4;i++)fake.expect('/payment/postauth',req=>{const body={status:'success',locale:'tr',conversationId:req.conversationId,
  paymentId:req.paymentId,basketId:requestId,price:req.paidPrice,paidPrice:req.paidPrice,currency:'TRY',phase:'POST_AUTH'};
  return {body:{...body,signature:computeIyzicoResponseSignature('capture',body,SECRET)}};});
const wait=Number(startAt)-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));
const out=await processRequestFinalization(db,requestId).then(v=>({state:v.state}),e=>({error:String(e.message??e)}));
fake.restore();
console.log('T145_WORKER '+JSON.stringify({pid:process.pid,out,providerCalls:fake.state.calls.map(c=>c.path),blocked:fake.state.blocked}));
