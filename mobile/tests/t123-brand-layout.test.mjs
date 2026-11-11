import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { states } from '../apps/customer/src/model.ts';
const require=createRequire(new URL('../package.json',import.meta.url)),React=require('react'),ts=require('typescript');
const source=name=>readFileSync(new URL('../apps/customer/src/'+name,import.meta.url),'utf8');
function load(name,mocks){const js=ts.transpileModule(source(name),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;const mod={exports:{}};new Function('require','module','exports',js)(key=>{assert(Object.hasOwn(mocks,key),'Unexpected import '+key);return mocks[key]},mod,mod.exports);return mod.exports}
test('Actual decorative hero follows the measured full host, including tall identity and safe-area content',()=>{
  let size={width:0,height:0};const hookReact={...React,useId:()=>':layout-test:',useState:()=>[size,update=>{size=update(size)}]};
  const svg={__esModule:true,default:'svg',Defs:'defs',LinearGradient:'linearGradient',RadialGradient:'radialGradient',Stop:'stop',Rect:'rect',Path:'path',Pattern:'pattern',Circle:'circle'};
  const {SupportHero}=load('support-hero.tsx',{react:hookReact,'react-native':{View:'view',StyleSheet:{absoluteFill:{position:'absolute',top:0,right:0,bottom:0,left:0}}},'react-native-svg':svg});
  for(const [width,height] of [[320,350],[390,410],[430,500],[428,127]]){
    const first=SupportHero({compact:height===127});first.props.onLayout({nativeEvent:{layout:{width,height}}});const measured=SupportHero({compact:height===127});
    assert.equal(measured.props.children.props.width,width);assert.equal(measured.props.children.props.height,height);assert.equal(measured.props.children.props.preserveAspectRatio,'none');
    const stable=size;measured.props.onLayout({nativeEvent:{layout:{width,height}}});assert.equal(size,stable);
  }
});
function brandModule(){const Block=({children})=>React.createElement('div',null,children);return load('request-brand-ui.tsx',{react:React,'react-native':{KeyboardAvoidingView:Block,Platform:{OS:'web'},ScrollView:Block,StatusBar:{},StyleSheet:{create:x=>x},Text:Block,View:Block,useWindowDimensions:()=>({width:428})},'expo-image':{Image:({source})=>React.createElement('img',{src:source,alt:''})},'expo-router':{router:{},useFocusEffect:()=>{}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34})},'./assets':{homeBrandSymbol:'approved-symbol.png',homeBrandWordmark:'approved-wordmark.png'},'./context':{useCustomer:()=>({preview:true})},'./design':{Card:Block,CircleButton:()=>null,Icon:()=>null,PreviewRibbon:()=>React.createElement('span',null,'PREVIEW'),c:{},go:()=>{},s:{}},'./model':{states},'./performance':{screenMounted:()=>{throw Error('Server render must not mount effects')}},'./compact-hero':{CompactHero:({title})=>React.createElement('header',null,title)},'./compact-hero-presentation':{compactHeroKind:()=> 'complaint-new'},'./support-hero':{SupportHero:()=>null},'./t124-hero':{T124HeroBackground:()=>null,HeroIllustration:()=>null},'./t124-hero-presentation':{heroForTitle:()=>undefined}})}
test('R2 request frame removes brand plates and retains the title, body and preview warning',()=>{
  const {renderToStaticMarkup}=require('react-dom/server'),{RequestBrandPage}=brandModule();
  for(const compact of [false,true]){const html=renderToStaticMarkup(React.createElement(RequestBrandPage,{title:compact?'İptal İşlemi':'Taleplerim',compact},'UNCHANGED CONTENT'));assert(!html.includes('approved-symbol.png'));assert(!html.includes('approved-wordmark.png'));assert(html.includes(compact?'İptal İşlemi':'Taleplerim'));assert(html.includes('PREVIEW'));assert(html.includes('UNCHANGED CONTENT'))}
});
test('Cancellation renders every verified status in Turkish and never exposes a technical request ID',()=>{
  const {renderToStaticMarkup}=require('react-dom/server'),{CancelRequestSummary,cancellationStatus}=brandModule();
  for(const state of Object.keys(states)){const request={id:'ui-preview-'+state,title:'Hizmet',state,date:null};assert.equal(cancellationStatus(request),states[state].label);const html=renderToStaticMarkup(React.createElement(CancelRequestSummary,{request}));assert(html.includes(states[state].label));assert(!html.includes(request.id))}
  assert.equal(cancellationStatus(),states.unknown.label);assert.equal(cancellationStatus({state:'unsupported'}),states.unknown.label);
});
test('Cancellation keeps the existing disabled operation and guard, matching identity before status display',()=>{
  const flow=source('flow-screens.tsx'),branch=flow.split("if (screen === 'cancel')")[1].split('\n')[0];
  assert.match(branch,/request\?\.id === id \? request : undefined/);assert.match(branch,/label="İptali Onayla" disabled/);assert.match(branch,/onPress=\{navigateRequest\}/);
  assert.match(flow,/!data\.preview && !publicScreens\.has\(screen\) && data\.state !== 'ready'/);
  assert.doesNotMatch(source('request-brand-ui.tsx'),/\bfetch\s*\(|signIn|createClient|SecureStore|localStorage|tintColor/);
});
test('Only the requested list frame is updated; filters, cards and navigation remain in place',()=>{
  const screen=source('main-screens.tsx').split('export function RequestsScreen()')[1].split('export function SupportScreen()')[0];
  assert.match(screen,/<RequestBrandPage title="Taleplerim"/);assert.match(screen,/renderItem=\{\(\{ item \}\) => <RequestCard item=\{item\} \/>\}/);
  for(const label of ['Tümü','Devam Eden','Tamamlanan','İptal','Yeni Talep Oluştur'])assert(screen.includes(label));
  assert.match(screen,/router\.navigate\('\/kategori'\)/);assert.match(screen,/data\.requests\.filter/);
});
