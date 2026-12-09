import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IyzicoOperationManager} from '../apps/customer/src/lib/finance/iyzico/iyzico-operation-manager.ts';
import {InMemoryIyzicoOperationStore} from '../apps/customer/src/lib/finance/iyzico/iyzico-operation-store.ts';
import {t142CostLabel,t142CostView,t142DeadlineLabel} from '../src/lib/t142-additional-cost-state.ts';

const finance=readFileSync(new URL('../supabase/migrations/20261209125344_t142_staging_finance_and_cron_readiness.sql',import.meta.url),'utf8');
const cron=readFileSync(new URL('../supabase/migrations/20261209125405_t142_staging_cron_readiness.sql',import.meta.url),'utf8');
const settlement=readFileSync(new URL('../supabase/migrations/20261025191958_t103_multi_payment_settlement.sql',import.meta.url),'utf8');
const stage12Server=readFileSync(new URL('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts',import.meta.url),'utf8');
const adminServer=readFileSync(new URL('../apps/admin/src/lib/stage10-server.ts',import.meta.url),'utf8');
const adminUi=readFileSync(new URL('../apps/admin/src/components/stage10-admin-actions.tsx',import.meta.url),'utf8');
const mobileUi=readFileSync(new URL('../mobile/packages/ui/src/additional-costs.tsx',import.meta.url),'utf8');

test('T142 accepted additional cost queues initial POST_AUTH before independent additional authorization',()=>{
 assert.match(finance,/decision,state,action_amount[\s\S]*'accepted','pending_initial_capture'/);
 assert.match(finance,/t103_ensure_additional_intent/);
 assert.match(finance,/awaiting_additional_authorization/);
 assert.match(finance,/additional_intent_id=new\.id and state='awaiting_additional_authorization'/);
 assert.doesNotMatch(finance,/requested_amount\s*[<>]=?\s*[^\n;]*0[.]1/i);
 assert.match(finance,/T142 verified initial POST_AUTH required before additional authorization/);
 assert.match(finance,/i\.purpose='additional'and p_operation='authorize'/);
 assert.match(finance,/t142_case_finance_evidence_verified\(c\.id,c\.action_operation_id\)/);
 assert.match(finance,/additional_operation_id text/);
 assert.match(finance,/additional_operation_id=p_operation_id,additional_reserved_at=clock_timestamp\(\)/);
 assert.match(finance,/T142 additional authorization already reserved/);
 assert.match(finance,/create function public\.finance_apply_iyzico_operation\(p_intent_id uuid,p_operation_id text\)[\s\S]*t142_rejected_additional_cost/);
 assert.match(finance,/create or replace function t100_private\.t111_guard_completion\(\)/);
 assert.match(finance,/c\.action_reservation is not null[\s\S]*new\.idempotency_key='iyzico:'\|\|o\.operation_id/);
 assert.match(finance,/create function t100_private\.fee_scope[\s\S]*c\.state='pending_partial_capture'/);
});

test('T142 rejection is server-timed, pauses progress and expires after Turkish business days',()=>{
 assert.match(finance,/rejected_at,admin_deadline/);
 assert.match(finance,/t142_add_turkey_business_days\(v_now,3\)/);
 assert.match(finance,/extract\(isodow from p_day\) between 1 and 5/);
 assert.match(finance,/t142_turkey_public_holidays/);
 assert.match(finance,/t142_pause_job_progress/);
 assert.match(finance,/t142_pause_completion_report/);
 assert.match(finance,/automatic_void/);
 assert.match(finance,/pending_initial_cancel/);
 assert.match(finance,/c\.admin_deadline<=clock_timestamp\(\)/);
 assert.match(finance,/timedOut',true/);
});

test('T142 admin decision requires evidence and supports provider-backed partial POST_AUTH without conflicts',()=>{
 assert.match(finance,/p_decision not in\('void','partial_capture'\)/);
 assert.match(finance,/service_case_evidence[\s\S]*additional_cost_request_id/);
 assert.match(finance,/case_id uuid not null unique/);
 assert.match(finance,/p_capture_amount>i\.amount/);
 assert.match(finance,/pending_partial_capture/);
 assert.match(finance,/reconcile_capture/);
 assert.match(finance,/last_reconcile_at<clock_timestamp\(\)-interval'5 minutes'/);
 assert.match(finance,/reconcile_attempts<12/);
 assert.match(finance,/o\.state='succeeded'and o\.signature_verified/);
 assert.match(finance,/o\.provider_phase='POST_AUTH'/);
 assert.match(finance,/t\.idempotency_key='iyzico:'\|\|o\.operation_id/);
 assert.match(finance,/o\.currency=i\.currency and o\.payment_id=i\.provider_reference/);
 assert.match(finance,/create or replace function public\.stage10_admin_resolve_rejected_cost[\s\S]*T142 evidence-backed finance decision required/);
 assert.match(finance,/pre_t142_request_state/);
 assert.match(finance,/additionalCostDecision/);
});

test('T142 preserves 70/30 minor-unit conservation',()=>{
 assert.match(settlement,/round\(minor\*0[.]70\)::bigint/);
 assert.match(settlement,/minor-share/);
});

test('T142 admin and client contracts expose evidence-backed decisions and safe financial states',()=>{
 assert.match(adminServer,/t142_admin_decide_rejected_cost/);
 assert.match(adminServer,/requireRole\('admin'\)/);
 assert.match(adminServer,/evidenceIds\(input\.evidenceIds\)/);
 assert.match(adminServer,/p_idempotency_key:valueText\(input\.idempotencyKey/);
 assert.match(adminUi,/İlk provizyonun tamamını iptal et/);
 assert.match(adminUi,/Kanıtlanan iş kadar kısmi tahsilat/);
 assert.match(mobileUi,/Ödeme sonucu belirsiz · mutabakat sürüyor/);
 const view=t142CostView({id:'10000000-0000-4000-8000-000000000001',additional_cost_id:'20000000-0000-4000-8000-000000000002',state:'admin_review',decision:'rejected',admin_deadline:'2026-12-12T10:00:00Z',action_amount:null,updated_at:'2026-12-09T10:00:00Z'});
 assert.equal(view?.workPaused,true);assert.match(t142CostLabel(view?.financeState),/Yönetici incelemesinde/);assert.match(t142DeadlineLabel(view?.reviewDeadline,Date.parse('2026-12-11T08:00:00Z')),/1 gün 2 saat/);
});

test('T142 cron migration separates jobs, uses Vault and requires explicit idempotent installation',()=>{
 assert.match(cron,/create extension if not exists pg_cron/);
 assert.match(cron,/create extension if not exists pg_net/);
 assert.match(cron,/vault\.decrypted_secrets/);
 assert.match(cron,/hizmetpey_t100_cron_secret/);
 assert.match(cron,/teknik-o-service-distribution-automation/);
 assert.match(cron,/hizmetpey-t100-finance-tick/);
 assert.match(cron,/cron\.unschedule/);
 assert.match(cron,/create function public\.t142_install_staging_cron/);
 assert.doesNotMatch(cron,/select\s+public\.t142_install_staging_cron\(\)\s*;/i);
 assert.doesNotMatch(cron,/Bearer\s+[A-Za-z0-9_-]{16,}/);
 assert.match(cron,/transport_http_2xx_finance_unverified/);
 assert.match(cron,/return jsonb_build_object\('ok',false,'code','distribution_failed'\)/);
 assert.match(cron,/detail='enqueue_failed:'\|\|sqlstate/);
 assert.match(cron,/insert into public\.t142_cron_runs\(job_name,state\)[\s\S]*begin[\s\S]*vault\.decrypted_secrets/);
 assert.match(cron,/failure_class=case when sqlstate like'08%'/);
 assert.doesNotMatch(cron,/detail=left\(sqlstate\|\|':'\|\|sqlerrm/);
});

test('T142 reconciliation makes a fresh retrieve attempt while keeping the mutation single-shot',async()=>{
 const store=new InMemoryIyzicoOperationStore();
 let authorizeCalls=0,retrieveCalls=0;
 const unknown=(operation,input)=>({provider:'iyzico',operation,operationId:input.operationId,
  conversationId:input.conversationId,money:{amount:input.amount,currency:'TRY'},outcome:'unknown',
  signatureVerified:false,retryable:false,errorCode:'synthetic_unknown'});
 const adapter={
  async authorize(input){authorizeCalls++;return unknown('authorize',input)},
  async retrieve(input){retrieveCalls++;return unknown('retrieve',input)},
 };
 const manager=new IyzicoOperationManager(adapter,store);
 const common={amount:'100.00',currency:'TRY',basketId:'t142-basket'};
 const address={contactName:'Test',city:'Istanbul',country:'Turkey',address:'Test only'};
 const authorizeInput={operationId:'t142-authorize',businessOperationKey:'authorize:t142',conversationId:'t142-authorize-conversation',...common,
  paymentCard:{cardHolderName:'TEST',cardNumber:'TEST-NOT-REAL',expireMonth:'12',expireYear:'2030',cvc:'000',registerCard:'0'},
  buyer:{id:'test',name:'Test',surname:'User',gsmNumber:'local',email:'test@example.invalid',identityNumber:'local',lastLoginDate:'local',registrationDate:'local',registrationAddress:'local',ip:'127.0.0.1',city:'Istanbul',country:'Turkey'},
  shippingAddress:address,billingAddress:address,basketItems:[{id:'t142-basket',price:'100.00',name:'Test',category1:'Test',itemType:'VIRTUAL'}]};
 const first=await manager.authorize(authorizeInput);
 const retrieve=n=>({operationId:`t142-retrieve-${n}`,businessOperationKey:`retrieve:t142:${n}`,conversationId:`t142-retrieve-conversation-${n}`,...common,paymentConversationId:authorizeInput.conversationId});
 await manager.reconcile(first.result.operationId,retrieve(1));
 await manager.reconcile(first.result.operationId,retrieve(2));
 assert.equal(authorizeCalls,1);
 assert.equal(retrieveCalls,2);
 assert.equal((await store.get(first.result.operationId)).state,'unknown');
 assert.match(stage12Server,/attempt=`\$\{originalOperationId\}:attempt:\$\{randomUUID\(\)\}`/);
});
