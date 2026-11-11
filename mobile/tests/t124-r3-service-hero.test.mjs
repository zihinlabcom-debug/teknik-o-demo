import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {compactHeroKind,compactHeroMetrics,serviceHeroPhoto} from '../apps/customer/src/compact-hero-presentation.ts';
const require=createRequire(new URL('../package.json',import.meta.url)),React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server');
const source=name=>readFileSync(new URL('../apps/customer/src/'+name,import.meta.url),'utf8');
function load(name,mocks){const module={exports:{}};const js=ts.transpileModule(source(name),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;new Function('require','module','exports',js)(key=>{assert(Object.hasOwn(mocks,key),'Unexpected dependency '+key);return mocks[key]},module,module.exports);return module.exports;}
function compact(props){
 let row;const Block=({children})=>React.createElement('div',null,children);
 const native={View:p=>{if(p.testID==='compact-hero-content')row=p;return React.createElement('div',{'data-testid':p.testID},p.children)},Text:Block,Pressable:Block,StyleSheet:{create:x=>x},Platform:{OS:'web'},StatusBar:{},useWindowDimensions:()=>({width:428})};
 const {CompactHero}=load('compact-hero.tsx',{react:React,'react-native':native,'expo-image':{Image:({testID})=>React.createElement('img',{'data-testid':testID,src:'existing-asset.png',alt:''})},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34})},'expo-router':{useFocusEffect:()=>{}},'./design':{Icon:()=>null},'./t124-hero':{T124HeroBackground:()=>null,heroArtwork:{}},'./assets':{homePhotos:{}},'./compact-hero-presentation':{compactHeroKind,compactHeroMetrics}});
 return {html:renderToStaticMarkup(React.createElement(CompactHero,props)),get row(){return row}};
}
test('Opt-in removal renders no image or spacer while keeping the full-width copy and row height',()=>{
 const p={title:'Kombi AI Sohbeti',onBack:()=>{},notice:'GERÇEK İŞLEM YOK'},shown=compact(p),hidden=compact({...p,showIllustration:false});
 assert(shown.html.includes('compact-hero-illustration'));assert(!hidden.html.includes('<img'));assert(!hidden.html.includes('compact-hero-illustration'));assert(hidden.html.includes('Kombi AI Sohbeti'));assert(hidden.html.includes('GERÇEK İŞLEM YOK'));
 assert.equal(hidden.row.children.filter(Boolean).length,2);assert.equal(shown.row.children.filter(Boolean).length,3);assert.deepEqual(hidden.row.style,shown.row.style);
});
test('Default artwork stays visible for all other hero callers',()=>{
 for(const title of ['Hizmet Kategorileri','Taleplerim','İptal İşlemi','Destek','Profilim','Bildirimler','Güvenlik','Şikâyet Detayı','İletişim','Ek Maliyet Detayı','Hizmeti Değerlendir'])assert(compact({title}).html.includes('compact-hero-illustration'),title);
});
test('Only the service wrapper hides artwork, preserving the shared request-detail header',()=>{
 let observed;const Block=({children})=>React.createElement('div',null,children),back=()=>{};
 const {ServiceHero}=load('service-flow-ui.tsx',{react:React,'react-native':{View:Block,Text:Block,StyleSheet:{create:x=>x}},'expo-router':{router:{}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34})},'./context':{useCustomer:()=>({preview:true})},'./design':{c:{},Icon:()=>null},'./compact-hero':{CompactHero:p=>{observed=p;return null}},'./compact-hero-presentation':{serviceHeroPhoto},'../assets/service-flow-t122/megaphone.png':42});
 for(const title of ['Kombi AI Sohbeti','Boya Badana','Ev Temizliği','Koltuk Yıkama','Halı Yıkama','Fiyat Özeti','Randevu Seçimi','Sonuç Tasarımı','Yakında Hizmetinizde','Hizmet Bilgileri','Hizmet kullanılamıyor','İşlem doğrulanmadı','Talep Detayı']){
  renderToStaticMarkup(React.createElement(ServiceHero,{title,back}));assert.equal(observed.showIllustration,title==='Talep Detayı',title);assert.equal(observed.onBack,back);assert.equal(observed.title,title);
 }
});
