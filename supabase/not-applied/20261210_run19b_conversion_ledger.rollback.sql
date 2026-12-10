-- Rollback for 20261210125259_run19b_conversion_ledger.sql
-- Restores the Run 19 classifier, send-by-kind, enqueue trigger, single-send
-- rule and visit link. Keeps order_source_links (audit history is not deleted);
-- drop it by hand only if the owner asks.
--
-- Apply the bodies from these files, in this order:
--   1. supabase/migrations/20261210112102_run19_bulk_conversions.sql   (conversion_classify, private.admin_send_eligible)
--   2. supabase/migrations/20261210112233_run19_bulk_conversions_counts.sql
--   3. the enqueue_conversions / admin_outbox_action / link_order_visit bodies from
--      supabase/migrations/20261123204941_purchase_staff_verified.sql and
--      supabase/migrations/20261129203920_run6_recovery.sql (latest definitions)
-- then run:

create or replace function public.admin_send_eligible(p_kind text)
returns jsonb language sql set search_path = ''
as $$ select private.admin_send_eligible(p_kind) $$;
revoke all on function public.admin_send_eligible(text) from public, anon;
grant execute on function public.admin_send_eligible(text) to authenticated;

drop function if exists public.admin_send_selected(text, uuid[]);
drop function if exists private.admin_send_selected(text, uuid[]);
drop function if exists public.admin_requeue_missing(uuid, text, text);
drop function if exists private.admin_requeue_missing(uuid, text, text);
drop function if exists public.whatsapp_candidates(uuid, jsonb);
drop function if exists private.whatsapp_candidates(uuid, jsonb);
drop function if exists public.link_whatsapp_enquiry(uuid, text, text, timestamptz);
drop function if exists private.link_whatsapp_enquiry(uuid, text, text, timestamptz);
drop function if exists public.confirm_own_visit(uuid, text);
drop function if exists private.confirm_own_visit(uuid, text);
drop function if exists public.own_visit_check(uuid);
drop function if exists private.own_visit_check(uuid);
drop function if exists public.order_source_log(uuid);
drop index if exists public.whatsapp_enquiries_one_order;
-- and 20261210125752_run19b_link_guard.sql (restore link_order_visit from 20261129203920 or earlier)
