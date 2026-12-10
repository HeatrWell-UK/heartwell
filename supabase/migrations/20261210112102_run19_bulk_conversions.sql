-- Run 19 (10 December 2026): staff "Send eligible" for conversions.
--
-- One classifier says, for every conversion (and every consented, confirmed order that
-- has none yet), whether it can go now and, if not, why. Staff send eligible ones in
-- one press per kind; each press re-checks every row under a row lock, moves only
-- held rows to pending (the cron worker then sends them, re-checking again), and is
-- written to an audit log. Nothing here sends, re-dates, re-IDs or grants consent.
--
-- Rules (same as the worker, conversions.ts): Meta needs advertising consent and an
-- event under 7 days old (event time = confirmation, or delivery for OrderDelivered);
-- GA4 needs the consented Analytics identifier and a confirmation under 71 hours
-- (GA4 would otherwise date the sale today). Purchases need staff verification.
-- Test, cancelled and on-hold orders never go. 5 minutes of margin on each window.

create table public.conversion_dispatch_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  kind text not null check (kind in ('purchase', 'delivered', 'ga4', 'all')),
  queued integer not null default 0 check (queued >= 0),
  queued_refs jsonb not null default '[]'::jsonb,
  excluded jsonb not null default '{}'::jsonb
);
comment on table public.conversion_dispatch_log is 'Run 19: one row per staff "Send eligible" press (who, when, what was queued, what was left out and why). No customer details. Kept 400 days.';
alter table public.conversion_dispatch_log enable row level security;
revoke all on public.conversion_dispatch_log from public, anon, authenticated;
grant select on public.conversion_dispatch_log to authenticated;
create policy "admins read the dispatch log" on public.conversion_dispatch_log for select to authenticated using ((select private.is_admin()));

-- Every conversion and every missing one, classified. Admin-only callers below.
create or replace function private.conversion_classify(p_now timestamptz default now())
returns table (
  outbox_id uuid, order_id uuid, reference text, platform text, event_name text,
  row_status text, class text, reason text, expires_at timestamptz, total numeric
)
language sql stable security definer set search_path = '' as $$
  with base as (
    select c.id outbox_id, o.id order_id, o.reference, c.platform, c.event_name, c.status row_status,
      c.skip_reason, o.status ostatus, o.is_test, o.held_at, o.staff_verified_at, o.tracking_consent,
      o.ga_client_id, o.total_amount total,
      case
        when c.platform = 'ga4' then o.confirmed_at + interval '71 hours'
        when c.event_name = 'OrderDelivered' then o.delivered_at + interval '7 days' - interval '1 minute'
        else o.confirmed_at + interval '7 days' - interval '1 minute'
      end expires_at
    from public.conversion_outbox c join public.orders o on o.id = c.order_id
  )
  select outbox_id, order_id, reference, platform, event_name, row_status,
    cls.class, cls.reason, expires_at, total
  from base b
  cross join lateral (
    select case
      when b.row_status = 'sent' then 'sent'
      when b.row_status = 'skipped' and b.skip_reason ilike '%consent%' then 'consent_missing'
      when b.row_status = 'skipped' and (b.skip_reason ilike '%days old%' or b.skip_reason ilike '%hours old%') then 'expired'
      when b.row_status = 'skipped' then 'skipped'
      when b.is_test then 'skipped'
      when b.ostatus = 'cancelled' then 'skipped'
      when b.held_at is not null then 'on_hold'
      when b.event_name in ('Purchase', 'purchase') and b.ostatus not in ('confirmed', 'delivered') then 'not_ready'
      when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not_ready'
      when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs_verification'
      when b.platform = 'meta' and b.tracking_consent is distinct from 'granted' then 'consent_missing'
      when b.platform = 'ga4' and b.ga_client_id is null then 'consent_missing'
      when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then 'expired'
      when b.row_status in ('pending', 'sending') then 'in_progress'
      when b.row_status = 'failed' then 'failed'
      when b.row_status = 'held' then 'eligible'
      else 'skipped'
    end class,
    case
      when b.row_status in ('sent', 'skipped') then coalesce(b.skip_reason, b.row_status)
      when b.is_test then 'test order'
      when b.ostatus = 'cancelled' then 'order cancelled'
      when b.held_at is not null then 'order on hold'
      when b.ostatus not in ('confirmed', 'delivered') then 'order not confirmed'
      when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not delivered'
      when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs staff verification'
      when b.platform = 'meta' and b.tracking_consent is distinct from 'granted' then 'no advertising consent recorded'
      when b.platform = 'ga4' and b.ga_client_id is null then 'no consented Analytics identifier'
      when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then case when b.platform = 'ga4' then 'over 72 hours since confirmation' else 'over 7 days old for Meta' end
      when b.row_status in ('pending', 'sending') then 'sending now'
      when b.row_status = 'failed' then 'failed; retries on its own'
      else 'ready'
    end reason
  ) cls
  union all
  -- Orders with consent and a confirmation but no Purchase queued (it is queued at staff verification).
  select null, o.id, o.reference, 'meta', 'Purchase', 'none',
    case when o.confirmed_at + interval '7 days' - interval '6 minutes' <= p_now then 'expired' else 'needs_verification' end,
    case when o.confirmed_at + interval '7 days' - interval '6 minutes' <= p_now then 'never verified; over 7 days old for Meta' else 'needs staff verification (nothing queued yet)' end,
    o.confirmed_at + interval '7 days' - interval '1 minute', o.total_amount
  from public.orders o
  where not o.is_test and o.status in ('confirmed', 'delivered') and o.held_at is null and o.confirmed_at is not null
    and o.tracking_consent = 'granted'
    and not exists (select 1 from public.conversion_outbox c where c.order_id = o.id and c.platform = 'meta' and c.event_name = 'Purchase')
$$;
revoke all on function private.conversion_classify(timestamptz) from public, anon, authenticated;

create or replace function private.admin_conversion_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'at', now(),
    'rows', coalesce((select jsonb_agg(to_jsonb(k) order by k.expires_at desc nulls last) from private.conversion_classify(now()) k), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from (select id, at, kind, queued, queued_refs, excluded from public.conversion_dispatch_log order by at desc limit 10) l), '[]'::jsonb)
  );
end;
$$;

create or replace function private.admin_send_eligible(p_kind text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_refs jsonb;
  v_excluded jsonb;
  v_more integer;
  v_cap constant integer := 25;
begin
  perform public.require_admin();
  if p_kind not in ('purchase', 'delivered', 'ga4', 'all') then
    raise exception 'BAD_KIND' using errcode = 'check_violation';
  end if;

  with k as (
    select * from private.conversion_classify(now())
    where outbox_id is not null and class = 'eligible'
      and (p_kind = 'all'
        or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
        or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
        or (p_kind = 'ga4' and platform = 'ga4'))
    order by expires_at
    limit v_cap
  ), locked as (
    -- Lock, then re-check the row is still held (a single Send or another press may have taken it).
    select c.id from public.conversion_outbox c join k on k.outbox_id = c.id
    where c.status = 'held'
    for update of c skip locked
  ), upd as (
    update public.conversion_outbox c
    set status = 'pending', send_after = now(), error = null
    from locked where c.id = locked.id and c.status = 'held'
    returning c.id
  )
  select array_agg(upd.id) into v_ids from upd;

  select coalesce(jsonb_agg(jsonb_build_object('ref', o.reference, 'event', c.platform || ':' || c.event_name) order by o.reference), '[]'::jsonb)
  into v_refs
  from public.conversion_outbox c join public.orders o on o.id = c.order_id
  where c.id = any(coalesce(v_ids, '{}'));

  select coalesce(jsonb_object_agg(class, n), '{}'::jsonb) into v_excluded
  from (
    select class, count(*) n from private.conversion_classify(now())
    where class in ('needs_verification', 'consent_missing', 'expired', 'on_hold', 'failed', 'in_progress', 'not_ready')
      and (p_kind = 'all'
        or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
        or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
        or (p_kind = 'ga4' and platform = 'ga4'))
      and (row_status <> 'none' or p_kind in ('purchase', 'all'))
      and not (outbox_id = any(coalesce(v_ids, '{}')))
    group by class
  ) x;

  select count(*) into v_more from private.conversion_classify(now())
  where class = 'eligible' and outbox_id is not null
    and (p_kind = 'all'
      or (p_kind = 'purchase' and platform = 'meta' and event_name = 'Purchase')
      or (p_kind = 'delivered' and platform = 'meta' and event_name = 'OrderDelivered')
      or (p_kind = 'ga4' and platform = 'ga4'));

  insert into public.conversion_dispatch_log (actor, kind, queued, queued_refs, excluded)
  values (auth.uid(), p_kind, coalesce(array_length(v_ids, 1), 0), v_refs, v_excluded);
  delete from public.conversion_dispatch_log where at < now() - interval '400 days';

  if coalesce(array_length(v_ids, 1), 0) > 0 then
    perform private.start_site_job('conversions');
  end if;
  return jsonb_build_object('queued', v_refs, 'excluded', v_excluded, 'still_eligible', v_more);
end;
$$;

revoke all on function private.admin_conversion_overview() from public, anon, authenticated;
revoke all on function private.admin_send_eligible(text) from public, anon, authenticated;
grant execute on function private.admin_conversion_overview() to authenticated;
grant execute on function private.admin_send_eligible(text) to authenticated;

-- Thin public wrappers (invoker), like admin_outbox_action; the private functions check require_admin().
create or replace function public.admin_conversion_overview() returns jsonb language sql stable set search_path = '' as $$ select private.admin_conversion_overview() $$;
create or replace function public.admin_send_eligible(p_kind text) returns jsonb language sql volatile set search_path = '' as $$ select private.admin_send_eligible(p_kind) $$;
revoke all on function public.admin_conversion_overview() from public, anon;
revoke all on function public.admin_send_eligible(text) from public, anon;
grant execute on function public.admin_conversion_overview() to authenticated;
grant execute on function public.admin_send_eligible(text) to authenticated;
