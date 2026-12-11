// T146 loader. Runs the unmodified product TypeScript under Node. Two seams only:
// `server-only` (Next.js build marker) and every `account-supabase.ts` (see seams/).
// The seam is chosen by T146_BACKEND, which run.mjs sets before importing this file.
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'..','..');
const backend=process.env.T146_BACKEND;
if(!['live','dry','local'].includes(backend))throw new Error('t146_backend_not_set');
const seam=pathToFileURL(path.join(here,'seams',backend==='local'?'local-account.mjs':'live-account.mjs')).href;
const emptyModule='data:text/javascript,export%20%7B%7D';

function aliasTarget(specifier,parentURL){
  const parent=parentURL?.startsWith('file:')?fileURLToPath(parentURL).replace(/\\/g,'/'):'';
  const app=parent.match(/^(.*\/apps\/[^/]+)\/src\//);
  const base=app?`${app[1]}/src/`:`${root.replace(/\\/g,'/')}/src/`;
  return base+specifier.slice(2);
}
function withTs(file){
  for(const candidate of [file,`${file}.ts`,`${file}.tsx`,`${file}/index.ts`])
    if(existsSync(candidate)&&!candidate.endsWith('/'))return candidate;
  return null;
}
registerHooks({
  resolve(specifier,context,nextResolve){
    if(specifier==='server-only')return {url:emptyModule,shortCircuit:true};
    let file=null;
    if(specifier.startsWith('@/'))file=withTs(aliasTarget(specifier,context.parentURL));
    else if((specifier.startsWith('./')||specifier.startsWith('../'))&&context.parentURL?.startsWith('file:')&&
      !context.parentURL.includes('/node_modules/')){
      file=withTs(path.resolve(path.dirname(fileURLToPath(context.parentURL)),specifier));
    }
    if(file){
      if(/[\\/]account-supabase\.ts$/.test(file))return {url:seam,shortCircuit:true};
      if(file.endsWith('.ts')||file.endsWith('.tsx'))return {url:pathToFileURL(file).href,shortCircuit:true};
    }
    return nextResolve(specifier,context);
  },
  load(url,context,nextLoad){
    if((url.endsWith('.ts')||url.endsWith('.tsx'))&&!url.includes('/node_modules/')){
      return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{
        compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
      }).outputText};
    }
    return nextLoad(url,context);
  },
});
