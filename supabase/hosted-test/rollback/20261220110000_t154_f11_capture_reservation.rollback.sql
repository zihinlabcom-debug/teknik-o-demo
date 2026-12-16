-- Stop F1.1 traffic before reverting. Existing financial rows are untouched.
drop function public.g3_capture_amount(uuid,uuid,text,uuid);
