import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

function harness() {
  let callbackUrl=null,cursor=0,timerId=0,completions=0;
  const slots=[],pendingEffects=[],timers=new Map();
  let completion=()=>Promise.resolve();
  const same=(a,b)=>a&&b&&a.length===b.length&&a.every((value,index)=>value===b[index]);
  const React={
    createElement:(type,props,...children)=>({type,props:{...props,children}}),
    createContext:()=>({Provider:'provider'}),
    useContext:()=>session,
    useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value}]},
    useRef(initial){const index=cursor++;return slots[index]??(slots[index]={current:initial})},
    useEffect(effect,deps){const index=cursor++;if(!slots[index]||!same(slots[index].deps,deps)){const previous=slots[index];slots[index]={deps};pendingEffects.push(()=>{previous?.cleanup?.();slots[index].cleanup=effect()})}},
    useMemo(fn){return fn()},
    useCallback:fn=>fn
  };
  const session={role:'customer',recoveryAllowed:false,completePasswordRecovery:url=>{completions++;return completion(url)}};
  const auth={
    useAuthCallbackUrl:()=>callbackUrl,
    createMobileAuth:()=>null,createPushInstallation:()=>null,createPhoneContact:()=>null,createRegistration:()=>null,
    signInWithApple:async()=>{},signInWithGoogle:async()=>{},createPasswordRecovery:()=>null,isolation:{}
  };
  const modules={
    'expo/fetch':{fetch},react:React,'react-native':{AppState:{},Platform:{OS:'android'},View:'View',Text:'Text',TextInput:'TextInput',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',FlatList:'FlatList',StyleSheet:{create:value=>value}},
    'react-native-safe-area-context':{SafeAreaProvider:'SafeAreaProvider',SafeAreaView:'SafeAreaView'},
    'expo-router':{Stack:'Stack',Redirect:'Redirect',router:{replace(){}}},'@hizmetpey/auth':auth,
    '@hizmetpey/api-client':{createApi:()=>null,createRegistrationApi:()=>null},
    '@hizmetpey/contracts':{parseAccount:value=>value,parseSummaries:value=>value},'./performance':{mark(){}}
  };
  const source=readFileSync(new URL('../packages/ui/src/index.tsx',import.meta.url),'utf8');
  const output=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const mod={exports:{}};
  new Function('require','module','exports','setTimeout','clearTimeout',output)(name=>{assert.ok(name in modules,name);return modules[name]},mod,mod.exports,(fn)=>{const id=++timerId;timers.set(id,fn);return id},id=>timers.delete(id));
  return {
    render(){cursor=0;return mod.exports.MobileRecoveryCallback()},
    commit(){while(pendingEffects.length)pendingEffects.shift()()},
    setUrl:value=>{callbackUrl=value},
    setCompletion:value=>{completion=value},
    completions:()=>completions,
    timerCount:()=>timers.size,
    fireTimers(){const callbacks=[...timers.values()];timers.clear();for(const fn of callbacks)fn()}
  };
}

const callback='hizmetpey-customer-dev://auth/recovery?code='+'a'.repeat(32);
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('Recovery callback uses the current cold-start linking hook [source regression]',()=>{
  const source=readFileSync(new URL('../packages/auth/src/index.ts',import.meta.url),'utf8');
  assert.match(source,/useLinkingURL as useAuthCallbackUrl/);
  assert.doesNotMatch(source,/\buseURL as useAuthCallbackUrl\b/);
});

test('Recovery callback handles cold start once and ignores duplicate delivery [mock hooks]',async()=>{
  const h=harness();h.setUrl(callback);h.render();h.commit();await tick();assert.equal(h.completions(),1);assert.equal(h.timerCount(),0);
  h.render();h.commit();assert.equal(h.completions(),1);
  h.setUrl(callback.replace(/a/g,'b'));h.render();h.commit();assert.equal(h.completions(),1);
});

test('Recovery callback accepts a late URL after an initial null URL [mock hooks]',async()=>{
  const h=harness();h.render();h.commit();assert.equal(h.timerCount(),1);h.setUrl(callback);h.render();h.commit();await tick();assert.equal(h.completions(),1);assert.equal(h.timerCount(),0);
});

test('Recovery callback replaces infinite loading with bounded null and exchange failures [mock hooks]',async()=>{
  const missing=harness();missing.render();missing.commit();missing.fireTimers();assert.match(JSON.stringify(missing.render()),/Şifre yenileme bağlantısı doğrulanamadı/);
  const stalled=harness();stalled.setCompletion(()=>new Promise(()=>{}));stalled.setUrl(callback);stalled.render();stalled.commit();assert.equal(stalled.completions(),1);stalled.fireTimers();assert.match(JSON.stringify(stalled.render()),/Şifre yenileme bağlantısı doğrulanamadı/);
});
