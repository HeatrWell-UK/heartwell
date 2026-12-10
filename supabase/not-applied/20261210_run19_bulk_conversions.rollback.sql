-- Rollback for Run 19 bulk conversions (only if the feature must be removed).
-- Safe: nothing else depends on these; the outbox rows themselves are untouched.
drop function if exists public.admin_send_eligible(text);
drop function if exists public.admin_conversion_overview();
drop function if exists private.admin_send_eligible(text);
drop function if exists private.admin_conversion_overview();
drop function if exists private.conversion_classify(timestamptz);
-- Keep the audit log unless the owner says otherwise; to remove it too:
-- drop table if exists public.conversion_dispatch_log;
