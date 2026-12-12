-- T154 A6-7 — Sandbox readiness check for the marketplace payout worker. READ ONLY (the transaction is read only and
-- rolled back); safe on Hosted TEST. Run only after A6 is applied (it calls t154_payout_health()). Prints one JSON row; every "ok" must be true before a real iyzico Sandbox payout
-- run is approved. It changes nothing: no flag, no model switch, no cron, no Vault write.
begin transaction read only;
select jsonb_build_object(
  'migrationA6Applied',exists(select 1 from supabase_migrations.schema_migrations where version='20261216100000'),
  'runtime',(select jsonb_build_object('provider',provider,'environment',environment,'sandboxEnabled',iyzico_sandbox_enabled,
     'merchantModel',merchant_model) from public.finance_runtime_config where id=1),
  'workInProgress',public.t154_finance_work_in_progress(),
  'platformSubmerchantActive',exists(select 1 from public.finance_submerchants where environment='sandbox' and role='platform' and status='active'),
  'technicianSubmerchantsActive',(select count(*) from public.finance_submerchants where environment='sandbox' and role='technician' and status='active'),
  'vaultPayoutUrl',exists(select 1 from vault.secrets where name='hizmetpey_t154_payout_tick_url'),
  'vaultPayoutSecret',exists(select 1 from vault.secrets where name='hizmetpey_t154_cron_secret'),
  'payoutCronInstalled',exists(select 1 from cron.job where jobname='hizmetpey-t154-payout-tick'),
  't100CronInstalled',exists(select 1 from cron.job where jobname like 'hizmetpey-t100%' or jobname like 'hizmetpey-t142%'),
  'health',public.t154_payout_health(),
  'openMarketplaceIssues',(select count(*) from public.finance_reconciliation_issues where status='open' and code like 'marketplace\_%'),
  'ok',jsonb_build_object(
    'a6',exists(select 1 from supabase_migrations.schema_migrations where version='20261216100000'),
    'sandboxOnly',(select provider='iyzico' and environment='sandbox' and iyzico_sandbox_enabled from public.finance_runtime_config where id=1),
    'noWorkInProgress',public.t154_finance_work_in_progress() is null,
    'platformSubmerchant',exists(select 1 from public.finance_submerchants where environment='sandbox' and role='platform' and status='active'),
    'technicianSubmerchant',exists(select 1 from public.finance_submerchants where environment='sandbox' and role='technician' and status='active'),
    'vault',exists(select 1 from vault.secrets where name='hizmetpey_t154_payout_tick_url')
          and exists(select 1 from vault.secrets where name='hizmetpey_t154_cron_secret'))
) as t154_a6_sandbox_readiness;
rollback;
