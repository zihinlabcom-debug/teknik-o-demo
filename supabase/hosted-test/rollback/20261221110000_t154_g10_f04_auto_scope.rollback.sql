drop trigger g10_scope_technician on public.finance_payout_assignments;
drop function t100_private.g10_scope_technician();
drop trigger g10_auto_scope on public.finance_payment_intents;
drop function t100_private.g10_auto_scope();
delete from t100_private.g8_scope where enrolled_by='g10_auto';
alter table t100_private.g8_scope drop column enrolled_at;
alter table t100_private.g8_scope drop column enrolled_by;
