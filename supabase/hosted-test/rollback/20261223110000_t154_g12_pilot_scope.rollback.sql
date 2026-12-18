-- Rollback of 20261223110000_t154_g12_pilot_scope: restore the title-only scope, then drop the designation.
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef('public.t154_test_extra(uuid,uuid,numeric,text,text,jsonb)'::regprocedure) into strict body;
 before_text:=$old$(r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'extra'=any(p.features))))$old$;
 after_text:=$new$r.issue_title like 'T154 G8 %')$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_extra definition'; end if;
 execute replace(body,before_text,after_text);
 select pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure) into strict body;
 before_text:=$old$(r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$old$;
 after_text:=$new$r.issue_title like 'T154 G8 %'$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected g8_dispatch definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;
drop function public.t154_designate_pilot(uuid,text[],text);
drop table t100_private.g12_pilot;
