import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extraPreview, messageErrors, resultPreviewAllowed, writeTopics, initialWriteTopic, isT124Route, updatedBrandScreens} from '../apps/customer/src/support-flow-presentation.ts';
const src=name=>readFileSync(new URL('../apps/customer/src/'+name,import.meta.url),'utf8');
test('contact validation requires a known topic and nonblank message, enforces 500 characters',()=>{
 assert.equal(messageErrors('', '').length,2);assert.equal(messageErrors('Öneri','   ').length,1);
 assert.equal(messageErrors('unknown','a').length,1);assert.deepEqual(messageErrors('Öneri','a'.repeat(500)),[]);assert.equal(messageErrors('Öneri','a'.repeat(501)).length,1);
 assert.equal(writeTopics.length,3);assert.equal(initialWriteTopic('suggestion'),'Öneri');assert.equal(initialWriteTopic(['suggestion']),'');
});
test('sample results and financial fixtures fail closed for release, nonpreview and unmarked results',()=>{
 for(const dev of [false,true])for(const preview of [false,true]){assert.equal(!!extraPreview(dev,preview),dev&&preview);assert.equal(resultPreviewAllowed(dev,preview,'t124-preview'),dev&&preview);assert.equal(resultPreviewAllowed(dev,preview,undefined),false);}
 const a=extraPreview(true,true),b=extraPreview(true,true);assert.notEqual(a,b);assert.deepEqual([a.current,a.additional,a.total],[1750,1250,3000]);a.total=1;assert.equal(b.total,3000);
});
test('R2 active auxiliary flows use the compact frame without changing shared Page or guard',()=>{
 const flow=src('flow-screens.tsx');assert(flow.includes("!data.preview && !publicScreens.has(screen) && data.state !== 'ready'"));assert(flow.includes('=> <RequestBrandPage title={title} compact>'));assert(flow.includes('<RequestBrandPage title="Bildirimler" compact scroll={false}>'));
 for(const screen of ['contact','write','extra','extra-detail','extra-result','feedback-received'])assert(isT124Route(screen));
 for(const screen of ['notifications','rating','completion','incomplete','complaints','complaint-new','complaint-detail'])assert(updatedBrandScreens.has(screen));assert(!updatedBrandScreens.has('warranty'));
});
test('new support presentation contains no backend transport, authentication or persistent write; real sends disabled',()=>{
 const flow=src('support-flow-screen.tsx');assert(!/fetch\(|axios|supabase|AsyncStorage|SecureStore|\.post\(/.test(flow));assert(flow.includes('<Button label="Gönder" icon="send" disabled />'));assert(flow.includes('maxLength={500}'));assert(flow.includes('accessibilityRole="alert"'));
 assert(flow.includes('disabled={!fixture}'));assert(flow.includes('validDecision = result && !!fixture'));assert(flow.includes('Gerçek Finansal İşlem Yapılmadı'));assert(flow.includes('Gerçek Mesaj Gönderilmedi'));
});
