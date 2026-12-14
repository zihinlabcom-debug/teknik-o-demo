-- T154 G1 load — post-load financial integrity on the local target (read-only).
select jsonb_pretty(jsonb_build_object(
 'loadRequests',(select count(*) from public.service_requests r join public.users u on u.id=r.customer_id where u.name like 'G1 customer ld-%'),
 'finalizations',(select count(*) from public.t100_finalizations f join public.service_requests r on r.id=f.service_request_id join public.users u on u.id=r.customer_id where u.name like 'G1 customer ld-%'),
 'requestsWithMoreThanOneFinalization',(select count(*) from (select service_request_id from public.t100_finalizations group by 1 having count(*)>1) x),
 'finalizationsNotClaimed',(select count(*) from public.t100_finalizations f join public.service_requests r on r.id=f.service_request_id join public.users u on u.id=r.customer_id where u.name like 'G1 customer ld-%' and f.state<>'running'),
 'jobsPerRequestAbove1',(select count(*) from (select service_request_id from public.service_jobs where status<>'cancelled' group by 1 having count(*)>1) x),
 'authorizeOpsPerIntentAbove1',(select count(*) from (select intent_id from public.finance_iyzico_operations where operation='authorize' and state='succeeded' group by 1 having count(*)>1) x),
 'captureTransactions',(select count(*) from public.finance_transactions where operation='capture'),
 'ledgerUnbalancedTransactions',(select count(*) from (select transaction_id from public.finance_ledger_entries group by 1
    having sum(case when direction='debit' then amount else -amount end)<>0) x),
 'intentsAuthorizedEqualsAmount',(select count(*) filter (where authorized_amount=amount)||'/'||count(*) from public.finance_payment_intents i join public.users u on u.id=i.customer_id where u.name like 'G1 customer ld-%'),
 'openCompletionReports',(select count(*) from public.t100_completion_reports where resolution is null and voided_at is null)
));
