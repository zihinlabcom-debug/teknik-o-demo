import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const native = name => readFileSync(new URL('../apps/customer/src/' + name, import.meta.url), 'utf8');
test('Kombi opens chat directly; the four selection services retain their existing branch', () => {
  const screen = native('service-flow-screen.tsx');
  assert.match(screen,/id === 'boiler'.*return <BoilerChatScreen/);
  assert.match(screen,/const fields = fieldsFor\(id, draft, subtype\)/);
  assert(!screen.includes('function BoilerChat('));
  assert.match(native('boiler-chat-screen.tsx'),/maxLength=\{6000\}/);
  assert(!native('boiler-chat-screen.tsx').includes('Arıza kodu (varsa)'));
});
test('R2 services reuse the compact title/photograph hero and preserve the shell boundary', () => {
  const ui = native('service-flow-ui.tsx');
  assert.match(ui, /<CompactHero title=\{title\} photo=\{serviceHeroPhoto\(title\)\}/);
  const hero = ui.split('export function ServiceHero')[1].split('export function ServiceShell')[0];
  assert(!hero.includes('homeBrandSymbol'));assert(!hero.includes('homeBrandWordmark'));
  assert.match(ui, /<ServiceHero title=\{title\} back=\{back\}/);
  assert.match(ui, /\{illustration\}/);assert.match(ui, /<View style=\{u.content\}>\{children\}<\/View>/);
});

test('Actual chat preserves offline preview and renders a guarded connected composer without fake replies', () => {
  const require=createRequire(new URL('../package.json',import.meta.url)),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),ts=require('typescript');
  const code=ts.transpileModule(native('boiler-chat-screen.tsx'),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const Block=({children})=>React.createElement('div',null,children);
  for(const preview of [true,false]){
    let calls=0;const mocks={'@hizmetpey/ui':{useSession:()=>({account:null,assessBoiler:()=>{calls++;throw Error('render must not send')}})},'@hizmetpey/contracts':{parseAssessment:x=>x},react:React,'react-native':{KeyboardAvoidingView:Block,Platform:{OS:'web'},Pressable:Block,ScrollView:Block,StyleSheet:{create:x=>x},Text:Block,View:Block,TextInput:({editable,...props})=>React.createElement('textarea',{disabled:!editable,value:props.value,onChange:()=>{},maxLength:props.maxLength,'aria-label':props.accessibilityLabel})},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34,left:0,right:0})},'./context':{useCustomer:()=>({preview})},'./design':{c:{canvas:'#fff',navy:'#082B4C'},Icon:()=>null},'./service-flow-ui':{ServiceHero:()=>null}};
    const mod={exports:{}};new Function('require','module','exports',code)(name=>{assert(Object.hasOwn(mocks,name),'Unexpected dependency: '+name);return mocks[name]},mod,mod.exports);
    const html=renderToStaticMarkup(React.createElement(mod.exports.BoilerChatScreen,{onPrice:()=>{throw Error('Render must not trigger a price action')}}));
    assert.equal(calls,0);assert(html.includes('Kombi sohbet mesajı'));assert(!html.includes('Arıza kodu (varsa)'));
    if(preview){assert(html.includes('AI yanıtı değil'));assert(html.includes('Mesajlar gönderilmez'));assert(html.includes('Fiyat tasarımını incele'));assert(!html.includes('disabled=""'));}
    else {assert(!html.includes('AI yanıtı değil'));assert(html.includes('disabled=""'));assert(!html.includes('Fiyat tasarımını incele'));assert(!html.includes('Bu adım talep veya ödeme oluşturmaz'));}
  }
});
test('No duplicate AI engine or transport is added; the existing web and mobile contracts explain the gap', () => {
  const chat=native('boiler-chat-screen.tsx');
  assert.doesNotMatch(chat,/\bfetch\s*\(|axios|signIn|createClient|OPENAI_API_KEY|setTimeout\(|stateToken\s*:/);
  assert.match(chat,/if \(!preview \|\| !text \|\| text\.length > 6000\) return/);
  assert.match(chat,/Yerel taslak · Gönderilmedi/);assert.match(chat,/AI yanıtı alınmadı/);
  assert(!chat.includes("sender: 'ai'"));
  const web=readFileSync(new URL('../../apps/customer/src/components/use-service-conversation.ts',import.meta.url),'utf8');
  assert(web.includes("method:'POST'"));assert(web.includes('conversationToken'));assert(web.includes('stateToken'));
  const api=readFileSync(new URL('../packages/api-client/src/index.ts',import.meta.url),'utf8');assert(api.includes("method:'GET'"));assert(api.includes("throw Error('read_only')"));
});
