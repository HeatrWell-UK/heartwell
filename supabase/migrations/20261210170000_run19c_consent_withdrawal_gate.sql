-- Run 19C: server-side consent withdrawal, end to end.
--
-- Before this, the conversion sender decided consent from the order's checkout
-- snapshot (orders.tracking_consent, and a GA4 client ID kept only with Analytics
-- consent). A customer who later switched measurement off in Cookie settings
-- changed only their browser: the server never heard, so a queued or retried
-- Purchase / OrderDelivered / GA4 purchase could still go.
--
-- Now:
-- 1. consent_withdrawals: append-only record of a later "off" per purpose
--    (ads, analytics), keyed only by an identifier this browser already held under
--    the earlier grant (our random ad-visitor ID, or the GA client ID). No new
--    identifier is created after refusal and nothing is recorded for silence.
-- 2. ads_consent_state / analytics_consent_state: the per-purpose state of an
--    order NOW: granted, denied, unknown, withdrawn or unverifiable. Orders placed
--    before withdrawal recording began (app_config consent_withdrawal_capture_from,
--    unset = nothing is verifiable) fail closed: a withdrawal then could not have
--    been recorded.
-- 3. The ledger classifier, the exact-ID queue (through the classifier), the
--    worker's claim (conversions_due) and a final per-row check right before the
--    network call (conversion_consent_now) all use the same two functions.
--    conversions_due also masks tracking_consent and ga_client_id, so even the
--    previous app build (still serving during deploy) cannot send a withdrawn event.
-- 4. Fix: Run 19B's private functions were never granted to signed-in staff, so
--    the order-page source tools and the Review-and-send queue failed with a
--    permission error (why HW-100150's confirmation box never appeared).
--
-- Accepted receipts, event IDs, event times and expiry rules are unchanged.

-- 4. Grants missed in Run 19B ------------------------------------------------------
grant execute on function private.own_visit_check(uuid) to authenticated;
grant execute on function private.confirm_own_visit(uuid, text) to authenticated;
grant execute on function private.whatsapp_candidates(uuid, jsonb) to authenticated;
grant execute on function private.link_whatsapp_enquiry(uuid, text, text, timestamptz) to authenticated;
grant execute on function private.admin_send_selected(text, uuid[]) to authenticated;
grant execute on function private.admin_requeue_missing(uuid, text, text) to authenticated;

-- 1. The withdrawal record ---------------------------------------------------------
create table public.consent_withdrawals (
  id bigint generated always as identity primary key,
  purpose text not null check (purpose in ('ads', 'analytics')),
  visitor_id uuid,
  ga_client_id text check (ga_client_id ~ '^[0-9]{1,20}\.[0-9]{1,20}$'),
  -- When the customer chose (their consent cookie's own time) and when we heard.
  choice_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  source text not null default 'cookie_settings' check (source in ('cookie_settings')),
  constraint consent_withdrawals_has_key check (
    (purpose = 'ads' and visitor_id is not null and ga_client_id is null)
    or (purpose = 'analytics' and ga_client_id is not null)
  )
);
comment on table public.consent_withdrawals is
  'Run 19C: a later switch-off of advertising or Analytics measurement, keyed only by an ID the browser already held under the earlier grant. Append-only; checked before any conversion is queued or sent.';
create unique index consent_withdrawals_once on public.consent_withdrawals (purpose, coalesce(visitor_id::text, ''), coalesce(ga_client_id, ''), choice_at);
create index consent_withdrawals_visitor on public.consent_withdrawals (visitor_id) where visitor_id is not null;
create index consent_withdrawals_ga on public.consent_withdrawals (ga_client_id) where ga_client_id is not null;
alter table public.consent_withdrawals enable row level security;
revoke all on public.consent_withdrawals from anon, authenticated;

create or replace function private.record_consent_withdrawal(p_purpose text, p_visitor_id uuid, p_ga_client_id text, p_choice_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz := least(coalesce(p_choice_at, now()), now());
begin
  if p_purpose not in ('ads', 'analytics') then
    raise exception 'BAD_PURPOSE' using errcode = 'check_violation';
  end if;
  insert into public.consent_withdrawals (purpose, visitor_id, ga_client_id, choice_at)
  values (p_purpose, case when p_purpose = 'ads' then p_visitor_id end, case when p_purpose = 'analytics' then p_ga_client_id end, v_at)
  on conflict do nothing;
  -- Evidence of a withdrawal is kept 400 days, the same as the dispatch log.
  delete from public.consent_withdrawals where recorded_at < now() - interval '400 days';
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function private.record_consent_withdrawal(text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function private.record_consent_withdrawal(text, uuid, text, timestamptz) to service_role;

create or replace function public.record_consent_withdrawal(p_purpose text, p_visitor_id uuid, p_ga_client_id text, p_choice_at timestamptz)
returns jsonb language sql set search_path = ''
as $$ select private.record_consent_withdrawal(p_purpose, p_visitor_id, p_ga_client_id, p_choice_at) $$;
revoke all on function public.record_consent_withdrawal(text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_consent_withdrawal(text, uuid, text, timestamptz) to service_role;

-- 2. Per-purpose state now -----------------------------------------------------------
create or replace function private.consent_capture_from()
returns timestamptz language sql stable security definer set search_path = ''
as $$ select nullif(value, '')::timestamptz from private.app_config where key = 'consent_withdrawal_capture_from' $$;

create or replace function private.ads_consent_state(p_checkout text, p_visitor_id uuid, p_created_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_checkout = 'denied' then 'denied'
    when p_checkout is distinct from 'granted' then 'unknown'
    when private.consent_capture_from() is null or p_created_at < private.consent_capture_from() then 'unverifiable'
    when p_visitor_id is null then 'unverifiable'
    when exists (
      select 1 from public.consent_withdrawals w
      where w.purpose = 'ads' and w.visitor_id = p_visitor_id
        and (w.recorded_at >= p_created_at or w.choice_at >= p_created_at)
    ) then 'withdrawn'
    else 'granted'
  end
$$;

create or replace function private.analytics_consent_state(p_source text, p_ga_client_id text, p_created_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_source is distinct from 'website' then 'unknown'
    when p_ga_client_id is null then 'unknown'
    when private.consent_capture_from() is null or p_created_at < private.consent_capture_from() then 'unverifiable'
    when exists (
      select 1 from public.consent_withdrawals w
      where w.purpose = 'analytics' and w.ga_client_id = p_ga_client_id
        and (w.recorded_at >= p_created_at or w.choice_at >= p_created_at)
    ) then 'withdrawn'
    else 'granted'
  end
$$;

create or replace function private.consent_reason(p_platform text, p_state text, p_source text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_platform = 'meta' and p_state = 'denied' then 'customer chose essential cookies only'
    when p_platform = 'meta' and p_state = 'unknown' then 'no cookie choice recorded at checkout'
    when p_platform = 'meta' and p_state = 'withdrawn' then 'customer withdrew advertising consent after ordering'
    when p_platform = 'meta' and p_state = 'unverifiable' then 'consent can''t be re-checked: ordered before withdrawals were recorded'
    when p_platform = 'ga4' and p_state = 'unknown' and p_source is distinct from 'website' then 'manual order: no Analytics consent recorded'
    when p_platform = 'ga4' and p_state = 'unknown' then 'no Analytics consent recorded at checkout'
    when p_platform = 'ga4' and p_state = 'withdrawn' then 'customer withdrew Analytics consent after ordering'
    when p_platform = 'ga4' and p_state = 'unverifiable' then 'Analytics consent can''t be re-checked: ordered before withdrawals were recorded'
    else 'consent not granted'
  end
$$;

revoke all on function private.consent_capture_from() from public, anon, authenticated;
revoke all on function private.ads_consent_state(text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.analytics_consent_state(text, text, timestamptz) from public, anon, authenticated;
revoke all on function private.consent_reason(text, text, text) from public, anon, authenticated;

-- 3a. Ledger classifier: consent branches now use the state NOW ------------------------
create or replace function private.conversion_classify(p_now timestamptz default now())
returns table(outbox_id uuid, order_id uuid, reference text, platform text, event_name text, row_status text, class text, reason text, expires_at timestamptz, total numeric)
language sql
stable
security definer
set search_path = ''
as $function$
  with expected as (
    select o.*, e.platform, e.event_name
    from public.orders o
    cross join (values ('meta', 'Purchase'), ('ga4', 'purchase'), ('meta', 'OrderDelivered')) e(platform, event_name)
    where not o.is_test
      and (e.event_name <> 'OrderDelivered' or o.status = 'delivered'
           or exists (select 1 from public.conversion_outbox x where x.order_id = o.id and x.event_name = 'OrderDelivered'))
  ), base as (
    select e.id order_id, e.reference, e.platform, e.event_name, e.status ostatus, e.source,
      e.held_at, e.staff_verified_at, e.total_amount total,
      case when e.platform = 'meta' then private.ads_consent_state(e.tracking_consent, e.visitor_id, e.created_at)
           else private.analytics_consent_state(e.source, e.ga_client_id, e.created_at) end consent_now,
      c.id outbox_id, coalesce(c.status, 'none') row_status, c.skip_reason, c.response, c.note,
      e.status in ('confirmed', 'processing', 'shipped', 'delivered') confirmed_like,
      case
        when e.platform = 'ga4' then e.confirmed_at + interval '71 hours'
        when e.event_name = 'OrderDelivered' then e.delivered_at + interval '7 days' - interval '1 minute'
        else e.confirmed_at + interval '7 days' - interval '1 minute'
      end expires_at
    from expected e
    left join public.conversion_outbox c on c.order_id = e.id and c.platform = e.platform and c.event_name = e.event_name
  )
  select b.outbox_id, b.order_id, b.reference, b.platform, b.event_name, b.row_status, x.class, x.reason, b.expires_at, b.total
  from base b
  cross join lateral (
    select
      case
        when b.row_status = 'sent' and b.platform = 'meta' and coalesce((b.response->>'events_received')::int, 0) >= 1 then 'accepted'
        when b.row_status = 'sent' then 'sent'
        when b.row_status in ('pending', 'sending') then 'in_progress'
        when b.row_status = 'skipped' and (b.skip_reason ilike '%cancel%') then 'cancelled'
        when b.row_status = 'skipped' and b.skip_reason ilike '%consent%' then 'consent_missing'
        when b.row_status = 'skipped' and (b.skip_reason ilike '%days old%' or b.skip_reason ilike '%hours old%' or b.skip_reason ilike '%72 hours%') then 'expired'
        when b.row_status = 'skipped' then 'skipped'
        when b.ostatus = 'cancelled' then 'cancelled'
        when b.held_at is not null then 'on_hold'
        when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not_yet'
        when not b.confirmed_like then 'not_yet'
        when b.consent_now <> 'granted' then 'consent_missing'
        when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then 'expired'
        when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs_verification'
        when b.row_status = 'failed' then 'failed'
        when b.row_status = 'held' then 'eligible'
        when b.row_status = 'none' then 'missing_queue'
        else 'skipped'
      end class,
      case
        when b.row_status = 'sent' and b.platform = 'meta' and coalesce((b.response->>'events_received')::int, 0) >= 1
          then 'Meta confirmed receipt (events_received ' || (b.response->>'events_received') || ')'
            || case when b.note = 'sent_then_cancelled' then '; order later cancelled' when b.note = 'sent_then_held' then '; order later put on hold' else '' end
        when b.row_status = 'sent' and b.platform = 'meta' then 'sent, but Meta''s reply did not confirm receipt'
        when b.row_status = 'sent' then 'sent to GA4 (GA4 gives no per-event receipt)'
            || case when b.note = 'sent_then_cancelled' then '; order later cancelled' else '' end
        when b.row_status in ('pending', 'sending') then 'queued; not accepted yet'
            || case when b.consent_now <> 'granted' then '; the sender will close it: ' || private.consent_reason(b.platform, b.consent_now, b.source) else '' end
        when b.row_status = 'skipped' then coalesce(b.skip_reason, 'skipped')
        when b.ostatus = 'cancelled' then 'order cancelled'
        when b.held_at is not null then 'order on hold'
        when b.event_name = 'OrderDelivered' and b.ostatus <> 'delivered' then 'not delivered yet'
        when not b.confirmed_like then 'waiting for the order to be confirmed'
        when b.consent_now <> 'granted' then private.consent_reason(b.platform, b.consent_now, b.source)
        when b.expires_at is null or b.expires_at - interval '5 minutes' <= p_now then
          case when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'not verified before the window closed; ' else '' end
          || case when b.platform = 'ga4' then 'past the 71-hour safety cutoff (GA4 re-dates events over 72 hours)' else 'over 7 days old for Meta' end
        when b.event_name in ('Purchase', 'purchase') and b.staff_verified_at is null then 'needs staff verification'
        when b.row_status = 'failed' then 'last attempt failed; retries on its own'
        when b.row_status = 'held' then 'ready'
        when b.row_status = 'none' then 'should be queued but no queue row exists'
        else coalesce(b.skip_reason, b.row_status)
      end reason
  ) x
$function$;

-- 3b. The worker's claim: consent state travels with the row, and the old fields are masked
create or replace function private.conversions_due(p_ticket uuid, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
begin
  if not private.ticket_ok(p_ticket, 'conversions') then
    raise exception 'NOT_AUTHORISED' using errcode = 'insufficient_privilege';
  end if;

  with due as (
    select id from public.conversion_outbox
    where status in ('pending', 'failed') and send_after <= now() and attempts < 6
    order by send_after
    limit least(greatest(coalesce(p_limit, 25), 1), 50)
    for update skip locked
  ), claimed as (
    update public.conversion_outbox c
    set status = 'sending', attempts = c.attempts + 1, lease_until = now() + interval '10 minutes', last_attempt_at = now()
    from due where c.id = due.id
    returning c.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'platform', c.platform,
    'event_name', c.event_name,
    'event_id', c.event_id,
    'attempts', c.attempts,
    'order', (
      select jsonb_build_object(
        'is_test', o.is_test,
        'status', o.status,
        'source', o.source,
        'created_at', o.created_at,
        'confirmed_at', o.confirmed_at,
        'delivered_at', o.delivered_at,
        'total_amount', o.total_amount,
        'customer_email', o.customer_email,
        'customer_phone', o.customer_phone,
        'customer_name', o.customer_name,
        'postcode', o.postcode,
        -- Run 19C: 'granted' only if advertising consent still stands NOW.
        'tracking_consent', s.ads,
        'ads_consent', s.ads,
        'analytics_consent', s.analytics,
        'customer_ip', o.customer_ip,
        'customer_user_agent', o.customer_user_agent,
        'meta_fbp', o.meta_fbp,
        'meta_fbc', o.meta_fbc,
        'visitor_id', o.visitor_id,
        -- Run 19C: the GA client ID only while Analytics consent still stands.
        'ga_client_id', case when s.analytics = 'granted' then o.ga_client_id end,
        'ga_session_id', case when s.analytics = 'granted' then o.ga_session_id end,
        'items', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'variant_id', i.variant_id, 'quantity', i.quantity, 'unit_price', i.unit_price,
            'title', coalesce(i.custom_title, i.title), 'option', coalesce(i.material_name, i.colour_name)
          ) order by i.position), '[]'::jsonb)
          from public.order_items i where i.order_id = o.id
        )
      )
      from public.orders o
      cross join lateral (select private.ads_consent_state(o.tracking_consent, o.visitor_id, o.created_at) ads,
                                 private.analytics_consent_state(o.source, o.ga_client_id, o.created_at) analytics) s
      where o.id = c.order_id
    )
  )), '[]'::jsonb)
  into v_rows
  from claimed c;

  return v_rows;
end;
$function$;

-- 3c. Final gate: asked per row immediately before the network call --------------------
create or replace function private.conversion_consent_now(p_ticket uuid, p_outbox_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not private.ticket_ok(p_ticket, 'conversions') then
    raise exception 'NOT_AUTHORISED' using errcode = 'insufficient_privilege';
  end if;
  select jsonb_build_object(
    'status', c.status, 'order_status', o.status,
    'ads', private.ads_consent_state(o.tracking_consent, o.visitor_id, o.created_at),
    'analytics', private.analytics_consent_state(o.source, o.ga_client_id, o.created_at))
  into v
  from public.conversion_outbox c join public.orders o on o.id = c.order_id
  where c.id = p_outbox_id;
  return coalesce(v, jsonb_build_object('status', 'missing', 'ads', 'unknown', 'analytics', 'unknown'));
end;
$$;
revoke all on function private.conversion_consent_now(uuid, uuid) from public;
grant execute on function private.conversion_consent_now(uuid, uuid) to anon, authenticated, service_role;

create or replace function public.conversion_consent_now(p_ticket uuid, p_outbox_id uuid)
returns jsonb language sql set search_path = ''
as $$ select private.conversion_consent_now(p_ticket, p_outbox_id) $$;
grant execute on function public.conversion_consent_now(uuid, uuid) to anon, authenticated, service_role;

-- Nothing is verifiable until the release that records withdrawals is live: this key
-- is set to that moment after the deploy is confirmed (see the Run 19C runbook).
delete from private.app_config where key = 'consent_withdrawal_capture_from';
