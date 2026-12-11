-- T152 read-only report: which verified kombi candidates have no usable current price rule, and which completed
-- diagnoses stopped at a pricing gap. SELECT only; safe on any environment.
with current_price as (
  select candidate_id, count(*) n from public.boiler_repair_pricing
  where is_active and (valid_from is null or valid_from<=current_date) and (valid_until is null or valid_until>=current_date)
  group by 1)
select 'candidates_without_single_current_price' as metric, c.fault_class as key, count(*) as value
from public.boiler_fault_candidates c left join current_price p on p.candidate_id=c.id
where c.is_active and c.verification_status='verified' and coalesce(p.n,0)<>1
group by c.fault_class
union all
select 'sessions_stopped_at_pricing_gap', s.confidence_basis->'pricingGap'->>'status', count(*)
from public.boiler_diagnosis_sessions s where s.confidence_basis ? 'pricingGap' and s.confidence_basis->'pricingGap' <> 'null'::jsonb
group by 2
order by 1,2;
