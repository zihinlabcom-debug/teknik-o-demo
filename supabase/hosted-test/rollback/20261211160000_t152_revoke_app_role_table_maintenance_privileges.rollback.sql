-- T152 rollback for 20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql.
-- NEVER automatic. Needs its own explicit approval. Restores exactly the pre-T152 grants observed read-only on
-- Hosted TEST (ysbaycbflopdmzwfhhnc) on 2026-12-11 — i.e. it re-opens the reported weakness; use only if the
-- revoke demonstrably broke an application path. Runs as postgres in one transaction.
-- After it: `supabase migration repair --status reverted 20261211160000`, then the guard's --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261211160000') then
    raise exception 'T152_ROLLBACK_REFUSED: 20261211160000 is not applied on this target';
  end if;
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T152_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)';
  end if;
end $$;
grant truncate, references, trigger, maintain on table
  public.boiler_diagnosis_answers, public.boiler_diagnosis_candidates, public.boiler_diagnosis_sessions,
  public.boiler_diagnostic_questions, public.boiler_fault_candidates, public.boiler_field_parts,
  public.boiler_field_results, public.boiler_followups, public.boiler_model_aliases, public.boiler_model_families,
  public.boiler_official_models, public.boiler_question_effects, public.boiler_repair_pricing, public.cities,
  public.customer_addresses, public.customer_profiles, public.diagnostic_logs, public.districts,
  public.official_error_codes_raw, public.service_categories, public.service_requests, public.service_types,
  public.technician_profiles, public.technician_service_areas, public.technician_service_categories
  to anon, authenticated;
alter default privileges for role postgres in schema public
  grant truncate, references, trigger, maintain on tables to anon, authenticated;
grant execute on function public.set_updated_at() to public;
commit;
