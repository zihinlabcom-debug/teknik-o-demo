// T154 A6 — operator-only CLI for the platform placeholder sub-merchant (iyzico Sandbox, Supabase Hosted TEST).
//
// Usage (repository root; every value comes from the operator's own shell, nothing is read from .env files):
//   node --import ./tests/register-typescript.mjs scripts/t154-platform-submerchant.mjs preflight
//   node --import ./tests/register-typescript.mjs scripts/t154-platform-submerchant.mjs status
//   node --import ./tests/register-typescript.mjs scripts/t154-platform-submerchant.mjs register \
//        --application <file outside the repository or under output/> --confirm hp-platform-sandbox
//   node --import ./tests/register-typescript.mjs scripts/t154-platform-submerchant.mjs reconcile
//
// Required environment: NEXT_PUBLIC_SUPABASE_URL (Hosted TEST only), T154_OPERATOR_PROJECT_REF=ysbaycbflopdmzwfhhnc,
// SUPABASE_SERVICE_ROLE_KEY. register/reconcile additionally need IYZICO_SANDBOX_API_KEY, IYZICO_SANDBOX_SECRET_KEY
// and IYZICO_MARKETPLACE_ENABLED=true for this process only (it does not change any deployment or the database model).
// Output and the audit file (output/t154-submerchant/platform-audit.jsonl) never contain the application, the
// sub-merchant key or credentials.
import {appendFileSync,mkdirSync,readFileSync,realpathSync,statSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createClient} from '@supabase/supabase-js';
import {
  PLATFORM_OPERATOR_COMMANDS,parsePlatformOperatorEnv,runPlatformOperator,
} from '../apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts';
import {SupabaseSubmerchantRepository} from '../apps/customer/src/lib/finance/marketplace/submerchant-repository.ts';
import {
  parseIyzicoMarketplaceConfig,parseIyzicoSandboxConfig,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoHttpTransport} from '../apps/customer/src/lib/finance/iyzico/iyzico-transport.ts';
import {IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoMarketplaceAdapter} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';

const repoRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const auditDir=resolve(repoRoot,'output','t154-submerchant');
const auditFile=resolve(auditDir,'platform-audit.jsonl');

function parseArgs(argv){
  const [command,...rest]=argv;
  const options={};
  for(let i=0;i<rest.length;i+=2){
    const key=rest[i];const value=rest[i+1];
    if(!['--application','--confirm'].includes(key)||value===undefined||value.startsWith('--'))
      throw Object.assign(new Error('Geçersiz argüman.'),{code:'operator_argument_invalid'});
    if(options[key]!==undefined)throw Object.assign(new Error('Tekrarlanan argüman.'),{code:'operator_argument_invalid'});
    options[key]=value;
  }
  return {command,options};
}

/** The application holds company data: refuse a file inside the repository unless it is under git-ignored output/. */
function readApplication(path){
  const full=realpathSync(resolve(path));
  const rel=relative(repoRoot,full);
  const inside=rel!==''&&!rel.startsWith('..')&&!isAbsolute(rel);
  if(inside&&!rel.startsWith(`output${sep}`))
    throw Object.assign(new Error('Başvuru dosyası depo içinde yalnızca output/ altında olabilir.'),{code:'operator_application_location'});
  if(statSync(full).size>16_384)throw Object.assign(new Error('Başvuru dosyası çok büyük.'),{code:'operator_application_too_large'});
  try{return JSON.parse(readFileSync(full,'utf8'));}
  catch{throw Object.assign(new Error('Başvuru dosyası okunamadı.'),{code:'operator_application_invalid'});}
}

function audit(entry){
  mkdirSync(auditDir,{recursive:true});
  appendFileSync(auditFile,`${JSON.stringify(entry)}\n`,{encoding:'utf8',mode:0o600});
  return Promise.resolve();
}

/** The provider is built only when a provider call actually happens (preflight/status never need credentials). */
function lazyProvider(){
  let adapter;
  const get=()=>{
    if(!adapter){
      const config=parseIyzicoSandboxConfig(process.env);
      const marketplace=parseIyzicoMarketplaceConfig(process.env);
      adapter=new IyzicoMarketplaceAdapter(config,marketplace,
        new IyzicoMarketplaceClient(new IyzicoHttpTransport(config,fetch,undefined,marketplace)));
    }
    return adapter;
  };
  return {submerchantCreate:input=>get().submerchantCreate(input),submerchantRetrieve:input=>get().submerchantRetrieve(input)};
}

async function main(){
  const {command,options}=parseArgs(process.argv.slice(2));
  if(!PLATFORM_OPERATOR_COMMANDS.includes(command))
    throw Object.assign(new Error(`Komut: ${PLATFORM_OPERATOR_COMMANDS.join(' | ')}`),{code:'operator_command_invalid'});
  if(command!=='register'&&Object.keys(options).length>0)
    throw Object.assign(new Error('Bu komut argüman almaz.'),{code:'operator_argument_invalid'});
  const env=parsePlatformOperatorEnv(process.env,command);
  const application=command==='register'&&options['--application']?readApplication(options['--application']):undefined;
  const db=createClient(env.supabaseUrl,env.serviceRoleKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const result=await runPlatformOperator(command,{confirm:options['--confirm'],application},{
    repository:new SupabaseSubmerchantRepository(db),provider:lazyProvider(),
    marketplaceEnabled:env.marketplaceEnabled,newId:randomUUID,now:()=>new Date(),audit,
  });
  process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
}

main().catch(error=>{
  const code=typeof error?.code==='string'&&/^[a-z0-9_]{3,80}$/.test(error.code)?error.code:'operator_failed';
  const message=typeof error?.message==='string'&&error.message.length<300&&code!=='operator_failed'?error.message:'İşlem tamamlanamadı.';
  process.stderr.write(`${JSON.stringify({error:code,message})}\n`);
  process.exitCode=1;
});
