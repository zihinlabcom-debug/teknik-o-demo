import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=path=>fs.readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

test('customer status follows job and distribution-cycle truth instead of stale request status',()=>{
  const server=read('apps/customer/src/lib/operation-server.ts');
  const list=read('apps/customer/src/app/musteri/taleplerim/page.tsx');
  const detail=read('apps/customer/src/app/musteri/taleplerim/[id]/page.tsx');

  assert.match(server,/service_distribution_cycles/);
  assert.match(server,/job\.status==='assigned'\|\|job\.status==='in_progress'/);
  assert.ok(server.includes('Teklifiniz tekrar dağıtımda.'));
  assert.ok(server.includes("code:'technician_unavailable' as const,label:'Usta bulunamadı'"));
  assert.match(server,/operation_status=customerOperationStatus/);
  assert.match(list,/r\.operation_status\.label/);
  assert.match(detail,/d\.operation_status\.label/);
});

test('customer detail does not keep a cancelled timed-out technician as the current technician',()=>{
  const server=read('apps/customer/src/lib/operation-server.ts');
  const detail=read('apps/customer/src/app/musteri/taleplerim/[id]/page.tsx');

  assert.match(server,/currentCustomerJob/);
  assert.match(server,/jobs\.find\(job=>job\.status==='assigned'\|\|job\.status==='in_progress'\)/);
  assert.match(server,/jobs\.find\(job=>job\.status==='completed'\)/);
  assert.match(detail,/Yeniden atanıyor/);
  assert.match(detail,/Usta bulunamadı/);
});

test('technician UI blocks stale actions after the one-hour appointment deadline',()=>{
  const server=read('apps/technician/src/lib/operation-server.ts');
  const active=read('apps/technician/src/app/usta/aktif-isler/page.tsx');
  const detail=read('apps/technician/src/app/usta/is/[id]/page.tsx');

  assert.match(server,/APPOINTMENT_SCHEDULING_WINDOW_MS=60\*60\*1000/);
  assert.match(server,/Date\.now\(\)>assignedAt\+APPOINTMENT_SCHEDULING_WINDOW_MS/);
  assert.match(server,/appointment_scheduling_expired/);
  assert.match(active,/appointment_scheduling_expired\?'Süresi doldu'/);
  assert.match(detail,/const canCreateAppointment=d\.status==='assigned'&&!activeAppointment&&!d\.appointment_scheduling_expired/);
  // T154 S1: completion needs an active appointment for every mode; an expired assigned job never has one.
  assert.match(detail,/const canComplete=Boolean\(activeAppointment\)&&/);
  assert.doesNotMatch(detail,/requestMode==='immediate'&&!d\.appointment_scheduling_expired/);
  assert.ok(detail.includes('Bu iş için artık işlem yapılamaz.'));
});

test('scheduled completion waits for both active appointment and selected service day',()=>{
  const server=read('apps/technician/src/lib/operation-server.ts');
  const detail=read('apps/technician/src/app/usta/is/[id]/page.tsx');

  assert.match(server,/scheduled_service_date_reached/);
  assert.match(server,/requestedDate<=istanbulToday\(\)/);
  assert.match(detail,/const scheduledCompletionReady=requestMode==='scheduled'&&Boolean\(activeAppointment\)&&d\.scheduled_service_date_reached/);
  assert.match(detail,/const canComplete=.*scheduledCompletionReady/);
  assert.match(detail,/!d\.scheduled_service_date_reached/);
  assert.ok(detail.includes('müşterinin seçtiği hizmet tarihinden önce başlatılamaz veya tamamlanamaz'));
});

test('admin investigation history preserves distribution and exclusions separately from current appointment',()=>{
  const readServer=read('src/lib/admin-request-read.ts');
  const page=read('apps/admin/src/app/admin/talepler/[id]/page.tsx');

  assert.match(readServer,/service_distribution_cycles/);
  assert.match(readServer,/service_request_technician_exclusions/);
  assert.match(readServer,/distribution_cycle_id,round_no,expires_at/);
  assert.match(readServer,/service_appointments/);
  const history=read('apps/admin/src/app/admin/talepler/[id]/gecmis/page.tsx');
  assert.ok(history.includes('Dağıtım döngüleri'));
  assert.ok(page.includes('finance.request.appointment_at'));
  assert.ok(history.includes('Dışlanan ustalar'));
  assert.ok(!page.includes('Dışlanan ustalar'));
  assert.doesNotMatch(history,/OperationActionButton|\/api\/operations\//);
  assert.doesNotMatch(page,/OperationActionButton|\/api\/operations\//);
});
