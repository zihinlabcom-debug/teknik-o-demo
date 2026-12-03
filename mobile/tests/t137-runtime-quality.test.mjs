import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function sources(directory){return fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?sources(path.join(directory,entry.name)):/\.tsx?$/.test(entry.name)?[path.join(directory,entry.name)]:[])}
const files=[...sources(path.join(root,'apps/customer')),...sources(path.join(root,'apps/technician')),...sources(path.join(root,'packages/ui/src'))];

test('React Native SVG numeric properties are numbers, not decimal strings [source regression]',()=>{
 const invalid=[];for(const file of files){const source=fs.readFileSync(file,'utf8');if(/(?:offset|opacity|stopOpacity|strokeOpacity|strokeWidth|fillOpacity)="\.[0-9]+"/.test(source))invalid.push(path.relative(root,file))}
 assert.deepEqual(invalid,[]);
});

test('Known repeating response lists do not use value-only or index-only React keys [source regression]',()=>{
 const boiler=fs.readFileSync(path.join(root,'apps/customer/src/boiler-chat-screen.tsx'),'utf8'),studio=fs.readFileSync(path.join(root,'apps/technician/src/studio.tsx'),'utf8');
 assert.doesNotMatch(boiler,/key=\{(?:index|i|option)\}/);assert.match(boiler,/key=\{`\$\{index\}:\$\{option\}`\}/);
 assert.doesNotMatch(studio,/screen\.fields\.map\(field/);assert.match(studio,/key=\{key\}/);
 const indexOnly=files.filter(file=>/key=\{(?:index|i|idx)\}/.test(fs.readFileSync(file,'utf8'))).map(file=>path.relative(root,file));
 assert.deepEqual(indexOnly,[]);
});

test('Address editor keeps searchable city and dependent district controls [source contract]',()=>{
 const source=fs.readFileSync(path.join(root,'apps/customer/src/support-screen.tsx'),'utf8');
 assert.match(source,/LocationChoice title="İl"/);assert.match(source,/setCity\(value\);setDistrict\(0\)/);assert.match(source,/districts\.filter\(row=>row\.cityId===city\)/);assert.match(source,/title\+' ara'/);
});

test('Customer-facing request, security and finance views do not expose raw identifiers or backend status codes [source regression]',()=>{
 const request=fs.readFileSync(path.join(root,'apps/customer/src/request-detail-screen.tsx'),'utf8');
 const createdRequest=fs.readFileSync(path.join(root,'apps/customer/src/created-request-screen.tsx'),'utf8');
 const cases=fs.readFileSync(path.join(root,'apps/customer/src/case-screen.tsx'),'utf8');
 const actions=fs.readFileSync(path.join(root,'apps/customer/src/request-actions-screen.tsx'),'utf8');
 const provider=fs.readFileSync(path.join(root,'apps/customer/src/provider-sandbox-payment.tsx'),'utf8');
 const sandbox=fs.readFileSync(path.join(root,'apps/customer/src/sandbox-payment.tsx'),'utf8');
 const closure=fs.readFileSync(path.join(root,'packages/ui/src/account-closure-request.tsx'),'utf8');
 const security=fs.readFileSync(path.join(root,'packages/ui/src/account-security-status.tsx'),'utf8');
 const technicianFinance=fs.readFileSync(path.join(root,'apps/technician/src/financial-screen.tsx'),'utf8');
 const technicianScreens=fs.readFileSync(path.join(root,'apps/technician/src/screens.tsx'),'utf8');
 const calendar=fs.readFileSync(path.join(root,'apps/technician/src/appointment-calendar.tsx'),'utf8');
 assert.doesNotMatch(request,/Talep:\s*\{value\.id\}/);assert.doesNotMatch(request,/\{row\.status\}/);
 assert.doesNotMatch(createdRequest,/Talep:\s*\{value\.id\}/);assert.doesNotMatch(cases,/<Heading>\{row\.status\}<\/Heading>/);
 assert.doesNotMatch(actions,/state\.finalization\.action/);assert.doesNotMatch(actions,/state\.finalization\.state\}/);
 assert.doesNotMatch(provider,/\{value\.status\}/);assert.match(provider,/statusLabels\[value\.status\]/);
 assert.doesNotMatch(sandbox,/Sunucudaki durum:\s*\{value\.status\}/);assert.match(sandbox,/testPaymentStatusLabels\[value\.status\]/);
 assert.doesNotMatch(closure,/\{receipt\}/);assert.doesNotMatch(security,/>Auth |Auth üzerinde/);
 assert.doesNotMatch(technicianFinance,/\{row\.requestId\}/);
 assert.doesNotMatch(technicianScreens,/<Text style=\{s\.text\}>\{row\.id\}<\/Text>/);assert.doesNotMatch(technicianScreens,/\{row\.status\}/);
 assert.doesNotMatch(calendar,/:\s*row\.status\}/);
});

test('Customer-facing copy avoids internal queue, readback and idempotency terminology [source regression]',()=>{
 const visible=[
  'apps/customer/src/notification-screen.tsx','apps/customer/src/service-flow-screen.tsx',
  'packages/ui/src/account-closure-request.tsx','packages/ui/src/case-question.tsx','packages/ui/src/use-support-receipt.ts'
 ].map(file=>fs.readFileSync(path.join(root,file),'utf8')).join('\n');
 assert.doesNotMatch(visible,/işlem anahtar|readback|kuyruk|Sentetik talep|sunucu motor/i);
});

test('Reported device-review copy and duplicate request-detail keys cannot regress [source regression]',()=>{
 const targets=[
  'apps/customer/src/service-flow-screen.tsx','apps/customer/src/main-screens.tsx',
  'apps/customer/src/boiler-chat-screen.tsx','apps/customer/src/customer-auth-screens.tsx',
  'apps/customer/src/notification-screen.tsx','apps/customer/src/support-screen.tsx',
  'apps/customer/src/request-detail-screen.tsx','packages/ui/src/notification-history.tsx'
 ].map(file=>fs.readFileSync(path.join(root,file),'utf8')).join('\n');
 assert.doesNotMatch(targets,/Bu seçim profilinizdeki varsayılan adresi değiştirmez|Saat aralığı seçimi henüz kullanılamıyor|Talep ödeme bekleyen kayıt olarak açılır|Tüm Talep Geçmişi|Değerlendirme HizmetPey sistemi tarafından hazırlanır|Sunucudan doğrula|Mevcut sahte finans laboratuvarı|Test Ödeme Durumu|Gateway rol|readiness/i);
 const detail=fs.readFileSync(path.join(root,'apps/customer/src/request-detail-screen.tsx'),'utf8');
 assert.doesNotMatch(detail,/key=\{value\.id\+'payment'\}/);
 assert.doesNotMatch(detail,/key=\{value\.id\+'delays'\}/);
});

test('Avatar selection uses the native photo library instead of the document picker [source contract]',()=>{
 const picker=fs.readFileSync(path.join(root,'packages/ui/src/upload-picker.ts'),'utf8');
 assert.match(picker,/from 'expo-image-picker'/);
 assert.match(picker,/launchImageLibraryAsync/);
 assert.match(picker,/kind==='avatar'/);
});

test('Release-visible upload and work-note screens hide internal record identifiers [source regression]',()=>{
 const attachments=fs.readFileSync(path.join(root,'packages/ui/src/service-attachments.tsx'),'utf8');
 const updates=fs.readFileSync(path.join(root,'apps/technician/app/jobs/updates.tsx'),'utf8');
 assert.doesNotMatch(attachments,/sunucuda doğrulandı:\s*'\+saved\.id/);
 assert.doesNotMatch(updates,/\{receipt\}/);
 assert.doesNotMatch(updates,/işlem anahtar|push teslimi|Son50 kayıt/i);
});

test('Technician design studio routes redirect outside development builds [source contract]',()=>{
 for(const file of ['apps/technician/app/studio/index.tsx','apps/technician/app/studio/[screen].tsx']){
  const source=fs.readFileSync(path.join(root,file),'utf8');
  assert.match(source,/__DEV__/);assert.match(source,/Redirect href="\/login"/);
 }
});
