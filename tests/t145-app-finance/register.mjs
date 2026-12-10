// T145 loader: runs the real product TypeScript under Node 24.
// Only two seams are replaced: `server-only` (a Next.js build marker) and every
// `account-supabase.ts` module (auth session + Supabase client). Everything else,
// including operation-guard, repositories, the iyzico adapter/transport and the
// finance servers, is the unmodified product source.
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const stubUrl=pathToFileURL(path.join(root,'tests','t145-app-finance','stub-account-supabase.mjs')).href;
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
    else if((specifier.startsWith('./')||specifier.startsWith('../'))&&context.parentURL?.startsWith('file:')){
      const parent=path.dirname(fileURLToPath(context.parentURL));
      file=withTs(path.resolve(parent,specifier));
    }
    if(file){
      if(/[\\/]account-supabase\.ts$/.test(file))return {url:stubUrl,shortCircuit:true};
      return {url:pathToFileURL(file).href,shortCircuit:true};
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
