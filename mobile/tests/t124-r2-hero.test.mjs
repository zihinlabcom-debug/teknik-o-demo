import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {compactHeroMetrics,compactHeroKind,serviceHeroPhoto} from '../apps/customer/src/compact-hero-presentation.ts';
const require=createRequire(new URL('../package.json',import.meta.url)),React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server');
const src=n=>readFileSync(new URL('../apps/customer/src/'+n,import.meta.url),'utf8');
function renderHero(props){
 const calls=[],Block=({children})=>React.createElement('div',null,children),module={exports:{}};
 const artwork=new Proxy({},{get:(_,k)=>'art-'+String(k)+'.png'});
 const mocks={react:React,'react-native':{View:Block,Text:({children,accessibilityRole,testID})=>React.createElement('div',{'data-testid':testID,role:accessibilityRole==='header'?'heading':undefined},children),Pressable:({children,onPress,accessibilityLabel})=>{calls.push(onPress);return React.createElement('button',{'aria-label':accessibilityLabel},children)},StyleSheet:{create:x=>x},Platform:{OS:'web'},StatusBar:{},useWindowDimensions:()=>({width:428})},'expo-image':{Image:({source})=>React.createElement('img',{src:source,alt:'decorative'})},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34})},'expo-router':{useFocusEffect:()=>{}},'./design':{Icon:()=>null},'./t124-hero':{T124HeroBackground:()=>null,heroArtwork:artwork},'./assets':{homePhotos:{boiler:'existing-boiler.jpg'}},'./compact-hero-presentation':{compactHeroMetrics,compactHeroKind}};
 const js=ts.transpileModule(src('compact-hero.tsx'),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',js)(key=>{assert(Object.hasOwn(mocks,key),key);return mocks[key]},module,module.exports);
 return{html:renderToStaticMarkup(React.createElement(module.exports.CompactHero,props)),calls};
}
test('Actual compact hero has one title, contextual PNG and caller-owned controls, without brand plates',()=>{
 const back=()=>{},bell=()=>{};const{html,calls}=renderHero({title:'Taleplerim',subtitle:'Hizmetlerinin her adımı burada.',onBack:back,onBell:bell});
 assert(html.includes('Taleplerim'));assert(html.includes('Hizmetlerinin her adımı burada.'));assert(html.includes('art-complaint-new.png'));assert(!/HizmetPey|wordmark|symbol|brand-original|brand-transparent/.test(html));assert.deepEqual(calls,[back,bell]);assert.equal((html.match(/role="heading"/g)||[]).length,1);
});
test('Actual service header reuses the existing photo and keeps the warning',()=>{
 const{html}=renderHero({title:'Kombi AI Sohbeti',photo:'boiler',notice:React.createElement('span',null,'GERÇEK İŞLEM YOK')});assert(html.includes('existing-boiler.jpg'));assert(html.includes('GERÇEK İŞLEM YOK'));assert(html.includes('Kombi AI Sohbeti'));const custom=renderHero({title:'Yakında Hizmetinizde',artSource:42});assert(custom.html.includes('src="42"'));assert(src('service-flow-ui.tsx').includes("service-flow-t122/megaphone.png"));
});
test('Compact metrics reserve full artwork and accessible controls at every requested width',()=>{
 assert.equal(compactHeroMetrics(320,'Hizmet Kategorileri').titleSize,18);for(const width of [320,390,430,428]){const m=compactHeroMetrics(width,'Ek Maliyet Onay Sonucu');assert(m.rowMinHeight+24<136);assert(m.artwork>=68);assert(m.control>=44);assert(width-2*m.padding-2*m.control-m.artwork-3*m.gap>100);assert(m.titleSize>=18)}
});
test('Contextual mapping covers requests, cancel, warranty, price, schedule and all five service photos',()=>{
 assert.equal(compactHeroKind('Taleplerim'),'complaint-new');assert.equal(compactHeroKind('İptal İşlemi'),'extra-reject');assert.equal(compactHeroKind('Garanti İşlemleri'),'security');assert.equal(compactHeroKind('Fiyat Özeti'),'extra-detail');assert.equal(compactHeroKind('Randevu Seçimi'),'complaint-new');
 for(const[t,p]of [['Kombi AI Sohbeti','boiler'],['Duvar Boyama','painting'],['Ev Temizliği','cleaning'],['Koltuk Yıkama','sofa'],['Halı Yıkama','carpet']])assert.equal(serviceHeroPhoto(t),p);assert.equal(serviceHeroPhoto('Fiyat Özeti'),undefined);
});
test('Flow guard and independent onboarding/auth delegation remain unchanged',()=>{
 const flow=src('flow-screens.tsx');assert(flow.includes("if (!data.preview && !publicScreens.has(screen) && data.state !== 'ready') return <Redirect href=\"/login\" />"));assert(flow.includes("if (screen === 'onboarding') return <OnboardingScreen />"));assert(flow.includes("return <AuthFlow screen={screen} />"));assert(src('auth-screens.tsx').includes('<CustomerAuthFlow screen={screen} />'));assert(!src('customer-auth-screens.tsx').includes('CompactHero'));assert(!src('home-screen.tsx').includes('CompactHero'));assert(!src('onboarding-screen.tsx').includes('CompactHero'));
});
test('The new hero adds no auth, storage, API, payment, navigation decision or device permission',()=>{
 const hero=src('compact-hero.tsx');assert(!/fetch\(|createClient|signIn|SecureStore|localStorage|requestPermissions|router\.(push|replace|navigate)/.test(hero));assert(hero.includes('contentFit="contain"'));assert(hero.includes('T124HeroBackground compact'));assert(!hero.includes('homeBrandSymbol'));assert(!hero.includes('homeHeroScene'));
});
