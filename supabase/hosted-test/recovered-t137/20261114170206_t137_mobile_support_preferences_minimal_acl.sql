-- Corrective ACL only within the founder-approved two new support objects.
-- Supabase postgres default privileges granted service_role ALL on new tables.
-- Preserve original candidate/hash and record this target-specific correction.
begin;
revoke all on public.mobile_support_messages,public.mobile_notification_preferences from service_role;
grant select,insert on public.mobile_support_messages to service_role;
grant select,insert,update on public.mobile_notification_preferences to service_role;
commit;

;
