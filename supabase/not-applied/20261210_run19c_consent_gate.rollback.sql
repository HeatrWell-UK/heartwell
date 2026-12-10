-- Run 19C rollback (manual; apply only together with reverting the app commit).
-- Order: 1) revert the app commit and let Hostinger deploy it; 2) run this.
-- The old app works against the NEW database (conversions_due masks consent), so
-- step 1 alone is already safe; this restores the Run 19B sender rules.
--
-- a) Re-apply the Run 19B bodies of private.conversion_classify and private.conversions_due:
--      supabase/migrations/20261210125259_run19b_conversion_ledger.sql (classify, as later
--      re-ordered by 20261210130042_run19b_hold_first.sql) and the conversions_due body
--      from the latest migration that defined it before Run 19C.
-- b) Then:
drop function if exists public.conversion_consent_now(uuid, uuid);
drop function if exists private.conversion_consent_now(uuid, uuid);
drop function if exists public.record_consent_withdrawal(text, uuid, text, timestamptz);
drop function if exists private.record_consent_withdrawal(text, uuid, text, timestamptz);
-- (ads_consent_state / analytics_consent_state / consent_reason / consent_capture_from can
--  only be dropped after step a, since the 19C bodies use them.)
delete from private.app_config where key = 'consent_withdrawal_capture_from';
-- Keep public.consent_withdrawals: it is the evidence of customers' withdrawals.
-- KEEP the Run 19B grant fix (own_visit_check etc. to authenticated): without it the
-- order-page source tools and Review-and-send fail with a permission error.
--
-- Oakland naming: do NOT roll back (owner instruction). If ever needed:
--   update public.products set title = 'Oakland 5 Seater Corner High Back', axis2_value = 'High Back'
--   where id = '478ed560-b01a-4def-94a5-2db96433e715';
