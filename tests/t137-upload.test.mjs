import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
function load(file,modules,extra={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:key=>{assert.ok(key in modules,key);return modules[key]},Request,File,FormData,Uint8Array,Set,...extra});return exports}
class MobileError extends Error{constructor(status,code){super(code);this.status=status;this.code=code}}
const {mobileUpload,mobileFileLimit}=load('src/lib/mobile-upload.ts',{'./mobile-principal':{MobileError}});
function request(extra){const form=new FormData();form.append('file',new File(['%PDF-synthetic'],'unit.pdf',{type:'application/pdf'}));extra?.(form);return new Request('https://preview',{method:'POST',body:form})}
test('Multipart parser bounds body and field names before canonical upload [unit]',async()=>{
 const {file}=await mobileUpload(request(),['file']);assert.equal(file.name,'unit.pdf');assert.equal(file.type,'application/pdf');
 for(const decorate of [form=>form.append('actor','B'),form=>form.append('file',new File(['x'],'other.pdf'))])await assert.rejects(mobileUpload(request(decorate),['file']),e=>e.status===400);
 await assert.rejects(mobileUpload(new Request('https://preview',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),['file']),e=>e.status===415);
 await assert.rejects(mobileUpload(new Request('https://preview',{method:'POST',headers:{'content-type':'multipart/form-data; boundary=x','content-length':String(mobileFileLimit+20000)},body:'x'}),['file']),e=>e.status===413);
 const abort=new AbortController();abort.abort();await assert.rejects(mobileUpload(new Request('https://preview',{method:'POST',signal:abort.signal}),['file']),e=>e.status===503);
});
function passwordFixture({error=null,throwNetwork=false,mismatch=false,cleanupError=false}={}){
 let email,logout=0;const fn=load('src/lib/mobile-password.ts',{'server-only':{},'./mobile-principal':{MobileError,mobileAccount:()=>({id:'A',role:'technician'}),mobileIdentity:()=>({id:'A',email:'canonical@example.invalid',email_confirmed_at:'confirmed'})},'@supabase/supabase-js':{isAuthApiError:e=>e?.auth===true,createClient:()=>({auth:{async signInWithPassword(input){email=input.email;if(throwNetwork)throw Error('private network detail');return {data:{user:{id:mismatch?'B':'A'},session:error?null:{}},error}},async signOut(input){assert.equal(input.scope,'local');logout++;return {error:cleanupError?{}:null}}}})}},{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-public'}}}).verifyMobilePassword;
 return {fn,email:()=>email,logout:()=>logout};
}
test('Mobile password proof uses canonical identity, creates no persisted client and clears temporary verifier session [mock SDK]',async()=>{const f=passwordFixture();assert.equal(await f.fn('A','synthetic-password'),true);assert.equal(f.email(),'canonical@example.invalid');assert.equal(f.logout(),1);await assert.rejects(f.fn('B','x'),e=>e.status===403)});
test('Step-up rejects bad credentials distinctly from429/5xx/network/unknown errors; mismatched proof is denied [mock SDK]',async()=>{
 assert.equal(await passwordFixture({error:{auth:true,status:400,code:'invalid_credentials'}}).fn('A','x'),false);
 for(const options of [{error:{auth:true,status:429,code:'over_request_rate_limit'}},{error:{auth:true,status:500,code:'unexpected_failure'}},{throwNetwork:true},{cleanupError:true}])await assert.rejects(passwordFixture(options).fn('A','x'),e=>e.status===503);
 const f=passwordFixture({mismatch:true});await assert.rejects(f.fn('A','x'),e=>e.status===403);assert.equal(f.logout(),1);
});
