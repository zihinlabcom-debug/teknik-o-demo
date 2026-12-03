import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { supportMenu } from '../apps/customer/src/support-flow-presentation.ts';
import { isFlowScreen } from '../apps/customer/src/model.ts';
const src=name=>readFileSync(new URL('../apps/customer/src/'+name,import.meta.url),'utf8');
test('T124 support root has exactly six ordered destinations, all registered behind the existing flow guard',()=>{
  assert.deepEqual(supportMenu.map(x=>x.label),['Profilim','Kart Bilgileri','Bildirim Ayarları','Güvenlik','Şikâyet ve Öneri İşlemleri','İletişim']);
  assert.deepEqual(supportMenu.map(x=>x.screen),['profile','payment-methods','notification-settings','security','support-actions','contact']);
  assert(supportMenu.every(x=>isFlowScreen(x.screen)));
  const route=readFileSync(new URL('../apps/customer/app/(tabs)/destek.tsx',import.meta.url),'utf8');assert(route.includes('SupportHomeScreen'));assert(!route.includes('SupportProfileScreen'));
  const flow=src('flow-screens.tsx');assert(flow.includes("if (screen === 'profile') return <SupportProfileScreen key={data.accountId??'preview'} />"));assert(flow.includes('key={`${data.accountId}:${screen}:')); assert(flow.includes("!data.preview && !publicScreens.has(screen) && data.state !== 'ready'"));
  assert(!flow.match(/const publicScreens[^;]+/s)[0].includes('support-actions'));
});
test('Profile retains account actions and the existing safe preview while exposing only identity/address primary sections',()=>{
  const profile=src('support-screen.tsx');assert(profile.includes("item.screen === 'personal' || item.screen === 'addresses'"));assert(profile.includes('profile-photo-area'));assert(profile.includes('Profil Fotoğrafı Ekle veya Değiştir'));assert(profile.includes('accessibilityState={{ disabled: !!preview }} disabled={!!preview}'));assert(profile.includes("router.push('/profile/photo')"));const upload=readFileSync(new URL('../apps/customer/app/profile/photo.tsx',import.meta.url),'utf8');assert(upload.includes("data.preview||data.state!=='ready'"));assert(upload.includes('state.uncertain'));
  assert(profile.includes('supportPreview(__DEV__, data.preview)'));assert(profile.includes('await data.logout()'));assert(profile.includes('Şifre Değiştir'));assert(profile.includes('initialNotificationPreferences'));
  assert(!profile.includes('launchImageLibrary'));assert(!profile.includes('uploadCustomerAvatar'));assert(src('home-screen.tsx').includes("go('profile')"));
});
