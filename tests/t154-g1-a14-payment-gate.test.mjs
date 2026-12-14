// T154 G1 / A14 — technician payment-account gate: pure mapping rules and wiring of every layer.
// The database behaviour itself is proven by supabase/tests/t154_g1_a14_payment_eligibility_integration.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  isPaymentEligibilityRefusal,parseTechnicianPaymentGate,PAYMENT_ELIGIBILITY_DB_REFUSALS,PAYMENT_ACCOUNT_REQUIRED_MESSAGE,
} from '../apps/technician/src/lib/finance/payment-eligibility-rules.ts';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const migration=read('supabase/migrations/20261219100000_t154_g1_a14_technician_payment_eligibility.sql');

test('A14 every database refusal text is raised by the migration and recognised by the app',()=>{
  for(const refusal of PAYMENT_ELIGIBILITY_DB_REFUSALS){
    assert.ok(migration.includes(`'${refusal}'`),refusal);
    assert.equal(isPaymentEligibilityRefusal(`ERROR:  ${refusal}`),true);
  }
  assert.equal(isPaymentEligibilityRefusal('Technician is not available'),false);
  assert.equal(isPaymentEligibilityRefusal(undefined),false);
});

test('A14 gate read fails closed',()=>{
  assert.deepEqual(parseTechnicianPaymentGate(null),{required:true,eligible:false});
  assert.deepEqual(parseTechnicianPaymentGate({}),{required:true,eligible:false});
  assert.deepEqual(parseTechnicianPaymentGate({required:'false',eligible:'true'}),{required:true,eligible:false});
  assert.deepEqual(parseTechnicianPaymentGate({required:false,eligible:true}),{required:false,eligible:true});
  assert.deepEqual(parseTechnicianPaymentGate({required:true,eligible:true}),{required:true,eligible:true});
});

test('A14 message keeps active jobs and earned payouts explicit and is Turkish',()=>{
  assert.match(PAYMENT_ACCOUNT_REQUIRED_MESSAGE,/Ödeme hesabınız doğrulanmadan/);
  assert.match(PAYMENT_ACCOUNT_REQUIRED_MESSAGE,/mevcut işleriniz ve hak edişleriniz korunur/);
});

test('A14 database covers availability, dispatch, redistribution, accept and new assignment',()=>{
  assert.match(migration,/create trigger t154_g1_availability_payment_gate before insert or update of is_available on public\.technician_profiles/);
  assert.match(migration,/create trigger t154_g1_job_technician_payment_gate before insert or update of technician_id on public\.service_jobs/);
  assert.match(migration,/create trigger t154_g1_dispatch_candidate_payment_gate before update of status on public\.service_dispatch_candidates/);
  assert.match(migration,/and t100_private\.t154_g1_technician_payment_eligible\(u\.id\)/);
  assert.match(migration,/s\.status='active' and s\.submerchant_key is not null and s\.last_verified_at is not null/,'row existence is not enough');
  assert.doesNotMatch(migration,/grant execute on function t100_private\./,'t100_private stays closed (T144 ACL rule)');
});

test('A14 API and UI layers map the refusal',()=>{
  assert.match(read('apps/technician/src/lib/technician-management.ts'),/isPaymentEligibilityRefusal\(error\.message\)[\s\S]*payment_account_required/);
  assert.match(read('apps/technician/src/lib/operation-server.ts'),/isPaymentEligibilityRefusal\(error\.message\)[\s\S]*payment_account_required/);
  assert.match(read('apps/technician/src/app/api/mobile/v1/availability/route.ts'),/MobileError\(409, 'payment_account_required'\)/);
  const page=read('apps/technician/src/app/usta/page.tsx');
  assert.match(page,/ownTechnicianPaymentGate\(\)/);
  assert.match(page,/PAYMENT_ACCOUNT_REQUIRED_MESSAGE/);
});
