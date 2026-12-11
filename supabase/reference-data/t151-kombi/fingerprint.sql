-- T151 kombi reference-data fingerprint (read-only).
-- Returns one jsonb object: per table row count and md5 over natural-key content.
-- UUIDs, identity ids and timestamps are excluded; relations are expressed through natural keys
-- (brand/family/model names, candidate_key, question_key, raw brand+model+code), so the value is
-- identical on any database that holds the same reference data, whatever ids were generated.
select jsonb_build_object(
 'official_error_codes_raw', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',brand,official_model,error_code,official_description,coalesce(official_action,''),source_url,import_batch) t
         from public.official_error_codes_raw) x),
 'boiler_model_families', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',brand,family_name,normalized_name,is_active,fuel_type) t from public.boiler_model_families) x),
 'boiler_official_models', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',f.brand,f.family_name,m.official_model_name,m.normalized_name,coalesce(m.manufacturer_model_code,''),coalesce(m.source_url,''),m.is_active) t
         from public.boiler_official_models m join public.boiler_model_families f on f.id=m.family_id) x),
 'boiler_model_aliases', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',f.brand,f.family_name,coalesce(m.official_model_name,''),a.alias,a.normalized_alias,a.alias_type,a.is_verified) t
         from public.boiler_model_aliases a join public.boiler_model_families f on f.id=a.family_id
         left join public.boiler_official_models m on m.id=a.official_model_id) x),
 'boiler_fault_candidates', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',c.candidate_key,coalesce(r.brand,''),coalesce(r.official_model,''),coalesce(r.error_code,''),f.brand,f.family_name,
                coalesce(m.official_model_name,''),c.error_code,c.candidate_name,c.description,c.fault_class,c.verification_status,
                c.evidence_source_type,coalesce(c.evidence_url,''),coalesce(c.evidence_note,''),c.requires_service,c.customer_observable,c.is_active) t
         from public.boiler_fault_candidates c join public.boiler_model_families f on f.id=c.family_id
         left join public.boiler_official_models m on m.id=c.official_model_id
         left join public.official_error_codes_raw r on r.id=c.official_error_record_id) x),
 'boiler_diagnostic_questions', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',question_key,question_text,answer_type,coalesce(answer_options::text,''),customer_observable,is_safety_question,
                priority,is_active,coalesce(evidence_group,'')) t from public.boiler_diagnostic_questions) x),
 'boiler_question_effects', (select jsonb_build_object('rows',count(*),'md5',md5(coalesce(string_agg(t,E'\n' order by t),'')))
   from (select concat_ws('|',q.question_key,c.candidate_key,e.answer_key,e.effect,coalesce(e.evidence_note,''),coalesce(e.source_url,'')) t
         from public.boiler_question_effects e join public.boiler_diagnostic_questions q on q.id=e.question_id
         join public.boiler_fault_candidates c on c.id=e.candidate_id) x)
) as fingerprint;
