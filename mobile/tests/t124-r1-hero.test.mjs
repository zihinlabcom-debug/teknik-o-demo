import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {heroForTitle, heroTitleFont, supportHeroKind, flowHeroKind, illustrationMetrics, heroPalette} from '../apps/customer/src/t124-hero-presentation.ts';
test('Long completion titles rebalance within the existing hero instead of increasing its height',()=>{
 assert.equal(heroTitleFont('completion',390),20);assert.equal(heroTitleFont('completion',428),22);assert.equal(heroTitleFont('incomplete',390),18);assert.equal(heroTitleFont('incomplete',428),20);assert.equal(heroTitleFont('incomplete',320),22);assert.equal(heroTitleFont('bell',390),22);
});
test('T124 hero stays opt-in: protected request, cancellation, service, onboarding and auth titles do not change',()=>{
 for(const title of ['Taleplerim','İptal İşlemi','Talep Detayı','Hizmet Kategorileri','Giriş Yap','Kayıt Ol','Garanti İşlemleri','Yakında Hizmetinizde'])assert.equal(heroForTitle(title),undefined);
 assert.equal(supportHeroKind('about'),undefined);assert.equal(heroForTitle('Destek'),'headset');assert.equal(heroForTitle('Şikâyet Detayı'),'complaint-detail');
});
test('Success artwork requires a verified preview result, and rejection never uses approval artwork',()=>{
 assert.equal(flowHeroKind('extra-result','','approve',false),'extra-detail');assert.equal(flowHeroKind('extra-result','','reject',false),'extra-detail');assert.equal(flowHeroKind('extra-result','','approve',true),'extra-approve');assert.equal(flowHeroKind('extra-result','','reject',true),'extra-reject');assert.equal(flowHeroKind('extra-result','',undefined,true),'extra-detail');
 assert.equal(flowHeroKind('message-received','',undefined,false),'write');assert.equal(flowHeroKind('message-received','',undefined,true),'message-result');assert.equal(flowHeroKind('write','Öneri',undefined,false),'suggestion');
});
test('Measured artwork fits below the unchanged identity row at all requested widths and safe areas',()=>{
 for(const width of [320,390,428,430])for(const safeTop of [0,47])for(const compact of [false,true]){
  const scale=Math.min(width/390,1.1),brand=164/3*scale,height=safeTop+(compact?136:208),m=illustrationMetrics(width,height,compact,safeTop,brand);
  assert(m.size>0);assert(m.right>=0);assert(m.size+m.right<width);assert(height-m.bottom-m.size>=safeTop+8+brand+6-.001);
 }
 assert.equal(illustrationMetrics(320,0,true,47,50).size,0);
});
test('Palette has traceable pixel coordinates in the locked Home source; new artwork does not reuse Home objects',()=>{
 assert.equal(heroPalette.navy.value,'#12375D');assert.deepEqual(heroPalette.copper.xy,[300,1000]);
 const source=readFileSync(new URL('../apps/customer/src/t124-hero.tsx',import.meta.url),'utf8');assert(!source.includes('homeHeroScene'));assert(!source.includes('hero-scene.png'));assert(!/tintColor|fetch\(|createClient|SecureStore/.test(source));assert(source.includes('preserveAspectRatio="none"'));assert(source.includes('contentFit="contain"'));assert(source.includes('cachePolicy="disk"'));
});
test('Every 3D illustration resolves to a separate existing transparent PNG, without generated brand substitutions',()=>{
 const source=readFileSync(new URL('../apps/customer/src/t124-hero.tsx',import.meta.url),'utf8');
 const paths=[...source.matchAll(/require\('([^']+\.png)'\)/g)].map(x=>x[1]);assert.equal(new Set(paths).size,22);
 for(const path of paths){const png=readFileSync(new URL('../apps/customer/src/'+path,import.meta.url));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert(png.readUInt32BE(16)>=512);assert(png.readUInt32BE(20)>=512);assert.equal(png[25],6,'RGBA PNG required: '+path);}
});
